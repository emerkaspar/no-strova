import { CATEGORIAS_EQUIPAMENTO, ehPeca, MODALIDADES, modalidadesDoEsporte, podeSerPadrao, sugestaoDeLimites, TIPOS_DE_PECA } from '@no-strova/domain';
import { acaoNoEquipamento, salvarEquipamento } from '../../core/functions.js';
import { areaMensagem, campo, executarComBotao, selecao } from '../../utils/componentes.js';
import { h } from '../../utils/dom.js';
import { hojeIso } from '../../utils/formatters.js';
import { abrirModal } from '../../utils/modal.js';

const numeroNoCampo = (n) => (n ? String(n).replace('.', ',') : '');

function caixa(id, rotulo, marcada) {
  const input = h('input', { type: 'checkbox', id, checked: marcada });
  return { input, raiz: h('label', { class: 'equip-caixa', for: id }, input, h('span', null, rotulo)) };
}

/** Moldura comum: título, campos, mensagem de erro e os botões Cancelar / confirmar. */
function modalComFormulario({ titulo, confirmarTexto, corpo, enviar }) {
  return abrirModal({
    classe: 'modal-equip',
    rotulo: titulo,
    conteudo: (fechar) => {
      const mensagem = areaMensagem();
      const botao = h('button', { class: 'btn', type: 'submit' }, confirmarTexto);
      return h(
        'form',
        {
          novalidate: true,
          onSubmit: (e) => {
            e.preventDefault();
            executarComBotao(botao, mensagem, async () => fechar(await enviar()), 'Salvando…');
          },
        },
        h('h2', { class: 'modal-titulo' }, titulo),
        ...corpo,
        mensagem.el,
        h('div', { class: 'modal-acoes' }, h('button', { class: 'btn btn-secundario', type: 'button', onClick: () => fechar(undefined) }, 'Cancelar'), botao),
      );
    },
  });
}

/** Opções de destino de uma peça: equipamentos principais em uso. */
const opcoesDePai = (equipamentos, exceto = null) =>
  equipamentos.filter((e) => !ehPeca(e) && !e.aposentadoEm && e.id !== exceto).map((e) => ({ valor: e.id, rotulo: e.nome }));

/**
 * Cadastro e edição. `equipamento` presente = edição; `paiId` presente = peça nova naquele equipamento.
 * Resolve com `{ id, vinculadas }` ao salvar, ou `undefined` se cancelar.
 */
