import {
  combinaComEsporte,
  dataIsoValida,
  diaNoFuso,
  ehPeca,
  equipamentoPadraoPara,
  instalacaoAtual,
  LIMITES_EQUIPAMENTO,
  podeSerPadrao,
  situacaoDeRevisao,
  validarEquipamento,
} from "@no-strova/domain";
import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { db } from "../../shared/firebase";
import { criarNotificacao, resolverNotificacoes } from "../notificacoes/notificacoes.service";

const COLECAO = "equipamentos";
const ID_EQUIPAMENTO = /^[A-Za-z0-9]{8,40}$/;

export interface Instalacao {
  paiId: string;
  de: string;
  ate: string | null;
}

export interface Equipamento {
  id: string;
  userId: string;
  categoria: string;
  tipo: string | null;
  nome: string;
  marca: string;
  modelo: string;
  observacoes: string;
  contarDesde: string;
  adquiridoEm: string | null;
  inicialKm: number;
  inicialHoras: number;
  limites: { km: number | null; horas: number | null; meses: number | null };
  padrao: boolean;
  /** Tipo do equipamento (estrada, gravel, MTB…) e as modalidades de que é o padrão; ausentes nos cadastros antigos. */
  modalidade?: string | null;
  padraoDe?: string[];
  aposentadoEm: string | null;
  instalacoes: Instalacao[];
  manutencoes: Array<{ data: string; descricao: string }>;
}

const hojeNoFuso = () => diaNoFuso(Date.now());

export async function listarEquipamentos(uid: string): Promise<Equipamento[]> {
  const snap = await db.collection(COLECAO).where("userId", "==", uid).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Equipamento, "id">), id: d.id }));
}

function validarId(valor: unknown): string {
  if (typeof valor !== "string" || !ID_EQUIPAMENTO.test(valor)) throw new HttpsError("invalid-argument", "Equipamento inválido.");
  return valor;
}

function buscar(lista: Equipamento[], id: unknown): Equipamento {
  const valido = validarId(id);
  const achado = lista.find((e) => e.id === valido);
  if (!achado) throw new HttpsError("not-found", "Equipamento não encontrado.");
  return achado;
}

/** Equipamento principal (bike, tênis ou outro) do usuário que pode receber uma peça. */
function exigirPai(lista: Equipamento[], id: unknown): Equipamento {
  const pai = buscar(lista, id);
  if (ehPeca(pai)) throw new HttpsError("invalid-argument", "Uma peça não pode ser instalada em outra peça.");
  if (pai.aposentadoEm) throw new HttpsError("failed-precondition", `"${pai.nome}" está aposentado. Reative-o ou escolha outro.`);
  return pai;
}

function dataDaAcao(valor: unknown): string {
  const hoje = hojeNoFuso();
  if (valor === undefined || valor === null || valor === "") return hoje;
  if (typeof valor !== "string" || !dataIsoValida(valor) || valor > hoje) {
    throw new HttpsError("invalid-argument", "Data inválida: ela não pode estar no futuro.");
  }
  return valor;
}

type Cadastro = Pick<Equipamento, "categoria" | "tipo" | "nome" | "marca" | "modelo" | "observacoes" | "contarDesde" | "adquiridoEm" | "inicialKm" | "inicialHoras" | "limites" | "modalidade" | "padraoDe">;

function validar(dados: Record<string, unknown>): Cadastro {
  const r = validarEquipamento(dados, { hoje: hojeNoFuso() });
  if (!r.valido || !r.valores) throw new HttpsError("invalid-argument", r.erros.join(" "));
  return r.valores as Cadastro;
}

function exigirEspaco(lista: Equipamento[]): void {
  if (lista.length >= LIMITES_EQUIPAMENTO.porUsuario) {
    throw new HttpsError("failed-precondition", `Você já tem ${LIMITES_EQUIPAMENTO.porUsuario} equipamentos cadastrados.`);
  }
}

/**
 * Equipamento de uma atividade nova. `pedido` indefinido: o padrão do esporte; `null` ou vazio: nenhum; um id: o escolhido.
 * Se o escolhido não combina com o esporte do arquivo, vale o padrão (e `ignorado` avisa a tela).
 */
