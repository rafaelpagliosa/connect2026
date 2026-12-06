import { Component, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';

interface Bolha { id: number; x: number; tam: number; cor: string; dur: number; estourou: boolean }

/**
 * Joguinho de espera: depois de errar o número do evento várias vezes,
 * a entrada trava por uns segundos. Enquanto isso a pessoa estoura bolhas.
 */
@Component({
  selector: 'app-espera-jogo',
  standalone: false,
  template: `
    <section class="ej" aria-live="polite">
      <header class="ej-topo">
        <h2>Calma, respira 😅</h2>
        <p>Muitos números errados seguidos. Estoure as bolhas enquanto espera.</p>
      </header>

      <div class="ej-placar">
        <span><ion-icon name="sparkles-outline"></ion-icon> {{ pontos }} {{ pontos === 1 ? 'bolha' : 'bolhas' }}</span>
        <span class="ej-tempo" *ngIf="restante > 0">{{ restante }}s</span>
      </div>
      <div class="ej-barra"><i [style.width.%]="progresso"></i></div>

      <div class="ej-area" [class.fim]="restante <= 0">
        <button type="button" *ngFor="let b of bolhas; trackBy: porId" class="ej-bolha" [class.pop]="b.estourou"
          [style.left.%]="b.x" [style.width.px]="b.tam" [style.height.px]="b.tam"
          [style.background]="b.cor" [style.animation-duration.ms]="b.dur"
          (pointerdown)="estourar(b)" (animationend)="sumir(b, $event)" aria-label="Estourar bolha"></button>

        <div class="ej-fim" *ngIf="restante <= 0">
          <p>{{ pontos ? 'Mandou bem! ' + pontos + ' bolhas.' : 'Pronto!' }}</p>
          <button type="button" class="cf-btn cf-btn--block" (click)="acabou.emit()">Tentar de novo</button>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .ej { display: flex; flex-direction: column; gap: 12px; }
    .ej-topo h2 { margin: 0 0 4px; font-size: 1.25rem; }
    .ej-topo p { margin: 0; opacity: .75; font-size: .92rem; }
    .ej-placar { display: flex; justify-content: space-between; align-items: center; font-weight: 600; }
    .ej-placar ion-icon { vertical-align: -2px; }
    .ej-tempo { font-variant-numeric: tabular-nums; font-size: 1.1rem; }
    .ej-barra { height: 6px; border-radius: 3px; background: rgba(127,127,127,.2); overflow: hidden; }
    .ej-barra i { display: block; height: 100%; background: var(--cf-acento, #e1306c); transition: width 1s linear; }
    .ej-area { position: relative; height: 340px; border-radius: 18px; overflow: hidden; touch-action: manipulation;
      background: radial-gradient(circle at 50% 120%, rgba(225,48,108,.18), transparent 60%), rgba(127,127,127,.08); }
    .ej-bolha { position: absolute; bottom: -80px; border: 0; padding: 0; border-radius: 50%; cursor: pointer;
      box-shadow: inset -6px -8px 14px rgba(0,0,0,.18), inset 6px 6px 10px rgba(255,255,255,.45);
      animation-name: ej-subir; animation-timing-function: linear; animation-fill-mode: forwards; }
    .ej-bolha.pop { animation: ej-pop .22s ease-out forwards !important; pointer-events: none; }
    @keyframes ej-subir { to { transform: translateY(-440px); } }
    @keyframes ej-pop { to { transform: scale(1.6); opacity: 0; } }
    .ej-fim { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
      align-items: center; gap: 14px; padding: 24px; text-align: center; font-weight: 600; font-size: 1.05rem;
      background: rgba(0,0,0,.25); backdrop-filter: blur(3px); }
    .ej-fim p { margin: 0; color: #fff; }
    @media (prefers-reduced-motion: reduce) { .ej-bolha { animation-duration: 9s !important; } }
  `],
})
export class EsperaJogoComponent implements OnInit, OnDestroy {
  /** Até quando (timestamp) a entrada fica travada. */
  @Input() ate = 0;
  @Output() acabou = new EventEmitter<void>();

  bolhas: Bolha[] = [];
  pontos = 0;
  restante = 0;
  private total = 1;
  private seq = 0;
  private timers: any[] = [];
  private readonly cores = ['#e1306c', '#f77737', '#fcaf45', '#833ab4', '#5851db', '#22c1c3'];

  constructor(private zone: NgZone) { }

  get progresso(): number {
    return Math.max(0, Math.min(100, 100 - (this.restante / this.total) * 100));
  }

  ngOnInit(): void {
    this.total = Math.max(1, Math.ceil((this.ate - Date.now()) / 1000));
    this.tick();
    this.timers.push(setInterval(() => this.tick(), 1000));
    this.timers.push(setInterval(() => this.criar(), 650));
    this.criar();
  }

  ngOnDestroy(): void {
    this.timers.forEach(t => clearInterval(t));
  }

  porId = (_: number, b: Bolha) => b.id;

  private tick(): void {
    this.restante = Math.max(0, Math.ceil((this.ate - Date.now()) / 1000));
    if (this.restante <= 0) { this.timers.forEach(t => clearInterval(t)); this.timers = []; }
  }

  private criar(): void {
    if (this.restante <= 0 || this.bolhas.length > 14) return;
    const tam = 38 + Math.random() * 34;
    this.bolhas.push({
      id: ++this.seq, x: 4 + Math.random() * 78, tam,
      cor: this.cores[Math.floor(Math.random() * this.cores.length)],
      dur: 3200 + Math.random() * 2600, estourou: false,
    });
  }

  estourar(b: Bolha): void {
    if (b.estourou || this.restante <= 0) return;
    b.estourou = true;
    this.pontos++;
    try { navigator.vibrate?.(12); } catch { }
  }

  sumir(b: Bolha, ev: AnimationEvent): void {
    if (ev.animationName.includes('ej-pop') || ev.animationName.includes('ej-subir')) {
      this.bolhas = this.bolhas.filter(x => x.id !== b.id);
    }
  }
}
