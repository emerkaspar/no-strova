import { db } from "../../shared/firebase";
import type { Registro, Repositorio } from "./mcp.oauth";

export const repositorio: Repositorio = {
  async salvar(colecao, id, dados) {
    await db.doc(`${colecao}/${id}`).set(dados);
  },
  async ler(colecao, id) {
    return ((await db.doc(`${colecao}/${id}`).get()).data() as Registro | undefined) ?? null;
  },
  async consumir(colecao, id) {
    const ref = db.doc(`${colecao}/${id}`);
    return db.runTransaction(async (tx) => {
      const dados = (await tx.get(ref)).data() as Registro | undefined;
      if (!dados) return null;
      tx.delete(ref);
      return dados;
    });
  },
  async apagarDoUsuario(uid) {
    for (const colecao of ["mcpTokens", "mcpPropostas"]) {
      for (;;) {
        const lote = await db.collection(colecao).where("userId", "==", uid).limit(300).get();
        if (lote.empty) break;
        const escrita = db.batch();
        lote.docs.forEach((d) => escrita.delete(d.ref));
        await escrita.commit();
      }
    }
  },
};
