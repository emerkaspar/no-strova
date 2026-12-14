import { h } from './dom.js';
import { icone } from './icones.js';

const ICONE_DO_RESULTADO = { ok: 'ok', info: 'info', erro: 'alerta' };
const MAXIMO_DE_PROBLEMAS = 8;

/**
 * Modal de progresso no meio da tela, para ações demoradas (sincronizar, enviar treinos). Começa rodando e termina em
 * sucesso, informação ou erro. Enquanto roda, pode ir para segundo plano; ao terminar, volta sozinho.
 *
 *   const p = abrirProgresso({ titulo: 'Sincronizando com o Garmin', texto: 'Buscando…', icone: 'garmin' });
 *   p.andamento({ contadores: [{ rotulo: 'Importadas', valor: 3 }] });
 *   p.concluir({ tipo: 'ok', titulo: 'Pronto!', texto: '3 atividades importadas.', problemas: [] });
 *
 * @param {{ titulo: string, texto?: string, icone: string }} opcoes
 */
export function abrirProgresso({ titulo, texto = '', icone: nomeIcone }) {
  const anterior = document.activeElement;
  let terminado = false;

  const selo = h('span', { class: 'prg-selo', 'aria-hidden': 'true' }, icone(nomeIcone, 34));
  const anel = h('span', { class: 'prg-anel', 'aria-hidden': 'true' });
  const tituloEl = h('h2', { class: 'prg-titulo', id: 'prg-titulo' }, titulo);
  const textoEl = h('p', { class: 'prg-texto' }, texto);
  const trilho = h('div', { class: 'prg-trilho', 'aria-hidden': 'true' }, h('span'));
  const contadoresEl = h('dl', { class: 'prg-contadores', hidden: true });
  const problemasEl = h('ul', { class: 'prg-problemas', hidden: true });
  const botao = h('button', { class: 'btn btn-secundario', type: 'button' }, 'Continuar em segundo plano');

  const dialogo = h(
    'dialog',
    { class: 'modal modal-progresso', 'aria-labelledby': 'prg-titulo' },
    h('div', { class: 'prg-figura' }, anel, selo),
    h('div', { role: 'status', 'aria-live': 'polite' }, tituloEl, textoEl),
    trilho,
    contadoresEl,
    problemasEl,
    h('div', { class: 'modal-acoes' }, botao),
  );

  function esconder() {
    if (dialogo.open) dialogo.close();
    if (terminado) {
      dialogo.remove();
      anterior?.focus?.();
    }
  }
  botao.addEventListener('click', esconder);
  dialogo.addEventListener('cancel', (e) => {
    e.preventDefault();
    esconder();
  });

  function mostrarContadores(contadores) {
    if (!contadores) return;
    contadoresEl.hidden = contadores.length === 0;
    contadoresEl.replaceChildren(...contadores.map((c) => h('div', null, h('dd', null, String(c.valor)), h('dt', null, c.rotulo))));
  }

  function mostrar() {
    if (!dialogo.isConnected) document.body.append(dialogo);
    if (!dialogo.open) dialogo.showModal();
    botao.focus();
  }
  mostrar();

  return {
    /** Traz de volta o modal que foi para segundo plano. */
    mostrar,
    andamento({ texto: novo, contadores } = {}) {
      if (novo) textoEl.textContent = novo;
      mostrarContadores(contadores);
    },
    concluir({ tipo, titulo: novoTitulo, texto: novoTexto, contadores, problemas = [] }) {
      terminado = true;
      dialogo.classList.add('prg-fim', `prg-${tipo}`);
      selo.replaceChildren(icone(ICONE_DO_RESULTADO[tipo] ?? 'info', 40));
      tituloEl.textContent = novoTitulo;
      textoEl.textContent = novoTexto;
      trilho.hidden = true;
      mostrarContadores(contadores);
      problemasEl.hidden = problemas.length === 0;
      const resto = problemas.length - MAXIMO_DE_PROBLEMAS;
      problemasEl.replaceChildren(...problemas.slice(0, MAXIMO_DE_PROBLEMAS).map((p) => h('li', null, p)), ...(resto > 0 ? [h('li', null, `e mais ${resto}`)] : []));
      botao.textContent = 'Fechar';
      botao.className = 'btn';
      mostrar();
    },
    /** Fecha e descarta, mesmo com a ação em andamento. */
    fechar() {
      terminado = true;
      esconder();
    },
  };
}
