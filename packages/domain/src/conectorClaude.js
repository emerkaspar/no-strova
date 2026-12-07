/**
 * Conector do Claude: os resumos que o assistente lê e a conferência dos treinos que ele propõe. Funções puras, sem Firebase
 * e sem DOM. Nada daqui devolve nome, e-mail, notas livres nem coordenadas GPS.
 */
import { cargaBaseSemanal } from './ia.js';
import { diasEntre, somarDias } from './forma.js';
import { estresseDoTreino, serieComProjecao, validarTreinoPlanejado } from './planejamento.js';
import { REGRAS_SUGESTAO } from './sugestaoTreinos.js';
import { inicioDaSemana } from './semana.js';
import { FOCOS, tempoPorZona, treinoPlanejadoDoModelo, validarTreinoEstruturado } from './treinosEstruturados.js';
import { dataIsoValida } from './usuarios.js';
import { zonasGuardadas } from './zonasDaAtividade.js';

export const LIMITES_PROPOSTA = Object.freeze({
  treinos: 40,
  diasAFrente: 180,
  /** Aumento semanal de carga aceito sem alerta. */
  aumentoSemanal: 1.1,
  /** Duração do dia aceita sem alerta, sobre o tempo disponível. */
  folgaDoDia: 1.2,
  /** Segundos em Z4 + Z5 a partir dos quais o treino conta como intenso, seja qual for o foco informado. */
  intensoZ4Z5S: 8 * 60,
});

const NOMES = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const um = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const br = (iso) => iso.split('-').reverse().join('/');
/** 0 = segunda, como em `preferencias.diasTreino`. */
const diaDaSemanaSeg = (iso) => diasEntre(inicioDaSemana(iso), iso);

const CAMPOS_DA_ATIVIDADE = [
  'id', 'data', 'esporte', 'titulo', 'origem', 'duracaoS', 'tempoMovimentoS', 'distanciaM', 'altimetriaM', 'fcMedia', 'fcMax',
  'zona', 'hrss', 'calorias', 'potenciaMediaW', 'potenciaMax20minW', 'trajetoId', 'testeLthr',
];

/**
 * Cópia da atividade só com os campos que o assistente pode ver (lista de permissão): os melhores esforços entram, e do
 * "Como foi?" só os números e as etiquetas (as notas livres ficam).
 */
export function atividadeParaConector(a) {
  const saida = {};
  for (const campo of CAMPOS_DA_ATIVIDADE) if (a?.[campo] !== undefined && a[campo] !== null) saida[campo] = a[campo];
  for (const [campo, v] of Object.entries(a ?? {})) if (/^melhor\d+kS$/.test(campo) && Number.isFinite(v)) saida[campo] = v;
  const zonas = zonasGuardadas(a);
  if (zonas) saida.tempoZonasS = zonas;
  if (a?.feedback && typeof a.feedback === 'object') {
    const { notas, ...resto } = a.feedback;
    saida.feedback = resto;
  }
  return saida;
}

/** Carga e volume semana a semana (segunda a domingo), da mais antiga à atual. Semana sem treino aparece zerada. */
export function semanasDeTreino(atividades, { hoje, semanas = 16 }) {
  const atual = inicioDaSemana(hoje);
  return Array.from({ length: semanas }, (_, i) => {
    const inicio = somarDias(atual, -7 * (semanas - 1 - i));
    const fim = somarDias(inicio, 6);
    const lista = (atividades ?? []).filter((a) => a.data >= inicio && a.data <= fim);
    const soma = (itens, campo) => itens.reduce((s, a) => s + (Number.isFinite(a[campo]) ? a[campo] : 0), 0);
    const zonas = [0, 0, 0, 0, 0];
    for (const a of lista) zonasGuardadas(a)?.forEach((s, z) => (zonas[z] += s));
    const porEsporte = {};
    for (const esporte of new Set(lista.map((a) => a.esporte))) {
      const doEsporte = lista.filter((a) => a.esporte === esporte);
      porEsporte[esporte] = { atividades: doEsporte.length, horas: um(soma(doEsporte, 'duracaoS') / 3600), km: um(soma(doEsporte, 'distanciaM') / 1000), hrss: Math.round(soma(doEsporte, 'hrss')) };
    }
    return {
      inicio,
      ...(inicio === atual ? { emAndamento: true } : {}),
      atividades: lista.length,
      horas: um(soma(lista, 'duracaoS') / 3600),
      km: um(soma(lista, 'distanciaM') / 1000),
      altimetriaM: Math.round(soma(lista, 'altimetriaM')),
      hrss: Math.round(soma(lista, 'hrss')),
      minutosNasZonas: zonas.map((s) => Math.round(s / 60)),
      porEsporte,
    };
  });
}