export function abrirCadastro({ equipamentos, equipamento = null, paiId = null }) {
  const e = equipamento;
  const pais = opcoesDePai(equipamentos);
  const categorias = Object.entries(CATEGORIAS_EQUIPAMENTO)
    .filter(([id]) => id !== 'peca' || pais.length > 0 || e?.categoria === 'peca')
    .map(([valor, c]) => ({ valor, rotulo: c.rotulo }));

  const categoria = selecao({ id: 'eq-categoria', rotulo: 'Categoria', opcoes: categorias, valor: e?.categoria ?? (paiId ? 'peca' : 'bike') });
  const tipo = selecao({ id: 'eq-tipo', rotulo: 'Tipo', opcoes: Object.entries(TIPOS_DE_PECA).map(([valor, t]) => ({ valor, rotulo: t.rotulo })), valor: e?.tipo ?? 'corrente' });
  const pai = selecao({ id: 'eq-pai', rotulo: 'Instalada em', opcoes: pais, valor: paiId ?? pais[0]?.valor ?? '' });
  const nome = campo({ id: 'eq-nome', rotulo: 'Nome', maxlength: '60', autocomplete: 'off', value: e?.nome ?? '', placeholder: 'ex.: Specialized de estrada' });
  const marca = campo({ id: 'eq-marca', rotulo: 'Marca (opcional)', maxlength: '40', value: e?.marca ?? '' });
  const modelo = campo({ id: 'eq-modelo', rotulo: 'Modelo (opcional)', maxlength: '40', value: e?.modelo ?? '' });
  const adquirido = campo({ id: 'eq-adquirido', rotulo: 'Comprado em (opcional)', tipo: 'date', max: hojeIso(), value: e?.adquiridoEm ?? '' });
  const desde = campo({ id: 'eq-desde', rotulo: 'Contar atividades a partir de', tipo: 'date', max: hojeIso(), value: e?.contarDesde ?? hojeIso() });
  const km = campo({ id: 'eq-km', rotulo: 'Km antes dessa data', inputmode: 'decimal', value: numeroNoCampo(e?.inicialKm), placeholder: '0' });
  const horas = campo({ id: 'eq-horas', rotulo: 'Horas antes dessa data', inputmode: 'decimal', value: numeroNoCampo(e?.inicialHoras), placeholder: '0' });
  const limKm = campo({ id: 'eq-lim-km', rotulo: 'A cada quantos km', inputmode: 'decimal', value: numeroNoCampo(e?.limites?.km) });
  const limHoras = campo({ id: 'eq-lim-horas', rotulo: 'A cada quantas horas', inputmode: 'decimal', value: numeroNoCampo(e?.limites?.horas) });
  const limMeses = campo({ id: 'eq-lim-meses', rotulo: 'A cada quantos meses', inputmode: 'numeric', value: numeroNoCampo(e?.limites?.meses) });
  const observacoes = h('textarea', { id: 'eq-obs', rows: 2, maxLength: 500 });
  observacoes.value = e?.observacoes ?? '';

  const padrao = caixa(
    'eq-padrao',
    'Padrão geral (quando nenhum for o da modalidade)',
    e ? e.padrao === true : !equipamentos.some((q) => q.padrao && q.categoria === categoria.select.value),
  );
  const vincular = caixa('eq-vincular', 'Ligar as atividades já no app, desde a data acima, que estão sem equipamento', false);

  // tipo (estrada, gravel, MTB…) e as modalidades de que este equipamento é o padrão
  const tipoDeUso = selecao({ id: 'eq-modalidade', rotulo: 'Modalidade do equipamento', opcoes: [{ valor: '', rotulo: '—' }], valor: '' });
  const caixasModalidade = new Map(
    Object.entries(MODALIDADES).map(([id, m]) => [id, caixa(`eq-padrao-${id}`, m.rotulo, e?.padraoDe?.includes(id) ?? false)]),
  );
  const padraoDe = h(
    'fieldset',
    { class: 'equip-modalidades' },
    h('legend', null, 'Usar automaticamente nas atividades de'),
    ...[...caixasModalidade.values()].map((c) => c.raiz),
  );
  let categoriaDasOpcoes = null;
  function ajustarModalidades() {
    const cat = categoria.select.value;
    const ids = modalidadesDoEsporte(CATEGORIAS_EQUIPAMENTO[cat].esporte);
    if (cat !== categoriaDasOpcoes) {
      categoriaDasOpcoes = cat;
      tipoDeUso.select.definirOpcoes(
        [{ valor: '', rotulo: '—' }, ...ids.map((id) => ({ valor: id, rotulo: MODALIDADES[id].rotulo }))],
        ids.includes(e?.modalidade) ? e.modalidade : '',
      );
    }
    tipoDeUso.raiz.hidden = ids.length === 0;
    padraoDe.hidden = ids.length === 0 || Boolean(e?.aposentadoEm);
    for (const [id, c] of caixasModalidade) c.raiz.hidden = !ids.includes(id);
  }
  // ao dizer a modalidade, ela já vem marcada se nenhum outro equipamento for o padrão dela
  tipoDeUso.select.addEventListener('change', () => {
    const id = tipoDeUso.select.value;
    if (id && !equipamentos.some((q) => q.id !== e?.id && q.padraoDe?.includes(id))) caixasModalidade.get(id).input.checked = true;
  });
  const marcadas = () => [...caixasModalidade].filter(([, c]) => !padraoDe.hidden && !c.raiz.hidden && c.input.checked).map(([id]) => id);

  // os limites sugeridos acompanham a categoria e o tipo enquanto o usuário não os editar
  let limitesEditados = Boolean(e);
  for (const c of [limKm, limHoras, limMeses]) c.input.addEventListener('input', () => (limitesEditados = true));

  function ajustar() {
    const cat = categoria.select.value;
    const peca = cat === 'peca';
    tipo.raiz.hidden = !peca;
    pai.raiz.hidden = !peca || Boolean(e);
    adquirido.raiz.hidden = false;
    desde.raiz.querySelector('label').textContent = peca ? 'Instalada em' : 'Contar atividades a partir de';
    km.raiz.querySelector('label').textContent = peca ? 'Km que a peça já tinha' : 'Km antes dessa data';
    horas.raiz.querySelector('label').textContent = peca ? 'Horas que a peça já tinha' : 'Horas antes dessa data';
    padrao.raiz.hidden = !podeSerPadrao(cat) || Boolean(e?.aposentadoEm);
    vincular.raiz.hidden = !podeSerPadrao(cat);
    if (!limitesEditados) {
      const s = sugestaoDeLimites(cat, peca ? tipo.select.value : null);
      limKm.input.value = numeroNoCampo(s.km);
      limHoras.input.value = numeroNoCampo(s.horas);
      limMeses.input.value = numeroNoCampo(s.meses);
    }
  }
  categoria.select.addEventListener('change', ajustar);
  categoria.select.addEventListener('change', ajustarModalidades);
  tipo.select.addEventListener('change', ajustar);
  if (e) categoria.select.disabled = true;
  ajustar();
  ajustarModalidades();

  return modalComFormulario({
    titulo: e ? 'Editar equipamento' : paiId ? 'Nova peça ou acessório' : 'Novo equipamento',
    confirmarTexto: e ? 'Salvar alterações' : 'Cadastrar',
    corpo: [
      h('div', { class: 'grid' }, categoria.raiz, tipo.raiz, pai.raiz, nome.raiz, tipoDeUso.raiz, marca.raiz, modelo.raiz),
      h('h3', { class: 'equip-subtitulo' }, 'Uso'),
      h('div', { class: 'grid' }, adquirido.raiz, desde.raiz, km.raiz, horas.raiz),
      h('h3', { class: 'equip-subtitulo' }, 'Avisar de revisão ou troca'),
      h('p', { class: 'texto-secundario' }, 'Preencha um ou mais limites (vale o que chegar primeiro). Em branco, não avisa. Os valores sugeridos são só um ponto de partida.'),
      h('div', { class: 'grid' }, limKm.raiz, limHoras.raiz, limMeses.raiz),
      h('div', { class: 'campo' }, h('label', { for: 'eq-obs' }, 'Observações (opcional)'), observacoes),
      padraoDe,
      padrao.raiz,
      vincular.raiz,
    ],
    enviar: () =>
      salvarEquipamento({
        id: e?.id,
        categoria: categoria.select.value,
        tipo: tipo.select.value,
        paiId: pai.select.value,
        nome: nome.input.value,
        marca: marca.input.value,
        modelo: modelo.input.value,
        adquiridoEm: adquirido.input.value,
        contarDesde: desde.input.value,
        inicialKm: km.input.value,
        inicialHoras: horas.input.value,
        limites: { km: limKm.input.value, horas: limHoras.input.value, meses: limMeses.input.value },
        observacoes: observacoes.value,
        modalidade: tipoDeUso.raiz.hidden ? null : tipoDeUso.select.value || null,
        padraoDe: marcadas(),
        padrao: !padrao.raiz.hidden && padrao.input.checked,
        vincularAnteriores: !vincular.raiz.hidden && vincular.input.checked,
      }),
  });
}

