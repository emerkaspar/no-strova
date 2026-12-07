import { diaNoFuso, RECURSOS, temRecurso } from '@no-strova/domain';
import { intervalsEnviarTreinos, intervalsPendentes } from '../../core/functions.js';
import { observarTreinos } from '../../infrastructure/planoRepo.js';
import { avisoDispensavel } from '../../utils/avisoDispensavel.js';
import { h } from '../../utils/dom.js';
import { icone } from '../../utils/icones.js';
import { resumirEnvio } from '../plano/enviarGarmin.js';

/**
 * Botão "Enviar treinos" (intervals.icu → Garmin), com o contador do que ainda não foi enviado. Há um na barra lateral e um
 * no cabeçalho do celular, com o mesmo estado. Só existe para quem tem o recurso Garmin.
 */
export function criarEnviarTreinos(sessao) {
  const nada = { botaoRail: null, botaoTopo: null, avisoEl: h('div'), enviar() {}, destruir() {} };
  if (!temRecurso(sessao.perfil, RECURSOS.GARMIN)) return nada;

  const aviso = avisoDispensavel();
  const avisoEl = h('div', { class: 'importar-aviso' }, aviso.el);
  const contadores = [h('span', { class: 'enviar-contador', hidden: true }), h('span', { class: 'enviar-contador', hidden: true })];

  const botaoRail = h(
    'button',
    { class: 'rail-importar rail-enviar', type: 'button' },
    h('span', { class: 'rail-importar-circulo' }, icone('enviar', 20), contadores[0]),
    h('span', { class: 'rail-rotulo' }, 'Enviar treinos'),
    h('span', { class: 'rail-dica', role: 'tooltip' }, 'Enviar treinos'),
  );
  const botaoTopo = h('button', { class: 'btn-icone btn-enviar-topo', type: 'button', title: 'Enviar treinos' }, icone('enviar', 20), contadores[1]);
  const botoes = [botaoRail, botaoTopo];

  let situacao = null;
  let enviando = false;
  let ativo = true;
  let espera = null;

  function desenhar() {
    const n = situacao?.pendentes ?? 0;
    for (const c of contadores) {
      c.textContent = n > 99 ? '99+' : String(n);
      c.hidden = n === 0;
    }
    const rotulo = n === 0 ? 'Enviar treinos' : `Enviar treinos (${n} ${n === 1 ? 'ainda não enviado' : 'ainda não enviados'})`;
    botoes.forEach((b) => b.setAttribute('aria-label', rotulo));
  }

  /** Falha na consulta só deixa o contador como está: o clique tenta de novo e mostra o erro. */
  async function consultar() {
    const r = await intervalsPendentes();
    if (ativo) {
      situacao = r;
      desenhar();
    }
    return r;
  }

  /** Várias mudanças seguidas no plano (lote, arrastar) viram uma consulta só. */
  function agendar() {
    clearTimeout(espera);
    espera = setTimeout(() => consultar().catch(() => {}), 1500);
  }

  async function enviar() {
    if (enviando) return;
    enviando = true;
    botoes.forEach((b) => (b.disabled = true));
    aviso.limpar();
    try {
      const r = await consultar();
      if (!r.conectado) aviso.mostrar('O intervals.icu não está conectado. Conecte no Plano, em "Enviar para o Garmin".', 'info');
      else if (r.pendentes === 0) aviso.mostrar('Tudo enviado: não há treino novo nem alterado.', 'info');
      else {
        aviso.mostrar('Enviando os treinos…', 'carregando');
        const resultado = await intervalsEnviarTreinos({ de: r.de, ate: r.ate });
        aviso.mostrar(resumirEnvio(resultado), resultado.falhas > 0 ? 'erro' : 'ok');
        await consultar();
      }
    } catch (err) {
      aviso.mostrar(err.message || 'Não foi possível enviar os treinos.');
    } finally {
      enviando = false;
      botoes.forEach((b) => (b.disabled = false));
    }
  }

  botoes.forEach((b) => b.addEventListener('click', enviar));
  desenhar();

  const parar = observarTreinos(sessao.uid, diaNoFuso(Date.now()), agendar, () => {});
  // o envio automático das 05:00 não mexe nos treinos: reconsulta quando o app volta à tela
  const aoVoltar = () => document.visibilityState === 'visible' && agendar();
  document.addEventListener('visibilitychange', aoVoltar);

  return {
    botaoRail,
    botaoTopo,
    avisoEl,
    enviar,
    destruir() {
      ativo = false;
      clearTimeout(espera);
      parar();
      document.removeEventListener('visibilitychange', aoVoltar);
    },
  };
}
