import { diaNoFuso, RECURSOS, temRecurso } from '@no-strova/domain';
import { intervalsEnviarTreinos, intervalsPendentes } from '../../core/functions.js';
import { observarTreinos } from '../../infrastructure/planoRepo.js';
import { h } from '../../utils/dom.js';
import { formatarData } from '../../utils/formatters.js';
import { icone } from '../../utils/icones.js';
import { abrirProgresso } from '../../utils/modalProgresso.js';
import { resumirEnvio } from '../plano/enviarGarmin.js';

/**
 * Botão "Enviar treinos" (intervals.icu → Garmin), com o contador do que ainda não foi enviado. Há um na barra lateral e um
 * no cabeçalho do celular, com o mesmo estado. Só existe para quem tem o recurso Garmin.
 */
export function criarEnviarTreinos(sessao) {
  const nada = { botaoRail: null, botaoTopo: null, enviar() {}, destruir() {} };
  if (!temRecurso(sessao.perfil, RECURSOS.GARMIN)) return nada;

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
  /** Modal do envio em andamento (ou `null`). */
  let enviando = null;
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
    if (enviando) return enviando.mostrar();
    const modal = abrirProgresso({ titulo: 'Enviando treinos', texto: 'Conferindo o que falta enviar…', icone: 'enviar' });
    enviando = modal;
    try {
      const r = await consultar();
      if (!r.conectado) {
        modal.concluir({ tipo: 'info', titulo: 'intervals.icu não conectado', texto: 'Conecte no Plano, em "Enviar para o Garmin".' });
      } else if (r.pendentes === 0) {
        modal.concluir({ tipo: 'ok', titulo: 'Tudo enviado', texto: 'Não há treino novo nem alterado.' });
      } else {
        modal.andamento({ texto: `Mandando ${r.pendentes} ${r.pendentes === 1 ? 'treino' : 'treinos'} para o intervals.icu…` });
        const resultado = await intervalsEnviarTreinos({ de: r.de, ate: r.ate });
        const enviados = resultado.enviados + resultado.atualizados;
        modal.concluir({
          tipo: resultado.falhas > 0 ? 'erro' : 'ok',
          titulo: resultado.falhas > 0 ? 'Terminou com falhas' : 'Treinos enviados!',
          texto: `${resumirEnvio(resultado)}${enviados > 0 ? ' Agora abra o app Garmin Connect e sincronize o relógio.' : ''}`,
          contadores: [
            { rotulo: 'Enviados', valor: resultado.enviados },
            { rotulo: 'Atualizados', valor: resultado.atualizados },
            ...(resultado.falhas > 0 ? [{ rotulo: 'Falhas', valor: resultado.falhas }] : []),
          ],
          problemas: (resultado.problemas ?? []).map((p) => `${formatarData(p.data)} · ${p.nome}: ${p.motivo}`),
        });
        await consultar().catch(() => {});
      }
    } catch (err) {
      modal.concluir({ tipo: 'erro', titulo: 'Não deu certo', texto: err.message || 'Não foi possível enviar os treinos.' });
    } finally {
      enviando = null;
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
    enviar,
    destruir() {
      ativo = false;
      enviando?.fechar();
      clearTimeout(espera);
      parar();
      document.removeEventListener('visibilitychange', aoVoltar);
    },
  };
}
