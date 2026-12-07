import { mcpAutorizar, mcpDesconectar, mcpSituacao } from '../core/functions.js';

export const CAMINHO_DE_CONEXAO = '/conectar-claude';

/** Endereço que o atleta cola em Conectores no Claude. */
export const enderecoDoConector = () => `${window.location.origin}/mcp`;

export const situacaoDoConector = () => mcpSituacao();
export const desconectarClaude = () => mcpDesconectar();

/** Autoriza o pedido de conexão; devolve o endereço do Claude para onde voltar. */
export async function autorizarClaude(pedido) {
  const { destino } = await mcpAutorizar({ pedido });
  return destino;
}
