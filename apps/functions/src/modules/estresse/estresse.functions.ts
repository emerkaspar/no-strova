import { diaNoFuso, diasEntre } from "@no-strova/domain";
import { logger } from "firebase-functions";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onCall } from "firebase-functions/v2/https";
import { REGIAO } from "../../shared/config";
import { exigirAcesso } from "../../shared/guards";
import { aplicarMudancaDeAtividade } from "../calibracao/calibracao.service";
import { conferirRevisoes } from "../equipamentos/equipamentos.service";
import { reagirAAtividade } from "../notificacoes/notificacoes.service";
import { concederConquistasDoUsuario } from "../objetivos/objetivos.service";
import { recalcularDia, reconstruirTudo } from "./estresse.service";

const CAMPOS_SEM_EFEITO = new Set(["trajetoId", "trajetoTrecho", "trajetoVoltas", "equipamentoId", "modalidade", "modalidadeOrigem"]);

/** A gravação mexeu só no trajeto ou no equipamento da atividade? Criar e excluir nunca entram aqui. */
function soMudouMarcacao(antes: FirebaseFirestore.DocumentData | undefined, depois: FirebaseFirestore.DocumentData | undefined): boolean {
  if (!antes || !depois) return false;
  let mudouTrajeto = false;
  for (const campo of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
    if (JSON.stringify(antes[campo]) === JSON.stringify(depois[campo])) continue;
    if (!CAMPOS_SEM_EFEITO.has(campo)) return false;
    mudouTrajeto = true;
  }
  return mudouTrajeto;
}

/**
 * Mantém estresseDiario em dia a cada mudança em atividades (criar, recalcular HRSS, excluir).
 * Recalcula o dia inteiro a partir das atividades, então retentativas são inofensivas. Aproveita a mesma execução
 * para manter o resumo de calibração da estimativa de HRSS (1 leitura e 1 gravação, só quando a atividade conta).
 */
export const onAtividadeWrite = onDocumentWritten({ document: "atividades/{id}", region: REGIAO }, async (event) => {
  // trajeto e equipamento não entram no estresse, na calibração nem nos objetivos: refazer o trecho de um trajeto ou
  // vincular atividades a um equipamento não deve acordar tudo isso para cada atividade
  if (soMudouMarcacao(event.data?.before.data(), event.data?.after.data())) return;
  const dias = new Set<string>();
  for (const dados of [event.data?.before.data(), event.data?.after.data()]) {
    if (typeof dados?.userId === "string" && typeof dados?.data === "string") dias.add(`${dados.userId}|${dados.data}`);
  }
  for (const chave of dias) {
    const [uid, data] = chave.split("|");
    await recalcularDia(uid, data);
  }

  const antes = event.data?.before.data();
  const depois = event.data?.after.data();
  const uid = [depois?.userId, antes?.userId].find((v): v is string => typeof v === "string");
  if (uid) {
    try {
      await aplicarMudancaDeAtividade(uid, event.params.id, antes, depois);
    } catch (err) {
      // A calibração é um refinamento: uma falha aqui não pode afetar o estresse diário. "Recalcular histórico" refaz.
      logger.error("Falha ao atualizar a calibração da estimativa", err);
    }
    try {
      // objetivos atingidos com esta atividade ganham a badge (depois do estresse diário, de que o Condicionamento depende)
      await concederConquistasDoUsuario(uid);
    } catch (err) {
      logger.error("Falha ao conferir os objetivos do usuário", err);
    }
    try {
      await reagirAAtividade(uid, event.params.id, antes, depois);
    } catch (err) {
      logger.error("Falha ao atualizar as notificações da atividade", err);
    }
    // só para treinos recentes: numa importação do histórico, a rotina diária faz a conferência uma vez
    if (depois?.equipamentoId && typeof depois.data === "string" && diasEntre(depois.data, diaNoFuso(Date.now())) <= 3) {
      try {
        await conferirRevisoes(uid);
      } catch (err) {
        logger.error("Falha ao conferir as revisões de equipamento", err);
      }
    }
  }
});

/** Reconstrói a agregação diária do usuário (atividades anteriores ao trigger). */
export const reconstruirEstresseDiario = onCall({ region: REGIAO, timeoutSeconds: 120 }, async (request) => {
  const { uid } = await exigirAcesso(request);
  return reconstruirTudo(uid);
});
