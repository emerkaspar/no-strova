import { describe, expect, it } from 'vitest';
import { atividadeParaConector, resumoDasVoltas, semanasDeTreino, simularPlano } from './conectorClaude.js';
import { somarDias } from './forma.js';

const hoje = '2026-12-07'; // segunda-feira
const configs = [{ vigenteDesde: '2020-01-01', fcMax: 190, fcRepouso: 50, lthr: 170, sexo: 'masculino', pesoKg: 75 }];
// 8 semanas de 300 de carga (terça, quinta e sábado)
const realizado = Array.from({ length: 8 }, (_, i) => somarDias(hoje, -7 * (i + 1))).flatMap((seg) =>
  [1, 3, 5].map((d) => ({ data: somarDias(seg, d), estresse: 100 })),
);
const leve = (data, min = 60) => ({
  data,
  esporte: 'ciclismo',
  nome: 'Base aeróbica',
  foco: 'resistencia',
  passos: [{ tipo: 'bloco', papel: 'principal', duracaoS: min * 60, zona: 'Z2' }],
});
const forte = (data) => ({
  data,
  esporte: 'ciclismo',
  nome: 'Limiar',
  foco: 'resistencia', // o foco "leve" não esconde o tempo em Z4
  passos: [{ tipo: 'serie', repeticoes: 3, esforco: { duracaoS: 600, zona: 'Z4' }, recuperacao: { duracaoS: 300, zona: 'Z1' } }],
});
const simular = (treinos, extra = {}) => simularPlano({ treinos, hoje, realizado, planejados: [], configs, ...extra });

describe('simularPlano', () => {
  it('aceita uma semana dentro das regras, sem alertas, e projeta a forma', () => {
    const r = simular([leve('2026-12-08'), leve('2026-12-10'), leve('2026-12-12', 90)]);
    expect(r.valido).toBe(true);
    expect(r.alertas).toEqual([]);
    expect(r.cargaDeReferencia).toBe(300);
    expect(r.itens[0].estresse).toBeGreaterThan(0);
    expect(r.projecao.at(-1).condicionamento).toBeGreaterThan(0);
  });

  it('recusa formato inválido e data passada', () => {
    const r = simular([{ ...leve('2026-12-01'), passos: [] }]);
    expect(r.valido).toBe(false);
    expect(r.erros.join(' ')).toContain('data');
  });

  it('alerta carga alta, intensos colados, dia fora da agenda e tempo estourado', () => {
    const r = simular([forte('2026-12-08'), forte('2026-12-09'), leve('2026-12-11', 240), leve('2026-12-12', 240)], {
      preferencias: { diasTreino: [1, 2, 5], minutosPorDia: { 5: 60 }, horasSemana: 5 },
    });
    const texto = r.alertas.join('\n');
    expect(texto).toContain('48 h');
    expect(texto).toContain('acima do teto');
    expect(texto).toContain('não é um dos seus dias');
    expect(texto).toContain('60 min disponíveis');
    expect(texto).toContain('que você informou');
  });

  it('avisa quando o dia já tem treino', () => {
    const planejados = [{ data: '2026-12-08', status: 'planejado', duracaoMin: 60, zona: 'Z2', esporte: 'ciclismo' }];
    expect(simular([leve('2026-12-08')], { planejados }).alertas.join()).toContain('já existe treino');
  });
});

describe('resumos', () => {
  it('não leva campos fora da lista de permissão nem notas livres', () => {
    const a = atividadeParaConector({ id: 'a', data: hoje, userId: 'u', rota: [1], melhor5kS: 1200, feedback: { sensacao: 2, notas: 'segredo' } });
    expect(a).toEqual({ id: 'a', data: hoje, melhor5kS: 1200, feedback: { sensacao: 2 } });
  });

  it('soma as semanas e resume as voltas', () => {
    const s = semanasDeTreino([{ data: hoje, esporte: 'ciclismo', duracaoS: 3600, distanciaM: 30000, hrss: 60 }], { hoje, semanas: 2 });
    expect(s).toHaveLength(2);
    expect(s[1]).toMatchObject({ emAndamento: true, horas: 1, km: 30, hrss: 60 });
    const [volta] = resumoDasVoltas([{ iniS: 0, fimS: 120 }], { t: [0, 60, 120], dist: [0, 0.5, 1], fc: [120, 140, 160] });
    expect(volta).toMatchObject({ distanciaKm: 1, velocidadeKmh: 30, fcMedia: 140, fcMax: 160 });
  });
});