const campoData = (rotulo) => campo({ id: 'eq-acao-data', rotulo, tipo: 'date', max: hojeIso(), value: hojeIso() });

/** Registra uma revisão ou manutenção: a contagem dos limites recomeça dela. */
export function abrirRevisao(equipamento) {
  const data = campoData('Data da revisão');
  const descricao = h('textarea', { id: 'eq-acao-descricao', rows: 3, maxLength: 500, placeholder: 'ex.: lubrificação e regulagem do câmbio' });
  return modalComFormulario({
    titulo: `Revisão · ${equipamento.nome}`,
    confirmarTexto: 'Registrar',
    corpo: [
      h('p', { class: 'texto-secundario' }, 'A contagem para o próximo aviso recomeça a partir desta data.'),
      data.raiz,
      h('div', { class: 'campo' }, h('label', { for: 'eq-acao-descricao' }, 'O que foi feito (opcional)'), descricao),
    ],
    enviar: () => acaoNoEquipamento({ id: equipamento.id, acao: 'revisao', data: data.input.value, descricao: descricao.value }),
  });
}

/** Aposenta a peça atual e cadastra a substituta no mesmo lugar, com o contador zerado. */
export function abrirTroca(peca) {
  const data = campoData('Data da troca');
  const nome = campo({ id: 'eq-troca-nome', rotulo: 'Nome da peça nova', maxlength: '60', value: peca.nome });
  const marca = campo({ id: 'eq-troca-marca', rotulo: 'Marca (opcional)', maxlength: '40', value: peca.marca ?? '' });
  const modelo = campo({ id: 'eq-troca-modelo', rotulo: 'Modelo (opcional)', maxlength: '40', value: peca.modelo ?? '' });
  return modalComFormulario({
    titulo: `Trocar · ${peca.nome}`,
    confirmarTexto: 'Trocar',
    corpo: [
      h('p', { class: 'texto-secundario' }, 'A peça atual vai para o histórico com os km que fez. A nova começa do zero; as atividades do dia da troca já contam para ela.'),
      h('div', { class: 'grid' }, data.raiz, nome.raiz, marca.raiz, modelo.raiz),
    ],
    enviar: () => acaoNoEquipamento({ id: peca.id, acao: 'trocar', data: data.input.value, nome: nome.input.value, marca: marca.input.value, modelo: modelo.input.value }),
  });
}

