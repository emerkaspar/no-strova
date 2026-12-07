import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./mcp.leitura.service", () => ({ perfilDoAtleta: async (uid: string) => ({ uid }) }));
vi.mock("./mcp.escrita.service", () => ({}));

import { criarApp } from "./mcp.app";
import { criarServidorMcp } from "./mcp.ferramentas";
import { aprovarPedido, type Colecao, criarProvedorOAuth, type Registro, type Repositorio, VALIDADE } from "./mcp.oauth";

const RETORNO = "https://claude.ai/api/mcp/auth_callback";
const verificador = "v".repeat(64);
const desafio = createHash("sha256").update(verificador).digest("base64url");

const dados = new Map<string, Registro>();
const repo: Repositorio = {
  async salvar(c: Colecao, id, r) {
    dados.set(`${c}/${id}`, r);
  },
  async ler(c, id) {
    return dados.get(`${c}/${id}`) ?? null;
  },
  async consumir(c, id) {
    const r = dados.get(`${c}/${id}`) ?? null;
    dados.delete(`${c}/${id}`);
    return r;
  },
  async apagarDoUsuario(uid) {
    for (const [k, r] of dados) if (r.userId === uid) dados.delete(k);
  },
};

let relogio = Date.now();
let liberado = true;
let servidor: Server;
let base: string;

beforeAll(async () => {
  let app: ReturnType<typeof criarApp>;
  // como no Firebase Functions: o corpo chega já lido e interpretado em req.body
  servidor = createServer((req, res) => {
    const partes: Buffer[] = [];
    req.on("data", (p) => partes.push(p));
    req.on("end", () => {
      const texto = Buffer.concat(partes).toString();
      const tipo = String(req.headers["content-type"] ?? "");
      const corpo = tipo.includes("json") ? JSON.parse(texto || "{}") : tipo.includes("urlencoded") ? Object.fromEntries(new URLSearchParams(texto)) : undefined;
      Object.assign(req, { body: corpo, rawBody: Buffer.concat(partes) });
      setImmediate(() => app(req as never, res as never));
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://localhost:${(servidor.address() as AddressInfo).port}`;
  const provedor = criarProvedorOAuth({ repo, urlBase: base, podeUsar: async (uid) => liberado && uid === "dono", agora: () => relogio });
  app = criarApp({ urlBase: base, provedor, criarServidor: criarServidorMcp });
});
afterAll(() => new Promise<void>((ok) => void servidor.close(() => ok())));

async function pedirCodigo(uid = "dono") {
  const q = new URLSearchParams({ response_type: "code", client_id: "claude", redirect_uri: RETORNO, code_challenge: desafio, code_challenge_method: "S256", state: "abc" });
  const r = await fetch(`${base}/authorize?${q}`, { redirect: "manual" });
  const tela = new URL(r.headers.get("location")!);
  expect(tela.pathname).toBe("/conectar-claude");
  const destino = new URL((await aprovarPedido(repo, tela.searchParams.get("pedido")!, uid, relogio))!);
  expect(destino.searchParams.get("state")).toBe("abc");
  return destino.searchParams.get("code")!;
}

const trocar = (campos: Record<string, string>) =>
  fetch(`${base}/token`, { method: "POST", body: new URLSearchParams({ client_id: "claude", ...campos }) });

const porCodigo = (code: string, code_verifier = verificador) => trocar({ grant_type: "authorization_code", code, code_verifier, redirect_uri: RETORNO });

const chamar = (token: string | null, method: string, params: unknown = {}) =>
  fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

describe("conector do Claude", () => {
  it("publica os metadados e aponta para eles quando falta o token", async () => {
    const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
    expect(meta.resource).toBe(`${base}/mcp`);
    const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    const r = await chamar(null, "tools/list");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain("oauth-protected-resource/mcp");
  });

  it("só registra o retorno do Claude", async () => {
    const registrar = (uri: string) => fetch(`${base}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [uri] }) });
    const ok = await registrar(RETORNO);
    expect(ok.status).toBe(201);
    expect((await ok.json()).client_id).toBe("claude");
    expect((await registrar("https://exemplo.com/volta")).status).toBe(400);
  });

  it("conecta, lista as ferramentas e chama uma com o uid do token", async () => {
    const tokens = await (await porCodigo(await pedirCodigo())).json();
    const lista = await (await chamar(tokens.access_token, "tools/list")).json();
    expect(lista.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "perfil_do_atleta", "estado_atual", "historico", "detalhar_atividade", "recordes_e_evolucao", "plano",
      "meus_treinos_e_catalogo", "simular_plano", "gravar_plano", "ajustar_treino", "cancelar_treino",
    ]);
    const r = await (await chamar(tokens.access_token, "tools/call", { name: "perfil_do_atleta", arguments: {} })).json();
    expect(JSON.parse(r.result.content[0].text)).toEqual({ uid: "dono" });
    expect([...dados.keys()].join()).not.toContain(tokens.access_token);
  });

  it("recusa PKCE errado, código repetido e usuário não permitido", async () => {
    expect((await porCodigo(await pedirCodigo(), "x".repeat(64))).status).toBe(400);
    const code = await pedirCodigo();
    expect((await porCodigo(code)).status).toBe(200);
    expect((await porCodigo(code)).status).toBe(400);
    expect((await porCodigo(await pedirCodigo("outro"))).status).toBe(400);
  });

  it("vence o token, renova uma vez só e corta o acesso de quem perdeu a permissão", async () => {
    const tokens = await (await porCodigo(await pedirCodigo())).json();
    relogio += VALIDADE.acessoMs + 1000;
    expect((await chamar(tokens.access_token, "tools/list")).status).toBe(401);
    const novos = await (await trocar({ grant_type: "refresh_token", refresh_token: tokens.refresh_token })).json();
    expect((await trocar({ grant_type: "refresh_token", refresh_token: tokens.refresh_token })).status).toBe(400);
    relogio = Date.now();
    expect((await chamar(novos.access_token, "tools/list")).status).toBe(200);
    liberado = false;
    expect((await chamar(novos.access_token, "tools/list")).status).toBe(401);
    liberado = true;
  });
});
