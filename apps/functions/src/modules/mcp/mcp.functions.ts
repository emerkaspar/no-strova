// Conector do Claude (servidor MCP remoto). Só o uid de MCP_UID_PERMITIDO pode usar; sem ele, ninguém.
import { type Perfil, usuarioPodeAcessar } from "@no-strova/domain";
import type { Express } from "express";
import { defineString } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { REGIAO } from "../../shared/config";
import { db } from "../../shared/firebase";
import { exigirAcesso, lerObjeto } from "../../shared/guards";
import { criarApp } from "./mcp.app";
import { criarServidorMcp } from "./mcp.ferramentas";
import { aprovarPedido, criarProvedorOAuth, REDIRECIONAMENTOS_DO_CLAUDE } from "./mcp.oauth";
import { repositorio } from "./mcp.repo";

const uidPermitido = defineString("MCP_UID_PERMITIDO", { default: "" });
/** Endereço público do app; vazio = https://<projeto>.web.app. */
const urlConfigurada = defineString("MCP_URL_BASE", { default: "" });

const ehPermitido = (uid: string) => uidPermitido.value() !== "" && uid === uidPermitido.value();

async function podeUsar(uid: string): Promise<boolean> {
  if (!ehPermitido(uid)) return false;
  return usuarioPodeAcessar((await db.doc(`users/${uid}`).get()).data() as Perfil | undefined);
}

let app: Express | null = null;

export const mcp = onRequest({ region: REGIAO, invoker: "public", maxInstances: 3, timeoutSeconds: 60, memory: "512MiB" }, (req, res) => {
  if (!app) {
    const urlBase = urlConfigurada.value() || `https://${process.env.GCLOUD_PROJECT}.web.app`;
    // no emulador, o MCP Inspector (localhost) também pode se conectar
    const redirecionamentos = process.env.FUNCTIONS_EMULATOR === "true"
      ? [...REDIRECIONAMENTOS_DO_CLAUDE, "http://localhost:6274/oauth/callback", "http://localhost:6274/oauth/callback/debug"]
      : REDIRECIONAMENTOS_DO_CLAUDE;
    app = criarApp({ urlBase, provedor: criarProvedorOAuth({ repo: repositorio, urlBase, podeUsar, redirecionamentos }), criarServidor: criarServidorMcp });
  }
  app(req as never, res as never);
});

export const mcpSituacao = onCall({ region: REGIAO }, async (request) => {
  const { uid } = await exigirAcesso(request);
  if (!ehPermitido(uid)) return { permitido: false, conectado: false };
  const tokens = await db.collection("mcpTokens").where("userId", "==", uid).get();
  return { permitido: true, conectado: tokens.docs.some((d) => d.get("tipo") === "renovacao" && d.get("expiraEm") > Date.now()) };
});

export const mcpAutorizar = onCall({ region: REGIAO }, async (request) => {
  const { uid } = await exigirAcesso(request);
  if (!ehPermitido(uid)) throw new HttpsError("permission-denied", "O conector do Claude não está liberado para a sua conta.");
  const { pedido } = lerObjeto(request.data);
  if (typeof pedido !== "string" || pedido.length < 20 || pedido.length > 100) throw new HttpsError("invalid-argument", "Pedido de conexão inválido.");
  const destino = await aprovarPedido(repositorio, pedido, uid);
  if (!destino) throw new HttpsError("failed-precondition", "O pedido de conexão venceu. Volte ao Claude e conecte de novo.");
  return { destino };
});

export const mcpDesconectar = onCall({ region: REGIAO }, async (request) => {
  const { uid } = await exigirAcesso(request);
  await repositorio.apagarDoUsuario(uid);
  return { ok: true };
});
