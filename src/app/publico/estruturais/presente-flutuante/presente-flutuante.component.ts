import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, OnDestroy, OnInit, Output } from '@angular/core';

/** Posição guardada no aparelho (vale pra todas as telas do evento). */
const CHAVE = 'cf-presente-pos';
const TAM = 56;
const MARGEM = 10;

interface Pos { lado: 'esq' | 'dir'; y: number } // y = fração da altura (0..1)

/**
 * Botão de presente flutuante: dá pra arrastar pra qualquer lugar da tela;
 * ao soltar ele gruda na lateral mais perto (e fica lá nas outras telas).
 * Um toque (sem arrastar) abre os presentes.
 */
@Component({
    selector: 'app-presente-flutuante',
    template: `
    <button type="button" class="pf" [class.arrastando]="arrastando" [style.left.px]="x" [style.top.px]="y"
      (pointerdown)="apertou($event)" (pointermove)="moveu($event)" (pointerup)="soltou($event)" (pointercancel)="soltou($event)" (click)="clicou()"
      aria-label="Mandar presente pro artista" title="Mandar presente (arraste pra mudar de lugar)">
      <ion-icon name="gift"></ion-icon>
      <span class="pf-brilho" aria-hidden="true"></span>
    </button>
  `,
    styles: [`
    :host { position: fixed; inset: 0; z-index: 900; pointer-events: none; }
    .pf { appearance: none; position: absolute; width: ${TAM}px; height: ${TAM}px; display: grid; place-items: center;
      border: 0; border-radius: 50%; background: var(--cf-grad); color: var(--cf-on-grad); font-size: 26px;
      box-shadow: 0 10px 26px rgba(0,0,0,.35); pointer-events: auto; touch-action: none; cursor: grab; overflow: hidden;
      transition: left .28s cubic-bezier(.2,.9,.25,1.1), top .28s cubic-bezier(.2,.9,.25,1.1), transform .15s; }
    .pf.arrastando { transition: none; transform: scale(1.1); cursor: grabbing; }
    .pf:active { transform: scale(.94); }
    .pf > * { pointer-events: none; }
    .pf ion-icon { position: relative; z-index: 1; animation: pfBalanca 3.2s ease-in-out infinite; }
    .pf-brilho { position: absolute; inset: 0; background: linear-gradient(120deg, transparent 30%, rgba(255,255,255,.45) 50%, transparent 70%);
      transform: translateX(-120%); animation: pfBrilho 3.2s ease-in-out infinite; }
    @keyframes pfBalanca { 0%, 80%, 100% { transform: rotate(0); } 85% { transform: rotate(-14deg); } 90% { transform: rotate(12deg); } 95% { transform: rotate(-6deg); } }
    @keyframes pfBrilho { 0%, 70% { transform: translateX(-120%); } 100% { transform: translateX(120%); } }
  `],
    standalone: false
})
export class PresenteFlutuanteComponent implements OnInit, AfterViewInit, OnDestroy {
  constructor(private el: ElementRef<HTMLElement>) { }

  /** Topo do campo de enviar desta tela (recados, chat, mensagens); 0 = a tela não tem. */
  private topoCampo = 0;
  private vigia?: ReturnType<typeof setInterval>;
  @Output() abrir = new EventEmitter<void>();

  x = 0;
  y = 0;
  arrastando = false;
  private inicio?: { px: number; py: number; x: number; y: number; id: number };
  private moveuMuito = false;

  ngOnInit(): void {
    this.posicionar(ler());
  }

  // a tela tem campo de enviar embaixo? o botão sobe pra cima dele (nas outras volta pro lugar)
  ngAfterViewInit(): void {
    const medir = () => {
      const pagina = this.el.nativeElement.closest('.ion-page') || document;
      const campo = pagina.querySelector<HTMLElement>('form.composer, form.dm-escrever');
      const topo = campo && campo.offsetParent ? campo.getBoundingClientRect().top : 0;
      if (Math.abs(topo - this.topoCampo) < 2) return;
      this.topoCampo = topo;
      this.posicionar(ler());
    };
    setTimeout(medir, 300);
    this.vigia = setInterval(medir, 1200);   // campo aparece/some (conversa aberta, teclado)
  }

