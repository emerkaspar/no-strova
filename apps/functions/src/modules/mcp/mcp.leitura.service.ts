// O que o Claude lê do atleta. Só métricas: nada de nome, e-mail, notas livres nem coordenadas GPS.
import {
  atividadeParaConector,
  calcularSerieForma,
  cargaBaseSemanal,
  catalogoParaIa,
  comparativoDeEsforcos,
  comparativoNaFc,
  compararPassos,
  configVigenteEm,
  diaNoFuso,
  ESFORCOS_POR_ESPORTE,
  estresseDoTreino,
  faixaDeFcDaZona,
  fatorDeCargaPorFeedback,
  pontosDeDesempenho,
  recordesDasAtividades,
  resumirAderencia,
  resumirFeedbacks,
  resumoDasVoltas,
  resumoDeDesempenho,
  semanasDeTreino,
  somarDias,
  treinoPlanejadoIntenso,
  vdotDosMelhoresEsforcos,
} from "@no-strova/domain";
import { db } from "../../shared/firebase";
import { carregarConfigs } from "../atividades/atividades.service";
import { bemEstarRecente } from "../ia/ia.service";

type Doc = Record<string, any> & { id: string };

export const hojeNoApp = () => diaNoFuso(Date.now());
const um = (v: number) => Math.round(v * 10) / 10;

async function doUsuario(colecao: string, uid: string, desde?: string, ate?: string): Promise<Doc[]> {
  let q: FirebaseFirestore.Query = db.collection(colecao).where("userId", "==", uid);
  if (desde) q = q.where("data", ">=", desde);
  if (ate) q = q.where("data", "<=", ate);
  return (await q.get()).docs.map((d) => ({ ...d.data(), id: d.id }));
}

const atividadesDe = async (uid: string, desde?: string) =>
  (await doUsuario("atividades", uid, desde)).map((a) => atividadeParaConector(a) as unknown as Doc).sort((a, b) => a.data.localeCompare(b.data));

export async function estresseDiarioDe(uid: string) {
  return (await doUsuario("estresseDiario", uid)).map((d) => ({ data: d.data as string, estresse: Number(d.estresse) || 0 }));
}

export async function preferenciasDe(uid: string): Promise<Record<string, any>> {
  return (await db.doc(`preferencias/${uid}`).get()).data() ?? {};
}

const semMetadados = ({ userId, criadoEm, atualizadoEm, ...resto }: Doc) => resto as Record<string, any>;

export async function perfilDoAtleta(uid: string) {
  const hoje = hojeNoApp();
  const [configs, pref, provas, metasCond, metasForma, metasProg, trajetos, perfil, pesagens] = await Promise.all([
    carregarConfigs(uid),
    preferenciasDe(uid),
    doUsuario("provas", uid),
    doUsuario("metasCondicionamento", uid),
    doUsuario("metasForma", uid),
    doUsuario("metasProgressao", uid),
    doUsuario("trajetos", uid),
    db.doc(`users/${uid}`).get(),
    doUsuario("pesagens", uid),
  ]);
  const config = configVigenteEm(configs, hoje);
  const nascimento = perfil.get("dataNascimento");
  const peso = [...pesagens].sort((a, b) => String(a.data).localeCompare(String(b.data))).at(-1);
  return {
    hoje,
    idade: typeof nascimento === "string" ? Math.floor((Date.parse(hoje) - Date.parse(nascimento)) / (365.25 * 86400000)) : null,
    fc: config
      ? { fcMax: config.fcMax, fcRepouso: config.fcRepouso, lthr: config.lthr, sexo: config.sexo, zonasBpm: Object.fromEntries(["Z1", "Z2", "Z3", "Z4", "Z5"].map((z) => [z, faixaDeFcDaZona(z, config)])) }
      : null,
    pesoKg: peso?.pesoKg ?? config?.pesoKg ?? null,
    disponibilidade: {
      diasTreino: pref.diasTreino ?? null,
      legendaDosDias: "0 = segunda … 6 = domingo",
      minutosPorDia: pref.minutosPorDia ?? null,
      diaLongao: pref.diaLongao ?? null,
      horasSemana: pref.horasSemana ?? null,
      esportePrincipal: pref.esportePrincipal ?? null,
      nivel: pref.nivelTreinos ?? "intermediario",
      semanaAutomaticaDoAppLigada: pref.planoIaAutomatico === true,
    },
    provas: provas.filter((p) => p.data >= hoje).sort((a, b) => a.data.localeCompare(b.data)).map(semMetadados),
    metas: {
      condicionamento: metasCond.filter((m) => m.ativa === true).map(semMetadados),
      forma: metasForma.filter((m) => m.ativa === true).map(semMetadados),
      progressao: metasProg.map(semMetadados),
    },
    trajetos: trajetos.map((t) => ({ id: t.id, nome: t.nome, esporte: t.esporte })),
  };
}

