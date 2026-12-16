import { META_PASSOS_PADRAO, RECURSOS, configVigenteEm, descansoERecuperacao, validarMetaPassos, dicaDeZonaDoDia, faixaDeFcDaZona, temRecurso, comparativoMensal, comparativoSemanal, estresseDoTreino, inicioDaSemana, montarSemana, proximoTreinoPlanejado, sequenciaSemanal, somarDias } from '@no-strova/domain';
import { observarCalibracaoDoUsuario } from '../../application/calibracao.js';
import { climaAgoraDoUsuario } from '../../application/climaAgora.js';
import { montarSerie, pedirReconstrucaoSeVazio } from '../../application/forma.js';
import { montarProjecao } from '../../application/plano.js';
import { metaDaSemanaDoPlanoAnual } from '../../application/provas.js';
import { obterSessao } from '../../application/sessao.js';
import { observarProvas } from '../../infrastructure/provasRepo.js';
import { estadoPlano } from '../plano/state.js';
import { abrirSugestaoDeTreinoDoDia } from '../plano/sugestaoTreinoDia.js';
import { observarAtividadesDesde, observarAtividadesParaProgressao, observarUltimasAtividades } from '../../infrastructure/atividadesRepo.js';
import { observarMetasProgressao } from '../../infrastructure/metasProgressaoRepo.js';
import { blocoObjetivosInicio } from './objetivosInicio.js';
import { observarConfigs } from '../../infrastructure/configsRepo.js';
import { observarEstresseDiario } from '../../infrastructure/estresseRepo.js';
import { excluirTreino, observarMetasCondicionamento, observarTreinos } from '../../infrastructure/planoRepo.js';
import { confirmar } from '../../utils/modal.js';
import { ROTULO_ESPORTE } from '../atividades/textos.js';
import { observarMetasPeso, observarPesagens } from '../../infrastructure/pesoRepo.js';
import { observarBemEstar } from '../../infrastructure/bemEstarRepo.js';
import { prontidaoDeHoje } from './cartaoBemEstar.js';
import { h } from '../../utils/dom.js';
import { formatarData, hojeIso } from '../../utils/formatters.js';
import { abrirAtividadeDoDia } from '../atividades/abrirDoDia.js';
import { blocoAtividades, blocoComparativo, blocoForma, blocoGrafico, blocoMinis, blocoPeso, blocoRegistroDePeso, blocoSemana, tituloDoTreino } from './blocos.js';
import { DIAS_DE_PLANO, rotuloDoDia } from './graficoPrincipal.js';
import { criarPrevistoDoDia, criarTreinoDoDia, temTreinoPlanejadoHoje } from './treinoDoDia.js';

/** Dias de histórico de atividades e treinos para nomear o treino de cada dia no gráfico (cobre o período de 10 sem). */
const DIAS_DE_HISTORICO = 70;
/** Passos e sono: os mesmos 60 dias da tela Saúde (minigráfico, médias e o painel de sono do gráfico principal). */
const DIAS_DO_BEM_ESTAR = 60;

/**
 * Início: Forma hoje, semana atual (realizado e planejado), gráfico de Condicionamento, fadiga e forma com a
 * projeção do plano, e uma linha com últimas atividades, peso e sugestão. Cada bloco mostra um estado vazio curto
 * sem dados.
 */
