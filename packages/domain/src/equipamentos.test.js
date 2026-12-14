import { describe, expect, it } from 'vitest';
import {
  combinaComEsporte,
  equipamentoPadraoPara,
  mesesCompletos,
  situacaoDeRevisao,
  usoDoEquipamento,
  validarEquipamento,
} from './equipamentos.js';

const hoje = '2026-12-14';
const bike = { id: 'b1', categoria: 'bike', contarDesde: '2026-01-01', inicialKm: 1000, inicialHoras: 40, padrao: true, limites: {} };
const cassete = {
  id: 'p1',
  categoria: 'peca',
  contarDesde: '2026-03-01',
  inicialKm: 0,
  inicialHoras: 0,
  limites: { km: 100 },
  instalacoes: [
    { paiId: 'b1', de: '2026-03-01', ate: '2026-06-01' },
    { paiId: 'b2', de: '2026-07-01', ate: null },
  ],
};
const pedal = (data, km, equipamentoId = 'b1') => ({ data, equipamentoId, distanciaM: km * 1000, tempoMovimentoS: 3600 });

describe('uso do equipamento', () => {
  it('soma o uso inicial e só as atividades a partir do início da contagem', () => {
    const uso = usoDoEquipamento(bike, [pedal('2025-12-31', 50), pedal('2026-02-01', 30), pedal('2026-02-02', 20, 'b2')]);
    expect(uso).toEqual({ km: 1030, horas: 41, atividades: 1 });
  });

  it('a peça conta só enquanto instalada, em cada bike por onde passou', () => {
    const uso = usoDoEquipamento(cassete, [
      pedal('2026-02-28', 10),
      pedal('2026-03-01', 20),
      pedal('2026-06-01', 30), // dia da remoção: não conta
      pedal('2026-07-01', 40, 'b2'),
      pedal('2026-08-01', 50, 'b1'),
    ]);
    expect(uso.km).toBe(60);
    expect(uso.atividades).toBe(2);
  });
});

describe('revisão', () => {
  it('avisa quando está perto e quando venceu', () => {
    expect(situacaoDeRevisao(cassete, [pedal('2026-03-02', 89)], hoje).estado).toBe('ok');
    expect(situacaoDeRevisao(cassete, [pedal('2026-03-02', 90)], hoje).estado).toBe('perto');
    expect(situacaoDeRevisao(cassete, [pedal('2026-03-02', 100)], hoje).estado).toBe('vencido');
  });

  it('a revisão zera a contagem', () => {
    const revisada = { ...cassete, manutencoes: [{ data: '2026-03-10' }] };
    const s = situacaoDeRevisao(revisada, [pedal('2026-03-02', 100), pedal('2026-03-10', 100), pedal('2026-03-11', 10)], hoje);
    expect(s).toMatchObject({ estado: 'ok', ciclo: '2026-03-10' });
    expect(s.itens[0].atual).toBe(10);
  });

  it('conta meses e devolve semLimite sem limites', () => {
    expect(mesesCompletos('2026-01-31', '2026-02-28')).toBe(0);
    expect(mesesCompletos('2025-12-14', hoje)).toBe(12);
    expect(situacaoDeRevisao({ ...bike, limites: { meses: 6 } }, [], hoje).estado).toBe('vencido');
    expect(situacaoDeRevisao(bike, [], hoje).estado).toBe('semLimite');
  });
});

describe('padrão e esporte', () => {
  it('só aplica o padrão do esporte, ativo e dentro do período', () => {
    expect(equipamentoPadraoPara([bike], 'ciclismo', hoje)).toBe('b1');
    expect(equipamentoPadraoPara([bike], 'corrida', hoje)).toBeNull();
    expect(equipamentoPadraoPara([bike], 'ciclismo', '2025-05-05')).toBeNull();
    expect(equipamentoPadraoPara([{ ...bike, aposentadoEm: '2026-05-01' }], 'ciclismo', hoje)).toBeNull();
  });

  it('peça nunca é o equipamento da atividade', () => {
    expect(combinaComEsporte(cassete, 'ciclismo')).toBe(false);
    expect(combinaComEsporte({ categoria: 'outro' }, 'corrida')).toBe(true);
  });
});

describe('validarEquipamento', () => {
  it('aceita números em pt-BR e assume hoje como início', () => {
    const r = validarEquipamento({ categoria: 'bike', nome: '  Specialized   de estrada ', inicialKm: '1.234,5', limites: { km: '3000' } }, { hoje });
    expect(r.valores).toMatchObject({ nome: 'Specialized de estrada', inicialKm: 1234.5, contarDesde: hoje, limites: { km: 3000, horas: null, meses: null } });
  });

  it('recusa peça sem tipo, data futura e número inválido', () => {
    const r = validarEquipamento({ categoria: 'peca', nome: 'X1', contarDesde: '2027-01-01', inicialKm: 'abc' }, { hoje });
    expect(r.valido).toBe(false);
    expect(r.erros).toHaveLength(3);
  });
});