export async function estadoAtual(uid: string) {
  const hoje = hojeNoApp();
  const [dias, recentes, bemEstar, pref] = await Promise.all([estresseDiarioDe(uid), atividadesDe(uid, somarDias(hoje, -14)), bemEstarRecente(uid, hoje), preferenciasDe(uid)]);
  const serie = calcularSerieForma(dias, { ate: hoje, diaFeito: hoje });
  const ponto = (d: (typeof serie)[number]) => ({ data: d.data, estresse: Math.round(d.estresse), condicionamento: um(d.fitness), fadiga: um(d.fadiga), forma: um(d.forma) });
  const feedback = resumirFeedbacks(recentes as never, hoje);
  return {
    hoje: serie.length ? ponto(serie[serie.length - 1]) : null,
    // um ponto por semana nos últimos 6 meses e todos os dias das últimas 2 semanas
    evolucao: serie.slice(-182).filter((_, i, l) => i >= l.length - 14 || (l.length - 1 - i) % 7 === 0).map(ponto),
    cargaSemanalDeReferencia: Math.round(cargaBaseSemanal(dias, hoje)),
    cargaSemanalDeReferenciaComPisoDoNivel: Math.round(cargaBaseSemanal(dias, hoje, { nivel: pref.nivelTreinos, horasSemana: pref.horasSemana })),
    feedbackRecente: feedback,
    bemEstarRecente: bemEstar.resumo,
    fatorDeReducaoDeCarga: (fatorDeCargaPorFeedback(feedback) ?? 1) * (bemEstar.fator ?? 1),
  };
}

export async function historico(uid: string, { semanas = 16, de, ate }: { semanas?: number; de?: string; ate?: string }) {
  const hoje = hojeNoApp();
  const fim = ate ?? hoje;
  const inicioDaLista = de ?? somarDias(fim, -41);
  const inicioDasSemanas = somarDias(hoje, -7 * semanas - 6);
  const todas = await atividadesDe(uid, inicioDaLista < inicioDasSemanas ? inicioDaLista : inicioDasSemanas);
  const lista = todas.filter((a) => a.data >= inicioDaLista && a.data <= fim);
  return {
    semanas: semanasDeTreino(todas, { hoje, semanas }),
    atividades: lista.slice(-150),
    ...(lista.length > 150 ? { aviso: `Há ${lista.length} atividades no período; vieram as 150 mais recentes.` } : {}),
  };
}