/** Coloca a peça em um equipamento (vinda de outro ou guardada). */
export function abrirInstalacao(peca, equipamentos, paiAtual) {
  const opcoes = opcoesDePai(equipamentos, paiAtual);
  const pai = selecao({ id: 'eq-destino', rotulo: 'Instalar em', opcoes, valor: opcoes[0]?.valor ?? '' });
  const data = campoData('Data');
  return modalComFormulario({
    titulo: `${paiAtual ? 'Mover' : 'Instalar'} · ${peca.nome}`,
    confirmarTexto: paiAtual ? 'Mover' : 'Instalar',
    corpo: [
      opcoes.length === 0 ? h('p', { class: 'mensagem mensagem-erro' }, 'Não há outro equipamento em uso para receber a peça.') : null,
      h('div', { class: 'grid' }, pai.raiz, data.raiz),
    ],
    enviar: () => acaoNoEquipamento({ id: peca.id, acao: 'instalar', paiId: pai.select.value, data: data.input.value }),
  });
}

/** Ações que só pedem a data: remover da bike (guardar) e aposentar. */
export function abrirComData(equipamento, { acao, titulo, texto, confirmarTexto }) {
  const data = campoData('Data');
  return modalComFormulario({
    titulo: `${titulo} · ${equipamento.nome}`,
    confirmarTexto,
    corpo: [h('p', { class: 'texto-secundario' }, texto), data.raiz],
    enviar: () => acaoNoEquipamento({ id: equipamento.id, acao, data: data.input.value }),
  });
}