export async function equipamentoParaAtividadeNova(
  uid: string,
  esporte: string,
  data: string,
  pedido: unknown,
  modalidade: string | null,
): Promise<{ equipamentoId: string | null; ignorado: boolean }> {
  if (pedido === null || pedido === "") return { equipamentoId: null, ignorado: false };
  const lista = await listarEquipamentos(uid);
  if (pedido === undefined) return { equipamentoId: equipamentoPadraoPara(lista, esporte, data, modalidade), ignorado: false };
  const escolhido = buscar(lista, pedido);
  if (combinaComEsporte(escolhido, esporte)) return { equipamentoId: escolhido.id, ignorado: false };
  return { equipamentoId: equipamentoPadraoPara(lista, esporte, data, modalidade), ignorado: true };
}

/** Confere que o equipamento pode ser o de uma atividade deste esporte. Devolve o id. */
export async function exigirEquipamentoDoEsporte(uid: string, id: unknown, esporte: string): Promise<string> {
  const escolhido = buscar(await listarEquipamentos(uid), id);
  if (!combinaComEsporte(escolhido, esporte)) {
    throw new HttpsError("failed-precondition", `"${escolhido.nome}" não é um equipamento deste esporte.`);
  }
  return escolhido.id;
}

async function atividadesComEquipamento(uid: string) {
  const snap = await db
    .collection("atividades")
    .where("userId", "==", uid)
    .where("equipamentoId", ">", "")
    .select("data", "equipamentoId", "distanciaM", "tempoMovimentoS", "duracaoS")
    .get();
  return snap.docs.map((d) => d.data() as { data: string; equipamentoId: string; distanciaM?: number; tempoMovimentoS?: number; duracaoS?: number });
}

const ROTULO_MEDIDA = {
  km: (i: { atual: number; limite: number }) => `${Math.round(i.atual)} de ${i.limite} km`,
  horas: (i: { atual: number; limite: number }) => `${Math.round(i.atual)} de ${i.limite} h de uso`,
  meses: (i: { atual: number; limite: number }) => `${i.atual} de ${i.limite} meses`,
} as const;

/** Cria os avisos de revisão ou troca que ainda não existem (um por ciclo e por estado). Devolve quantos criou. */
export async function conferirRevisoes(uid: string, preferencias?: unknown): Promise<number> {
  const comLimite = (await listarEquipamentos(uid)).filter((e) => !e.aposentadoEm && Object.values(e.limites ?? {}).some(Boolean));
  if (comLimite.length === 0) return 0;
  const atividades = await atividadesComEquipamento(uid);
  const hoje = hojeNoFuso();
  let criadas = 0;
  for (const e of comLimite) {
    // peça guardada (fora de qualquer bike) não está em uso
    if (ehPeca(e) && !instalacaoAtual(e)) continue;
    const s = situacaoDeRevisao(e, atividades, hoje);
    if (s.estado !== "perto" && s.estado !== "vencido") continue;
    const pior = s.itens.reduce((a, b) => (b.fracao > a.fracao ? b : a));
    const ctx = { equipamentoId: e.id, nome: e.nome, estado: s.estado, ciclo: s.ciclo, detalhe: ROTULO_MEDIDA[pior.medida](pior) };
    if (await criarNotificacao(uid, "revisaoEquipamento", ctx, preferencias)) criadas += 1;
  }
  return criadas;
}

function resolverAvisos(uid: string, equipamentoId: string) {
  return resolverNotificacoes(uid, "revisaoEquipamento", (ref) => ref.startsWith(`${equipamentoId}-`));
}

/** Liga ao equipamento as atividades do esporte dele, desde `contarDesde`, que ainda não têm equipamento. */
export async function vincularAnteriores(uid: string, equipamento: Equipamento): Promise<number> {
  if (ehPeca(equipamento) || !podeSerPadrao(equipamento.categoria)) return 0;
  const snap = await db.collection("atividades").where("userId", "==", uid).where("data", ">=", equipamento.contarDesde).get();
  const alvo = snap.docs.filter((d) => !d.get("equipamentoId") && combinaComEsporte(equipamento, d.get("esporte")));
  for (let i = 0; i < alvo.length; i += 400) {
    const lote = db.batch();
    for (const d of alvo.slice(i, i + 400)) lote.update(d.ref, { equipamentoId: equipamento.id });
    await lote.commit();
  }
  return alvo.length;
}

