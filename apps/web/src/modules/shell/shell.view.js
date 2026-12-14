import { situacaoDoPerfilDeTreino } from '@no-strova/domain';
import { observarPreferencias } from '../../infrastructure/calibracaoRepo.js';
import { observarConfigs } from '../../infrastructure/configsRepo.js';
import { observarNaoLidas } from '../../infrastructure/notificacoesRepo.js';
import { h } from '../../utils/dom.js';
import { render as renderAdmin } from '../admin/admin.view.js';
import { render as renderDetalhe } from '../atividades/detalhe.view.js';
import { render as renderAtividades } from '../atividades/lista.view.js';
import { render as renderConfiguracao } from '../configuracao/configuracao.view.js';
import { render as renderEquipamentos } from '../equipamentos/equipamentos.view.js';
import { render as renderForma } from '../forma/forma.view.js';
import { render as renderInicio } from '../inicio/inicio.view.js';
import { render as renderNotificacoes } from '../notificacoes/notificacoes.view.js';
import { definirNaoLidas } from '../notificacoes/state.js';
import { render as renderPeso } from '../peso/peso.view.js';
import { render as renderPlano } from '../plano/plano.view.js';
import { render as renderProgressao } from '../progressao/progressao.view.js';
import { render as renderRecordes } from '../recordes/recordes.view.js';
import { abrirWizard, wizardAberto } from '../onboarding/wizard.js';
import { render as renderTrajetos } from '../trajetos/trajetos.view.js';
import { render as renderTreinos } from '../treinos/treinos.view.js';
import { criarCabecalho } from './cabecalho.js';
import { criarEnviarTreinos } from './enviarTreinos.js';
import { criarMenuImportar } from './importarMenu.js';
import { criarRail } from './rail.js';

// Itens do menu principal (a tela de Forma abre pelo Início e não tem item próprio; a Administração fica no menu da conta).
const MENU = [
  { caminho: '#/inicio', rotulo: 'Início', icone: 'inicio' },
  { caminho: '#/atividades', rotulo: 'Atividades', icone: 'atividades' },
  { caminho: '#/plano', rotulo: 'Plano', icone: 'plano' },
  { caminho: '#/progressao', rotulo: 'Progressão', icone: 'progressao' },
  { caminho: '#/recordes', rotulo: 'Recordes', icone: 'esporte' },
  { caminho: '#/treinos', rotulo: 'Treinos', icone: 'treinos' },
  { caminho: '#/trajetos', rotulo: 'Trajetos', icone: 'rota' },
  { caminho: '#/equipamentos', rotulo: 'Equipamentos', rotuloCurto: 'Equip.', icone: 'ciclismo' },
  { caminho: '#/peso', rotulo: 'Saúde', icone: 'saude' },
  { caminho: '#/configuracao', rotulo: 'Configuração', icone: 'configuracao', soIcone: true },
];

/** Resolve o hash em { menu, render, params }. Rotas desconhecidas ou proibidas caem no Início. */
function resolverRota(hash, admin) {
  const detalhe = /^#\/atividades\/([A-Za-z0-9_-]{8,40})$/.exec(hash);
  if (detalhe) return { menu: '#/atividades', render: renderDetalhe, params: { id: detalhe[1] } };
  // as antigas abas do Plano viraram seções da mesma página: a rota rola até a seção correspondente
  const plano = /^#\/plano\/(projecao|calendario|provas|acompanhamento)$/.exec(hash);
  if (plano) return { menu: '#/plano', render: renderPlano, params: { secao: plano[1] } };
  // as seções da Progressão (abas no topo da página) também têm rota própria: a tela rola até a seção
  const progressao = /^#\/progressao\/(projecao|objetivos|analise|desempenho|zonas|modalidades)$/.exec(hash);
  if (progressao) return { menu: '#/progressao', render: renderProgressao, params: { secao: progressao[1] } };
  // as seções da Saúde (índice fixo no topo da página) também têm rota própria: a tela rola até a seção
  const saude = /^#\/peso\/(resumo|peso|sono-passos|medidas|alimentacao)$/.exec(hash);
  if (saude) return { menu: '#/peso', render: renderPeso, params: { secao: saude[1] } };
  switch (hash) {
    case '#/forma':
      return { menu: '#/inicio', render: renderForma, params: {} };
    case '#/atividades':
      return { menu: hash, render: renderAtividades, params: {} };
    case '#/plano':
      return { menu: hash, render: renderPlano, params: {} };
    case '#/progressao':
      return { menu: hash, render: renderProgressao, params: {} };
    case '#/recordes':
      return { menu: hash, render: renderRecordes, params: {} };
    case '#/progressao/conquistas': // as conquistas mudaram para a página de Recordes
      return { menu: '#/recordes', render: renderRecordes, params: {} };
    case '#/equipamentos':
      return { menu: hash, render: renderEquipamentos, params: {} };
    case '#/treinos':
      return { menu: hash, render: renderTreinos, params: {} };
    case '#/trajetos':
      return { menu: hash, render: renderTrajetos, params: {} };
    case '#/peso':
      return { menu: hash, render: renderPeso, params: {} };
    case '#/configuracao':
      return { menu: hash, render: renderConfiguracao, params: {} };
    case '#/notificacoes':
      return { menu: hash, render: renderNotificacoes, params: {} };
    case '#/admin':
      if (admin) return { menu: hash, render: renderAdmin, params: {} };
      break;
    default:
  }
  return { menu: '#/inicio', render: renderInicio, params: {} };
}

