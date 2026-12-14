import { configVigenteEm, diaNoFuso, montarPlanoParaExportar, type Perfil, RECURSOS, somarDias, temRecurso, usuarioPodeAcessar } from "@no-strova/domain";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { HttpsError } from "firebase-functions/v2/https";
import { db } from "../../shared/firebase";
import { getStorage } from "firebase-admin/storage";
import { caminhoDoArquivo, carregarConfigs, FONTE_INTERVALS, type PedidoArquivo, processarArquivo, TAMANHO_MAXIMO_BYTES } from "../atividades/atividades.service";
import { obterFit } from "../garmin/garmin.cliente";
import { criptografar, descriptografar } from "../garmin/garmin.cripto";
import { ATIVIDADES_POR_LOTE, diasDaSincronizacao, LIMITE_POR_SINCRONIZACAO, type ResultadoLote } from "../garmin/garmin.service";
import {
  atualizarEvento,
  atualizarLthr,
  baixarArquivoOriginal,
  criarEvento,
  type EsporteIntervals,
  identificarArquivo,
  IntervalsErroApi,
  listarAtividades,
  listarBemEstar,
  obterAtleta,
  obterLthr,
  type Requisitor,
} from "./intervals.cliente";
import { enviarTreinos, motivoDaFalha, treinosPendentes, type RegistroEnvio, type ResultadoEnvio, type TreinoPlano } from "./intervals.envio";

/** Máximo de dias do período e de treinos por envio. */
export const MAXIMO_DIAS = 62;
export const MAXIMO_TREINOS = 60;

/** `ativa`: a sincronização automática roda; `chaveInvalida`: o intervals.icu recusou a chave e o usuário precisa reconectar. */
export type StatusConexao = "ativa" | "chaveInvalida";

export interface ResultadoAutomatico {
  importadas: number;
  semFc: number;
  semArquivo: number;
  falhas: number;
}

export interface SituacaoIntervals {
  conectado: boolean;
  atleta: string | null;
  status: StatusConexao | null;
  /** Última sincronização de atividades concluída (ISO), manual ou automática; ou null. */
  ultimaSincronizacao: string | null;
  /** Resultado da última rodada automática (ISO + totais), ou null enquanto ela não rodou. */
  ultimaAutomatica: { em: string; resultado: ResultadoAutomatico } | null;
}

/** LTHR do No Strova e o de cada esporte no intervals.icu (null: sem LTHR configurado lá). */
export interface SituacaoLthr {
  nostrova: number | null;
  ciclismo: number | null;
  corrida: number | null;
}

const ESPORTES_LTHR: Record<string, EsporteIntervals> = { ciclismo: "Ride", corrida: "Run" };

export interface RespostaEnvio extends ResultadoEnvio {
  /** Treinos do período que não puderam ser enviados (sem passos nem duração). */
  semPassos: number;
  /** LTHR da configuração de FC no No Strova: o intervals.icu precisa ter o mesmo para as faixas baterem. */
  lthr: number | null;
  periodo: { de: string; ate: string };
}

// A chave de API (cifrada) fica em users/{uid}/segredos/intervals, que nenhuma regra libera: só o Admin SDK lê e escreve.
// O registro do que já foi enviado fica em users/{uid}/intervalsEnvio/{treinoId} (também só Admin SDK).
const docChave = (uid: string) => db.doc(`users/${uid}/segredos/intervals`);
// Estado da conexão (status, última sincronização, resultado da rodada automática): `intervalsConexoes/{uid}`, também só Admin SDK.
// É por ele que a sincronização automática descobre quem está conectado, sem varrer as subcoleções de segredos.
export const docConexao = (uid: string) => db.doc(`intervalsConexoes/${uid}`);
const docRegistro = (uid: string, treinoId: string) => db.doc(`users/${uid}/intervalsEnvio/${treinoId}`);

const DATA = /^\d{4}-\d{2}-\d{2}$/;

export function validarChave(valor: unknown): string {
  const chave = typeof valor === "string" ? valor.trim() : "";
  if (chave.length < 8 || chave.length > 200 || /\s/.test(chave)) {
    throw new HttpsError("invalid-argument", "A chave informada não parece válida. Cole a chave de API inteira, sem espaços.");
  }
  return chave;
}

