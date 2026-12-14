/**
 * Equipamentos do atleta: bicicletas, tênis, outros e as peças/acessórios ligados a eles. Uso (km e horas), padrão por
 * esporte e quando revisar ou trocar. Funções puras, sem Firebase e sem DOM.
 *
 * A atividade aponta só para o equipamento principal (`equipamentoId`). As peças herdam o uso dele nos períodos em que
 * estiveram instaladas: `instalacoes: [{ paiId, de, ate }]`, com `de` incluído e `ate` excluído (no dia da troca, as
 * atividades contam para a peça nova).
 */
import { ESPORTES } from './atividade.js';
import { modalidadesDoEsporte } from './modalidades.js';
import { dataIsoValida } from './usuarios.js';

export const CATEGORIAS_EQUIPAMENTO = Object.freeze({
  bike: { rotulo: 'Bicicleta', esporte: ESPORTES.CICLISMO, sugestao: { km: 5000, meses: 12 } },
  tenis: { rotulo: 'Tênis', esporte: ESPORTES.CORRIDA, sugestao: { km: 600 } },
  outro: { rotulo: 'Outro equipamento', esporte: null, sugestao: {} },
  peca: { rotulo: 'Peça ou acessório', esporte: null, sugestao: {} },
});

/** Tipos de peça com os limites sugeridos (o usuário muda à vontade). */
export const TIPOS_DE_PECA = Object.freeze({
  corrente: { rotulo: 'Corrente', sugestao: { km: 3000 } },
  cassete: { rotulo: 'Cassete traseiro', sugestao: { km: 9000 } },
  coroas: { rotulo: 'Coroas / pedivela', sugestao: { km: 15000 } },
  pneuDianteiro: { rotulo: 'Pneu dianteiro', sugestao: { km: 5000 } },
  pneuTraseiro: { rotulo: 'Pneu traseiro', sugestao: { km: 3500 } },
  selante: { rotulo: 'Selante', sugestao: { meses: 4 } },
  pastilhas: { rotulo: 'Pastilhas / sapatas de freio', sugestao: { km: 2000 } },
  discos: { rotulo: 'Discos de freio', sugestao: { km: 10000 } },
  cabos: { rotulo: 'Cabos e conduítes', sugestao: { meses: 12 } },
  fitaGuidao: { rotulo: 'Fita de guidão', sugestao: { meses: 12 } },
  rodas: { rotulo: 'Rodas', sugestao: { meses: 12 } },
  pedais: { rotulo: 'Pedais', sugestao: { meses: 12 } },
  taquinhos: { rotulo: 'Taquinhos', sugestao: { km: 5000 } },
  suspensao: { rotulo: 'Suspensão', sugestao: { horas: 100 } },
  selim: { rotulo: 'Selim', sugestao: {} },
  computador: { rotulo: 'Ciclocomputador / GPS', sugestao: {} },
  sensor: { rotulo: 'Sensor / medidor de potência', sugestao: {} },
  luz: { rotulo: 'Iluminação', sugestao: {} },
  capacete: { rotulo: 'Capacete', sugestao: { meses: 36 } },
  outro: { rotulo: 'Outra peça ou acessório', sugestao: {} },
});

export const LIMITES_EQUIPAMENTO = Object.freeze({
  porUsuario: 200,
  nomeMax: 60,
  textoMax: 40,
  observacoesMax: 500,
  manutencoesMax: 100,
  instalacoesMax: 50,
  km: 500000,
  horas: 50000,
  meses: 240,
});

/** A partir desta fração do limite o item está "perto" de vencer. */
export const FRACAO_PERTO = 0.9;

export function ehPeca(equipamento) {
  return equipamento?.categoria === 'peca';
}

/** Este equipamento pode ser o de uma atividade deste esporte? Peça nunca pode. */
export function combinaComEsporte(equipamento, esporte) {
  if (!equipamento || ehPeca(equipamento)) return false;
  if (equipamento.categoria === 'outro') return true;
  return CATEGORIAS_EQUIPAMENTO[equipamento.categoria]?.esporte === esporte;
}

/** Só bicicleta e tênis têm esporte próprio, então só eles podem ser o padrão. */
export function podeSerPadrao(categoria) {
  return Boolean(CATEGORIAS_EQUIPAMENTO[categoria]?.esporte);
}

export function sugestaoDeLimites(categoria, tipo) {
  const s = categoria === 'peca' ? TIPOS_DE_PECA[tipo]?.sugestao : CATEGORIAS_EQUIPAMENTO[categoria]?.sugestao;
  return { km: s?.km ?? null, horas: s?.horas ?? null, meses: s?.meses ?? null };
}

