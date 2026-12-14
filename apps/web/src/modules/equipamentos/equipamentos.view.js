import {
  atividadeContaPara,
  CATEGORIAS_EQUIPAMENTO,
  comOUsuarioDesde,
  ehPeca,
  instalacaoAtual,
  mesesCompletos,
  MODALIDADES,
  podeSerPadrao,
  situacaoDeRevisao,
  TIPOS_DE_PECA,
  usoDoEquipamento,
} from '@no-strova/domain';
import { acaoNoEquipamento, excluirEquipamento } from '../../core/functions.js';
import { observarAtividadesComEquipamento, observarEquipamentos } from '../../infrastructure/equipamentosRepo.js';
import { criarAbas } from '../../utils/abas.js';
import { areaMensagem, selecao } from '../../utils/componentes.js';
import { h } from '../../utils/dom.js';
import { formatarData, formatarDistancia, formatarDuracao, formatarNumero, hojeIso } from '../../utils/formatters.js';
import { icone } from '../../utils/icones.js';
import { confirmar } from '../../utils/modal.js';
import { paginaTopo } from '../../utils/paginaTopo.js';
import { abrirCadastro, abrirComData, abrirInstalacao, abrirRevisao, abrirTroca } from './formularios.js';
import { cartaoModalidades } from './modalidadesCartao.js';

const ICONE_DA_CATEGORIA = { bike: 'ciclismo', tenis: 'corrida', outro: 'outro', peca: 'engrenagem' };
const UNIDADE = { km: 'km', horas: 'h', meses: 'meses' };
const ATIVIDADES_NO_HISTORICO = 30;

function tempoComOUsuario(desde, hoje) {
  if (!desde) return '—';
  const meses = mesesCompletos(desde, hoje);
  if (meses < 1) return 'menos de 1 mês';
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  const partes = [anos ? `${anos} ${anos === 1 ? 'ano' : 'anos'}` : null, resto ? `${resto} ${resto === 1 ? 'mês' : 'meses'}` : null];
  return partes.filter(Boolean).join(' e ');
}

/** Barras "quanto falta" de cada limite, com o texto do estado (não depende só da cor). */
function barrasDeRevisao(situacao) {
  if (situacao.estado === 'semLimite') return null;
  const texto = { ok: 'Em dia', perto: 'Revisão chegando', vencido: 'Revisar ou trocar' }[situacao.estado];
  return h(
    'div',
    { class: `equip-revisao equip-${situacao.estado}` },
    h('strong', { class: 'equip-estado' }, icone(situacao.estado === 'ok' ? 'ok' : 'alerta', 16), texto),
    ...situacao.itens.map((i) =>
      h(
        'div',
        { class: 'equip-barra-linha' },
        h('progress', { class: 'equip-barra', max: 1, value: Math.min(1, i.fracao), 'aria-label': `${texto}: ${UNIDADE[i.medida]}` }),
        h('small', null, `${formatarNumero(i.atual)} de ${formatarNumero(i.limite)} ${UNIDADE[i.medida]}`),
      ),
    ),
  );
}