export function validarPeriodo(dados: Record<string, unknown>): { de: string; ate: string } {
  const de = typeof dados.de === "string" ? dados.de : "";
  const ate = typeof dados.ate === "string" ? dados.ate : "";
  const dia = (d: string) => Date.parse(`${d}T00:00:00Z`);
  if (!DATA.test(de) || !DATA.test(ate) || Number.isNaN(dia(de)) || Number.isNaN(dia(ate))) {
    throw new HttpsError("invalid-argument", "Período inválido.");
  }
  if (de > ate || Math.round((dia(ate) - dia(de)) / 86_400_000) >= MAXIMO_DIAS) {
    throw new HttpsError("invalid-argument", `Escolha um período de no máximo ${MAXIMO_DIAS} dias.`);
  }
  return { de, ate };
}

function traduzirErro(erro: unknown): HttpsError {
  if (erro instanceof IntervalsErroApi && (erro.status === 401 || erro.status === 403)) {
    return new HttpsError("failed-precondition", "O intervals.icu recusou a chave. Confira se copiou a chave de API inteira (Settings → Developer Settings).");
  }
  if (erro instanceof IntervalsErroApi && erro.status === 429) {
    return new HttpsError("resource-exhausted", "O intervals.icu limitou as requisições. Tente de novo em instantes.");
  }
  logger.warn("intervals.icu: falha na chamada", { motivo: motivoDaFalha(erro) });
  return new HttpsError("unavailable", "Não foi possível falar com o intervals.icu agora. Tente novamente em instantes.");
}

export async function conectar(uid: string, chaveBruta: unknown, segredo: string, requisitor?: Requisitor): Promise<SituacaoIntervals> {
  const chave = validarChave(chaveBruta);
  let atleta;
  try {
    atleta = await obterAtleta(chave, requisitor); // valida a chave antes de guardar
  } catch (erro) {
    throw traduzirErro(erro);
  }
  await docChave(uid).set({ chaveCifrada: criptografar(chave, segredo), atleta: atleta.name ?? atleta.id, criadaEm: Timestamp.now() });
  // merge: reconectar (por exemplo, com uma chave nova) preserva a data da última sincronização e volta o status para "ativa"
  await docConexao(uid).set({ status: "ativa", conectadaEm: Timestamp.now(), falhasSeguidas: 0 }, { merge: true });
  return situacao(uid);
}

export async function situacao(uid: string): Promise<SituacaoIntervals> {
  const [chave, conexao] = await Promise.all([docChave(uid).get(), docConexao(uid).get()]);
  if (!chave.exists || typeof chave.get("chaveCifrada") !== "string") {
    return { conectado: false, atleta: null, status: null, ultimaSincronizacao: null, ultimaAutomatica: null };
  }
  if (!conexao.exists) {
    // quem conectou antes de existir o estado da conexão: cria agora, para a sincronização automática passar a incluí-lo
    const criadaEm = chave.get("criadaEm");
    await docConexao(uid).set({ status: "ativa", conectadaEm: criadaEm instanceof Timestamp ? criadaEm : Timestamp.now(), falhasSeguidas: 0 }, { merge: true });
  }
  const atleta = chave.get("atleta");
  const ultima = conexao.get("ultimaSincronizacao");
  const automatica = conexao.get("ultimoResultado");
  const quando = conexao.get("ultimaAutomaticaEm");
  return {
    conectado: true,
    atleta: typeof atleta === "string" ? atleta : null,
    status: conexao.get("status") === "chaveInvalida" ? "chaveInvalida" : "ativa",
    ultimaSincronizacao: ultima instanceof Timestamp ? ultima.toDate().toISOString() : null,
    ultimaAutomatica:
      quando instanceof Timestamp && automatica && typeof automatica === "object"
        ? { em: quando.toDate().toISOString(), resultado: automatica as ResultadoAutomatico }
        : null,
  };
}

export async function desconectar(uid: string): Promise<void> {
  await Promise.all([docChave(uid).delete(), docConexao(uid).delete()]);
}

