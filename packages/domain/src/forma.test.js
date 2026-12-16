import { describe, expect, it } from 'vitest';
import { calcularSerieForma } from './forma.js';
import { avaliarMeta, serieComProjecao } from './planejamento.js';

const treinos = [
  { data: '2026-11-09', estresse: 80 },
  { data: '2026-11-10', estresse: 100 },
];
const no = (serie, data) => serie.find((d) => d.data === data);

describe('calcularSerieForma com diaFeito', () => {
  const normal = calcularSerieForma(treinos, { ate: '2026-11-10' });

  it('o dia com treino feito já inclui o treino na Forma', () => {
    const hoje = no(calcularSerieForma(treinos, { ate: '2026-11-10', diaFeito: '2026-11-10' }), '2026-11-10');
    expect(hoje.forma).toBeCloseTo(hoje.fitness - hoje.fadiga, 10);
    expect(hoje.forma).toBeLessThan(no(normal, '2026-11-10').forma);
  });

  it('os outros dias não mudam', () => {
    const serie = calcularSerieForma(treinos, { ate: '2026-11-10', diaFeito: '2026-11-10' });
    expect(serie.slice(0, -1)).toEqual(normal.slice(0, -1));
  });

  it('sem treino no dia, nada muda', () => {
    const opcoes = { ate: '2026-11-11' };
    expect(calcularSerieForma(treinos, { ...opcoes, diaFeito: '2026-11-11' })).toEqual(calcularSerieForma(treinos, opcoes));
  });
});

describe('projeção com treino previsto', () => {
  const hoje = '2026-11-10';
  const treino = { data: '2026-11-11', status: 'planejado', esporte: 'ciclismo', duracaoMin: 90, zona: 'Z3', estresseManual: 120 };
  const serie = serieComProjecao({ realizado: treinos, treinos: [treino], configs: [], hoje, ate: '2026-11-12' });

  it('a Forma de amanhã já inclui o treino previsto', () => {
    const amanha = no(serie, '2026-11-11');
    expect(amanha.estresse).toBeGreaterThan(0);
    expect(amanha.forma).toBeCloseTo(amanha.fitness - amanha.fadiga, 10);
  });

  it('a meta mede a Forma com que se chega no dia', () => {
    const vespera = no(serie, hoje);
    const r = avaliarMeta(serie, { formaAlvo: 0, dataAlvo: '2026-11-11' }, hoje);
    expect(r.formaProjetada).toBeCloseTo(vespera.fitness - vespera.fadiga, 10);
  });
});
