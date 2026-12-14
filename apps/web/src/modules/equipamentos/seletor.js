import { combinaComEsporte, ehPeca, equipamentoPadraoPara } from '@no-strova/domain';
import { obterSessao } from '../../application/sessao.js';
import { lerEquipamentos } from '../../infrastructure/equipamentosRepo.js';
import { h } from '../../utils/dom.js';
import { hojeIso } from '../../utils/formatters.js';
import { listaSuspensa } from '../../utils/listaSuspensa.js';

const PADRAO = '__padrao__';

/**
 * Campo "Equipamento" dos formulários de atividade. Só aparece para quem tem equipamento cadastrado.
 *  - atividade nova (`novo: true`): começa em "Padrão", e `valor()` devolve `undefined` (o servidor aplica o padrão do
 *    esporte), `null` (nenhum) ou o id escolhido.
 *  - atividade existente: começa no equipamento dela; `mudou()` diz se o usuário trocou.
 *
 * @param {{ esporte: () => string, data?: () => string, novo?: boolean, atual?: string|null, modalidade?: () => string|null }} opcoes
 *   `esporte` vazio = ainda não se sabe; `modalidade` null = só o arquivo vai dizer
 */
export function campoEquipamento({ esporte, data = hojeIso, novo = false, atual = null, modalidade = () => null }) {
  let equipamentos = [];
  let escolhido = novo ? PADRAO : (atual ?? '');
  const lista = listaSuspensa({
    rotulo: 'Equipamento',
    aoMudar: (v) => {
      escolhido = v;
    },
  });
  const raiz = h('div', { class: 'campo', hidden: true }, h('label', null, 'Equipamento'), lista.raiz);

  function desenhar() {
    const e = esporte();
    // o equipamento atual continua listado mesmo aposentado, para não sumir da atividade antiga
    const opcoes = equipamentos.filter((q) => !ehPeca(q) && (!e || combinaComEsporte(q, e)) && (!q.aposentadoEm || q.id === atual));
    raiz.hidden = !equipamentos.some((q) => !ehPeca(q));
    if (escolhido && escolhido !== PADRAO && !opcoes.some((q) => q.id === escolhido)) escolhido = novo ? PADRAO : '';
    const m = modalidade();
    // sem saber a modalidade, o padrão pode mudar conforme o arquivo
    const depende = !m && equipamentos.some((q) => combinaComEsporte(q, e) && q.padraoDe?.length > 0);
    const idPadrao = e ? equipamentoPadraoPara(equipamentos, e, data(), m) : null;
    const nomePadrao = equipamentos.find((q) => q.id === idPadrao)?.nome;
    lista.definir(
      [
        ...(novo ? [{ valor: PADRAO, rotulo: !e ? 'Padrão do esporte' : depende ? 'Padrão da modalidade' : nomePadrao ? `Padrão: ${nomePadrao}` : 'Padrão (nenhum definido)' }] : []),
        { valor: '', rotulo: 'Nenhum' },
        ...opcoes.map((q) => ({ valor: q.id, rotulo: q.nome })),
      ],
      escolhido,
    );
  }

  lerEquipamentos(obterSessao().uid).then(
    (dados) => {
      equipamentos = dados.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      desenhar();
    },
    () => {
      // sem a lista o campo fica escondido e o equipamento não é alterado
    },
  );

  return {
    raiz,
    /** Chame quando o esporte ou a data do formulário mudar. */
    atualizar: desenhar,
    /** Numa atividade existente, passa para o padrão da modalidade escolhida (usado quando ela muda). */
    aplicarPadrao() {
      const id = equipamentoPadraoPara(equipamentos, esporte(), data(), modalidade());
      if (id) escolhido = id;
      desenhar();
    },
    valor: () => (escolhido === PADRAO ? undefined : escolhido || null),
    mudou: () => !raiz.hidden && (escolhido || null) !== (atual ?? null),
    nome: (id) => equipamentos.find((q) => q.id === id)?.nome ?? null,
  };
}
