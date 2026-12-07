// Servidor de autorização OAuth do conector do Claude (PKCE, cliente público único). Os códigos e os tokens são guardados
// só como hash; o armazenamento é injetado, então o fluxo é testável sem Firebase.
import { createHash, randomBytes } from "node:crypto";
import { InvalidClientMetadataError, InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthClientInformationFull, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

export const ID_DO_CLIENTE = "claude";
export const REDIRECIONAMENTOS_DO_CLAUDE = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

export const VALIDADE = { pedidoMs: 10 * 60_000, codigoMs: 5 * 60_000, acessoMs: 60 * 60_000, renovacaoMs: 60 * 24 * 60 * 60_000 };

export type Colecao = "mcpPedidos" | "mcpTokens";

export interface Registro {
  tipo?: "codigo" | "acesso" | "renovacao";
  userId?: string;
  codigoDesafio?: string;
  redirectUri?: string;
  state?: string | null;
  expiraEm: number;
}

export interface Repositorio {
  salvar(colecao: Colecao, id: string, dados: Registro): Promise<void>;
  ler(colecao: Colecao, id: string): Promise<Registro | null>;
  /** Lê e apaga de uma vez (uso único). */
  consumir(colecao: Colecao, id: string): Promise<Registro | null>;
  apagarDoUsuario(uid: string): Promise<void>;
}

export const hash = (valor: string) => createHash("sha256").update(valor).digest("hex");
const segredoNovo = () => randomBytes(32).toString("base64url");

export interface OpcoesOAuth {
  repo: Repositorio;
  urlBase: string;
  /** O usuário ainda pode usar o conector? (conferido a cada chamada). */
  podeUsar: (uid: string) => Promise<boolean>;
  redirecionamentos?: string[];
  agora?: () => number;
}

export function criarProvedorOAuth({ repo, urlBase, podeUsar, redirecionamentos = REDIRECIONAMENTOS_DO_CLAUDE, agora = Date.now }: OpcoesOAuth): OAuthServerProvider {
  const cliente = (uris: string[]): OAuthClientInformationFull => ({
    client_id: ID_DO_CLIENTE,
    client_name: "Claude",
    redirect_uris: uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  });

  const valido = (r: Registro | null, tipo: Registro["tipo"]): r is Registro => r !== null && r.tipo === tipo && r.expiraEm > agora();

  async function emitir(uid: string): Promise<OAuthTokens> {
    const acesso = segredoNovo();
    const renovacao = segredoNovo();
    await repo.salvar("mcpTokens", hash(acesso), { tipo: "acesso", userId: uid, expiraEm: agora() + VALIDADE.acessoMs });
    await repo.salvar("mcpTokens", hash(renovacao), { tipo: "renovacao", userId: uid, expiraEm: agora() + VALIDADE.renovacaoMs });
    return { access_token: acesso, refresh_token: renovacao, token_type: "bearer", expires_in: VALIDADE.acessoMs / 1000 };
  }

  return {
    clientsStore: {
      getClient: (id) => (id === ID_DO_CLIENTE ? cliente(redirecionamentos) : undefined),
      // não há cadastro de verdade: só os endereços de retorno do Claude são aceitos, sempre como o mesmo cliente público
      registerClient: (dados) => {
        const uris = (dados.redirect_uris ?? []).map(String);
        if (uris.length === 0 || !uris.every((u) => redirecionamentos.includes(u))) {
          throw new InvalidClientMetadataError("Este servidor só aceita o conector do Claude.");
        }
        return cliente(uris);
      },
    },

    async authorize(_cliente, params: AuthorizationParams, res) {
      const pedido = segredoNovo();
      await repo.salvar("mcpPedidos", hash(pedido), {
        codigoDesafio: params.codeChallenge,
        redirectUri: params.redirectUri,
        state: params.state ?? null,
        expiraEm: agora() + VALIDADE.pedidoMs,
      });
      res.redirect(new URL(`/conectar-claude?pedido=${pedido}`, urlBase).href);
    },

    async challengeForAuthorizationCode(_cliente, codigo) {
      const r = await repo.ler("mcpTokens", hash(codigo));
      if (!valido(r, "codigo") || !r.codigoDesafio) throw new InvalidGrantError("Código inválido ou vencido.");
      return r.codigoDesafio;
    },

    async exchangeAuthorizationCode(_cliente, codigo, _verificador, redirectUri) {
      const r = await repo.consumir("mcpTokens", hash(codigo));
      if (!valido(r, "codigo") || !r.userId) throw new InvalidGrantError("Código inválido ou vencido.");
      if (redirectUri !== undefined && redirectUri !== r.redirectUri) throw new InvalidGrantError("Endereço de retorno diferente.");
      if (!(await podeUsar(r.userId))) throw new InvalidGrantError("Usuário sem permissão.");
      return emitir(r.userId);
    },

    async exchangeRefreshToken(_cliente, token) {
      const r = await repo.consumir("mcpTokens", hash(token));
      if (!valido(r, "renovacao") || !r.userId || !(await podeUsar(r.userId))) throw new InvalidGrantError("Conexão vencida. Conecte de novo.");
      return emitir(r.userId);
    },

    async verifyAccessToken(token): Promise<AuthInfo> {
      const r = await repo.ler("mcpTokens", hash(token));
      if (!valido(r, "acesso") || !r.userId || !(await podeUsar(r.userId))) throw new InvalidTokenError("Token inválido ou vencido.");
      return { token, clientId: ID_DO_CLIENTE, scopes: [], expiresAt: Math.floor(r.expiraEm / 1000), extra: { uid: r.userId } };
    },

    async revokeToken(_cliente, pedido) {
      await repo.consumir("mcpTokens", hash(pedido.token));
    },
  };
}

/** O atleta autorizou na tela do app: troca o pedido por um código e devolve o endereço de retorno do Claude. */
export async function aprovarPedido(repo: Repositorio, pedido: string, uid: string, agora = Date.now()): Promise<string | null> {
  const r = await repo.consumir("mcpPedidos", hash(pedido));
  if (!r || r.expiraEm <= agora || !r.redirectUri) return null;
  const codigo = segredoNovo();
  await repo.salvar("mcpTokens", hash(codigo), {
    tipo: "codigo",
    userId: uid,
    codigoDesafio: r.codigoDesafio,
    redirectUri: r.redirectUri,
    expiraEm: agora + VALIDADE.codigoMs,
  });
  const destino = new URL(r.redirectUri);
  destino.searchParams.set("code", codigo);
  if (r.state) destino.searchParams.set("state", r.state);
  return destino.href;
}
