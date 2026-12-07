// Aplicação HTTP do conector: metadados e rotas OAuth na raiz e o MCP (Streamable HTTP sem sessão) em /mcp.
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Express } from "express";

export function criarApp(opcoes: { urlBase: string; provedor: OAuthServerProvider; criarServidor: (uid: string) => McpServer }): Express {
  const emissor = new URL(opcoes.urlBase);
  const recurso = new URL("/mcp", emissor);
  const app = express();
  app.disable("x-powered-by");
  // sem limite por IP na própria função: atrás do Hosting os pedidos chegam por proxy
  const semLimite = { rateLimit: false as const };
  app.use(
    mcpAuthRouter({
      provider: opcoes.provedor,
      issuerUrl: emissor,
      resourceServerUrl: recurso,
      resourceName: "No Strova",
      authorizationOptions: semLimite,
      tokenOptions: semLimite,
      clientRegistrationOptions: semLimite,
      revocationOptions: semLimite,
    }),
  );

  const exigirToken = requireBearerAuth({ verifier: opcoes.provedor, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(recurso) });
  app.post("/mcp", exigirToken, express.json({ limit: "512kb" }), async (req, res) => {
    const uid = req.auth?.extra?.uid as string;
    const servidor = opcoes.criarServidor(uid);
    const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transporte.close();
      void servidor.close();
    });
    await servidor.connect(transporte);
    await transporte.handleRequest(req, res, req.body);
  });
  // sem sessão, não há o que abrir em fluxo (GET) nem encerrar (DELETE)
  app.all("/mcp", exigirToken, (_req, res) => {
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Método não permitido." }, id: null });
  });
  return app;
}
