import { observarPreferencias } from '../../infrastructure/calibracaoRepo.js';
import { h } from '../../utils/dom.js';
import { paginaTopo } from '../../utils/paginaTopo.js';
import { estadoTreinos, salvarRecolhidas } from '../treinos/state.js';
import { criarSecaoTrajetos } from './aba.js';
import { estadoTrajetos } from './state.js';

const ESPORTES = [
  ['ciclismo', 'Ciclismo'],
  ['corrida', 'Corrida'],
];

/** Trajetos de Treino: a evolução do usuário em cada percurso que ele marcou no "Como foi?". */
export function render(raiz, sessao) {
  let nivel = 'intermediario';
  const trajetos = criarSecaoTrajetos({
    uid: sessao.uid,
    esporte: estadoTrajetos.esporte,
    nivel: () => nivel,
    // o treino adaptado é salvo em "Meus treinos": leva o usuário até lá
    aoCriarTreino: (r) => {
      estadoTreinos.esporte = estadoTrajetos.esporte;
      estadoTreinos.recolhidas = estadoTreinos.recolhidas.filter((id) => id !== 'meus');
      salvarRecolhidas(estadoTreinos.recolhidas);
      estadoTreinos.rolarPara = 'meus';
      estadoTreinos.aviso = r?.salvos > 1 ? `${r.salvos} treinos salvos em Meus treinos, com o nome do trajeto.` : 'Treino salvo em Meus treinos, com o nome do trajeto.';
      window.location.hash = '#/treinos';
    },
  });
  const pararPreferencias = observarPreferencias(
    sessao.uid,
    (p) => {
      nivel = p?.nivelTreinos ?? 'intermediario';
    },
    () => {},
  );

  const botoes = ESPORTES.map(([id, texto]) =>
    h('button', { class: 'cg-periodo', type: 'button', 'data-esporte': id, onClick: () => escolher(id) }, texto),
  );
  function marcar() {
    botoes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.esporte === estadoTrajetos.esporte)));
  }
  function escolher(id) {
    estadoTrajetos.esporte = id;
    marcar();
    trajetos.definirEsporte(id);
  }
  marcar();

  raiz.replaceChildren(
    h(
      'div',
      { class: 'pilha' },
      paginaTopo({ icone: 'rota', titulo: 'Trajetos de Treino', subtitulo: 'A sua evolução em cada percurso: ritmo, eficiência, comparação entre passagens e treino adaptado ao terreno.' }),
      h('div', { class: 'treinos-controle' }, h('span', { class: 'treinos-controle-rotulo' }, 'Esporte'), h('div', { class: 'segmentado', role: 'group', 'aria-label': 'Esporte' }, ...botoes)),
      h('section', { class: 'card' }, trajetos.el),
      trajetos.painelEl,
    ),
  );

  return () => {
    pararPreferencias();
    trajetos.destruir();
  };
}
