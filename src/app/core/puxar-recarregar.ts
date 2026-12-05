/**
 * "Puxar pra recarregar" (igual Instagram): com a tela no topo, arrastar o dedo
 * pra baixo mostra a bolinha; soltando depois do ponto, o app recarrega.
 *
 * Funciona em qualquer tela (o app rola dentro do <main>, então o navegador do
 * celular não faz isso sozinho). Fica de fora: mapa, popups, telão e campos de texto.
 */
const LIMITE = 72;   // quanto precisa puxar (px, já com a resistência)
const MAXIMO = 110;

const FORA = '.leaflet-container, input, textarea, select, ion-alert, ion-modal, ion-toast, .no-puxar, '
  + '[role="dialog"], [aria-modal="true"], .sheet, .fundo, app-modal-stories, app-jogo';

export function ligarPuxarParaRecarregar(): void {
  if (!('ontouchstart' in window)) return;

  const bolinha = document.createElement('div');
  bolinha.className = 'cf-puxar';
  bolinha.setAttribute('aria-hidden', 'true');
  bolinha.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
  document.body.appendChild(bolinha);

  let inicioY = 0;
  let inicioX = 0;
  let puxado = 0;
  let ativo = false;
  let travado = false;
  let recarregando = false;

  const podeComecar = (alvo: EventTarget | null): boolean => {
    if (recarregando || location.pathname.startsWith('/telao')) return false;
    const el = alvo as HTMLElement | null;
    if (!el?.closest || el.closest(FORA)) return false;
    // nenhuma área rolável acima do dedo pode estar rolada pra baixo
    for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
      if (n.scrollTop > 0) return false;
    }
    return true;
  };

  const mostrar = (y: number) => {
    bolinha.style.transform = `translate(-50%, ${y - 48}px) rotate(${y * 3}deg)`;
    bolinha.style.opacity = String(Math.min(1, y / 30));
    bolinha.classList.toggle('pronta', y >= LIMITE);
  };

  const esconder = () => {
    bolinha.classList.add('voltando');
    bolinha.style.transform = 'translate(-50%, -48px)';
    bolinha.style.opacity = '0';
    setTimeout(() => bolinha.classList.remove('voltando', 'pronta'), 250);
  };

  document.addEventListener('touchstart', e => {
    ativo = e.touches.length === 1 && podeComecar(e.target);
    travado = false;
    puxado = 0;
    if (ativo) {
      inicioY = e.touches[0].clientY;
      inicioX = e.touches[0].clientX;
    }
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!ativo || travado) return;
    const dy = e.touches[0].clientY - inicioY;
    const dx = e.touches[0].clientX - inicioX;
    if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {   // subiu ou é gesto pro lado
      if (puxado > 0) esconder();
      if (Math.abs(dx) > 12 || dy < -6) travado = true;
      puxado = 0;
      return;
    }
    puxado = Math.min(MAXIMO, dy * 0.5);           // resistência, igual app nativo
    mostrar(puxado);
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if (!ativo) return;
    ativo = false;
    if (puxado >= LIMITE) {
      recarregando = true;
      bolinha.classList.add('girando');
      bolinha.style.transform = `translate(-50%, ${LIMITE - 48}px)`;
      setTimeout(() => location.reload(), 350);
    } else if (puxado > 0) {
      esconder();
    }
    puxado = 0;
  }, { passive: true });
}
