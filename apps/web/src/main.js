import { registerSW } from 'virtual:pwa-register';
import { CAMINHO_DE_CONEXAO } from './application/conectorClaude.js';
import { aoMudarSessao, iniciarSessao } from './application/sessao.js';
import { render as renderConectarClaude } from './modules/conta/conectarClaude.view.js';
import { render as renderAuth } from './modules/auth/auth.view.js';
import { render as renderCompletar } from './modules/auth/completar.view.js';
import { renderBloqueado, renderCarregando, renderErro, renderPendente } from './modules/auth/status.view.js';
import { render as renderShell } from './modules/shell/shell.view.js';
import '@fontsource/anton/latin-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/rail.css';
import './styles/pagina-topo.css';
import './styles/modal.css';
import './styles/conta.css';
import './styles/comparacao.css';
import './styles/onboarding.css';
import './styles/plano-anual.css';
import './styles/zonas-medalhas.css';
import './styles/recordes.css';
import './styles/trajetos.css';
import './styles/notificacoes.css';
import './styles/treinos.css';
import './styles/equipamentos.css';
import { aplicarTemaSalvo } from './utils/tema.js';

aplicarTemaSalvo();
registerSW({ immediate: true });

const TELAS = {
  carregando: renderCarregando,
  anonimo: renderAuth,
  completar: renderCompletar,
  pendente: renderPendente,
  bloqueado: renderBloqueado,
  erro: renderErro,
  ativo: window.location.pathname === CAMINHO_DE_CONEXAO ? renderConectarClaude : renderShell,
};

const raiz = document.getElementById('app');
let chaveAtual = null;
let destruirTela = null;

// Só redesenha quando a tela muda, para não apagar o que o usuário está digitando.
aoMudarSessao((sessao) => {
  const chave = `${sessao.acesso}:${sessao.uid ?? ''}:${sessao.admin}`;
  if (chave === chaveAtual) return;
  chaveAtual = chave;
  destruirTela?.();
  destruirTela = TELAS[sessao.acesso](raiz, sessao);
});

iniciarSessao();