/** Número digitado ("1.234,5" ou 1234.5). Vazio vira `null`; texto que não é número vira `NaN`. */
function numeroOpcional(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (typeof valor === 'number') return valor;
  const texto = String(valor).trim();
  if (texto === '') return null;
  return Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
}

function textoLimpo(valor) {
  return typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim() : '';
}

/**
 * Valida o cadastro (criação ou edição). `contarDesde` é o dia a partir do qual as atividades somam; `inicialKm` e
 * `inicialHoras` são o uso anterior a esse dia (na peça, `contarDesde` é a data de instalação).
 * @returns {{ valido: boolean, erros: string[], valores: object|null }}
 */
export function validarEquipamento(entrada, { hoje }) {
  const e = entrada ?? {};
  const erros = [];
  const categoria = e.categoria;
  if (!CATEGORIAS_EQUIPAMENTO[categoria]) erros.push('Escolha a categoria do equipamento.');
  const tipo = categoria === 'peca' ? e.tipo : null;
  if (categoria === 'peca' && !TIPOS_DE_PECA[tipo]) erros.push('Escolha o tipo da peça ou acessório.');

  const nome = textoLimpo(e.nome);
  if (nome.length < 2 || nome.length > LIMITES_EQUIPAMENTO.nomeMax) erros.push(`Informe o nome (2 a ${LIMITES_EQUIPAMENTO.nomeMax} caracteres).`);
  const marca = textoLimpo(e.marca);
  const modelo = textoLimpo(e.modelo);
  if (marca.length > LIMITES_EQUIPAMENTO.textoMax || modelo.length > LIMITES_EQUIPAMENTO.textoMax) {
    erros.push(`Marca e modelo podem ter até ${LIMITES_EQUIPAMENTO.textoMax} caracteres.`);
  }
  const observacoes = typeof e.observacoes === 'string' ? e.observacoes.trim() : '';
  if (observacoes.length > LIMITES_EQUIPAMENTO.observacoesMax) erros.push(`As observações podem ter até ${LIMITES_EQUIPAMENTO.observacoesMax} caracteres.`);

  const contarDesde = e.contarDesde || hoje;
  if (!dataIsoValida(contarDesde)) erros.push('Data inicial inválida.');
  else if (contarDesde > hoje) erros.push('A data inicial não pode estar no futuro.');
  const adquiridoEm = e.adquiridoEm || null;
  if (adquiridoEm !== null && (!dataIsoValida(adquiridoEm) || adquiridoEm > hoje)) erros.push('Data de aquisição inválida.');

  const numero = (valor, rotulo, maximo, { minimo = 0, inteiro = false } = {}) => {
    const n = numeroOpcional(valor);
    if (n === null) return null;
    if (!Number.isFinite(n) || n < minimo || n > maximo || (inteiro && !Number.isInteger(n))) {
      erros.push(`${rotulo} inválido.`);
      return null;
    }
    return n;
  };
  const inicialKm = numero(e.inicialKm, 'Km já rodados', LIMITES_EQUIPAMENTO.km) ?? 0;
  const inicialHoras = numero(e.inicialHoras, 'Horas já usadas', LIMITES_EQUIPAMENTO.horas) ?? 0;
  const limites = {
    km: numero(e.limites?.km, 'Limite de km', LIMITES_EQUIPAMENTO.km, { minimo: 1 }),
    horas: numero(e.limites?.horas, 'Limite de horas', LIMITES_EQUIPAMENTO.horas, { minimo: 1 }),
    meses: numero(e.limites?.meses, 'Limite de meses', LIMITES_EQUIPAMENTO.meses, { minimo: 1, inteiro: true }),
  };

  // tipo do equipamento (bike de estrada, tênis de trilha…) e as modalidades de que ele é o padrão
  const doEsporte = modalidadesDoEsporte(CATEGORIAS_EQUIPAMENTO[categoria]?.esporte);
  const modalidade = e.modalidade || null;
  if (modalidade !== null && !doEsporte.includes(modalidade)) erros.push('Modalidade inválida para esse equipamento.');
  const padraoDe = [...new Set(Array.isArray(e.padraoDe) ? e.padraoDe : [])];
  if (padraoDe.some((m) => !doEsporte.includes(m))) erros.push('Padrão de modalidade inválido para esse equipamento.');

  if (erros.length > 0) return { valido: false, erros, valores: null };
  return {
    valido: true,
    erros,
    valores: { categoria, tipo, nome, marca, modelo, observacoes, contarDesde, adquiridoEm, inicialKm, inicialHoras, limites, modalidade, padraoDe },
  };
}

