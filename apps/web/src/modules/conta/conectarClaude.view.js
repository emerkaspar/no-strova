import { autorizarClaude } from '../../application/conectorClaude.js';
import { areaMensagem, executarComBotao } from '../../utils/componentes.js';
import { h } from '../../utils/dom.js';
import { logo } from '../../utils/marca.js';

/** Tela de autorização que o Claude abre ao adicionar o conector (`/conectar-claude?pedido=...`). */
export function render(raiz, sessao) {
  const pedido = new URLSearchParams(window.location.search).get('pedido') ?? '';
  const mensagem = areaMensagem();
  const autorizar = h('button', { class: 'btn btn-bloco', type: 'button', disabled: !pedido }, 'Autorizar o Claude');
  autorizar.addEventListener('click', () =>
    executarComBotao(autorizar, mensagem, async () => window.location.assign(await autorizarClaude(pedido)), 'Conectando…'),
  );
  raiz.replaceChildren(
    h(
      'main',
      { class: 'centralizado' },
      h(
        'div',
        { class: 'card' },
        logo({ grande: true }),
        h('h1', null, 'Conectar o Claude'),
        h('p', { class: 'texto-secundario' }, 'Autorizando, o Claude (da Anthropic) poderá ler os seus treinos, zonas e frequência cardíaca, peso, sono, passos, provas e metas, e criar, alterar ou apagar treinos futuros do seu plano.'),
        h('p', { class: 'texto-secundario' }, 'Nome, e-mail, anotações livres e o mapa dos percursos não são enviados. Você pode desconectar quando quiser em Minha conta.'),
        h('p', { class: 'texto-secundario' }, `Conta: ${sessao.email}`),
        pedido ? null : h('p', { class: 'texto-secundario' }, 'Este endereço só funciona quando aberto pelo Claude, ao adicionar o conector.'),
        mensagem.el,
        autorizar,
        h('button', { class: 'btn btn-secundario btn-bloco', type: 'button', onClick: () => window.location.assign('/') }, 'Cancelar'),
      ),
    ),
  );
  return () => {};
}