/** FC, distância e velocidade de cada volta, pela série detalhada (`t` em segundos, `dist` em km). */
export function resumoDasVoltas(voltas, serie) {
  if (!Array.isArray(voltas) || !serie?.t?.length) return [];
  return voltas.slice(0, 80).map((v, i) => {
    const indices = [];
    serie.t.forEach((t, k) => {
      if (t >= v.iniS && t <= v.fimS) indices.push(k);
    });
    const fc = indices.map((k) => serie.fc?.[k]).filter(Number.isFinite);
    const dist = indices.map((k) => serie.dist?.[k]).filter(Number.isFinite);
    const km = dist.length > 1 ? dist[dist.length - 1] - dist[0] : null;
    const duracaoS = Math.round(v.fimS - v.iniS);
    return {
      volta: i + 1,
      duracaoS,
      distanciaKm: km === null ? null : Math.round(km * 100) / 100,
      velocidadeKmh: km !== null && duracaoS > 0 ? um((km / duracaoS) * 3600) : null,
      fcMedia: fc.length ? Math.round(fc.reduce((s, x) => s + x, 0) / fc.length) : null,
      fcMax: fc.length ? Math.max(...fc) : null,
    };
  });
}

const intensoPorPassos = (passos, foco) => {
  if (FOCOS[foco]?.intensidade === 'alta') return true;
  const t = tempoPorZona(passos);
  return t.Z4 + t.Z5 >= LIMITES_PROPOSTA.intensoZ4Z5S;
};

/** Um treino já gravado no plano conta como intenso? */
export function treinoPlanejadoIntenso(t) {
  return Array.isArray(t?.passos) && t.passos.length ? intensoPorPassos(t.passos, null) : t?.zona === 'Z4' || t?.zona === 'Z5';
}

/**
 * Valida um treino proposto (`{ data, esporte, nome, foco, descricao, passos }`) e devolve o documento do treino planejado.
 */
export function prepararTreinoProposto(entrada, { hoje, nivel = 'intermediario' }) {
  const erros = [];
  const data = entrada?.data;
  if (!dataIsoValida(data) || data < hoje || data > somarDias(hoje, LIMITES_PROPOSTA.diasAFrente)) {
    erros.push(`A data deve ficar entre hoje (${hoje}) e ${LIMITES_PROPOSTA.diasAFrente} dias à frente, no formato yyyy-mm-dd.`);
  }
  if (entrada?.foco === 'recorde') erros.push('O foco "recorde" é exclusivo do botão "Zerar o trajeto".');
  const modelo = validarTreinoEstruturado({ ...entrada, nivel });
  if (!modelo.valido) erros.push(...modelo.erros);
  if (erros.length) return { valido: false, erros, valores: null, intenso: false };

  const planejado = validarTreinoPlanejado({ ...treinoPlanejadoDoModelo(modelo.valores, data), observacoes: modelo.valores.descricao });
  if (!planejado.valido) return { valido: false, erros: planejado.erros, valores: null, intenso: false };
  return { valido: true, erros: [], valores: planejado.valores, intenso: intensoPorPassos(modelo.valores.passos, modelo.valores.foco) };
}

