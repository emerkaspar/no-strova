/**
 * Cartão "Modalidades" da Progressão: quanto do treino foi em cada modalidade no período, com que equipamento, e a
 * evolução dos últimos 12 meses. Uma cor só: cada modalidade é uma linha com o próprio nome.
 */
import { resumoPorModalidade, somarDias } from '@no-strova/domain';
import { lerEquipamentos } from '../../infrastructure/equipamentosRepo.js';
import { h } from '../../utils/dom.js';
import { formatarNumero } from '../../utils/formatters.js';

const ESPORTES = [
  ['ciclismo', 'Ciclismo'],
  ['corrida', 'Corrida'],
];
const PERIODOS = [
  ['30', '30 dias'],
  ['90', '90 dias'],
  ['ano', 'Este ano'],
  ['365', '12 meses'],
  ['tudo', '5 anos'],
];
const METRICAS = [
  ['horas', 'Tempo', (v) => `${formatarNumero(v, 1)} h`],
  ['distanciaKm', 'Distância', (v) => `${formatarNumero(v)} km`],
  ['hrss', 'Carga', (v) => `${formatarNumero(v)} HRSS`],
  ['atividades', 'Atividades', (v) => `${formatarNumero(v)} ${v === 1 ? 'atividade' : 'atividades'}`],
];
const NOMES_DOS_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function inicioDoPeriodo(periodo, hoje) {
  if (periodo === 'tudo') return null;
  if (periodo === 'ano') return `${hoje.slice(0, 4)}-01-01`;
  return somarDias(hoje, 1 - Number(periodo));
}

/** Os 12 meses (AAAA-MM) que terminam no mês de `hoje`. */
function ultimosMeses(hoje) {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7)) - 1;
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(ano, mes - 11 + i, 1)).toISOString().slice(0, 7));
}

