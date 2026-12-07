// O que o Claude grava: sempre em dois passos (simular, depois gravar exatamente o simulado).
import { configVigenteEm, estimarEstresseEstruturado, fatorDeCargaPorFeedback, resumirFeedbacks, simularPlano, somarDias } from "@no-strova/domain";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../../shared/firebase";
import { carregarConfigs } from "../atividades/atividades.service";
import { bemEstarRecente } from "../ia/ia.service";
import { estresseDiarioDe, hojeNoApp, preferenciasDe } from "./mcp.leitura.service";

const VALIDADE_DA_PROPOSTA_MS = 60 * 60_000;
const AVISO_INTERVALS = "Se este treino já foi enviado ao intervals.icu/Garmin, o evento antigo continua lá: apague-o no intervals.icu.";

async function simular(uid: string, treinos: unknown[], ignorarTreinoId?: string) {
  const hoje = hojeNoApp();
  const [configs, realizado, planejadosSnap, preferencias, provasSnap, feedbackSnap, bemEstar] = await Promise.all([
    carregarConfigs(uid),
    estresseDiarioDe(uid),
    db.collection("treinosPlanejados").where("userId", "==", uid).where("data", ">=", somarDias(hoje, -7)).get(),
    preferenciasDe(uid),
    db.collection("provas").where("userId", "==", uid).get(),
    db.collection("atividades").where("userId", "==", uid).where("data", ">=", somarDias(hoje, -14)).get(),
    bemEstarRecente(uid, hoje),
  ]);
  const feedback = resumirFeedbacks(feedbackSnap.docs.map((d) => ({ data: d.get("data"), feedback: d.get("feedback") })) as never, hoje);
  return simularPlano({
    treinos,
    hoje,
    realizado,
    planejados: planejadosSnap.docs.filter((d) => d.id !== ignorarTreinoId).map((d) => d.data()),
    configs,
    preferencias,
    provas: provasSnap.docs.map((d) => ({ nome: d.get("nome") as string, data: d.get("data") as string })).filter((p) => p.data >= hoje),
    fatorDeCarga: (fatorDeCargaPorFeedback(feedback) ?? 1) * (bemEstar.fator ?? 1),
  });
}

/** Documento do treino planejado, no mesmo formato que o app grava. */
async function documentos(uid: string, itens: Array<Record<string, any>>) {
  const configs = await carregarConfigs(uid);
  return itens.map(({ estresse, intenso, status, ...valores }) => ({
    ...valores,
    estresseEstimado: estimarEstresseEstruturado({ passos: valores.passos, config: configVigenteEm(configs, valores.data as string) }) ?? null,
  }));
}

export async function simularProposta(uid: string, treinos: unknown[]) {
  const r = await simular(uid, treinos);
  if (!r.valido) return { valido: false, erros: r.erros };
  const ref = db.collection("mcpPropostas").doc();
  await ref.set({ userId: uid, treinos: await documentos(uid, r.itens), alertas: r.alertas, expiraEm: Date.now() + VALIDADE_DA_PROPOSTA_MS });
  return {
    valido: true,
    propostaId: ref.id,
    alertas: r.alertas,
    cargaDeReferencia: r.cargaDeReferencia,
    semanas: r.semanas,
    projecao: r.projecao,
    treinos: (r.itens as Array<Record<string, any>>).map((t) => ({ data: t.data, nome: t.nomeTreino, esporte: t.esporte, duracaoMin: t.duracaoMin, zona: t.zona, estresse: t.estresse, intenso: t.intenso })),
    proximoPasso: "Nada foi gravado no plano. Mostre os treinos e os alertas ao atleta e só chame gravar_plano depois que ele confirmar.",
  };
}

export async function gravarProposta(uid: string, propostaId: string, confirmouAlertas: boolean) {
  if (!propostaId || propostaId.includes("/")) throw new Error("Proposta não encontrada.");
  const ref = db.doc(`mcpPropostas/${propostaId}`);
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data();
    if (!p || p.userId !== uid) throw new Error("Proposta não encontrada (ou já gravada). Simule de novo.");
    if (p.expiraEm <= Date.now()) throw new Error("A proposta venceu. Simule de novo.");
    if (p.alertas.length > 0 && !confirmouAlertas) {
      throw new Error(`A proposta tem alertas. Mostre-os ao atleta e, se ele aceitar, repita com confirmouAlertas = true: ${p.alertas.join(" ")}`);
    }
    const gravados = (p.treinos as Array<Record<string, any>>).map((t) => {
      const novo = db.collection("treinosPlanejados").doc();
      tx.set(novo, { userId: uid, ...t, status: "planejado", atividadeId: null, geradoPorIa: true, criadoEm: FieldValue.serverTimestamp() });
      return { treinoId: novo.id, data: t.data, nome: t.nomeTreino };
    });
    tx.delete(ref);
    return { gravados };
  });
}

async function treinoAlteravel(uid: string, treinoId: string) {
  if (!treinoId || treinoId.includes("/")) throw new Error("Treino não encontrado.");
  const ref = db.doc(`treinosPlanejados/${treinoId}`);
  const t = (await ref.get()).data();
  if (!t || t.userId !== uid) throw new Error("Treino não encontrado.");
  if (t.status !== "planejado" || t.data < hojeNoApp()) throw new Error("Só dá para alterar treinos de hoje em diante que ainda não foram feitos nem pulados.");
  return { ref, treino: t };
}

export async function ajustarTreino(uid: string, treinoId: string, novo: Record<string, unknown>, confirmouAlertas: boolean) {
  const { ref } = await treinoAlteravel(uid, treinoId);
  const r = await simular(uid, [novo], treinoId);
  if (!r.valido) return { gravado: false, erros: r.erros };
  if (r.alertas.length > 0 && !confirmouAlertas) {
    return { gravado: false, alertas: r.alertas, proximoPasso: "Mostre os alertas ao atleta e, se ele aceitar, repita com confirmouAlertas = true." };
  }
  const [doc] = await documentos(uid, r.itens);
  await ref.update({ ...doc, estresseManual: null, geradoPorIa: true });
  return { gravado: true, treinoId, alertas: r.alertas };
}

export async function cancelarTreino(uid: string, treinoId: string) {
  const { ref, treino } = await treinoAlteravel(uid, treinoId);
  await ref.delete();
  return { cancelado: { data: treino.data, nome: treino.nomeTreino ?? null }, aviso: AVISO_INTERVALS };
}