/** A instalação em vigor da peça (sem data de remoção), ou `null`. */
export function instalacaoAtual(peca) {
  return (peca?.instalacoes ?? []).find((i) => !i.ate) ?? null;
}

/** A atividade soma no uso deste equipamento? */
export function atividadeContaPara(equipamento, atividade) {
  const { equipamentoId, data } = atividade ?? {};
  if (!equipamentoId || typeof data !== 'string') return false;
  if (equipamento.contarDesde && data < equipamento.contarDesde) return false;
  if (!ehPeca(equipamento)) return equipamentoId === equipamento.id;
  return (equipamento.instalacoes ?? []).some((i) => i.paiId === equipamentoId && data >= i.de && (!i.ate || data < i.ate));
}

function somar(equipamento, atividades, filtro) {
  let metros = 0;
  let segundos = 0;
  let total = 0;
  for (const a of atividades ?? []) {
    if (!atividadeContaPara(equipamento, a) || (filtro && !filtro(a))) continue;
    metros += a.distanciaM ?? 0;
    segundos += a.tempoMovimentoS ?? a.duracaoS ?? 0;
    total += 1;
  }
  return { km: metros / 1000, horas: segundos / 3600, atividades: total };
}

/** Uso total: o que já tinha no cadastro mais as atividades. */
export function usoDoEquipamento(equipamento, atividades) {
  const u = somar(equipamento, atividades);
  return { km: (equipamento.inicialKm ?? 0) + u.km, horas: (equipamento.inicialHoras ?? 0) + u.horas, atividades: u.atividades };
}

/** Meses completos entre duas datas yyyy-mm-dd. */
export function mesesCompletos(de, ate) {
  if (!dataIsoValida(de) || !dataIsoValida(ate) || ate < de) return 0;
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

export function ultimaManutencao(equipamento) {
  return (equipamento?.manutencoes ?? []).reduce((maior, m) => (!maior || m.data > maior.data ? m : maior), null);
}

/** Desde quando o usuário está com o equipamento (aquisição ou, sem ela, o início da contagem). */
export function comOUsuarioDesde(equipamento) {
  return equipamento.adquiridoEm || equipamento.contarDesde || null;
}

/**
 * Quanto falta para revisar ou trocar. Conta desde a última revisão registrada (atividades de dias depois dela); sem
 * revisão, vale o uso total.
 * @returns {{ estado: 'semLimite'|'ok'|'perto'|'vencido', ciclo: string, itens: Array<{ medida: 'km'|'horas'|'meses', atual: number, limite: number, fracao: number }> }}
 */
export function situacaoDeRevisao(equipamento, atividades, hoje) {
  const ultima = ultimaManutencao(equipamento);
  const uso = ultima ? somar(equipamento, atividades, (a) => a.data > ultima.data) : usoDoEquipamento(equipamento, atividades);
  const inicio = ultima?.data ?? comOUsuarioDesde(equipamento);
  const atual = { km: uso.km, horas: uso.horas, meses: inicio ? mesesCompletos(inicio, hoje) : 0 };
  const itens = ['km', 'horas', 'meses']
    .filter((medida) => equipamento.limites?.[medida] > 0)
    .map((medida) => ({ medida, atual: atual[medida], limite: equipamento.limites[medida], fracao: atual[medida] / equipamento.limites[medida] }));
  const pior = Math.max(0, ...itens.map((i) => i.fracao));
  const estado = itens.length === 0 ? 'semLimite' : pior >= 1 ? 'vencido' : pior >= FRACAO_PERTO ? 'perto' : 'ok';
  return { estado, ciclo: ultima?.data ?? 'inicio', itens };
}

/**
 * Id do equipamento padrão para uma atividade nova, ou `null` se não há padrão que valha nessa data. O padrão da
 * modalidade (`padraoDe`) vence o padrão geral do esporte (`padrao`).
 * @param {any[]} equipamentos
 * @param {string} esporte
 * @param {string} data
 * @param {string|null} [modalidade]
 */
export function equipamentoPadraoPara(equipamentos, esporte, data, modalidade = null) {
  const validos = (equipamentos ?? []).filter(
    (e) =>
      podeSerPadrao(e.categoria) &&
      combinaComEsporte(e, esporte) &&
      (!e.aposentadoEm || data < e.aposentadoEm) &&
      (!e.contarDesde || data >= e.contarDesde),
  );
  const escolhido = validos.find((e) => modalidade && e.padraoDe?.includes(modalidade)) ?? validos.find((e) => e.padrao === true);
  return escolhido?.id ?? null;
}