/** Marca como padrão do esporte (ou tira a marca), desmarcando os outros da mesma categoria. */
function aplicarPadrao(lote: FirebaseFirestore.WriteBatch, lista: Equipamento[], id: string, categoria: string): void {
  for (const outro of lista) {
    if (outro.id !== id && outro.categoria === categoria && outro.padrao) lote.update(db.doc(`${COLECAO}/${outro.id}`), { padrao: false });
  }
}

/** Cria (sem `id`) ou edita um equipamento. A peça nova precisa dizer em qual equipamento está instalada (`paiId`). */
export async function salvarEquipamento(uid: string, dados: Record<string, unknown>): Promise<{ id: string; vinculadas: number }> {
  const valores = validar(dados);
  const lista = await listarEquipamentos(uid);
  const existente = dados.id ? buscar(lista, dados.id) : null;
  if (existente && existente.categoria !== valores.categoria) {
    throw new HttpsError("failed-precondition", "A categoria de um equipamento não pode ser trocada.");
  }
  if (!existente) exigirEspaco(lista);

  const ref = existente ? db.doc(`${COLECAO}/${existente.id}`) : db.collection(COLECAO).doc();
  const padrao = podeSerPadrao(valores.categoria) && !existente?.aposentadoEm && dados.padrao === true;

  let instalacoes = existente?.instalacoes ?? [];
  if (valores.categoria === "peca") {
    if (!existente) {
      instalacoes = [{ paiId: exigirPai(lista, dados.paiId).id, de: valores.contarDesde, ate: null }];
    } else if (instalacoes.length > 0 && valores.contarDesde !== existente.contarDesde) {
      // corrigir a data inicial move o começo da primeira instalação
      if (instalacoes[0].ate && valores.contarDesde > instalacoes[0].ate) {
        throw new HttpsError("invalid-argument", "A instalação não pode começar depois de a peça ter sido removida.");
      }
      instalacoes = [{ ...instalacoes[0], de: valores.contarDesde }, ...instalacoes.slice(1)];
    }
  }

  if (existente?.aposentadoEm) valores.padraoDe = [];

  const lote = db.batch();
  // cada modalidade tem um só equipamento padrão
  for (const outro of lista) {
    if (outro.id !== ref.id && outro.padraoDe?.some((m) => valores.padraoDe?.includes(m))) {
      lote.update(db.doc(`${COLECAO}/${outro.id}`), { padraoDe: outro.padraoDe.filter((m) => !valores.padraoDe?.includes(m)) });
    }
  }
  if (existente) lote.update(ref, { ...valores, padrao, instalacoes });
  else lote.create(ref, { userId: uid, ...valores, padrao, instalacoes, aposentadoEm: null, manutencoes: [], criadoEm: FieldValue.serverTimestamp() });
  if (padrao) aplicarPadrao(lote, lista, ref.id, valores.categoria);
  await lote.commit();

  let vinculadas = 0;
  if (dados.vincularAnteriores === true) {
    vinculadas = await vincularAnteriores(uid, { ...(existente ?? ({} as Equipamento)), ...valores, id: ref.id } as Equipamento);
  }
  // limites ou uso inicial podem ter mudado: avisos antigos saem e a situação é conferida de novo
  if (existente && JSON.stringify(existente.limites) !== JSON.stringify(valores.limites)) await resolverAvisos(uid, ref.id);
  await conferirRevisoes(uid);
  return { id: ref.id, vinculadas };
}

