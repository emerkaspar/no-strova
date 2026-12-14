import { MODALIDADES, modalidadePrincipal, modalidadesDoEsporte } from '@no-strova/domain';
import { aplicarPadroesDeModalidade, classificarModalidades } from '../../core/functions.js';
import { lerPreferencias, salvarPreferencias } from '../../infrastructure/calibracaoRepo.js';
import { areaMensagem, executarComBotao, selecao } from '../../utils/componentes.js';
import { h } from '../../utils/dom.js';
import { confirmar } from '../../utils/modal.js';

const ESPORTES_COM_MODALIDADE = [
  ['ciclismo', 'Ciclismo: modalidade principal'],
  ['corrida', 'Corrida: modalidade principal'],
];

/** Cartão da página de equipamentos: modalidade principal de cada esporte e o ajuste das atividades anteriores. */
export function cartaoModalidades(uid) {
  const mensagem = areaMensagem();
  let principais = {};

  const campos = ESPORTES_COM_MODALIDADE.map(([esporte, rotulo]) => {
    const campo = selecao({
      id: `mod-principal-${esporte}`,
      rotulo,
      valor: modalidadePrincipal(principais, esporte),
      opcoes: modalidadesDoEsporte(esporte).map((id) => ({ valor: id, rotulo: MODALIDADES[id].rotulo })),
    });
    campo.select.addEventListener('change', async () => {
      mensagem.limpar();
      principais = { ...principais, [esporte]: campo.select.value };
      try {
        await salvarPreferencias(uid, { modalidadesPrincipais: principais });
        mensagem.mostrar('Modalidade principal salva.', 'ok');
      } catch {
        mensagem.mostrar('Não foi possível salvar a modalidade principal.');
      }
    });
    return { esporte, ...campo };
  });

  lerPreferencias(uid).then(
    (p) => {
      principais = p?.modalidadesPrincipais ?? {};
      for (const c of campos) c.select.value = modalidadePrincipal(principais, c.esporte);
    },
    () => mensagem.mostrar('Não foi possível ler as suas preferências.'),
  );

  const botaoClassificar = h('button', { type: 'button', class: 'btn btn-secundario' }, 'Classificar atividades anteriores');
  botaoClassificar.addEventListener('click', () =>
    executarComBotao(
      botaoClassificar,
      mensagem,
      async () => {
        let total = 0;
        let r;
        do {
          r = await classificarModalidades({});
          total += r.processadas;
          botaoClassificar.textContent = `Lendo os arquivos… ${total} de ${total + r.restantes}`;
        } while (r.restantes > 0 && r.processadas > 0);
        mensagem.mostrar(
          total === 0 ? 'Todas as atividades já têm modalidade.' : `${total} ${total === 1 ? 'atividade classificada' : 'atividades classificadas'}. Os equipamentos delas não mudaram.`,
          'ok',
        );
      },
      'Lendo os arquivos…',
    ),
  );

  const botaoAplicar = h('button', { type: 'button', class: 'btn btn-secundario' }, 'Trocar equipamentos pela modalidade');
  botaoAplicar.addEventListener('click', () =>
    executarComBotao(botaoAplicar, mensagem, async () => {
      const { total } = await aplicarPadroesDeModalidade({ simular: true });
      if (total === 0) {
        mensagem.mostrar('Nada a trocar: as atividades já estão no equipamento padrão da modalidade (ou nenhum equipamento é padrão de modalidade).', 'ok');
        return;
      }
      const ok = await confirmar({
        titulo: 'Trocar os equipamentos?',
        mensagem: `${total} ${total === 1 ? 'atividade passa' : 'atividades passam'} para o equipamento padrão da modalidade, inclusive as que hoje estão em outro. A quilometragem de cada um é recalculada.`,
        confirmarTexto: 'Trocar',
        icone: 'vinculo',
      });
      if (!ok) return;
      await aplicarPadroesDeModalidade({ simular: false });
      mensagem.mostrar('Equipamentos atualizados.', 'ok');
    }),
  );

  return h(
    'section',
    { class: 'card equip-cartao' },
    h('h2', null, 'Modalidades'),
    h(
      'p',
      { class: 'texto-secundario' },
      'A modalidade de cada atividade vem do arquivo. Quando o arquivo não diz, vale a principal, e você pode trocar no “Como foi?”. O uso por modalidade aparece em ',
      h('a', { href: '#/progressao/modalidades' }, 'Progressão'),
      '.',
    ),
    h('div', { class: 'grid' }, ...campos.map((c) => c.raiz)),
    h('div', { class: 'linha-botoes equip-acoes' }, botaoClassificar, botaoAplicar),
    mensagem.el,
  );
}
