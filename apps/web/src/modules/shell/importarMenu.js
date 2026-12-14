import { RECURSOS, temRecurso } from '@no-strova/domain';
import { obterSessao } from '../../application/sessao.js';
import { garminSituacao, intervalsSituacao } from '../../core/functions.js';
import { h } from '../../utils/dom.js';
import { icone } from '../../utils/icones.js';
import { abrirProgresso } from '../../utils/modalProgresso.js';
import { abrirFeedbackPorId } from '../atividades/feedbackModal.js';
import { pedirImportacao } from '../atividades/state.js';
import { resumoSincronizacao, semNovidades, sincronizarGarmin } from '../configuracao/garmin.js';
import { resumoDoIntervals, sincronizarIntervals } from '../configuracao/intervalsAtividades.js';

/**
 * Menu "Sincronizar atividades": enviar arquivo, sincronizar com o intervals.icu e sincronizar com o Garmin. Mesmo componente
 * no desktop (popover à direita do botão da barra lateral) e no celular (bottom sheet, aberto pelo botão do cabeçalho). O
 * andamento e o resultado das sincronizações aparecem num modal no meio da tela (utils/modalProgresso.js).
 */
export function criarMenuImportar() {
  /** Sincronização em andamento: um segundo pedido só traz o modal dela de volta. */
  let emAndamento = null;

  const fundo = h('div', { class: 'importar-fundo', hidden: true });
  const opcao = (nomeIcone, titulo, subtitulo, aoClicar) =>
    h(
      'button',
      { class: 'importar-opcao', type: 'button', role: 'menuitem', onClick: aoClicar },
      h('span', { class: 'importar-opcao-icone' }, icone(nomeIcone, 18)),
      h('span', { class: 'importar-opcao-texto' }, h('strong', null, titulo), h('small', null, subtitulo)),
    );

  const opcaoArquivo = opcao('arquivoEnviar', 'Enviar arquivo', 'Arquivos .fit, .gpx ou .tcx', () => {
    fechar(false);
    pedirImportacao();
  });
  const opcaoIntervals = opcao('graficoLinha', 'Sincronizar com Intervals.icu', 'Buscar atividades da sua conta', () => {
    fechar(false);
    sincronizar({
      nome: 'intervals.icu',
      icone: 'intervals',
      situacao: intervalsSituacao,
      executar: sincronizarIntervals,
      resumo: (total, limitado) => resumoDoIntervals(total, limitado),
      tipo: (total) => (semNovidades(total) && !total.semArquivo ? 'info' : 'ok'),
    });
  });
  // o Garmin só aparece para quem tem o recurso liberado pelo administrador (como no resto do app)
  const opcaoGarmin = opcao('relogio', 'Sincronizar com Garmin', 'Buscar do Garmin Connect', () => {
    fechar(false);
    sincronizar({
      nome: 'Garmin',
      icone: 'garmin',
      situacao: garminSituacao,
      executar: sincronizarGarmin,
      resumo: (total, limitado, primeira) => resumoSincronizacao(total, limitado, primeira ? 'Nos últimos 30 dias, nenhuma atividade foi encontrada.' : 'Desde a última sincronização, nenhuma atividade foi encontrada.'),
      tipo: (total) => (semNovidades(total) ? 'info' : 'ok'),
    });
  });

  const el = h(
    'div',
    { class: 'importar-menu', role: 'menu', 'aria-label': 'Sincronizar atividades', hidden: true },
    h('p', { class: 'importar-titulo' }, 'SINCRONIZAR ATIVIDADES'),
    opcaoArquivo,
    opcaoIntervals,
    opcaoGarmin,
  );

  const contadoresDe = (t) =>
    [
      ['Importadas', t.importadas],
      ['Já existiam', t.jaExistiam],
      ['Sem FC', t.semFc],
      ['Sem arquivo', t.semArquivo],
      ['Falhas', t.falhas],
    ]
      .filter(([rotulo, valor]) => valor !== undefined && (valor > 0 || rotulo === 'Importadas' || rotulo === 'Já existiam'))
      .map(([rotulo, valor]) => ({ rotulo, valor }));

  /** Sincroniza sem sair da tela; o modal mostra o andamento e o resultado. */
  async function sincronizar({ nome, icone: nomeIcone, situacao, executar, resumo, tipo }) {
    if (emAndamento) return emAndamento.mostrar();
    const modal = abrirProgresso({ titulo: `Sincronizando com o ${nome}`, texto: 'Conferindo a conexão…', icone: nomeIcone });
    emAndamento = modal;
    try {
      const estado = await situacao();
      if (!estado.conectado) {
        modal.concluir({ tipo: 'info', titulo: `${nome} não conectado`, texto: 'Conecte em Configuração para trazer suas atividades.' });
        return;
      }
      if (estado.status === 'chaveInvalida') {
        modal.concluir({ tipo: 'erro', titulo: 'Chave recusada', texto: `O ${nome} recusou a sua chave e as atividades pararam de chegar. Gere a chave de novo e reconecte em Configuração.` });
        return;
      }
      modal.andamento({ texto: 'Buscando e importando as atividades. Isso pode levar alguns minutos.' });
      const primeira = !estado.ultimaSincronizacao;
      const { total, limitado } = await executar({
        dias: primeira ? 30 : undefined,
        aoProgresso: (parcial) => modal.andamento({ contadores: contadoresDe(parcial) }),
      });
      // uma única atividade nova: o "Como foi?" já confirma o registro (com várias, ficam com o selo na lista)
      if (total.importadas === 1 && total.novasIds.length === 1 && total.falhas === 0) {
        modal.fechar();
        abrirFeedbackPorId(total.novasIds[0], { primeiraVez: true }).catch(() => {});
        return;
      }
      const resultado = tipo(total);
      modal.concluir({
        tipo: total.falhas > 0 ? 'erro' : resultado,
        titulo: total.falhas > 0 ? 'Terminou com falhas' : resultado === 'ok' ? 'Tudo certo!' : 'Nada de novo',
        // os problemas vão em lista própria, então o resumo não os repete
        texto: resumo({ ...total, problemas: [] }, limitado, primeira),
        contadores: contadoresDe(total),
        problemas: total.problemas.map((p) => `${p.atividade}: ${p.motivo}`),
      });
    } catch (err) {
      modal.concluir({ tipo: 'erro', titulo: 'Não deu certo', texto: err.message || `Não foi possível sincronizar com o ${nome}.` });
    } finally {
      emAndamento = null;
    }
  }

  let ancora = null;

  const itens = () => [...el.querySelectorAll('.importar-opcao:not([hidden])')];
  const aoTecla = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      fechar(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const lista = itens();
      const i = lista.indexOf(document.activeElement);
      lista[(i + (e.key === 'ArrowDown' ? 1 : -1) + lista.length) % lista.length]?.focus();
    } else if (e.key === 'Tab') {
      fechar(false);
    }
  };
  const aoClicarFora = (e) => {
    if (el.contains(e.target) || ancora?.contains(e.target)) return;
    fechar(false);
  };

  /** Posiciona à direita do botão (desktop); no celular o CSS usa a folha de baixo e ignora estas variáveis. */
  function posicionar() {
    if (!ancora) return;
    const r = ancora.getBoundingClientRect();
    const altura = el.offsetHeight;
    const topo = Math.max(8, Math.min(r.top, window.innerHeight - altura - 8));
    el.style.setProperty('--importar-x', `${Math.round(r.right + 12)}px`);
    el.style.setProperty('--importar-y', `${Math.round(topo)}px`);
  }

  function abrir(botao) {
    if (!el.hidden) return fechar(false);
    ancora = botao;
    opcaoGarmin.hidden = !temRecurso(obterSessao().perfil, RECURSOS.GARMIN);
    el.hidden = false;
    fundo.hidden = false;
    posicionar();
    ancora?.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', aoClicarFora, true);
    document.addEventListener('keydown', aoTecla);
    window.addEventListener('resize', posicionar);
    itens()[0]?.focus();
  }

  function fechar(devolverFoco) {
    if (el.hidden) return;
    el.hidden = true;
    fundo.hidden = true;
    ancora?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', aoClicarFora, true);
    document.removeEventListener('keydown', aoTecla);
    window.removeEventListener('resize', posicionar);
    if (devolverFoco) ancora?.focus();
  }

  return { el, fundo, abrir, fechar, destruir: () => emAndamento?.fechar() };
}