/** Exclui um equipamento sem peças ligadas a ele. As atividades ficam sem equipamento. */
export async function excluirEquipamento(uid: string, id: unknown): Promise<{ desvinculadas: number }> {
  const lista = await listarEquipamentos(uid);
  const alvo = buscar(lista, id);
  if (lista.some((e) => (e.instalacoes ?? []).some((i) => i.paiId === alvo.id))) {
    throw new HttpsError(
      "failed-precondition",
      `"${alvo.nome}" tem peças no histórico. Aposente-o em vez de excluir, para não perder a quilometragem delas.`,
    );
  }
  const marcadas = await db.collection("atividades").where("userId", "==", uid).where("equipamentoId", "==", alvo.id).get();
  for (let i = 0; i < marcadas.docs.length; i += 400) {
    const lote = db.batch();
    for (const d of marcadas.docs.slice(i, i + 400)) lote.update(d.ref, { equipamentoId: null });
    await lote.commit();
  }
  await db.doc(`${COLECAO}/${alvo.id}`).delete();
  await resolverAvisos(uid, alvo.id);
  return { desvinculadas: marcadas.size };
}

/** Fecha a instalação em vigor na data dada. */
function removerDaBike(peca: Equipamento, data: string): Instalacao[] {
  const atual = instalacaoAtual(peca);
  if (!atual) return peca.instalacoes ?? [];
  if (data < atual.de) throw new HttpsError("invalid-argument", "A data não pode ser anterior à instalação atual.");
  return peca.instalacoes.map((i) => (i === atual ? { ...i, ate: data } : i));
}

function exigirPeca(e: Equipamento): void {
  if (!ehPeca(e)) throw new HttpsError("failed-precondition", "Essa ação vale só para peças e acessórios.");
}

/**
 * Ações sobre um equipamento já cadastrado: `padrao`, `aposentar`, `reativar`, `revisao`, `excluirRevisao`, `instalar`
 * (coloca a peça em outro equipamento), `remover` (guarda a peça), `trocar` (aposenta a peça e cadastra a substituta no
 * mesmo lugar) e `vincular` (atividades anteriores).
 */
