import { Injectable } from '@angular/core';
import { ToastController } from '@ionic/angular';
import type { ToastOptions } from '@ionic/core';

type TipoAviso = 'sucesso' | 'erro' | 'aviso';

const ICONES: Record<TipoAviso, string> = {
  sucesso: 'checkmark-circle',
  erro: 'alert-circle',
  aviso: 'information-circle',
};

const ERRO = /só pode|desculpa|não deu|não consegu|não foi poss|não encontrad|erro|falh|inválid|incorret|muitas|muito rápido|bastante|suspens|recusad|você foi restring|não pode|não permitid|rode o script|já foi finaliz|ainda não começou|já aconteceu|calma|venceu|restrito|não confere/i;
const AVISO = /^(escolhe|escreve|preencha|digite|ninguém|ainda|pra sair|para sair)/i;

/** A partir daqui a barra de baixo vira menu lateral (mesma medida do variables.scss). */
const PC = '(min-width: 1024px)';

/**
 * Todos os toasts do app passam por aqui (substitui o ToastController do Ionic):
 *  - mesmo visual em todas as telas (cartão com ícone e faixa colorida);
 *  - o tipo (sucesso / erro / aviso) é descoberto pela mensagem, ou pela cor pedida;
 *  - posição pensada pra usar com uma mão:
 *      celular → embaixo, logo ACIMA da barra de navegação (não cobre o cabeçalho
 *                nem a barra; arrasta pra baixo pra fechar)
 *      PC      → canto inferior direito, fora do caminho do conteúdo
 */
@Injectable()
export class AvisosToastController extends ToastController {

  override create(opts: ToastOptions = {}) {
    const msg = typeof opts.message === 'string' ? opts.message : '';
    const tipo: TipoAviso =
      opts.color === 'danger' || opts.icon === 'alert-circle-outline' || ERRO.test(msg) ? 'erro'
        : AVISO.test(msg) ? 'aviso' : 'sucesso';
    const extras = Array.isArray(opts.cssClass) ? opts.cssClass : opts.cssClass ? [opts.cssClass] : [];
    const noPc = window.matchMedia?.(PC).matches;

    return super.create({
      swipeGesture: 'vertical',
      ...opts,
      position: 'bottom',
      positionAnchor: noPc ? undefined : barraDeBaixo(),
      duration: Math.max(opts.duration ?? 2600, tipo === 'erro' ? 3800 : 2400),
      color: undefined,
      icon: ICONES[tipo],
      // botão "Fechar" em texto destoa do visual novo: arrastar fecha
      buttons: (opts.buttons || []).filter(b => typeof b !== 'string' && b.role !== 'cancel'),
      cssClass: ['cf-toast', 'cf-toast--' + tipo, ...extras],
    });
  }
}

/** A barra de navegação de baixo da tela que está aberta (se tiver). */
function barraDeBaixo(): HTMLElement | undefined {
  const barras = Array.from(document.querySelectorAll<HTMLElement>('nav.tabbar'));
  return barras.find(b => {
    if (b.closest('.ion-page-hidden')) return false;   // tela em cache, escondida
    const r = b.getBoundingClientRect();
    return r.height > 0 && r.bottom > window.innerHeight - 4;   // colada no rodapé
  });
}
