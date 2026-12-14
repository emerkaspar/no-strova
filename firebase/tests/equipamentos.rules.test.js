// Regras da coleção `equipamentos` (só leitura do dono; gravação apenas pelas callables). Ver provas.rules.test.js.
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env;
const como = (uid) => env.authenticatedContext(uid).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nostrova',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/ana').set({ aprovado: true, ativo: true, role: 'atleta' });
    await db.doc('users/beto').set({ aprovado: true, ativo: true, role: 'atleta' });
    await db.doc('equipamentos/e1').set({ userId: 'ana', categoria: 'bike', nome: 'Speed' });
  });
});

describe('equipamentos', () => {
  it('só o dono lê', async () => {
    await assertSucceeds(como('ana').doc('equipamentos/e1').get());
    await assertFails(como('beto').doc('equipamentos/e1').get());
    await assertFails(env.unauthenticatedContext().firestore().doc('equipamentos/e1').get());
  });

  it('o cliente não grava nem apaga', async () => {
    await assertFails(como('ana').doc('equipamentos/e2').set({ userId: 'ana', categoria: 'bike', nome: 'Outra' }));
    await assertFails(como('ana').doc('equipamentos/e1').update({ nome: 'Novo' }));
    await assertFails(como('ana').doc('equipamentos/e1').delete());
  });
});

describe('modalidade principal nas preferências', () => {
  const gravar = (modalidadesPrincipais) => como('ana').doc('preferencias/ana').set({ userId: 'ana', modalidadesPrincipais });

  it('aceita modalidades do esporte e recusa o resto', async () => {
    await assertSucceeds(gravar({ ciclismo: 'mtb', corrida: 'trilha' }));
    await assertSucceeds(gravar({ ciclismo: 'gravel' }));
    await assertFails(gravar({ ciclismo: 'rua' }));
    await assertFails(gravar({ natacao: 'mar' }));
  });
});