/** O intervals.icu recusou a chave: a sincronização automática para de tentar até o usuário reconectar. */
export async function marcarChaveInvalida(uid: string): Promise<void> {
  await docConexao(uid).set({ status: "chaveInvalida", ultimaTentativa: FieldValue.serverTimestamp() }, { merge: true });
}

/** Falha que não é da chave (rede, limite, erro do servidor): só conta, para o log e para quem acompanha. */
export async function registrarFalhaDeSincronizacao(uid: string): Promise<void> {
  await docConexao(uid).set({ falhasSeguidas: FieldValue.increment(1), ultimaTentativa: FieldValue.serverTimestamp() }, { merge: true });
}

async function chaveDoUsuario(uid: string, segredo: string): Promise<string> {
  const cifrada = (await docChave(uid).get()).get("chaveCifrada");
  if (typeof cifrada !== "string") throw new HttpsError("failed-precondition", "Conecte o intervals.icu primeiro.");
  return descriptografar(cifrada, segredo);
}

async function lthrDoNoStrova(uid: string): Promise<number | null> {
  return configVigenteEm(await carregarConfigs(uid), diaNoFuso(Date.now()))?.lthr ?? null;
}

/** Só leitura: o LTHR do No Strova e o do intervals.icu (ciclismo e corrida), para o app avisar quando forem diferentes. */
export async function situacaoDoLthr(uid: string, segredo: string, requisitor?: Requisitor): Promise<SituacaoLthr> {
  const chave = await chaveDoUsuario(uid, segredo);
  const nostrova = await lthrDoNoStrova(uid);
  try {
    const [ciclismo, corrida] = await Promise.all([obterLthr(chave, "Ride", requisitor), obterLthr(chave, "Run", requisitor)]);
    return { nostrova, ciclismo, corrida };
  } catch (erro) {
    throw traduzirErro(erro);
  }
}

export function validarEsportesDoLthr(valor: unknown): string[] {
  const lista = Array.isArray(valor) ? [...new Set(valor)] : [];
  if (lista.length === 0 || lista.some((e) => typeof e !== "string" || !ESPORTES_LTHR[e])) {
    throw new HttpsError("invalid-argument", "Escolha o esporte (ciclismo ou corrida) que deve ter o LTHR atualizado.");
  }
  return lista as string[];
}

/**
 * Grava no intervals.icu o LTHR atual do No Strova, nos esportes escolhidos. Só roda por pedido explícito do usuário (botão com
 * confirmação). Confere a resposta do intervals.icu: se ele não confirmar o valor, avisa em vez de dizer que deu certo.
 */
export async function atualizarLthrNoIntervals(uid: string, esportes: string[], segredo: string, requisitor?: Requisitor): Promise<SituacaoLthr> {
  const chave = await chaveDoUsuario(uid, segredo);
  const lthr = await lthrDoNoStrova(uid);
  if (lthr === null) throw new HttpsError("failed-precondition", "Cadastre o LTHR na sua configuração de FC (Configuração) antes de atualizar o intervals.icu.");
  try {
    for (const esporte of esportes) {
      const confirmado = await atualizarLthr(chave, ESPORTES_LTHR[esporte], lthr, requisitor);
      if (confirmado !== lthr) throw new HttpsError("unavailable", "O intervals.icu não confirmou a alteração do LTHR. Altere manualmente em Settings, na configuração do esporte.");
    }
  } catch (erro) {
    if (erro instanceof HttpsError) throw erro;
    if (erro instanceof IntervalsErroApi && erro.status === 403) {
      throw new HttpsError("permission-denied", "A chave de API não tem permissão para alterar as configurações do intervals.icu. Altere o LTHR manualmente em Settings, na configuração do esporte.");
    }
    throw traduzirErro(erro);
  }
  return situacaoDoLthr(uid, segredo, requisitor);
}

const DIA_MS = 24 * 60 * 60 * 1000;
const IDS_NOVAS_MAX = 5;

export interface ResultadoSincronizacao extends ResultadoLote {
  /** Atividades que o intervals.icu não tem como entregar (arquivo original ausente, como as vindas do Strava). */
  semArquivo: number;
}