  ngOnDestroy(): void {
    if (this.vigia) clearInterval(this.vigia);
  }

  // mudou de lugar em outra tela (o Ionic mantém várias vivas): acompanha
  @HostListener('window:cf-presente-pos')
  @HostListener('window:resize')
  aoRedimensionar(): void {
    this.posicionar(ler());
  }

  /** Limites: fica entre o topo (cabeçalho) e a barra de baixo. */
  private limites() {
    const topo = 76 + MARGEM;
    let baixo = window.innerHeight - TAM - (window.innerWidth >= 1024 ? 24 : 92);
    if (this.topoCampo > 0) baixo = Math.min(baixo, this.topoCampo - TAM - 12);
    return { topo, baixo: Math.max(topo, baixo), esq: MARGEM, dir: window.innerWidth - TAM - MARGEM };
  }

  private posicionar(p: Pos): void {
    const l = this.limites();
    // com campo de enviar: fica logo acima dele, do lado escolhido
    if (this.topoCampo > 0 && !this.arrastando) {
      this.x = p.lado === 'esq' ? l.esq : l.dir;
      this.y = l.baixo;
      return;
    }
    this.x = p.lado === 'esq' ? l.esq : l.dir;
    this.y = Math.round(l.topo + (l.baixo - l.topo) * Math.min(1, Math.max(0, p.y)));
  }

  apertou(ev: PointerEvent): void {
    try { (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId); } catch { /* sem captura: segue igual */ }
    this.inicio = { px: ev.clientX, py: ev.clientY, x: this.x, y: this.y, id: ev.pointerId };
    this.moveuMuito = false;
  }

  moveu(ev: PointerEvent): void {
    if (!this.inicio || ev.pointerId !== this.inicio.id) return;
    const dx = ev.clientX - this.inicio.px, dy = ev.clientY - this.inicio.py;
    if (!this.moveuMuito && Math.hypot(dx, dy) < 14) return; // dedo treme: só vira arrasto depois de 14 px
    this.moveuMuito = true;
    this.arrastando = true;
    const l = this.limites();
    this.x = Math.min(l.dir, Math.max(l.esq, this.inicio.x + dx));
    this.y = Math.min(l.baixo, Math.max(l.topo, this.inicio.y + dy));
  }

  /** Toque/clique abre os presentes (menos logo depois de arrastar). */
  clicou(): void {
    if (this.acabouDeArrastar) { this.acabouDeArrastar = false; return; }
    this.abrir.emit();
  }

  private acabouDeArrastar = false;

  soltou(ev: PointerEvent): void {
    if (!this.inicio || ev.pointerId !== this.inicio.id) return;
    this.inicio = undefined;
    this.arrastando = false;
    if (!this.moveuMuito) return; // foi toque: o (click) abre
    this.acabouDeArrastar = true;
    setTimeout(() => this.acabouDeArrastar = false, 400); // o navegador às vezes nem manda o click depois do arrasto
    // gruda na lateral mais perto
    const l = this.limites();
    const p: Pos = {
      lado: this.x + TAM / 2 < window.innerWidth / 2 ? 'esq' : 'dir',
      y: l.baixo > l.topo ? (this.y - l.topo) / (l.baixo - l.topo) : 1,
    };
    try { localStorage.setItem(CHAVE, JSON.stringify(p)); } catch { /* cheio */ }
    this.posicionar(p);
    window.dispatchEvent(new Event('cf-presente-pos'));
  }
}

function ler(): Pos {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (p && (p.lado === 'esq' || p.lado === 'dir') && typeof p.y === 'number') return p;
  } catch { /* nada salvo */ }
  return { lado: 'dir', y: .62 }; // começa no meio-baixo (embaixo cobre o "Publicar" dos recados)
}
