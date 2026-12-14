/**
 * Melhores esforços por distância (1, 5, 10, 20, 21,0975 e 40 km): o trecho contínuo mais rápido de uma atividade, medido
 * nas amostras do arquivo (distância acumulada ou coordenadas). Funções puras, sem Firebase e sem DOM.
 */
export const DISTANCIAS_DE_ESFORCO = Object.freeze({ umK: 1000, cincoK: 5000, dezK: 10000, vinteK: 20000, meia: 21097.5, quarentaK: 40000 });
/** Versão do cálculo gravada na atividade (`melhoresEsforcosEm`): mude para recalcular o histórico. A 2 acrescentou 1, 20, 21 e 40 km; a 3, a potência do ciclismo (`potenciaEstimada.js`); a 4, a temperatura e o clima (`clima.js`). */
export const VERSAO_DOS_ESFORCOS = 4;

/**
 * Esforços que cada esporte mostra: `id` (chave dos cartões e das medalhas), `campo` (onde o tempo fica na atividade), distância
 * em metros e rótulo. O 5 e o 10 km valem para os dois esportes; 1 km e meia maratona são da corrida; 20 e 40 km, do ciclismo.
 */
export const ESFORCOS_POR_ESPORTE = Object.freeze({
  corrida: Object.freeze([
    { id: 'melhor1k', campo: 'melhor1kS', metros: DISTANCIAS_DE_ESFORCO.umK, rotulo: '1 km' },
    { id: 'melhor5k', campo: 'melhor5kS', metros: DISTANCIAS_DE_ESFORCO.cincoK, rotulo: '5 km' },
    { id: 'melhor10k', campo: 'melhor10kS', metros: DISTANCIAS_DE_ESFORCO.dezK, rotulo: '10 km' },
    { id: 'melhor21k', campo: 'melhor21kS', metros: DISTANCIAS_DE_ESFORCO.meia, rotulo: 'meia maratona' },
  ]),
  ciclismo: Object.freeze([
    { id: 'melhor5k', campo: 'melhor5kS', metros: DISTANCIAS_DE_ESFORCO.cincoK, rotulo: '5 km' },
    { id: 'melhor10k', campo: 'melhor10kS', metros: DISTANCIAS_DE_ESFORCO.dezK, rotulo: '10 km' },
    { id: 'melhor20k', campo: 'melhor20kS', metros: DISTANCIAS_DE_ESFORCO.vinteK, rotulo: '20 km' },
    { id: 'melhor40k', campo: 'melhor40kS', metros: DISTANCIAS_DE_ESFORCO.quarentaK, rotulo: '40 km' },
  ]),
});

/** Esforços do esporte (lista vazia para "outro"). */
export const esforcosDoEsporte = (esporte) => ESFORCOS_POR_ESPORTE[esporte] ?? [];
/** Acima de 20 m/s (72 km/h) no trecho, o dado é tratado como falha de GPS e descartado. */
const VELOCIDADE_MAXIMA_MS = 20;