/** Identificador determinístico: sincronizar de novo a mesma atividade nunca a duplica. */
export function atividadeIdDoIntervals(idIntervals: string): string {
  return `intervals_${idIntervals}`;
}

function posicaoDoLote(valor: unknown): number {
  if (valor === undefined || valor === null) return 0;
  if (typeof valor !== "number" || !Number.isInteger(valor) || valor < 0) throw new HttpsError("invalid-argument", "Posição inválida.");
  return valor;
}

function motivoDaFalhaNoArquivo(erro: unknown): string {
  if (erro instanceof HttpsError) {
    const mensagem = erro.message.replace(/\.$/, "");
    return mensagem.charAt(0).toLowerCase() + mensagem.slice(1);
  }
  if (erro instanceof IntervalsErroApi) {
    return erro.status === 0 ? "o intervals.icu não respondeu ao baixar o arquivo" : `o intervals.icu recusou o download (erro ${erro.status})`;
  }
  return "erro inesperado ao ler o arquivo";
}

/**
 * Traz um lote de atividades do intervals.icu (inclusive as que a IGPSPORT envia a ele): lista o período, baixa o arquivo original de
 * cada atividade nova e a processa pelo mesmo caminho do envio manual. O cliente repete a chamada, com `proximo`, até `terminou`.
 */
