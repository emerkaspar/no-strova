import { observarConsulta, lerConsulta } from '../core/db.js';

const EQUIPAMENTOS = 'equipamentos';

/** Equipamentos do usuário. Quem grava são as callables. Cancele o listener ao sair da tela. */
export function observarEquipamentos(uid, aoDados, aoErro) {
  return observarConsulta(EQUIPAMENTOS, { onde: [['userId', '==', uid]] }, aoDados, aoErro);
}

export function lerEquipamentos(uid) {
  return lerConsulta(EQUIPAMENTOS, { onde: [['userId', '==', uid]] });
}

/** Atividades ligadas a algum equipamento (base dos km e horas). Cancele o listener ao sair da tela. */
export function observarAtividadesComEquipamento(uid, aoDados, aoErro) {
  return observarConsulta(
    'atividades',
    { onde: [['userId', '==', uid], ['equipamentoId', '>', '']], ordenarPor: [['equipamentoId', 'asc']], limite: 10000 },
    aoDados,
    aoErro,
  );
}