export async function acaoNoEquipamento(uid: string, dados: Record<string, unknown>): Promise<{ id: string; vinculadas?: number }> {
  const lista = await listarEquipamentos(uid);
  const alvo = buscar(lista, dados.id);
  const ref = db.doc(`${COLECAO}/${alvo.id}`);

  switch (dados.acao) {
    case "padrao": {
      const marcar = dados.padrao === true;
      if (marcar && (!podeSerPadrao(alvo.categoria) || alvo.aposentadoEm)) {
        throw new HttpsError("failed-precondition", "Só bicicleta ou tênis em uso podem ser o padrão.");
      }
      const lote = db.batch();
      lote.update(ref, { padrao: marcar });
      if (marcar) aplicarPadrao(lote, lista, alvo.id, alvo.categoria);
      await lote.commit();
      break;
    }
    case "aposentar": {
      const data = dataDaAcao(dados.data);
      await ref.update({ aposentadoEm: data, padrao: false, padraoDe: [], ...(ehPeca(alvo) ? { instalacoes: removerDaBike(alvo, data) } : {}) });
      await resolverAvisos(uid, alvo.id);
      break;
    }
    case "reativar":
      await ref.update({ aposentadoEm: null });
      break;
    case "revisao": {
      const data = dataDaAcao(dados.data);
      const descricao = typeof dados.descricao === "string" ? dados.descricao.trim() : "";
      if (descricao.length > LIMITES_EQUIPAMENTO.observacoesMax) throw new HttpsError("invalid-argument", "Descrição longa demais.");
      const manutencoes = [...(alvo.manutencoes ?? []), { data, descricao }].sort((a, b) => a.data.localeCompare(b.data));
      if (manutencoes.length > LIMITES_EQUIPAMENTO.manutencoesMax) throw new HttpsError("failed-precondition", "Limite de revisões registradas atingido.");
      await ref.update({ manutencoes });
      await resolverAvisos(uid, alvo.id);
      await conferirRevisoes(uid);
      break;
    }
    case "excluirRevisao": {
      const indice = Number(dados.indice);
      if (!Number.isInteger(indice) || indice < 0 || indice >= (alvo.manutencoes ?? []).length) {
        throw new HttpsError("invalid-argument", "Revisão não encontrada.");
      }
      await ref.update({ manutencoes: alvo.manutencoes.filter((_, i) => i !== indice) });
      await conferirRevisoes(uid);
      break;
    }
    case "instalar": {
      exigirPeca(alvo);
      if (alvo.aposentadoEm) throw new HttpsError("failed-precondition", "Reative a peça antes de instalar.");
      const pai = exigirPai(lista, dados.paiId);
      const data = dataDaAcao(dados.data);
      if (instalacaoAtual(alvo)?.paiId === pai.id) throw new HttpsError("failed-precondition", "A peça já está instalada aí.");
      const anteriores = removerDaBike(alvo, data);
      if (anteriores.some((i) => i.ate && data < i.ate)) {
        throw new HttpsError("invalid-argument", "A data cai dentro de um período em que a peça estava em outro equipamento.");
      }
      if (anteriores.length >= LIMITES_EQUIPAMENTO.instalacoesMax) throw new HttpsError("failed-precondition", "Limite de instalações atingido.");
      await ref.update({ instalacoes: [...anteriores, { paiId: pai.id, de: data, ate: null }] });
      await conferirRevisoes(uid);
      break;
    }
    case "remover": {
      exigirPeca(alvo);
      await ref.update({ instalacoes: removerDaBike(alvo, dataDaAcao(dados.data)) });
      await resolverAvisos(uid, alvo.id);
      break;
    }
    case "trocar": {
      exigirPeca(alvo);
      exigirEspaco(lista);
      const atual = instalacaoAtual(alvo);
      if (!atual) throw new HttpsError("failed-precondition", "Instale a peça em um equipamento antes de trocá-la.");
      const data = dataDaAcao(dados.data);
      const valores = validar({
        ...alvo,
        nome: dados.nome ?? alvo.nome,
        marca: dados.marca ?? alvo.marca,
        modelo: dados.modelo ?? alvo.modelo,
        observacoes: "",
        contarDesde: data,
        adquiridoEm: null,
        inicialKm: 0,
        inicialHoras: 0,
      });
      const nova = db.collection(COLECAO).doc();
      const lote = db.batch();
      lote.update(ref, { instalacoes: removerDaBike(alvo, data), aposentadoEm: data });
      lote.create(nova, {
        userId: uid,
        ...valores,
        padrao: false,
        aposentadoEm: null,
        manutencoes: [],
        instalacoes: [{ paiId: atual.paiId, de: data, ate: null }],
        criadoEm: FieldValue.serverTimestamp(),
      });
      await lote.commit();
      await resolverAvisos(uid, alvo.id);
      return { id: nova.id };
    }
    case "vincular":
      return { id: alvo.id, vinculadas: await vincularAnteriores(uid, alvo) };
    default:
      throw new HttpsError("invalid-argument", "Ação inválida.");
  }
  return { id: alvo.id };
}

/**
 * Passa para o equipamento padrão de cada modalidade as atividades que estão em outro (ou em nenhum). Só vale o padrão
 * próprio da modalidade, nunca o geral. Com `simular`, apenas conta, para a tela pedir a confirmação.
 */
export async function aplicarPadroesDeModalidade(uid: string, simular: boolean): Promise<{ total: number }> {
  const comPadrao = (await listarEquipamentos(uid)).filter((e) => !e.aposentadoEm && (e.padraoDe?.length ?? 0) > 0);
  if (comPadrao.length === 0) return { total: 0 };
  const snap = await db.collection("atividades").where("userId", "==", uid).select("data", "esporte", "modalidade", "equipamentoId").get();
  const alvo: Array<{ ref: FirebaseFirestore.DocumentReference; equipamentoId: string }> = [];
  for (const d of snap.docs) {
    const modalidade = d.get("modalidade") as string | undefined;
    if (!modalidade) continue;
    const dono = comPadrao.find((e) => e.padraoDe?.includes(modalidade) && combinaComEsporte(e, d.get("esporte")) && String(d.get("data")) >= e.contarDesde);
    if (dono && d.get("equipamentoId") !== dono.id) alvo.push({ ref: d.ref, equipamentoId: dono.id });
  }
  if (!simular) {
    for (let i = 0; i < alvo.length; i += 400) {
      const lote = db.batch();
      for (const a of alvo.slice(i, i + 400)) lote.update(a.ref, { equipamentoId: a.equipamentoId });
      await lote.commit();
    }
    await conferirRevisoes(uid);
  }
  return { total: alvo.length };
}
