/**
 * Modalidade: a divisão dentro do esporte (estrada, gravel, MTB, indoor; rua, trilha, esteira). Decide o equipamento
 * padrão de cada atividade e alimenta o painel de uso. Funções puras.
 */
import { ESPORTES } from './atividade.js';

export const MODALIDADES = Object.freeze({
  estrada: { rotulo: 'Estrada', esporte: ESPORTES.CICLISMO },
  gravel: { rotulo: 'Gravel', esporte: ESPORTES.CICLISMO },
  mtb: { rotulo: 'MTB', esporte: ESPORTES.CICLISMO },
  indoor: { rotulo: 'Indoor / rolo', esporte: ESPORTES.CICLISMO },
  rua: { rotulo: 'Rua', esporte: ESPORTES.CORRIDA },
  trilha: { rotulo: 'Trilha', esporte: ESPORTES.CORRIDA },
  esteira: { rotulo: 'Esteira', esporte: ESPORTES.CORRIDA },
});

/** Principal de quem ainda não escolheu. */
export const MODALIDADE_PRINCIPAL_INICIAL = Object.freeze({ [ESPORTES.CICLISMO]: 'estrada', [ESPORTES.CORRIDA]: 'rua' });

/** Os ids das modalidades de um esporte (vazio em "outro"). */
export function modalidadesDoEsporte(esporte) {
  return Object.keys(MODALIDADES).filter((id) => MODALIDADES[id].esporte === esporte);
}

export function modalidadeValida(id, esporte) {
  return Object.hasOwn(MODALIDADES, id) && MODALIDADES[id].esporte === esporte;
}

/** A modalidade principal do usuário no esporte, ou `null` se o esporte não tem modalidades. */
export function modalidadePrincipal(principais, esporte) {
  const escolhida = principais?.[esporte];
  return modalidadeValida(escolhida, esporte) ? escolhida : (MODALIDADE_PRINCIPAL_INICIAL[esporte] ?? null);
}

// a ordem importa: "indoor" e "virtual" vêm antes de "road" (um pedal virtual em estrada é indoor)
const PISTAS = Object.freeze({
  [ESPORTES.CICLISMO]: [
    ['indoor', /indoor|spin|virtual|trainer/],
    ['mtb', /mountain|mtb|downhill|enduro/],
    ['gravel', /gravel|cyclocross/],
    ['estrada', /(?<!off)road|estrada/],
  ],
  [ESPORTES.CORRIDA]: [
    ['esteira', /treadmill|indoor|virtual/],
    ['trilha', /trail|trilha/],
    ['rua', /(?<!off)road|street|track/],
  ],
});

/**
 * Modalidade indicada pelo arquivo ou pelo serviço de origem: `sub_sport` do FIT ("mountain", "gravel_cycling"), o tipo
 * do GPX ou o tipo do intervals.icu ("MountainBikeRide"). Genérico ("cycling", "Ride") não diz nada: `null`.
 */
export function modalidadeDoArquivo(esporte, textos) {
  const pistas = PISTAS[esporte];
  if (!pistas) return null;
  const limpos = (textos ?? []).filter((t) => typeof t === 'string').map((t) => t.toLowerCase().replace(/[^a-z]/g, ''));
  for (const [id, padrao] of pistas) if (limpos.some((t) => padrao.test(t))) return id;
  return null;
}

/**
 * Uso por modalidade num período: quantidade, distância, tempo, carga (HRSS), equipamentos usados e os mesmos totais mês a mês.
 * A lista vem da modalidade com mais tempo para a com menos; atividades sem modalidade ficam com `id: null`.
 * @param {Array<object>} atividades
 * @param {{ esporte: string, de?: string|null }} filtro
 */
export function resumoPorModalidade(atividades, { esporte, de = null }) {
  const porId = new Map();
  for (const a of atividades ?? []) {
    if (a.esporte !== esporte || typeof a.data !== 'string' || (de && a.data < de)) continue;
    const id = modalidadeValida(a.modalidade, esporte) ? a.modalidade : null;
    let linha = porId.get(id);
    if (!linha) {
      linha = { id, rotulo: id ? MODALIDADES[id].rotulo : 'Sem modalidade', atividades: 0, distanciaKm: 0, horas: 0, hrss: 0, equipamentos: {}, meses: {} };
      porId.set(id, linha);
    }
    const horas = (a.tempoMovimentoS ?? a.duracaoS ?? 0) / 3600;
    const km = (a.distanciaM ?? 0) / 1000;
    const mes = (linha.meses[a.data.slice(0, 7)] ??= { atividades: 0, distanciaKm: 0, horas: 0, hrss: 0 });
    for (const alvo of [linha, mes]) {
      alvo.atividades += 1;
      alvo.distanciaKm += km;
      alvo.horas += horas;
      alvo.hrss += a.hrss ?? 0;
    }
    if (a.equipamentoId) linha.equipamentos[a.equipamentoId] = (linha.equipamentos[a.equipamentoId] ?? 0) + km;
  }
  return [...porId.values()].sort((x, y) => y.horas - x.horas);
}