const nomeDoMes = (m) => `${NOMES_DOS_MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

/** Criado uma vez (guarda os filtros); `atualizar(atividades)` redesenha com os dados novos. */
export function criarBlocoModalidades({ uid, hoje }) {
  const filtro = { esporte: null, periodo: '90', metrica: 'horas' };
  let atividades = [];
  let equipamentos = [];
  const conteudo = h('div', { class: 'mod-conteudo' });

  function grupo(rotulo, opcoes, chave) {
    const botoes = opcoes.map(([id, texto]) => {
      const b = h('button', { class: 'prog-segmento', type: 'button', 'data-valor': id }, texto);
      b.addEventListener('click', () => {
        filtro[chave] = id;
        desenhar();
      });
      return b;
    });
    const el = h('div', { class: 'campo' }, h('span', { class: 'prog-rotulo' }, rotulo), h('div', { class: 'prog-segmentos', role: 'group', 'aria-label': rotulo }, botoes));
    return { el, marcar: () => botoes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.valor === filtro[chave]))) };
  }

  const grupos = [grupo('Esporte', ESPORTES, 'esporte'), grupo('Período', PERIODOS, 'periodo'), grupo('Comparar por', METRICAS, 'metrica')];

  function linha(l, total, meses, maximoDoMes, formatar) {
    const valor = l[filtro.metrica];
    const parte = total > 0 ? valor / total : 0;
    const usados = Object.entries(l.equipamentos)
      .map(([id, km]) => ({ nome: equipamentos.find((q) => q.id === id)?.nome, km }))
      .filter((u) => u.nome)
      .sort((a, b) => b.km - a.km)
      .map((u) => (u.km > 0 ? `${u.nome} (${formatarNumero(u.km)} km)` : u.nome));
    const mensal = meses.map((m) => ({ mes: m, valor: l.meses[m]?.[filtro.metrica] ?? 0 }));
    return h(
      'li',
      { class: 'mod-linha' },
      h('div', { class: 'mod-topo' }, h('h3', null, l.rotulo), h('strong', null, formatar(valor)), h('span', { class: 'texto-secundario' }, `${formatarNumero(parte * 100)}%`)),
      h('div', { class: 'mod-trilho', 'aria-hidden': 'true' }, h('div', { class: 'mod-barra', style: `width:${parte * 100}%` })),
      h(
        'p',
        { class: 'texto-secundario' },
        METRICAS.filter(([id]) => id !== filtro.metrica)
          .map(([id, , f]) => f(l[id]))
          .join(' · '),
      ),
      usados.length > 0 ? h('p', { class: 'texto-secundario' }, `Equipamento: ${usados.join(', ')}`) : null,
      h(
        'div',
        { class: 'mod-meses', role: 'img', 'aria-label': `${l.rotulo} por mês: ${mensal.map((m) => `${nomeDoMes(m.mes)} ${formatar(m.valor)}`).join(', ')}` },
        ...mensal.map((m) =>
          h(
            'span',
            { class: 'mod-mes', title: `${nomeDoMes(m.mes)}: ${formatar(m.valor)}` },
            h('i', { style: `height:${maximoDoMes > 0 ? (m.valor / maximoDoMes) * 100 : 0}%` }),
          ),
        ),
      ),
      h('div', { class: 'mod-meses-eixo texto-secundario', 'aria-hidden': 'true' }, h('small', null, nomeDoMes(meses[0])), h('small', null, nomeDoMes(meses[11]))),
    );
  }

  function desenhar() {
    // sem escolha do usuário, começa no esporte mais praticado
    if (!filtro.esporte) {
      const contar = (e) => atividades.filter((a) => a.esporte === e).length;
      filtro.esporte = contar('corrida') > contar('ciclismo') ? 'corrida' : 'ciclismo';
    }
    grupos.forEach((g) => g.marcar());
    const formatar = METRICAS.find(([id]) => id === filtro.metrica)[2];
    const meses = ultimosMeses(hoje);
    const lista = resumoPorModalidade(atividades, { esporte: filtro.esporte, de: inicioDoPeriodo(filtro.periodo, hoje) });
    const doAno = resumoPorModalidade(atividades, { esporte: filtro.esporte, de: `${meses[0]}-01` });
    // as barras mensais de todas as modalidades usam a mesma escala
    const maximoDoMes = Math.max(0, ...doAno.flatMap((l) => meses.map((m) => l.meses[m]?.[filtro.metrica] ?? 0)));
    const total = lista.reduce((s, l) => s + l[filtro.metrica], 0);

    if (lista.length === 0) {
      conteudo.replaceChildren(h('p', { class: 'vazio' }, 'Nenhuma atividade desse esporte no período.'));
      return;
    }
    const semModalidade = lista.some((l) => l.id === null);
    const itens = [
      h(
        'ul',
        { class: 'mod-lista' },
        ...[...lista]
          .sort((a, b) => b[filtro.metrica] - a[filtro.metrica])
          .map((l) => {
            const historico = doAno.find((x) => x.id === l.id);
            return linha({ ...l, meses: historico?.meses ?? {} }, total, meses, maximoDoMes, formatar);
          }),
      ),
      semModalidade
        ? h('p', { class: 'texto-secundario' }, 'Há atividades sem modalidade. Em ', h('a', { href: '#/equipamentos' }, 'Equipamentos'), ', use “Classificar atividades anteriores”.')
        : null,
    ];
    // replaceChildren escreveria "null" na tela
    conteudo.replaceChildren(...itens.filter(Boolean));
  }

  const el = h(
    'section',
    { class: 'card' },
    h('h2', null, 'Modalidades'),
    h('p', { class: 'texto-secundario' }, 'Como o seu treino se divide no período. As barras pequenas mostram os últimos 12 meses.'),
    h('div', { class: 'mod-filtros' }, ...grupos.map((g) => g.el)),
    conteudo,
  );

  lerEquipamentos(uid).then(
    (dados) => {
      equipamentos = dados;
      desenhar();
    },
    () => {
      // sem a lista, o cartão só não mostra o equipamento
    },
  );

  return {
    el,
    atualizar(novas) {
      atividades = novas;
      desenhar();
    },
  };
}