const RAIO_TERRA_M = 6371000;
const rad = (g) => (g * Math.PI) / 180;
export function haversineM(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Pontos (tempo em s, distância acumulada em m) crescentes. Usa a distância do arquivo quando a amostra tem; senão soma
 * os trechos entre coordenadas. Saltos impossíveis de GPS (mais de 25 m/s entre amostras) não somam distância.
 * @param {Array<{ t: number, dist?: number, lat?: number, lon?: number }>} amostras
 * @returns {Array<{ t: number, d: number }>}
 */
export function distanciaAcumulada(amostras) {
  const pontos = [];
  let d = 0;
  let anterior = null;
  for (const a of [...amostras].sort((x, y) => x.t - y.t)) {
    if (!Number.isFinite(a.t)) continue;
    if (Number.isFinite(a.dist)) {
      d = Math.max(d, a.dist);
    } else if (Number.isFinite(a.lat) && Number.isFinite(a.lon)) {
      if (anterior && Number.isFinite(anterior.lat)) {
        const trecho = haversineM(anterior.lat, anterior.lon, a.lat, a.lon);
        const dt = a.t - anterior.t;
        if (dt > 0 && trecho / dt <= 25) d += trecho;
      }
    } else {
      continue;
    }
    anterior = a;
    if (pontos.length === 0 || a.t > pontos[pontos.length - 1].t) pontos.push({ t: a.t, d });
  }
  return pontos;
}

/**
 * Menor tempo (s) para percorrer `metros` seguidos, com janela deslizante e interpolação no começo do trecho.
 * Null se a atividade é mais curta que a distância ou se o resultado é fisicamente impossível.
 * @param {Array<{ t: number, d: number }>} pontos de `distanciaAcumulada`
 */
export function melhorTempoNaDistancia(pontos, metros) {
  const n = pontos.length;
  if (n < 2 || pontos[n - 1].d - pontos[0].d < metros) return null;
  let melhor = Infinity;
  let i = 0;
  for (let j = 1; j < n; j++) {
    const alvo = pontos[j].d - metros;
    if (alvo < pontos[0].d) continue;
    while (i + 1 < j && pontos[i + 1].d <= alvo) i++;
    const a = pontos[i];
    const b = pontos[i + 1];
    const passo = b.d - a.d;
    const inicio = passo > 0 ? a.t + ((alvo - a.d) / passo) * (b.t - a.t) : a.t;
    const duracao = pontos[j].t - inicio;
    if (duracao > 0 && duracao < melhor) melhor = duracao;
  }
  if (!Number.isFinite(melhor) || metros / melhor > VELOCIDADE_MAXIMA_MS) return null;
  return Math.round(melhor);
}

/** Melhores tempos (segundos) de 1, 5, 10, 20, 21,0975 e 40 km de uma lista de amostras; null onde a atividade não chega à distância. */
export function melhoresEsforcos(amostras) {
  const pontos = distanciaAcumulada(amostras);
  const d = DISTANCIAS_DE_ESFORCO;
  return {
    melhor1kS: melhorTempoNaDistancia(pontos, d.umK),
    melhor5kS: melhorTempoNaDistancia(pontos, d.cincoK),
    melhor10kS: melhorTempoNaDistancia(pontos, d.dezK),
    melhor20kS: melhorTempoNaDistancia(pontos, d.vinteK),
    melhor21kS: melhorTempoNaDistancia(pontos, d.meia),
    melhor40kS: melhorTempoNaDistancia(pontos, d.quarentaK),
  };
}

/**
 * Melhor tempo de cada distância entre as atividades (o menor, não o maior; no empate fica a mais antiga).
 * @returns {Record<'melhor1k'|'melhor5k'|'melhor10k'|'melhor20k'|'melhor21k'|'melhor40k', { valor: number, atividade: any }|null>}
 */
export function melhoresEsforcosDasAtividades(atividades) {
  const melhorDe = (campo) => {
    let melhor = null;
    for (const a of atividades) {
      const v = a[campo];
      if (!Number.isFinite(v) || v <= 0) continue;
      if (melhor === null || v < melhor.valor || (v === melhor.valor && a.data < melhor.atividade.data)) melhor = { valor: v, atividade: a };
    }
    return melhor;
  };
  return {
    melhor1k: melhorDe('melhor1kS'),
    melhor5k: melhorDe('melhor5kS'),
    melhor10k: melhorDe('melhor10kS'),
    melhor20k: melhorDe('melhor20kS'),
    melhor21k: melhorDe('melhor21kS'),
    melhor40k: melhorDe('melhor40kS'),
  };
}

/** Ritmo médio (s por km) de um esforço: tempo ÷ distância. */
export function ritmoDoEsforco(tempoS, metros) {
  return Number.isFinite(tempoS) && tempoS > 0 ? Math.round((tempoS / metros) * 1000) : null;
}

/** Acima disso (km/h) o ponto é falha de GPS ou de sensor. */
const TETO_DE_VELOCIDADE_KMH = Object.freeze({ ciclismo: 110, corrida: 40 });
const LACUNA_MAXIMA_DA_VELOCIDADE_S = 30;
const JANELA_DA_DISTANCIA_S = 5;

/**
 * Maior velocidade da atividade (km/h, uma casa), ou null sem dado. Com velocidade no arquivo, vale a mediana de 3
 * amostras seguidas, para um ponto isolado errado não virar recorde; sem ela, a distância percorrida em 5 s ou mais.
 * @param {Array<{ t: number, vel?: number, dist?: number, lat?: number, lon?: number }>} amostras
 * @param {string} [esporte]
 */
export function velocidadeMaximaKmh(amostras, esporte) {
  const teto = TETO_DE_VELOCIDADE_KMH[esporte] ?? TETO_DE_VELOCIDADE_KMH.ciclismo;
  let maxima = 0;
  const considerar = (ms) => {
    const kmh = ms * 3.6;
    if (kmh > maxima && kmh <= teto) maxima = kmh;
  };
  const comVelocidade = amostras.filter((a) => Number.isFinite(a.t) && Number.isFinite(a.vel));
  if (comVelocidade.length >= 3) {
    for (let i = 1; i < comVelocidade.length - 1; i++) {
      if (comVelocidade[i + 1].t - comVelocidade[i - 1].t > LACUNA_MAXIMA_DA_VELOCIDADE_S) continue;
      considerar([comVelocidade[i - 1].vel, comVelocidade[i].vel, comVelocidade[i + 1].vel].sort((x, y) => x - y)[1]);
    }
  } else {
    const pontos = distanciaAcumulada(amostras);
    let i = 0;
    for (let j = 1; j < pontos.length; j++) {
      while (i + 1 < j && pontos[j].t - pontos[i + 1].t >= JANELA_DA_DISTANCIA_S) i++;
      const dt = pontos[j].t - pontos[i].t;
      if (dt >= JANELA_DA_DISTANCIA_S && dt <= LACUNA_MAXIMA_DA_VELOCIDADE_S) considerar((pontos[j].d - pontos[i].d) / dt);
    }
  }
  return maxima > 0 ? Math.round(maxima * 10) / 10 : null;
}