/**
 * Confere uma proposta de treinos contra o que já foi feito e planejado. Formato inválido vira `erros` (nada é aceito);
 * as regras de segurança viram `alertas`, que o atleta precisa ver e confirmar.
 *
 * @param {{
 *   treinos: any[], hoje: string,
 *   realizado: Array<{ data: string, estresse: number }>, planejados: any[], configs: any[],
 *   preferencias?: any, provas?: Array<{ nome: string, data: string }>,
 *   fatorDeCarga?: number
 * }} ctx `planejados`: treinos do plano a partir de uns dias antes de hoje (sem os que a proposta substitui);
 *   `fatorDeCarga`: redução pedida pelo feedback e pelo sono (1 = nenhuma).
 */
export function simularPlano({ treinos, hoje, realizado, planejados, configs, preferencias = {}, provas = [], fatorDeCarga = 1 }) {
  const vazio = { itens: [], semanas: [], projecao: [], alertas: [], cargaDeReferencia: 0 };
  if (!Array.isArray(treinos) || treinos.length === 0 || treinos.length > LIMITES_PROPOSTA.treinos) {
    return { valido: false, erros: [`Envie de 1 a ${LIMITES_PROPOSTA.treinos} treinos.`], ...vazio };
  }
  const nivel = preferencias.nivelTreinos ?? 'intermediario';
  const preparados = treinos.map((t) => prepararTreinoProposto(t, { hoje, nivel }));
  const erros = preparados.flatMap((p, i) => p.erros.map((e) => `Treino ${i + 1} (${treinos[i]?.data ?? 'sem data'}): ${e}`));
  if (erros.length) return { valido: false, erros, ...vazio };

  const alertas = [];
  if (!configs?.length) alertas.push('Não há configuração de FC cadastrada: o estresse (HRSS) não pode ser estimado.');
  const novos = preparados
    .map((p) => ({ ...p.valores, status: 'planejado', intenso: p.intenso }))
    .sort((a, b) => a.data.localeCompare(b.data));
  const itens = novos.map((t) => ({ ...t, estresse: Math.round(estresseDoTreino(t, configs)) }));

  const doPlano = (planejados ?? []).filter((t) => t.status === 'planejado' || t.status === 'realizado');
  const futuros = doPlano.filter((t) => t.status === 'planejado' && t.data >= hoje);

  // tempo e dias disponíveis
  const diasTreino = Array.isArray(preferencias.diasTreino) ? preferencias.diasTreino : [];
  for (const t of itens) {
    const dia = diaDaSemanaSeg(t.data);
    if (diasTreino.length && !diasTreino.includes(dia)) alertas.push(`${br(t.data)}: ${NOMES[dia]} não é um dos seus dias de treino.`);
    const minutos = preferencias.minutosPorDia?.[String(dia)];
    if (minutos > 0 && t.duracaoMin > minutos * LIMITES_PROPOSTA.folgaDoDia) {
      alertas.push(`${br(t.data)}: o treino tem ${t.duracaoMin} min e você informou ${minutos} min disponíveis nesse dia.`);
    }
    if (futuros.some((p) => p.data === t.data)) alertas.push(`${br(t.data)}: já existe treino planejado nesse dia (seria um segundo treino).`);
    else if (itens.filter((o) => o.data === t.data).length > 1 && itens.find((o) => o.data === t.data) === t) alertas.push(`${br(t.data)}: a proposta tem mais de um treino nesse dia.`);
  }

  // treinos intensos: 48 h entre eles
  const intensos = [
    ...doPlano.filter(treinoPlanejadoIntenso).map((t) => ({ data: t.data, novo: false })),
    ...itens.filter((t) => t.intenso).map((t) => ({ data: t.data, novo: true })),
  ].sort((a, b) => a.data.localeCompare(b.data));
  for (let i = 1; i < intensos.length; i++) {
    const [a, b] = [intensos[i - 1], intensos[i]];
    if ((a.novo || b.novo) && diasEntre(a.data, b.data) < REGRAS_SUGESTAO.espacoEntreIntensos) {
      alertas.push(`Treinos intensos sem 48 h de intervalo: ${br(a.data)} e ${br(b.data)}.`);
    }
  }

  // carga semana a semana, com o teto subindo no máximo 10% sobre a semana anterior (nunca abaixo da referência)
  const base = cargaBaseSemanal(realizado, hoje) * fatorDeCarga;
  const referencia = Math.round(base);
  const inicios = [...new Set(itens.map((t) => inicioDaSemana(t.data)))].sort();
  let anterior = base;
  const semanas = inicios.map((inicio) => {
    const fim = somarDias(inicio, 6);
    const dentro = (d) => d >= inicio && d <= fim;
    const jaFeito = realizado.filter((d) => dentro(d.data) && d.data <= hoje).reduce((s, d) => s + d.estresse, 0);
    const jaPlanejado = futuros.filter((t) => dentro(t.data)).reduce((s, t) => s + estresseDoTreino(t, configs), 0);
    const daSemana = itens.filter((t) => dentro(t.data));
    const proposto = daSemana.reduce((s, t) => s + t.estresse, 0);
    const total = jaFeito + jaPlanejado + proposto;
    const teto = base > 0 ? Math.max(base, anterior) * LIMITES_PROPOSTA.aumentoSemanal : null;
    if (teto !== null) {
      if (total > teto) alertas.push(`Semana de ${br(inicio)}: carga de ${Math.round(total)}, acima do teto de ${Math.round(teto)} (10% sobre a referência).`);
      anterior = Math.min(total, teto);
    }
    const nIntensos = intensos.filter((t) => dentro(t.data)).length;
    if (nIntensos > REGRAS_SUGESTAO.maximoIntensosPorSemana) alertas.push(`Semana de ${br(inicio)}: ${nIntensos} treinos intensos (o recomendado é até ${REGRAS_SUGESTAO.maximoIntensosPorSemana}).`);
    const horas = (daSemana.reduce((s, t) => s + t.duracaoMin, 0) + futuros.filter((t) => dentro(t.data)).reduce((s, t) => s + (t.duracaoMin ?? 0), 0)) / 60;
    if (preferencias.horasSemana > 0 && horas > preferencias.horasSemana * LIMITES_PROPOSTA.aumentoSemanal) {
      alertas.push(`Semana de ${br(inicio)}: ${um(horas)} h planejadas, acima das ${preferencias.horasSemana} h que você informou.`);
    }
    return {
      inicio,
      jaFeito: Math.round(jaFeito),
      jaPlanejado: Math.round(jaPlanejado),
      proposto: Math.round(proposto),
      total: Math.round(total),
      teto: teto === null ? null : Math.round(teto),
      horasPlanejadas: um(horas),
      treinosIntensos: nIntensos,
    };
  });

  // projeção de condicionamento, fadiga e forma
  const ultimaData = itens[itens.length - 1].data;
  const serie = serieComProjecao({ realizado, treinos: [...futuros, ...itens], configs, hoje, ate: somarDias(ultimaData, 7) });
  const marcos = new Set([hoje, ...inicios.map((i) => somarDias(i, 6)), ...provas.map((p) => p.data), somarDias(ultimaData, 7)]);
  const projecao = serie
    .filter((d) => marcos.has(d.data))
    .map((d) => ({ data: d.data, condicionamento: um(d.fitness), fadiga: um(d.fadiga), forma: um(d.forma), ...(provas.some((p) => p.data === d.data) ? { prova: provas.find((p) => p.data === d.data).nome } : {}) }));
  const sobrecarga = serie.find((d) => d.data > hoje && d.forma < REGRAS_SUGESTAO.formaSobrecarga);
  if (sobrecarga) alertas.push(`A forma projetada cai para ${um(sobrecarga.forma)} em ${br(sobrecarga.data)} (risco de sobrecarga).`);

  return { valido: true, erros: [], itens, semanas, projecao, alertas: [...new Set(alertas)], cargaDeReferencia: referencia };
}