export function render(raiz, sessao) {
  const uid = sessao.uid;
  let equipamentos = null;
  let atividades = [];
  let filtro = '';
  const aviso = areaMensagem();
  const painelItens = h('div', { class: 'equip-painel' }, h('p', { class: 'texto-secundario', role: 'status' }, 'Carregando…'));
  const painelHistorico = h('div', { class: 'equip-painel' });

  const porId = (id) => (equipamentos ?? []).find((q) => q.id === id);
  const nomeDe = (id) => porId(id)?.nome ?? 'equipamento excluído';

  /** Roda uma ação de cadastro/modal e mostra o resultado (ou o erro) no topo da página. */
  async function executar(acao, sucesso) {
    aviso.limpar();
    try {
      const r = await acao();
      if (r === undefined) return;
      const vinculadas = r?.vinculadas ? ` ${r.vinculadas} ${r.vinculadas === 1 ? 'atividade ligada' : 'atividades ligadas'}.` : '';
      aviso.mostrar(`${sucesso}${vinculadas}`, 'ok');
    } catch (err) {
      aviso.mostrar(err.message || 'Não foi possível concluir a operação.');
    }
  }

  const botao = (texto, aoClicar, classe = 'btn btn-secundario') => h('button', { type: 'button', class: `${classe} equip-botao`, onClick: aoClicar }, texto);

  function excluir(q) {
    return executar(async () => {
      const ok = await confirmar({
        titulo: `Excluir “${q.nome}”?`,
        mensagem: ehPeca(q) ? 'A peça e o histórico dela serão apagados.' : 'As atividades ligadas a ele ficam sem equipamento. Para manter o histórico, use “Aposentar”.',
        confirmarTexto: 'Excluir',
        tipo: 'perigo',
        icone: 'lixeira',
      });
      return ok ? excluirEquipamento({ id: q.id }) : undefined;
    }, 'Excluído.');
  }

  function acoesDe(q) {
    const editar = botao('Editar', () => executar(() => abrirCadastro({ equipamentos, equipamento: q }), 'Alterações salvas.'));
    const apagar = botao('Excluir', () => excluir(q));
    if (q.aposentadoEm) {
      return [botao('Reativar', () => executar(() => acaoNoEquipamento({ id: q.id, acao: 'reativar' }), 'Reativado.')), editar, apagar];
    }
    const revisar = botao('Revisão', () => executar(() => abrirRevisao(q), 'Revisão registrada.'));
    const aposentar = botao('Aposentar', () =>
      executar(
        () => abrirComData(q, { acao: 'aposentar', titulo: 'Aposentar', texto: 'Sai de uso e deixa de ser padrão. O histórico e a quilometragem ficam guardados.', confirmarTexto: 'Aposentar' }),
        'Aposentado.',
      ),
    );
    if (ehPeca(q)) {
      const atual = instalacaoAtual(q);
      const instalar = botao(atual ? 'Mover' : 'Instalar', () => executar(() => abrirInstalacao(q, equipamentos, atual?.paiId), 'Peça instalada.'));
      return atual
        ? [
            botao('Trocar', () => executar(() => abrirTroca(q), 'Peça trocada.')),
            revisar,
            instalar,
            botao('Remover', () =>
              executar(() => abrirComData(q, { acao: 'remover', titulo: 'Remover', texto: 'A peça fica guardada, fora de qualquer equipamento, e para de somar km.', confirmarTexto: 'Remover' }), 'Peça guardada.'),
            ),
            editar,
            aposentar,
            apagar,
          ]
        : [instalar, editar, aposentar, apagar];
    }
    const padrao = podeSerPadrao(q.categoria)
      ? botao(q.padrao ? 'Tirar do padrão' : 'Definir como padrão', () =>
          executar(() => acaoNoEquipamento({ id: q.id, acao: 'padrao', padrao: !q.padrao }), q.padrao ? 'Deixou de ser o padrão.' : 'Definido como padrão.'),
        )
      : null;
    return [
      botao('Adicionar peça', () => executar(() => abrirCadastro({ equipamentos, paiId: q.id }), 'Peça cadastrada.'), 'btn'),
      padrao,
      revisar,
      editar,
      aposentar,
      apagar,
    ];
  }

  function numeros(q, hoje) {
    const uso = usoDoEquipamento(q, atividades);
    const item = (rotulo, valor) => h('div', null, h('dt', null, rotulo), h('dd', null, valor));
    return h(
      'dl',
      { class: 'equip-numeros' },
      item('Distância', `${formatarNumero(uso.km)} km`),
      item('Tempo de uso', `${formatarNumero(uso.horas)} h`),
      item('Atividades', formatarNumero(uso.atividades)),
      item('Com você há', tempoComOUsuario(comOUsuarioDesde(q), q.aposentadoEm ?? hoje)),
    );
  }

  function cabecalho(q, subtitulo, nivel = 'h2') {
    return h(
      'div',
      { class: 'equip-topo' },
      h('span', { class: 'equip-icone', 'aria-hidden': 'true' }, icone(ICONE_DA_CATEGORIA[q.categoria] ?? 'outro', nivel === 'h2' ? 24 : 18)),
      h('div', null, h(nivel, null, q.nome), h('span', { class: 'texto-secundario' }, subtitulo)),
      q.padraoDe?.length ? h('span', { class: 'equip-selo' }, `Padrão: ${q.padraoDe.map((m) => MODALIDADES[m]?.rotulo).join(', ')}`) : null,
      q.padrao ? h('span', { class: 'equip-selo' }, q.padraoDe?.length ? 'Padrão geral' : 'Padrão') : null,
      q.aposentadoEm ? h('span', { class: 'equip-selo equip-selo-apagado' }, `Aposentado em ${formatarData(q.aposentadoEm)}`) : null,
    );
  }

  const descricaoDe = (q) =>
    [ehPeca(q) ? TIPOS_DE_PECA[q.tipo]?.rotulo : CATEGORIAS_EQUIPAMENTO[q.categoria]?.rotulo, MODALIDADES[q.modalidade]?.rotulo, [q.marca, q.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  function blocoDaPeca(q, hoje) {
    return h(
      'li',
      { class: 'equip-peca' },
      cabecalho(q, descricaoDe(q), 'h3'),
      numeros(q, hoje),
      q.aposentadoEm ? null : barrasDeRevisao(situacaoDeRevisao(q, atividades, hoje)),
      h('div', { class: 'linha-botoes equip-acoes' }, ...acoesDe(q)),
    );
  }

  function cartao(q, pecas, hoje) {
    return h(
      'section',
      { class: 'card equip-cartao' },
      cabecalho(q, descricaoDe(q)),
      numeros(q, hoje),
      q.aposentadoEm ? null : barrasDeRevisao(situacaoDeRevisao(q, atividades, hoje)),
      q.observacoes ? h('p', { class: 'texto-secundario' }, q.observacoes) : null,
      h('div', { class: 'linha-botoes equip-acoes' }, ...acoesDe(q)),
      pecas.length > 0 ? h('details', { class: 'equip-pecas', open: true }, h('summary', null, `Peças e acessórios (${pecas.length})`), h('ul', null, ...pecas.map((p) => blocoDaPeca(p, hoje)))) : null,
    );
  }

  function desenharItens() {
    if (equipamentos.length === 0) {
      painelItens.replaceChildren(
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Nenhum equipamento ainda'),
          h('p', { class: 'texto-secundario' }, 'Cadastre a sua bicicleta ou o seu tênis para acompanhar km, horas e saber quando revisar ou trocar.'),
          botao('Cadastrar equipamento', () => executar(() => abrirCadastro({ equipamentos }), 'Equipamento cadastrado.'), 'btn'),
        ),
      );
      return;
    }
    const hoje = hojeIso();
    const principais = equipamentos.filter((q) => !ehPeca(q));
    const pecas = equipamentos.filter(ehPeca);
    const emUso = principais.filter((q) => !q.aposentadoEm).sort((a, b) => Number(b.padrao) - Number(a.padrao));
    const guardadas = pecas.filter((p) => !p.aposentadoEm && !instalacaoAtual(p));
    const aposentados = equipamentos.filter((q) => q.aposentadoEm);
    painelItens.replaceChildren(
      ...emUso.map((q) => cartao(q, pecas.filter((p) => !p.aposentadoEm && instalacaoAtual(p)?.paiId === q.id), hoje)),
      ...(guardadas.length > 0
        ? [h('section', { class: 'card equip-cartao' }, h('h2', null, 'Peças guardadas'), h('ul', { class: 'equip-lista' }, ...guardadas.map((p) => blocoDaPeca(p, hoje))))]
        : []),
      ...(aposentados.length > 0
        ? [h('details', { class: 'card equip-cartao equip-aposentados' }, h('summary', null, `Aposentados (${aposentados.length})`), h('ul', { class: 'equip-lista' }, ...aposentados.map((q) => blocoDaPeca(q, hoje))))]
        : []),
    );
  }

  /** Acontecimentos dos equipamentos, do mais recente ao mais antigo. */
  function eventos() {
    const lista = [];
    for (const q of equipamentos) {
      const de = (data, texto, extra = {}) => lista.push({ data, texto, equipamento: q, ...extra });
      de(ehPeca(q) ? (q.instalacoes?.[0]?.de ?? q.contarDesde) : comOUsuarioDesde(q), ehPeca(q) ? `Instalada em ${nomeDe(q.instalacoes?.[0]?.paiId)}` : 'Entrou em uso');
      (q.instalacoes ?? []).forEach((i, n) => {
        if (n > 0) de(i.de, `Instalada em ${nomeDe(i.paiId)}`);
        if (i.ate && i.ate !== q.aposentadoEm) de(i.ate, `Removida de ${nomeDe(i.paiId)}`);
      });
      (q.manutencoes ?? []).forEach((m, indice) => de(m.data, m.descricao ? `Revisão: ${m.descricao}` : 'Revisão', { revisao: indice }));
      if (q.aposentadoEm) de(q.aposentadoEm, 'Aposentado');
    }
    return lista.filter((e) => e.data).sort((a, b) => b.data.localeCompare(a.data));
  }

  function desenharHistorico() {
    if (equipamentos.length === 0) {
      painelHistorico.replaceChildren(h('section', { class: 'card' }, h('p', { class: 'texto-secundario' }, 'O histórico aparece quando houver um equipamento cadastrado.')));
      return;
    }
    if (!porId(filtro)) filtro = '';
    const escolha = selecao({
      id: 'equip-filtro',
      rotulo: 'Equipamento',
      valor: filtro,
      opcoes: [{ valor: '', rotulo: 'Todos' }, ...equipamentos.map((q) => ({ valor: q.id, rotulo: q.aposentadoEm ? `${q.nome} (aposentado)` : q.nome }))],
    });
    escolha.select.addEventListener('change', () => {
      filtro = escolha.select.value;
      desenharHistorico();
    });

    const escolhido = porId(filtro);
    const lista = eventos().filter((e) => !filtro || e.equipamento.id === filtro);
    const usadas = escolhido
      ? atividades.filter((a) => atividadeContaPara(escolhido, a)).sort((a, b) => b.data.localeCompare(a.data))
      : [];

    painelHistorico.replaceChildren(
      h(
        'section',
        { class: 'card equip-cartao' },
        h('h2', null, 'Revisões, trocas e mudanças'),
        escolha.raiz,
        h(
          'ol',
          { class: 'equip-linha-do-tempo' },
          ...lista.map((e) =>
            h(
              'li',
              null,
              h('time', { datetime: e.data }, formatarData(e.data)),
              h('div', null, h('strong', null, e.equipamento.nome), h('span', null, e.texto)),
              e.revisao === undefined
                ? null
                : h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn-icone',
                      title: 'Excluir esta revisão',
                      'aria-label': 'Excluir esta revisão',
                      onClick: () =>
                        executar(async () => {
                          const ok = await confirmar({ titulo: 'Excluir esta revisão?', mensagem: 'A contagem volta a partir da revisão anterior.', confirmarTexto: 'Excluir', tipo: 'perigo', icone: 'lixeira' });
                          return ok ? acaoNoEquipamento({ id: e.equipamento.id, acao: 'excluirRevisao', indice: e.revisao }) : undefined;
                        }, 'Revisão excluída.'),
                    },
                    icone('lixeira', 16),
                  ),
            ),
          ),
        ),
      ),
      ...(escolhido
        ? [
            h(
              'section',
              { class: 'card equip-cartao' },
              h('h2', null, `Atividades com ${escolhido.nome}`),
              usadas.length === 0
                ? h('p', { class: 'texto-secundario' }, 'Nenhuma atividade conta para este equipamento ainda.')
                : h(
                    'ul',
                    { class: 'equip-atividades' },
                    ...usadas.slice(0, ATIVIDADES_NO_HISTORICO).map((a) =>
                      h(
                        'li',
                        null,
                        h('a', { href: `#/atividades/${a.id}` }, a.titulo || `${formatarData(a.data)}`),
                        h('span', { class: 'texto-secundario' }, [a.titulo ? formatarData(a.data) : null, a.distanciaM ? formatarDistancia(a.distanciaM) : null, formatarDuracao(a.tempoMovimentoS ?? a.duracaoS)].filter(Boolean).join(' · ')),
                      ),
                    ),
                  ),
              usadas.length > ATIVIDADES_NO_HISTORICO ? h('p', { class: 'texto-secundario' }, `Mostrando as ${ATIVIDADES_NO_HISTORICO} mais recentes de ${usadas.length}.`) : null,
              !ehPeca(escolhido) && podeSerPadrao(escolhido.categoria) && !escolhido.aposentadoEm
                ? botao('Ligar atividades anteriores sem equipamento', () =>
                    executar(async () => {
                      const ok = await confirmar({
                        titulo: 'Ligar as atividades anteriores?',
                        mensagem: `As atividades de ${CATEGORIAS_EQUIPAMENTO[escolhido.categoria].esporte} desde ${formatarData(escolhido.contarDesde)} que estão sem equipamento passam a contar para “${escolhido.nome}”.`,
                        confirmarTexto: 'Ligar',
                        icone: 'vinculo',
                      });
                      return ok ? acaoNoEquipamento({ id: escolhido.id, acao: 'vincular' }) : undefined;
                    }, 'Pronto.'),
                  )
                : null,
            ),
          ]
        : []),
    );
  }

  function desenhar() {
    if (!equipamentos) return;
    desenharItens();
    desenharHistorico();
  }

  const novo = h('button', { type: 'button', class: 'btn', onClick: () => executar(() => abrirCadastro({ equipamentos: equipamentos ?? [] }), 'Equipamento cadastrado.') }, '+ Novo equipamento');
  const modalidades = cartaoModalidades(uid);
  const abas = criarAbas({
    chave: 'no-strova:equipamentos',
    rotuloAria: 'Seções de equipamentos',
    abas: [
      { id: 'itens', nome: 'Equipamentos', icone: 'ciclismo', painel: painelItens },
      { id: 'historico', nome: 'Histórico', icone: 'duracao', painel: painelHistorico },
    ],
  });

  raiz.replaceChildren(
    paginaTopo({ icone: 'ciclismo', titulo: 'Equipamentos', subtitulo: 'Bicicletas, tênis e peças: km, horas, revisões e trocas.', acoes: novo }),
    aviso.el,
    abas.lista,
    ...abas.paineis,
    modalidades,
  );

  const falhou = () => aviso.mostrar('Não foi possível carregar os equipamentos. Recarregue a página.');
  const cancelar = [
    observarEquipamentos(
      uid,
      (dados) => {
        equipamentos = dados.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        desenhar();
      },
      falhou,
    ),
    observarAtividadesComEquipamento(
      uid,
      (dados) => {
        atividades = dados;
        desenhar();
      },
      falhou,
    ),
  ];

  return () => cancelar.forEach((fn) => fn());
}