export async function detalharAtividade(uid: string, id: string) {
  if (!id || id.includes("/")) throw new Error("Atividade não encontrada.");
  const ref = db.doc(`atividades/${id}`);
  const [doc, serieDoc, voltasDoc, planejados, configs] = await Promise.all([
    ref.get(),
    ref.collection("series").doc("detalhe").get(),
    ref.collection("series").doc("voltas").get(),
    db.collection("treinosPlanejados").where("userId", "==", uid).where("atividadeId", "==", id).get(),
    carregarConfigs(uid),
  ]);
  if (!doc.exists || doc.get("userId") !== uid) throw new Error("Atividade não encontrada.");
  const atividade = atividadeParaConector({ ...doc.data(), id }) as unknown as Doc;
  const serie = serieDoc.data() as { t: number[]; dist?: number[]; fc?: number[]; vel?: number[] } | undefined;
  const voltas = voltasDoc.data()?.voltas ?? null;
  const treino = planejados.docs[0]?.data();
  let comparacao = null;
  if (treino) {
    const passos = Array.isArray(treino.passos) && treino.passos.length ? treino.passos : null;
    const avaliacoes = passos && serie
      ? compararPassos({ passos, voltas, serie, config: configVigenteEm(configs, atividade.data) } as never).map((p: { avaliacao: unknown }) => p.avaliacao)
      : null;
    comparacao = {
      planejado: { nome: treino.nomeTreino ?? null, duracaoMin: treino.duracaoMin, zona: treino.zona, passos, estresse: Math.round(Number(estresseDoTreino(treino as never, configs))) },
      passos: avaliacoes,
      aderencia: avaliacoes ? resumirAderencia(avaliacoes as never) : null,
    };
  }
  return { atividade, voltas: resumoDasVoltas(voltas, serie as never), treinoPlanejado: comparacao };
}

export async function recordesEEvolucao(uid: string) {
  const hoje = hojeNoApp();
  const atividades = await atividadesDe(uid);
  const porEsporte = Object.fromEntries(
    (["ciclismo", "corrida"] as const).map((esporte) => {
      const doEsporte = atividades.filter((a) => a.esporte === esporte);
      const { pontos } = pontosDeDesempenho(doEsporte, esporte);
      const recordes = Object.entries(recordesDasAtividades(doEsporte)).map(([nome, r]) => [nome, r ? { valor: r.valor, data: r.atividade.data, atividadeId: r.atividade.id } : null]);
      const melhores = (ESFORCOS_POR_ESPORTE as Record<string, ReadonlyArray<{ campo: string; metros: number }>>)[esporte].map((e) => {
        const com = doEsporte.filter((a) => a[e.campo] > 0).sort((a, b) => a[e.campo] - b[e.campo]);
        return { distanciaM: e.metros, melhorS: com[0]?.[e.campo] ?? null, data: com[0]?.data ?? null };
      });
      return [
        esporte,
        {
          recordes: Object.fromEntries(recordes),
          melhoresTempos: melhores,
          esforcosRecentesContraAnteriores: comparativoDeEsforcos(doEsporte, esporte, { hoje }),
          eficienciaAerobica: resumoDeDesempenho(pontos, { hoje }),
          velocidadeNaMesmaFc: comparativoNaFc(pontos, { hoje }),
        },
      ];
    }),
  );
  return { ...porEsporte, vdotCorrida: vdotDosMelhoresEsforcos(atividades, { hoje }) };
}

export async function plano(uid: string, { de, ate }: { de?: string; ate?: string }) {
  const hoje = hojeNoApp();
  const [treinos, configs] = await Promise.all([doUsuario("treinosPlanejados", uid, de ?? somarDias(hoje, -28), ate ?? somarDias(hoje, 56)), carregarConfigs(uid)]);
  return {
    hoje,
    treinos: treinos
      .sort((a, b) => a.data.localeCompare(b.data))
      .map((t) => ({ ...semMetadados(t), treinoId: t.id, estresse: Math.round(Number(estresseDoTreino(t as never, configs))), intenso: treinoPlanejadoIntenso(t) })),
  };
}

export async function meusTreinosECatalogo(uid: string, esporte: "ciclismo" | "corrida" | "ambos") {
  const proprios = await doUsuario("treinosModelos", uid);
  return {
    meusTreinos: proprios.filter((t) => esporte === "ambos" || t.esporte === esporte).slice(0, 60).map(semMetadados),
    catalogoDoApp: catalogoParaIa(esporte, "avancado", []),
  };
}