export function render(raiz, sessao) {
  const hoje = hojeIso();
  const segunda = inicioDaSemana(hoje);
  const desdeHistorico = somarDias(hoje, -DIAS_DE_HISTORICO);
  const dados = {
    dias: [],
    ultimas: [],
    atividades: [],
    treinos: [],
    configs: [],
    calibracao: null,
    preferencias: null,
    metasCondicionamento: [],
    provas: [],
    pesagens: [],
    metasPeso: [],
    metasProgressao: [],
    bemEstar: [],
    clima: null,
    climaMotivo: null,
    atividadesAno: [],
    carregou: { bemEstar: false, metasProgressao: false, atividadesAno: false, pesagens: false, metasPeso: false, dias: false, ultimas: false, atividades: false, treinos: false, configs: false, calibracao: false, metasCondicionamento: false, provas: false },
  };
  let ativa = true;

  const topo = h('div', { class: 'inicio-topo' });
  const grafico = h('div');
  const linha = h('div', { class: 'inicio-linha' });
  raiz.replaceChildren(h('div', { class: 'inicio' }, topo, grafico, linha));

  const treinoDoDia = criarTreinoDoDia(dados, hoje);
  const previstoDoDia = criarPrevistoDoDia(dados);

  const esportesDoDia = (data) => dados.atividades.filter((a) => a.data === data).map((a) => a.esporte);

  /** Próximo treino planejado (de hoje em diante), com o estresse estimado, para o cartão da semana. */
  function proximoDoPlano() {
    const t = proximoTreinoPlanejado(dados.treinos, hoje);
    if (!t) return null;
    return {
      titulo: `${tituloDoTreino([t])} · ${t.duracaoMin} min`,
      quando: t.data === hoje ? 'Hoje' : rotuloDoDia(t.data),
      estresse: estresseDoTreino(t, dados.configs, dados.calibracao),
    };
  }

  function desenhar() {
    if (!ativa) return;
    const c = dados.carregou;
    const serieReal = c.dias ? montarSerie(dados.dias, hoje) : [];
    const planoPronto = c.dias && c.treinos && c.configs && c.calibracao;
    const serieComPlano = planoPronto
      ? montarProjecao({ dias: dados.dias, treinos: dados.treinos, configs: dados.configs, meta: null, hoje, limiteDias: DIAS_DE_PLANO, calibracao: dados.calibracao }).serie
      : [];

    // Indicadores "de hoje" (Condicionamento e Forma): a série até hoje, já com o treino planejado de hoje (o plano conta hoje).
    // A Forma de hoje não depende do treino de hoje (usa a Fadiga de ontem); o Condicionamento sim.
    const serieHoje = planoPronto ? serieComPlano.filter((d) => !d.projetado) : serieReal;

    // Treinos ainda por fazer nesta semana (hoje em diante), com o estresse estimado.
    const treinosDaSemana = dados.treinos.filter((t) => t.status === 'planejado' && t.data >= hoje && t.data >= segunda);
    const planejado = treinosDaSemana.map((t) => ({ data: t.data, estresse: estresseDoTreino(t, dados.configs, dados.calibracao) }));

    // Previsto da semana (para comparar com o feito): treinos vinculados (realizado) em qualquer dia e os ainda planejados de hoje em diante.
    const previstosDaSemana = dados.treinos
      .filter((t) => t.data >= segunda && (t.status === 'realizado' || (t.status === 'planejado' && t.data >= hoje)))
      .map((t) => ({ ...t, estresseProjetado: estresseDoTreino(t, dados.configs, dados.calibracao) }));

    const comDados = c.dias && dados.dias.length > 0;
    const dicaDoDia = dicaDeZonaDoDia(hoje);
    const configHoje = configVigenteEm(dados.configs, hoje);
    // Meta de Condicionamento: a mais próxima das ativas e a projeção do plano até a data dela (sem o corte de 14 dias do gráfico)
    const metaCond = c.metasCondicionamento ? dados.metasCondicionamento.filter((m) => m.ativa).sort((a, b) => (a.dataAlvo < b.dataAlvo ? -1 : 1))[0] ?? null : null;
    const projecaoDaMeta =
      comDados && planoPronto && metaCond
        ? montarProjecao({ dias: dados.dias, treinos: dados.treinos, configs: dados.configs, meta: null, metaCondicionamento: metaCond, hoje, calibracao: dados.calibracao })
        : null;
    topo.replaceChildren(
      // coluna da esquerda: o destaque e, embaixo, o próximo treino e a sequência
      h(
        'div',
        { class: 'inicio-coluna' },
        blocoForma({ serie: serieHoje, amanha: serieComPlano.find((d) => d.data === somarDias(hoje, 1)) ?? null, carregou: c.dias, semHrss: c.dias && dados.dias.length > 0 && serieReal.length === 0, clima: dados.clima, climaMotivo: dados.climaMotivo, aoBuscarClima: buscarClima }),
        comDados
          ? blocoMinis({
              proximo: proximoDoPlano(),
              sequencia: sequenciaSemanal(dados.dias.filter((d) => d.estresse > 0 || d.qtdAtividades > 0).map((d) => d.data), hoje),
              // sem treino planejado para hoje, o lugar da dica mostra o descanso e a recuperação
              descanso: dados.treinos.some((t) => t.status === 'planejado' && t.data === hoje)
                ? null
                : descansoERecuperacao(dados.dias.filter((d) => d.estresse > 0 || d.qtdAtividades > 0).map((d) => d.data), hoje),
              dicaZona: { dica: dicaDoDia, faixaBpm: configHoje ? faixaDeFcDaZona(dicaDoDia.zona, configHoje) : null },
              metaCondicionamento: metaCond,
              avaliacaoCondicionamento: projecaoDaMeta?.avaliacaoCondicionamento ?? null,
              condicionamentoAtual: serieHoje.length > 0 ? serieHoje[serieHoje.length - 1].fitness : null,
            })
          : null,
      ),
      h(
        'div',
        { class: 'inicio-coluna' },
        // anual, mensal e semanal: só aparecem os objetivos vigentes
        c.metasProgressao && c.atividadesAno && c.dias ? blocoObjetivosInicio({ metas: dados.metasProgressao, atividades: dados.atividadesAno, dias: dados.dias, hoje }) : null,
        blocoSemana({
        semana: montarSemana(hoje, { realizado: dados.dias.filter((d) => d.data >= segunda), planejado }),
        atividades: dados.atividades.filter((a) => a.data >= segunda),
        treinos: treinosDaSemana.map((t, i) => ({ ...t, estresseProjetado: planejado[i].estresse })),
        previstos: previstosDaSemana,
        comparativo: comparativoSemanal(hoje, { atividades: dados.atividades, dias: dados.dias }),
        carregou: c.dias && c.atividades && c.treinos && c.configs && c.calibracao,
        meta: metaDaSemanaDoPlanoAnual({ provas: dados.provas, dias: dados.dias, hoje, inicioDaSemana: segunda, preferencias: dados.preferencias }),
        comIa: temRecurso(obterSessao().perfil, RECURSOS.IA),
        aoExcluir: async (t) => {
          const ok = await confirmar({
            titulo: 'Excluir este treino?',
            mensagem: `${t.nomeTreino || `${ROTULO_ESPORTE[t.esporte] ?? t.esporte} de ${t.duracaoMin} min`} em ${formatarData(t.data)} sai do plano e da projeção.`,
            confirmarTexto: 'Excluir',
            tipo: 'perigo',
            icone: 'lixeira',
          });
          if (ok) excluirTreino(t.id).catch((err) => console.error('Início: falha ao excluir o treino', err));
        },
        aoNovo: (data, modo) => {
          if (modo === 'ia') {
            abrirSugestaoDeTreinoDoDia({ uid: sessao.uid, data, configs: dados.configs });
            return;
          }
          // manual: abre o editor do Plano já na data escolhida
          estadoPlano.novoTreinoEm = data;
          window.location.hash = '#/plano';
        },
      }),
      ),
      blocoComparativo({
        semana: comparativoSemanal(hoje, dados),
        mes: comparativoMensal(hoje, dados),
        hoje,
        carregou: c.dias && c.atividades,
      }),
    );
    const diasComTreino = dados.dias.filter((d) => d.estresse > 0 || d.qtdAtividades > 0).map((d) => d.data);
    const metaPesoAtiva = dados.metasPeso.find((m) => m.status === 'ativa') ?? null;
    const pesos = dados.pesagens.map((p) => ({ data: p.data, kg: p.pesoKg }));
    const metaPeso = metaPesoAtiva ? { dataAlvo: metaPesoAtiva.dataAlvo, kg: metaPesoAtiva.pesoAlvoKg } : null;
    grafico.replaceChildren(blocoGrafico({
      serie: serieComPlano,
      carregou: planoPronto,
      hoje,
      treinoDoDia,
      esportesDoDia,
      previstoDoDia,
      planejadoHoje: temTreinoPlanejadoHoje(dados, hoje),
      pesos,
      metaPeso,
      bemEstar: dados.bemEstar,
      metaPassos: validarMetaPassos(dados.preferencias?.metaPassos) ?? META_PASSOS_PADRAO,
      prontidaoHoje: prontidaoDeHoje({
        bemEstar: dados.bemEstar,
        hoje,
        forma: serieHoje.length > 0 ? serieHoje[serieHoje.length - 1].forma : null,
        diasTreinandoSeguidos: descansoERecuperacao(diasComTreino, hoje).diasTreinandoSeguidos,
      }),
      // clicar num dia com atividade abre a atividade (ou um modal para escolher, se houver mais de uma)
      aoClicarDia: (data) => abrirAtividadeDoDia(data, dados.atividades),
      diaClicavel: (data) => dados.atividades.some((a) => a.data === data),
    }));
    linha.replaceChildren(
      blocoAtividades({ atividades: dados.ultimas, carregou: c.ultimas }),
      blocoPeso({ pesagens: dados.pesagens, meta: metaPesoAtiva, hoje, carregou: c.pesagens && c.metasPeso }),
      blocoRegistroDePeso({ pesagens: dados.pesagens, hoje, carregou: c.pesagens }),
    );
  }
  desenhar();

  // Clima de agora (uma busca por visita; o botão do card repete a busca por clique, que o navegador aceita melhor)
  function buscarClima() {
    return climaAgoraDoUsuario().then(({ clima, motivo }) => {
      if (!ativa) return;
      dados.clima = clima;
      dados.climaMotivo = motivo;
      desenhar();
    });
  }
  buscarClima();

  // Cada assinatura guarda seu pedaço dos dados em `chave` e marca `flag` como carregado (um erro conta como
  // "carregado, vazio").
  const ouvir = (chave, flag, assinar) =>
    assinar(
      (lista) => {
        dados[chave] = lista;
        dados.carregou[flag] = true;
        if (chave === 'dias') pedirReconstrucaoSeVazio(lista);
        desenhar();
      },
      () => {
        dados.carregou[flag] = true;
        desenhar();
      },
    );

  const cancelar = [
    ouvir('dias', 'dias', (ok, erro) => observarEstresseDiario(sessao.uid, ok, erro)),
    ouvir('ultimas', 'ultimas', (ok, erro) => observarUltimasAtividades(sessao.uid, 5, ok, erro)),
    ouvir('atividades', 'atividades', (ok, erro) => observarAtividadesDesde(sessao.uid, desdeHistorico, ok, erro)),
    ouvir('treinos', 'treinos', (ok, erro) => observarTreinos(sessao.uid, desdeHistorico, ok, erro)),
    ouvir('configs', 'configs', (ok, erro) => observarConfigs(sessao.uid, ok, erro)),
    ouvir('pesagens', 'pesagens', (ok, erro) => observarPesagens(sessao.uid, ok, erro)),
    ouvir('metasPeso', 'metasPeso', (ok, erro) => observarMetasPeso(sessao.uid, ok, erro)),
    ouvir('bemEstar', 'bemEstar', (ok, erro) => observarBemEstar(sessao.uid, somarDias(hoje, -DIAS_DO_BEM_ESTAR), ok, erro)),
    ouvir('metasProgressao', 'metasProgressao', (ok, erro) => observarMetasProgressao(sessao.uid, ok, erro)),
    // o objetivo anual precisa das atividades desde 1º de janeiro (e a semana pode começar no ano anterior)
    ouvir('atividadesAno', 'atividadesAno', (ok, erro) => observarAtividadesParaProgressao(sessao.uid, hoje.slice(0, 4) + '-01-01' < segunda ? hoje.slice(0, 4) + '-01-01' : segunda, ok, erro)),
    ouvir('provas', 'provas', (ok, erro) => observarProvas(sessao.uid, hoje, ok, erro)),
    ouvir('metasCondicionamento', 'metasCondicionamento', (ok, erro) => observarMetasCondicionamento(sessao.uid, ok, erro)),
    observarCalibracaoDoUsuario(sessao.uid, ({ efetiva, preferencias }) => {
      dados.preferencias = preferencias;
      dados.calibracao = efetiva;
      dados.carregou.calibracao = true;
      desenhar();
    }),
  ];

  return () => {
    ativa = false;
    cancelar.forEach((fn) => fn());
  };
}
