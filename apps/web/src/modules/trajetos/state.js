/** Estado da página Trajetos de Treino, que sobrevive aos redesenhos e à troca de página (só da sessão). */

const novoEstadoDosTrajetos = () => ({ aberto: null, metrica: 'desempenho', comparadas: [], ocultarClima: false, ordem: { campo: 'data', direcao: 'desc' } });

export const estadoTrajetos = {
  esporte: 'ciclismo',
  /** o trajeto aberto, a métrica do gráfico, as passagens marcadas para comparar (até 2), o filtro de clima e a ordem da tabela */
  trajetos: novoEstadoDosTrajetos(),
  /** rolar até o painel do trajeto ao abrir (uma vez) */
  rolar: false,
};

/** Prepara a página para abrir com o trajeto aberto (usado pelo detalhe da atividade). */
export function prepararEvolucaoDoTrajeto({ esporte, trajetoId }) {
  estadoTrajetos.esporte = esporte;
  estadoTrajetos.trajetos = { ...novoEstadoDosTrajetos(), aberto: trajetoId };
  estadoTrajetos.rolar = true;
}