export async function sincronizarAtividades(
  uid: string,
  dataNascimento: string | null,
  entrada: Record<string, unknown>,
  segredo: string,
  requisitor?: Requisitor,
): Promise<ResultadoSincronizacao> {
  const inicio = posicaoDoLote(entrada.inicio);
  const agora = Date.now();
  const [snapChave, snapConexao] = await Promise.all([docChave(uid).get(), docConexao(uid).get()]);
  const cifrada = snapChave.get("chaveCifrada");
  if (typeof cifrada !== "string") throw new HttpsError("failed-precondition", "Conecte o intervals.icu antes de sincronizar as atividades.");
  const ultima = snapConexao.get("ultimaSincronizacao");
  const dias = diasDaSincronizacao(entrada.dias, ultima instanceof Timestamp ? ultima.toMillis() : null, agora);

  const resultado: ResultadoSincronizacao = { importadas: 0, novasIds: [], jaExistiam: 0, semFc: 0, falhas: 0, semArquivo: 0, problemas: [], proximo: inicio, terminou: false, limitado: false };
  if (inicio >= LIMITE_POR_SINCRONIZACAO) return { ...resultado, terminou: true, limitado: true };

  let chave: string;
  try {
    chave = descriptografar(cifrada, segredo);
  } catch (err) {
    logger.error("Não foi possível descriptografar a chave do intervals.icu", err);
    throw new HttpsError("failed-precondition", "Conecte o intervals.icu de novo.");
  }

  let lista;
  try {
    lista = await listarAtividades(chave, { de: diaNoFuso(agora - dias * DIA_MS), ate: diaNoFuso(agora + DIA_MS) }, requisitor);
  } catch (erro) {
    if (erro instanceof IntervalsErroApi && (erro.status === 401 || erro.status === 403)) await marcarChaveInvalida(uid);
    throw traduzirErro(erro);
  }
  const limite = Math.min(ATIVIDADES_POR_LOTE, LIMITE_POR_SINCRONIZACAO - inicio);
  const lote = lista.slice(inicio, inicio + limite);

  const existentes = lote.length ? await db.getAll(...lote.map((a) => db.doc(`atividades/${atividadeIdDoIntervals(a.id)}`))) : [];
  const jaImportadas = new Set(existentes.filter((d) => d.exists && d.get("userId") === uid).map((d) => d.id));

  for (const item of lote) {
    const atividadeId = atividadeIdDoIntervals(item.id);
    if (jaImportadas.has(atividadeId)) {
      resultado.jaExistiam += 1;
      continue;
    }
    if (!item.temArquivo) {
      resultado.semArquivo += 1;
      continue;
    }
    let caminho = caminhoDoArquivo(uid, atividadeId, "fit");
    try {
      const baixado = await baixarArquivoOriginal(chave, item.id, TAMANHO_MAXIMO_BYTES, requisitor);
      const arquivo = baixado ? identificarArquivo(baixado, TAMANHO_MAXIMO_BYTES, obterFit) : null;
      if (!arquivo) {
        // sem arquivo original (atividade criada à mão no intervals.icu, por exemplo) ou formato que o app não lê
        resultado.semArquivo += 1;
        continue;
      }
      caminho = caminhoDoArquivo(uid, atividadeId, arquivo.extensao);
      await getStorage().bucket().file(caminho).save(arquivo.conteudo, { resumable: false, contentType: "application/octet-stream" });
      const pedido: PedidoArquivo = { atividadeId, extensao: arquivo.extensao, esporte: null, zona: null, fonte: FONTE_INTERVALS, tipoExterno: item.tipo };
      const r = await processarArquivo(uid, dataNascimento, pedido);
      if (r.jaExistia) resultado.jaExistiam += 1;
      else {
        resultado.importadas += 1;
        if (resultado.novasIds.length < IDS_NOVAS_MAX) resultado.novasIds.push(atividadeId);
      }
    } catch (err) {
      if (err instanceof IntervalsErroApi && [401, 403, 429].includes(err.status)) {
        // vale para todas as atividades: interrompe a rodada
        if (err.status !== 429) await marcarChaveInvalida(uid);
        throw traduzirErro(err);
      }
      if (err instanceof HttpsError && err.code === "already-exists") {
        resultado.jaExistiam += 1; // a mesma atividade já veio por outro caminho (arquivo enviado ou Garmin)
      } else if (err instanceof HttpsError && err.code === "failed-precondition" && (err.details as { codigo?: string })?.codigo === "sem-fc") {
        resultado.semFc += 1;
        resultado.problemas.push({ atividade: item.rotulo, motivo: "não tem frequência cardíaca" });
        await getStorage().bucket().file(caminho).delete({ ignoreNotFound: true });
      } else {
        resultado.falhas += 1;
        resultado.problemas.push({ atividade: item.rotulo, motivo: motivoDaFalhaNoArquivo(err) });
        logger.error("Falha ao importar atividade do intervals.icu", { atividadeId, err });
        await getStorage().bucket().file(caminho).delete({ ignoreNotFound: true }).catch(() => undefined);
      }
    }
  }

  resultado.proximo = inicio + lote.length;
  resultado.terminou = resultado.proximo >= lista.length;
  if (!resultado.terminou && resultado.proximo >= LIMITE_POR_SINCRONIZACAO) {
    resultado.terminou = true;
    resultado.limitado = true;
  }
  if (resultado.terminou) {
    // uma rodada completa (manual ou automática) também desfaz um "chave inválida" antigo: a chave voltou a funcionar
    await docConexao(uid).set(
      { status: "ativa", falhasSeguidas: 0, ultimaSincronizacao: FieldValue.serverTimestamp(), ultimaTentativa: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
  return resultado;
}

/** Totais de uma sincronização completa de um usuário (todas as rodadas de lotes). */
export type TotaisSincronizacao = ResultadoAutomatico & { jaExistiam: number; limitado: boolean };

/** Dias da primeira sincronização automática de quem nunca sincronizou. */
export const DIAS_PRIMEIRA_SINCRONIZACAO = 30;

/**
 * Sincroniza tudo de uma vez para um usuário (usado pela rotina automática): repete os lotes até terminar e grava o resultado da
 * rodada. Sem `dias`, traz o que é novo desde a última sincronização; sem nenhuma sincronização anterior, os últimos 30 dias.
 * Falhas da chave ou do intervals.icu sobem como HttpsError (quem chama decide o que fazer); falhas de atividades isoladas
 * entram na contagem.
 */
export async function sincronizarUsuario(uid: string, segredo: string, requisitor?: Requisitor, dias?: number): Promise<TotaisSincronizacao> {
  const [perfil, conexao] = await Promise.all([db.doc(`users/${uid}`).get(), docConexao(uid).get()]);
  const dataNascimento = typeof perfil.get("dataNascimento") === "string" ? (perfil.get("dataNascimento") as string) : null;
  const periodo = dias ?? (conexao.get("ultimaSincronizacao") instanceof Timestamp ? undefined : DIAS_PRIMEIRA_SINCRONIZACAO);

  const totais: TotaisSincronizacao = { importadas: 0, semFc: 0, semArquivo: 0, falhas: 0, jaExistiam: 0, limitado: false };
  let inicio = 0;
  for (;;) {
    const r = await sincronizarAtividades(uid, dataNascimento, { inicio, ...(periodo === undefined ? {} : { dias: periodo }) }, segredo, requisitor);
    for (const k of ["importadas", "semFc", "semArquivo", "falhas", "jaExistiam"] as const) totais[k] += r[k];
    totais.limitado = r.limitado;
    inicio = r.proximo;
    if (r.terminou) break;
  }
  // passos e sono são complementares: se falharem, a sincronização das atividades não é prejudicada
  // rotina diária: 5 dias; a primeira vez de quem nunca sincronizou passos e sono busca os 14
  const primeiraVez = !(conexao.get("ultimoBemEstarEm") instanceof Timestamp);
  await sincronizarBemEstar(uid, segredo, primeiraVez ? DIAS_BEM_ESTAR : DIAS_BEM_ESTAR_ROTINA, requisitor).catch((err) => logger.warn("Falha ao sincronizar passos e sono", { uid, erro: String(err) }));
  await docConexao(uid).set(
    {
      ultimaAutomaticaEm: FieldValue.serverTimestamp(),
      ultimoResultado: { importadas: totais.importadas, semFc: totais.semFc, semArquivo: totais.semArquivo, falhas: totais.falhas },
    },
    { merge: true },
  );
  return totais;
}

/** Dias de passos e sono do "Atualizar" e da primeira sincronização (hoje e os anteriores). */
export const DIAS_BEM_ESTAR = 14;
/** Dias da rotina diária: cobre o dia incompleto e relógios que sincronizaram com até alguns dias de atraso. */
export const DIAS_BEM_ESTAR_ROTINA = 5;
const MAXIMO_DIAS_BEM_ESTAR = 90;

/** Id do documento de bem-estar de um dia: um por usuário e dia, então sincronizar de novo substitui. */
export const idDoBemEstar = (uid: string, data: string) => `${uid}_${data.replaceAll("-", "")}`;

/**
 * Traz passos e sono dos últimos dias do intervals.icu e grava em `bemEstar/{uid}_{yyyymmdd}` (só o Admin SDK escreve; o dono lê).
 * Dia sem os dois dados não vira documento. Quem não tem relógio que envie bem-estar ao intervals.icu simplesmente recebe 0 dias.
 * @returns quantos dias foram gravados
 */
export async function sincronizarBemEstar(uid: string, segredo: string, dias: number = DIAS_BEM_ESTAR, requisitor?: Requisitor): Promise<{ dias: number }> {
  const quantos = Math.min(Math.max(Math.trunc(dias), 1), MAXIMO_DIAS_BEM_ESTAR);
  const chave = await chaveDoUsuario(uid, segredo);
  const ate = diaNoFuso(Date.now());
  let lista;
  try {
    lista = await listarBemEstar(chave, { de: somarDias(ate, -(quantos - 1)), ate }, requisitor);
  } catch (erro) {
    throw traduzirErro(erro);
  }
  // só grava o que mudou: ler custa menos que escrever, e a maioria dos dias já está igual ao que o intervals.icu devolve
  const refs = lista.map((d) => db.doc(`bemEstar/${idDoBemEstar(uid, d.data)}`));
  const atuais = refs.length > 0 ? await db.getAll(...refs) : [];
  const mudaram = lista.filter((d, i) => atuais[i].get("passos") !== d.passos || atuais[i].get("sonoSegundos") !== d.sonoSegundos || !atuais[i].exists);
  if (mudaram.length > 0) {
    const lote = db.batch(); // no máximo 90 dias, bem abaixo do limite de 500 operações por lote
    for (const d of mudaram) {
      lote.set(db.doc(`bemEstar/${idDoBemEstar(uid, d.data)}`), { userId: uid, data: d.data, passos: d.passos, sonoSegundos: d.sonoSegundos, atualizadoEm: FieldValue.serverTimestamp() });
    }
    await lote.commit();
  }
  await docConexao(uid).set({ ultimoBemEstarEm: Timestamp.now() }, { merge: true });
  return { dias: lista.length };
}

/** Intervalo mínimo entre dois "Atualizar" do mesmo usuário (a rotina diária não passa por este limite, mas conta como uma sincronização). */
export const INTERVALO_MINIMO_BEM_ESTAR_MS = 5 * 60 * 1000;

/** "Atualizar" da tela Saúde: igual à sincronização, mas recusa pedidos a menos de 5 minutos da última. */
export async function sincronizarBemEstarManual(uid: string, segredo: string, requisitor?: Requisitor): Promise<{ dias: number }> {
  const ultima = (await docConexao(uid).get()).get("ultimoBemEstarEm");
  if (ultima instanceof Timestamp && Date.now() - ultima.toMillis() < INTERVALO_MINIMO_BEM_ESTAR_MS) {
    throw new HttpsError("resource-exhausted", "Passos e sono foram atualizados há pouco. Tente de novo em alguns minutos.");
  }
  return sincronizarBemEstar(uid, segredo, DIAS_BEM_ESTAR, requisitor);
}

const MSG_SEM_TREINOS = "Não há treinos planejados nesse período para enviar.";

/** Janela do envio automático: hoje e os 6 dias seguintes (o intervals.icu só repassa ao Garmin a próxima semana). */
export const DIAS_ENVIO_AUTOMATICO = 7;

export type ResultadoEnvioAutomatico = { enviados: number; atualizados: number; falhas: number } | { ignorado: "semRecurso" | "semTreinos" };

/**
 * Envio diário de um usuário (rotina agendada): manda os treinos dos próximos 7 dias, sem duplicar (o que não mudou é pulado).
 * Só vale para quem tem o recurso Garmin liberado e acesso ativo. Sem treinos no período não é erro. Falhas da chave ou do
 * intervals.icu sobem como HttpsError, para quem chama decidir (igual à sincronização de atividades).
 */
export async function enviarPlanoAutomatico(uid: string, segredo: string, requisitor?: Requisitor): Promise<ResultadoEnvioAutomatico> {
  const perfil = (await db.doc(`users/${uid}`).get()).data();
  if (!perfil || !usuarioPodeAcessar(perfil as Perfil) || !temRecurso(perfil as Perfil, RECURSOS.GARMIN)) return { ignorado: "semRecurso" };
  const hoje = diaNoFuso(Date.now());
  let resposta: RespostaEnvio;
  try {
    resposta = await enviarPlano(uid, { de: hoje, ate: somarDias(hoje, DIAS_ENVIO_AUTOMATICO - 1) }, segredo, requisitor);
  } catch (erro) {
    if (erro instanceof HttpsError && erro.code === "failed-precondition" && erro.message === MSG_SEM_TREINOS) {
      await docConexao(uid).set({ ultimoEnvioEm: FieldValue.serverTimestamp(), ultimaTentativaEnvio: FieldValue.serverTimestamp() }, { merge: true });
      return { ignorado: "semTreinos" };
    }
    throw erro;
  }
  await docConexao(uid).set({ ultimoEnvioEm: FieldValue.serverTimestamp(), ultimaTentativaEnvio: FieldValue.serverTimestamp() }, { merge: true });
  return { enviados: resposta.enviados, atualizados: resposta.atualizados, falhas: resposta.falhas };
}

/**
 * Quantos treinos de hoje em diante ainda não foram enviados (ou mudaram depois do envio). `ate` é o período que o botão
 * "Enviar treinos" deve mandar: respeita o limite de dias e de treinos por envio.
 */
export async function pendentesDeEnvio(uid: string): Promise<{ conectado: boolean; pendentes: number; de: string; ate: string }> {
  const de = diaNoFuso(Date.now());
  const limite = somarDias(de, MAXIMO_DIAS - 1);
  if (typeof (await docChave(uid).get()).get("chaveCifrada") !== "string") return { conectado: false, pendentes: 0, de, ate: limite };
  const [treinosSnap, configs] = await Promise.all([
    db.collection("treinosPlanejados").where("userId", "==", uid).where("data", ">=", de).where("data", "<=", limite).get(),
    carregarConfigs(uid),
  ]);
  const { plano } = montarPlanoParaExportar(treinosSnap.docs.map((d) => ({ id: d.id, ...d.data() })), { configs, de, ate: limite });
  const todos = plano.treinos as TreinoPlano[];
  const doPlano = todos.slice(0, MAXIMO_TREINOS);
  // período cortado no dia anterior ao primeiro treino que não cabe no envio
  const ate = todos.length > MAXIMO_TREINOS ? somarDias(todos[MAXIMO_TREINOS].data, -1) : limite;
  if (doPlano.length === 0) return { conectado: true, pendentes: 0, de, ate };

  const snaps = await db.getAll(...doPlano.map((t) => docRegistro(uid, t.id)));
  const registros = new Map<string, RegistroEnvio>();
  snaps.forEach((snap, i) => {
    const r = snap.data();
    if (r) registros.set(doPlano[i].id, { eventoId: String(r.eventoId), assinatura: String(r.assinatura) });
  });
  return { conectado: true, pendentes: treinosPendentes(doPlano.filter((t) => t.data <= ate), registros).length, de, ate };
}

/** Envia ao intervals.icu os treinos planejados do período (que o intervals.icu repassa ao Garmin Connect). */
export async function enviarPlano(uid: string, periodo: { de: string; ate: string }, segredo: string, requisitor?: Requisitor): Promise<RespostaEnvio> {
  const snapChave = await docChave(uid).get();
  const cifrada = snapChave.get("chaveCifrada");
  if (typeof cifrada !== "string") {
    throw new HttpsError("failed-precondition", "Conecte o intervals.icu antes de enviar os treinos.");
  }
  const chave = descriptografar(cifrada, segredo);

  const hoje = diaNoFuso(Date.now());
  const de = periodo.de < hoje ? hoje : periodo.de;
  const [treinosSnap, configs] = await Promise.all([
    db.collection("treinosPlanejados").where("userId", "==", uid).where("data", ">=", de).where("data", "<=", periodo.ate).get(),
    carregarConfigs(uid),
  ]);
  const treinos = treinosSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const { plano, ignorados } = montarPlanoParaExportar(treinos, { configs, de, ate: periodo.ate });
  const doPlano = plano.treinos as TreinoPlano[];
  if (doPlano.length === 0) throw new HttpsError("failed-precondition", MSG_SEM_TREINOS);
  if (doPlano.length > MAXIMO_TREINOS) {
    throw new HttpsError("invalid-argument", `Há ${doPlano.length} treinos nesse período. Escolha um período menor (até ${MAXIMO_TREINOS} treinos).`);
  }

  const registrosSnap = await db.getAll(...doPlano.map((t) => docRegistro(uid, t.id)));
  const registros = new Map<string, RegistroEnvio>();
  registrosSnap.forEach((snap, i) => {
    const r = snap.data();
    if (r && typeof r.eventoId === "string" && typeof r.assinatura === "string") registros.set(doPlano[i].id, { eventoId: r.eventoId, assinatura: r.assinatura });
  });

  let resultado: ResultadoEnvio;
  try {
    resultado = await enviarTreinos(
      {
        criar: (evento) => criarEvento(chave, evento, requisitor),
        atualizar: (eventoId, evento) => atualizarEvento(chave, eventoId, evento, requisitor),
      },
      doPlano,
      registros,
      async (treinoId, registro) => {
        await docRegistro(uid, treinoId).set({ ...registro, enviadoEm: FieldValue.serverTimestamp() });
      },
    );
  } catch (erro) {
    throw traduzirErro(erro);
  }
  // chave recusada em todos os treinos: avisa em vez de listar uma falha por treino
  if (resultado.falhas === doPlano.length && resultado.problemas.every((p) => /recusou a chave/.test(p.motivo))) {
    throw traduzirErro(new IntervalsErroApi(401, "chave recusada"));
  }
  return { ...resultado, semPassos: ignorados.length, lthr: configVigenteEm(configs, doPlano[0].data)?.lthr ?? null, periodo: { de, ate: periodo.ate } };
}
