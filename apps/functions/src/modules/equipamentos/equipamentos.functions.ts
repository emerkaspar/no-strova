import { onCall } from "firebase-functions/v2/https";
import { REGIAO } from "../../shared/config";
import { exigirAcesso, lerObjeto } from "../../shared/guards";
import * as servico from "./equipamentos.service";

export const salvarEquipamento = onCall({ region: REGIAO, timeoutSeconds: 120 }, async (request) => {
  const { uid } = await exigirAcesso(request);
  return servico.salvarEquipamento(uid, lerObjeto(request.data));
});

export const acaoNoEquipamento = onCall({ region: REGIAO, timeoutSeconds: 120 }, async (request) => {
  const { uid } = await exigirAcesso(request);
  return servico.acaoNoEquipamento(uid, lerObjeto(request.data));
});

export const excluirEquipamento = onCall({ region: REGIAO, timeoutSeconds: 120 }, async (request) => {
  const { uid } = await exigirAcesso(request);
  return servico.excluirEquipamento(uid, lerObjeto(request.data).id);
});