/** O wizard abre sozinho uma vez por carregamento da página (quem fecha sem concluir vê a faixa do Início). */
let wizardJaOferecido = false;

export function render(raiz, sessao) {
  const menuImportar = criarMenuImportar();
  const aoImportar = (botao) => menuImportar.abrir(botao);
  const envio = criarEnviarTreinos(sessao);
  const cabecalho = criarCabecalho(sessao, MENU, { aoImportar, extra: envio.botaoTopo });
  const rail = criarRail(MENU, sessao, { aoImportar, extra: envio.botaoRail });
  const saida = h('main', { class: 'container conteudo' });
  const faixa = h(
    'div',
    { class: 'container faixa-perfil-wrap', hidden: true },
    h(
      'aside',
      { class: 'faixa-perfil', 'aria-label': 'Perfil de treino incompleto' },
      h('p', null, h('strong', null, 'Falta preencher o seu perfil de treino.'), h('span', null, 'Sem os seus números, o app só chuta zonas, HRSS e plano.')),
      h('button', { class: 'btn', type: 'button', onClick: () => abrirWizard({ sessao }) }, 'Completar perfil'),
    ),
  );
  let destruirRota = null;
  let menuAtual = '#/inicio';
  let situacao = 'ok';
  const dadosPerfil = { preferencias: undefined, configs: undefined };

  function atualizarFaixa() {
    faixa.hidden = !(situacao === 'pulado' && menuAtual === '#/inicio');
  }

  /** Reavalia o perfil quando as preferências e as configurações já chegaram. */
  function avaliarPerfil() {
    if (dadosPerfil.preferencias === undefined || dadosPerfil.configs === undefined) return;
    situacao = situacaoDoPerfilDeTreino(dadosPerfil);
    atualizarFaixa();
    if (situacao === 'novo' && !wizardJaOferecido && !wizardAberto()) {
      wizardJaOferecido = true;
      abrirWizard({ sessao, primeiraVez: true });
    }
  }

  const cancelarPerfil = [
    observarPreferencias(
      sessao.uid,
      (p) => {
        dadosPerfil.preferencias = p;
        avaliarPerfil();
      },
      () => {},
    ),
    observarConfigs(
      sessao.uid,
      (c) => {
        dadosPerfil.configs = c;
        avaliarPerfil();
      },
      () => {},
    ),
    // contador do sino: vale em todas as telas e zera quando o usuário sai
    observarNaoLidas(sessao.uid, (itens) => definirNaoLidas(itens.length), () => {}),
  ];

  function desenharRota(evento) {
    destruirRota?.();
    if (evento) cabecalho.novaFrase(); // frase nova só ao trocar de página (a primeira já veio sorteada com o cabeçalho)
    // "Enviar agora" (notificação): envia e fica no Plano
    if (window.location.hash === '#/enviar-treinos') {
      window.history.replaceState(null, '', '#/plano');
      envio.enviar();
    }
    const rota = resolverRota(window.location.hash, sessao.admin);
    cabecalho.marcarAtivo(rota.menu);
    rail.marcarAtivo(rota.menu);
    menuImportar.fechar(false);
    menuAtual = rota.menu;
    atualizarFaixa();
    window.scrollTo(0, 0);
    destruirRota = rota.render(saida, sessao, rota.params);
  }

  // desktop: barra lateral fixa + corpo com a margem da largura dela; celular: só o corpo (a barra lateral some no CSS)
  const corpo = h('div', { class: 'app-corpo' }, cabecalho.topo, faixa, saida, cabecalho.abas);
  const casca = h('div', { class: 'app-shell' }, rail.el, corpo);
  raiz.replaceChildren(casca, menuImportar.fundo, menuImportar.el);
  rail.ligar(casca);

  window.addEventListener('hashchange', desenharRota);
  desenharRota(null);

  return () => {
    window.removeEventListener('hashchange', desenharRota);
    cabecalho.destruir();
    rail.destruir();
    menuImportar.fechar(false);
    menuImportar.destruir();
    envio.destruir();
    cancelarPerfil.forEach((fn) => fn());
    definirNaoLidas(0);
    destruirRota?.();
  };
}
