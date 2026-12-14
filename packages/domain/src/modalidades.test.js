import { describe, expect, it } from 'vitest';
import { equipamentoPadraoPara, validarEquipamento } from './equipamentos.js';
import { modalidadeDoArquivo, modalidadePrincipal, resumoPorModalidade } from './modalidades.js';

const hoje = '2026-12-14';

describe('modalidadeDoArquivo', () => {
  it('reconhece os nomes do FIT, do GPX e do intervals.icu', () => {
    expect(modalidadeDoArquivo('ciclismo', ['mountain', 'cycling'])).toBe('mtb');
    expect(modalidadeDoArquivo('ciclismo', ['gravel_cycling'])).toBe('gravel');
    expect(modalidadeDoArquivo('ciclismo', ['road'])).toBe('estrada');
    expect(modalidadeDoArquivo('ciclismo', ['VirtualRide'])).toBe('indoor');
    expect(modalidadeDoArquivo('corrida', ['TrailRun'])).toBe('trilha');
    expect(modalidadeDoArquivo('corrida', [null, 'treadmill'])).toBe('esteira');
  });

  it('genérico ou esporte sem modalidade não decide', () => {
    expect(modalidadeDoArquivo('ciclismo', ['generic', 'cycling', 'Ride', 'offroad'])).toBeNull();
    expect(modalidadeDoArquivo('outro', ['road'])).toBeNull();
  });

  it('principal cai na inicial quando não foi escolhida ou é de outro esporte', () => {
    expect(modalidadePrincipal({ ciclismo: 'mtb' }, 'ciclismo')).toBe('mtb');
    expect(modalidadePrincipal({ ciclismo: 'trilha' }, 'ciclismo')).toBe('estrada');
    expect(modalidadePrincipal(undefined, 'corrida')).toBe('rua');
    expect(modalidadePrincipal({}, 'outro')).toBeNull();
  });
});

describe('padrão por modalidade', () => {
  const estrada = { id: 'e', categoria: 'bike', padrao: true, padraoDe: ['estrada', 'indoor'] };
  const scott = { id: 's', categoria: 'bike', padrao: false, padraoDe: ['mtb'] };

  it('a bike da modalidade vence; sem ela, vale o padrão geral', () => {
    expect(equipamentoPadraoPara([estrada, scott], 'ciclismo', hoje, 'mtb')).toBe('s');
    expect(equipamentoPadraoPara([estrada, scott], 'ciclismo', hoje, 'indoor')).toBe('e');
    expect(equipamentoPadraoPara([estrada, scott], 'ciclismo', hoje, 'gravel')).toBe('e');
    expect(equipamentoPadraoPara([scott], 'ciclismo', hoje, 'gravel')).toBeNull();
  });

  it('valida o tipo e os padrões conforme o esporte do equipamento', () => {
    const r = validarEquipamento({ categoria: 'bike', nome: 'Scott', modalidade: 'mtb', padraoDe: ['mtb', 'mtb'] }, { hoje });
    expect(r.valores).toMatchObject({ modalidade: 'mtb', padraoDe: ['mtb'] });
    expect(validarEquipamento({ categoria: 'tenis', nome: 'Tênis', padraoDe: ['mtb'] }, { hoje }).valido).toBe(false);
  });
});

describe('resumoPorModalidade', () => {
  it('soma por modalidade e respeita o período', () => {
    const a = (data, modalidade, horas) => ({ data, esporte: 'ciclismo', modalidade, tempoMovimentoS: horas * 3600, distanciaM: 10000, hrss: 50, equipamentoId: 's' });
    const r = resumoPorModalidade([a('2026-11-01', 'mtb', 3), a('2026-12-01', 'mtb', 1), a('2026-12-02', undefined, 2), a('2025-01-01', 'gravel', 9)], { esporte: 'ciclismo', de: '2026-01-01' });
    expect(r.map((l) => [l.id, l.horas])).toEqual([['mtb', 4], [null, 2]]);
    expect(r[0]).toMatchObject({ atividades: 2, distanciaKm: 20, hrss: 100, equipamentos: { s: 20 }, meses: { '2026-11': { horas: 3 }, '2026-12': { horas: 1 } } });
  });
});
