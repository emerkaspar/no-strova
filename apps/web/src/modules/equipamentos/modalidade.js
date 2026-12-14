import { MODALIDADES, modalidadePrincipal, modalidadesDoEsporte } from '@no-strova/domain';
import { obterSessao } from '../../application/sessao.js';
import { lerPreferencias } from '../../infrastructure/calibracaoRepo.js';
import { h } from '../../utils/dom.js';
import { listaSuspensa } from '../../utils/listaSuspensa.js';

const AUTOMATICA = '__auto__';

/**
 * Campo "Modalidade" dos formulários de atividade. Só aparece em esporte que tem modalidades.
 *  - atividade nova (`novo: true`): começa em automática (`valor()` é `undefined` e o servidor decide pelo arquivo ou
 *    pela principal);
 *  - atividade existente: começa na modalidade dela; `mudou()` diz se o usuário (ou a troca de esporte) a alterou.
 *
 * @param {{ esporte: () => string, novo?: boolean, doArquivo?: boolean, atual?: string|null, aoMudar?: () => void }} opcoes
 */
export function campoModalidade({ esporte, novo = false, doArquivo = false, atual = null, aoMudar = () => {} }) {
  const esporteInicial = esporte();
  let esporteAtual = esporteInicial;
  let principais = {};
  let escolhida = novo ? AUTOMATICA : (atual ?? '');
  const lista = listaSuspensa({
    rotulo: 'Modalidade',
    aoMudar: (v) => {
      escolhida = v;
      aoMudar();
    },
  });
  const raiz = h('div', { class: 'campo' }, h('label', null, 'Modalidade'), lista.raiz);

  function desenhar() {
    const e = esporte();
    const ids = modalidadesDoEsporte(e);
    if (!novo && e !== esporteAtual) escolhida = e === esporteInicial ? (atual ?? '') : (modalidadePrincipal(principais, e) ?? '');
    if (novo && escolhida !== AUTOMATICA && !ids.includes(escolhida)) escolhida = AUTOMATICA;
    esporteAtual = e;
    raiz.hidden = ids.length === 0;
    if (ids.length === 0) return;
    const principal = MODALIDADES[modalidadePrincipal(principais, e)].rotulo;
    lista.definir(
      [
        ...(novo ? [{ valor: AUTOMATICA, rotulo: doArquivo ? 'Automática (pelo arquivo)' : `Principal: ${principal}` }] : []),
        ...(!novo && !atual ? [{ valor: '', rotulo: 'Não informada' }] : []),
        ...ids.map((id) => ({ valor: id, rotulo: MODALIDADES[id].rotulo })),
      ],
      escolhida,
    );
  }

  desenhar();
  lerPreferencias(obterSessao().uid).then(
    (p) => {
      principais = p?.modalidadesPrincipais ?? {};
      desenhar();
      aoMudar();
    },
    () => {
      // sem as preferências valem as principais iniciais
    },
  );

  return {
    raiz,
    /** Chame quando o esporte do formulário mudar. */
    atualizar: desenhar,
    valor: () => (raiz.hidden ? (novo ? undefined : null) : escolhida === AUTOMATICA ? undefined : escolhida || null),
    /** A modalidade que vai valer, ou `null` se só o arquivo vai dizer. */
    efetiva() {
      if (raiz.hidden) return null;
      if (escolhida !== AUTOMATICA) return escolhida || null;
      return doArquivo ? null : modalidadePrincipal(principais, esporte());
    },
    mudou: () => ((raiz.hidden ? null : escolhida || null) !== (atual ?? null)),
  };
}
