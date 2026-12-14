export {
  calcularMelhoresEsforcos,
  classificarModalidades,
  criarAtividadeManual,
  excluirAtividade,
  excluirTrajeto,
  obterUrlArquivo,
  processarArquivoAtividade,
  recalcularHistorico,
  renomearAtividade,
  salvarAtividade,
} from "./modules/atividades/atividades.functions";
export { acaoNoEquipamento, aplicarPadroesDeModalidade, excluirEquipamento, salvarEquipamento } from "./modules/equipamentos/equipamentos.functions";
export { painelAdesao } from "./modules/adesao/adesao.functions";
export { ajustarTrechoDaAtividade, definirRotaDoTrajeto } from "./modules/atividades/trajetos.functions";
export { garminConectar, garminDesconectar, garminSincronizar, garminSituacao } from "./modules/garmin/garmin.functions";
export { avisarTreinosAEnviar, intervalsAtualizarLthr, intervalsConectar, intervalsDesconectar, enviarTreinosIntervalsDiario, intervalsEnviarTreinos, intervalsLthr, intervalsPendentes, intervalsSincronizarAtividades, intervalsSincronizarBemEstar, intervalsSituacao, sincronizarIntervalsDiario } from "./modules/intervals/intervals.functions";
export { obterUrlAvatar } from "./modules/perfil/perfil.functions";
export { reconstruirCalibracao } from "./modules/calibracao/calibracao.functions";
export { limparArquivosOrfaos } from "./modules/atividades/orfaos.functions";
export {
  aprovarUsuario,
  atualizarUsuarioAdmin,
  bloquearUsuario,
  bootstrapUserOnCreate,
  criarUsuarioAdmin,
  ensureUserProfile,
  excluirUsuarioAdmin,
  listarPendentes,
  listarUsuarios,
} from "./modules/auth/auth.functions";
export { onAtividadeWrite, reconstruirEstresseDiario } from "./modules/estresse/estresse.functions";
export { sugerirAlimentacao } from "./modules/alimentacao/alimentacao.functions";
export { decidirRascunho, gerarSemanaComIa, iaChamadasRestantes, sugerirPlanoAnual, sugerirTreinoDoTrajeto, sugerirTreinosDoTrajetoEmLote, sugerirTreinos, sugerirTreinoUnico } from "./modules/ia/ia.functions";
export { marcarConquistasComoVistas, onMetaProgressaoWrite } from "./modules/objetivos/objetivos.functions";
export {
  avisarNovoUsuarioPendente,
  avisarRotinaDiaria,
  avisarTreinosDaManha,
  avisarTreinosDaTarde,
  marcarNotificacoesComoLidas,
  marcarTodasNotificacoesComoLidas,
  registrarDispositivoPush,
  removerDispositivoPush,
  resolverAvisoDeLthr,
  resolverAvisoDeMedidas,
  resolverAvisoDePesagem,
} from "./modules/notificacoes/notificacoes.functions";
export { mcp, mcpAutorizar, mcpDesconectar, mcpSituacao } from "./modules/mcp/mcp.functions";
