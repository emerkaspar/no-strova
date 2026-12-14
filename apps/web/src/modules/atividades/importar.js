import { extensaoDoArquivo, importarArquivo, reprocessar } from '../../application/atividades.js';
import { selecao } from '../../utils/componentes.js';
import { h } from '../../utils/dom.js';
import { campoModalidade } from '../equipamentos/modalidade.js';
import { campoEquipamento } from '../equipamentos/seletor.js';
import { formatarNumero } from '../../utils/formatters.js';
import { abrirFeedbackPorId } from './feedbackModal.js';
import { OPCOES_ESPORTE, OPCOES_ZONA, TEXTO_ALERTA } from './textos.js';

/**
 * Painel de importação de .fit/.gpx/.tcx. Os arquivos são processados um de cada vez.
 * Quando é enviado um arquivo só, abre o modal "Como foi?" assim que a atividade é criada.
 */
export function painelImportar({ uid }) {
  const esporte = selecao({
    id: 'imp-esporte',
    rotulo: 'Esporte',
    opcoes: [{ valor: '', rotulo: 'Detectar pelo arquivo' }, ...OPCOES_ESPORTE],
  });
  const modalidade = campoModalidade({ esporte: () => esporte.select.value, novo: true, doArquivo: true, aoMudar: () => equipamento.atualizar() });
  const equipamento = campoEquipamento({ esporte: () => esporte.select.value, modalidade: modalidade.efetiva, novo: true });
  esporte.select.addEventListener('change', () => {
    modalidade.atualizar();
    equipamento.atualizar();
  });
  const entrada = h('input', { id: 'imp-arquivos', type: 'file', accept: '.fit,.gpx,.tcx', multiple: true });
  const lista = h('ul', { class: 'lista-envios', 'aria-live': 'polite' });

  function itemDeEnvio(nome) {
    const status = h('span', { class: 'texto-secundario' }, 'Enviando…');
    const progresso = h('progress', { max: 1, value: 0 });
    const detalhes = h('div', { class: 'envio-detalhes' });
    const li = h('li', { class: 'envio' }, h('strong', null, nome), progresso, status, detalhes);
    lista.append(li);
    return {
      progresso(fracao) {
        progresso.value = fracao;
      },
      ok(resultado) {
        progresso.remove();
        status.className = 'mensagem-ok-texto';
        const hrss = resultado.hrss === null ? 'HRSS não calculado' : `HRSS ${formatarNumero(resultado.hrss, 1)}`;
        status.textContent = `Importado · ${hrss}`;
        const textos = (resultado.alertas ?? []).map((a) => TEXTO_ALERTA[a] ?? a);
        if (resultado.equipamentoIgnorado) textos.push('O equipamento escolhido não é deste esporte; foi usado o padrão.');
        detalhes.replaceChildren(...textos.map((t) => h('small', { class: 'dica' }, t)));
      },
      erro(texto) {
        progresso.remove();
        status.className = 'mensagem-erro-texto';
        status.textContent = texto;
      },
      semFc(erro, aoEscolher) {
        progresso.remove();
        status.textContent = erro.message;
        const zona = selecao({ id: `zona-${erro.atividadeId}`, rotulo: 'Zona predominante', opcoes: OPCOES_ZONA, valor: 'Z2' });
        const botao = h('button', { class: 'btn', type: 'button' }, 'Estimar o estresse');
        botao.addEventListener('click', () => aoEscolher(zona.select.value, botao));
        detalhes.replaceChildren(zona.raiz, botao);
      },
    };
  }

  /** Abre o "Como foi?" da atividade recém-criada (nunca de uma que já existia). */
  function perguntarComoFoi(resultado) {
    if (!resultado?.atividadeId || resultado.jaExistia) return;
    abrirFeedbackPorId(resultado.atividadeId, { primeiraVez: true }).catch(() => {});
  }

  async function processar(arquivo, unico) {
    const item = itemDeEnvio(arquivo.name);
    if (!extensaoDoArquivo(arquivo.name)) {
      item.erro('Formato não aceito. Use .fit, .gpx ou .tcx.');
      return;
    }
    try {
      const equipamentoId = equipamento.valor();
      const resultado = await importarArquivo({ uid, arquivo, esporte: esporte.select.value, equipamentoId, modalidade: modalidade.valor(), aoProgresso: item.progresso });
      item.ok(resultado);
      if (unico) perguntarComoFoi(resultado);
    } catch (err) {
      if (err.codigo === 'sem-fc') {
        item.semFc(err, async (zona, botao) => {
          botao.disabled = true;
          try {
            const resultado = await reprocessar({
              atividadeId: err.atividadeId,
              extensao: err.extensao,
              esporte: esporte.select.value,
              equipamentoId: equipamento.valor(),
              modalidade: modalidade.valor(),
              zona,
            });
            item.ok(resultado);
            if (unico) perguntarComoFoi(resultado);
          } catch (e) {
            item.erro(e.message);
          }
        });
      } else {
        item.erro(err.message);
      }
    }
  }

  entrada.addEventListener('change', async () => {
    const arquivos = [...entrada.files];
    entrada.value = '';
    for (const arquivo of arquivos) await processar(arquivo, arquivos.length === 1);
  });

  return h(
    'div',
    { class: 'painel' },
    h('h2', null, 'Enviar arquivo'),
    h(
      'p',
      { class: 'texto-secundario' },
      'Aceita .fit, .gpx e .tcx de até 15 MB. A data, a duração, a distância, a subida, a FC e as calorias vêm do arquivo.',
    ),
    esporte.raiz,
    modalidade.raiz,
    equipamento.raiz,
    h('div', { class: 'campo' }, h('label', { for: 'imp-arquivos' }, 'Arquivos'), entrada),
    lista,
  );
}
