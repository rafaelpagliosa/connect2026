import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';

interface Item {
  x: number;
  y: number;
  vy: number;
  emoji: string;
  pontos: number;   // negativo = caveira (perde vida)
  tam: number;
  giro: number;
}

interface Faisca {
  x: number;
  y: number;
  vx: number;
  vy: number;
  vida: number;
  cor: string;
  texto?: string;
}

const TIPOS = [
  { emoji: '🎵', pontos: 1, peso: 55 },
  { emoji: '💖', pontos: 3, peso: 18 },
  { emoji: '⭐', pontos: 5, peso: 7 },
  { emoji: '💀', pontos: -1, peso: 20 },
];

const CHAVE_RECORDE = 'cf-jogo-recorde';

/**
 * Easter egg: "CONNECT Drop" (3 toques no logo da home).
 * Pegue as notas com a mesa de som e desvie das caveiras.
 * Tudo num <canvas>, rodando fora do Angular (60 fps sem pesar).
 */
@Component({
    selector: 'app-jogo',
    templateUrl: './jogo.component.html',
    styleUrls: ['./jogo.component.scss'],
    standalone: false
})
export class JogoComponent implements AfterViewInit, OnDestroy {

  @Output() fechar = new EventEmitter<void>();
  @ViewChild('tela') telaEl!: ElementRef<HTMLCanvasElement>;

  estado: 'inicio' | 'jogando' | 'fim' = 'inicio';
  pontos = 0;
  vidas = 3;
  recorde = 0;
  novoRecorde = false;

  private ctx!: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private quadro = 0;
  private ultimo = 0;
  private tempo = 0;
  private proximoItem = 0;
  private itens: Item[] = [];
  private faiscas: Faisca[] = [];
  private mesaX = 0;
  private alvoX = 0;
  private teclas = { esq: false, dir: false };
  private tremor = 0;
  private observador?: ResizeObserver;

  constructor(private zone: NgZone) {
    try { this.recorde = Number(localStorage.getItem(CHAVE_RECORDE)) || 0; } catch { }
  }

  ngAfterViewInit(): void {
    const c = this.telaEl.nativeElement;
    this.ctx = c.getContext('2d')!;
    this.ajustarTamanho();
    this.observador = new ResizeObserver(() => this.ajustarTamanho());
    this.observador.observe(c);
    this.zone.runOutsideAngular(() => {
      const loop = (t: number) => {
        this.passo(t);
        this.quadro = requestAnimationFrame(loop);
      };
      this.quadro = requestAnimationFrame(loop);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.quadro);
    this.observador?.disconnect();
  }

  // --------------------------------------------------------------- controle
  comecar(): void {
    this.pontos = 0;
    this.vidas = 3;
    this.tempo = 0;
    this.proximoItem = 0;
    this.itens = [];
    this.faiscas = [];
    this.novoRecorde = false;
    this.mesaX = this.alvoX = this.w / 2;
    this.estado = 'jogando';
  }

  sair(): void {
    this.fechar.emit();
  }

  /** Dedo/mouse: a mesa segue o X do toque. */
  mover(ev: PointerEvent): void {
    const r = this.telaEl.nativeElement.getBoundingClientRect();
    this.alvoX = ev.clientX - r.left;
  }

  @HostListener('document:keydown', ['$event'])
  teclaDesce(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowLeft' || ev.key === 'a') this.teclas.esq = true;
    if (ev.key === 'ArrowRight' || ev.key === 'd') this.teclas.dir = true;
    if (ev.key === 'Escape') this.sair();
    if ((ev.key === ' ' || ev.key === 'Enter') && this.estado !== 'jogando') {
      ev.preventDefault();
      this.comecar();
    }
  }

  @HostListener('document:keyup', ['$event'])
  teclaSobe(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowLeft' || ev.key === 'a') this.teclas.esq = false;
    if (ev.key === 'ArrowRight' || ev.key === 'd') this.teclas.dir = false;
  }

  // ------------------------------------------------------------------ jogo
  private ajustarTamanho(): void {
    const c = this.telaEl.nativeElement;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = c.clientWidth;
    this.h = c.clientHeight;
    c.width = this.w * this.dpr;
    c.height = this.h * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!this.mesaX) this.mesaX = this.alvoX = this.w / 2;
  }

  private get mesaLarg(): number {
    return Math.max(70, Math.min(120, this.w * 0.24));
  }

  private get mesaY(): number {
    return this.h - 70;
  }

  private sortearTipo() {
    const total = TIPOS.reduce((a, t) => a + t.peso, 0);
    let r = Math.random() * total;
    for (const t of TIPOS) {
      if ((r -= t.peso) <= 0) return t;
    }
    return TIPOS[0];
  }

  private passo(t: number): void {
    const dt = Math.min(0.05, (t - (this.ultimo || t)) / 1000);
    this.ultimo = t;

    if (this.estado === 'jogando') this.atualizar(dt);
    this.atualizarFaiscas(dt);
    this.desenhar();
  }

  private atualizar(dt: number): void {
    this.tempo += dt;
    const nivel = 1 + this.tempo / 25; // fica mais rápido com o tempo

    // mesa: teclado ou dedo
    if (this.teclas.esq) this.alvoX -= 520 * dt;
    if (this.teclas.dir) this.alvoX += 520 * dt;
    const meia = this.mesaLarg / 2;
    this.alvoX = Math.max(meia, Math.min(this.w - meia, this.alvoX));
    this.mesaX += (this.alvoX - this.mesaX) * Math.min(1, dt * 18);

    // itens novos
    this.proximoItem -= dt;
    if (this.proximoItem <= 0) {
      const tipo = this.sortearTipo();
      const tam = tipo.pontos < 0 ? 34 : 30 + Math.random() * 6;
      this.itens.push({
        x: 24 + Math.random() * (this.w - 48), y: -30,
        vy: (150 + Math.random() * 90) * nivel, emoji: tipo.emoji, pontos: tipo.pontos, tam,
        giro: (Math.random() - .5) * 2,
      });
      this.proximoItem = Math.max(0.28, 0.85 / nivel);
    }

    // queda + colisão com a mesa
    for (const it of this.itens) {
      it.y += it.vy * dt;
      const pegou = it.y + it.tam / 2 >= this.mesaY - 8 && it.y - it.tam / 2 <= this.mesaY + 16
        && Math.abs(it.x - this.mesaX) < this.mesaLarg / 2 + it.tam / 3;
      if (pegou) {
        it.y = this.h + 100; // some
        if (it.pontos < 0) this.perderVida(it.x);
        else this.ganhar(it.pontos, it.x);
      }
    }
    this.itens = this.itens.filter(it => it.y < this.h + 40);
  }

  private ganhar(n: number, x: number): void {
    this.zone.run(() => this.pontos += n);
    const cor = n >= 5 ? '#ffd23f' : n >= 3 ? '#ff4d8d' : '#7cff5b';
    for (let i = 0; i < 10; i++) {
      this.faiscas.push({ x, y: this.mesaY, vx: (Math.random() - .5) * 260, vy: -Math.random() * 260 - 60, vida: .6, cor });
    }
    this.faiscas.push({ x, y: this.mesaY - 30, vx: 0, vy: -60, vida: .8, cor, texto: '+' + n });
  }

  private perderVida(x: number): void {
    this.tremor = 0.3;
    try { navigator.vibrate?.(80); } catch { }
    for (let i = 0; i < 14; i++) {
      this.faiscas.push({ x, y: this.mesaY, vx: (Math.random() - .5) * 320, vy: -Math.random() * 200, vida: .5, cor: '#ff3d7f' });
    }
    this.zone.run(() => {
      this.vidas--;
      if (this.vidas <= 0) this.terminar();
    });
  }

  private terminar(): void {
    this.estado = 'fim';
    if (this.pontos > this.recorde) {
      this.recorde = this.pontos;
      this.novoRecorde = true;
      try { localStorage.setItem(CHAVE_RECORDE, String(this.recorde)); } catch { }
    }
  }

  private atualizarFaiscas(dt: number): void {
    for (const f of this.faiscas) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (!f.texto) f.vy += 600 * dt;
      f.vida -= dt;
    }
    this.faiscas = this.faiscas.filter(f => f.vida > 0);
    if (this.tremor > 0) this.tremor -= dt;
  }

  // ------------------------------------------------------------- desenho
  private desenhar(): void {
    const ctx = this.ctx;
    const { w, h } = this;
    ctx.save();
    if (this.tremor > 0) ctx.translate((Math.random() - .5) * 10, (Math.random() - .5) * 10);

    // fundo: palco escuro com luzes
    ctx.fillStyle = '#07070b';
    ctx.fillRect(-10, -10, w + 20, h + 20);
    const luz = (x: number, cor: string) => {
      const g = ctx.createRadialGradient(x, h * 0.15, 0, x, h * 0.15, h * 0.7);
      g.addColorStop(0, cor);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };
    const pulso = 0.10 + Math.sin(performance.now() / 400) * 0.03;
    luz(w * 0.2, `rgba(0,198,255,${pulso})`);
    luz(w * 0.8, `rgba(124,255,91,${pulso})`);

    // chão
    ctx.fillStyle = 'rgba(255,255,255,.06)';
    ctx.fillRect(0, this.mesaY + 26, w, 1);

    // itens
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; // (sem isso o emoji herda a cor quase transparente do chão)
    ctx.shadowColor = 'rgba(255,255,255,.35)';
    ctx.shadowBlur = 10;
    for (const it of this.itens) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(Math.sin((it.y + it.x) / 60) * 0.25 * it.giro);
      ctx.font = `${it.tam}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.fillText(it.emoji, 0, 0);
      ctx.restore();
    }
    ctx.shadowBlur = 0;

    // mesa de som (degradê do app)
    const ml = this.mesaLarg;
    const x0 = this.mesaX - ml / 2;
    const grad = ctx.createLinearGradient(x0, 0, x0 + ml, 0);
    grad.addColorStop(0, '#00c6ff');
    grad.addColorStop(1, '#7cff5b');
    ctx.shadowColor = 'rgba(0,198,255,.6)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = grad;
    this.retanguloRedondo(x0, this.mesaY, ml, 18, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    // "botões" da mesa
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(x0 + (ml / 4) * i, this.mesaY + 9, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // faíscas e "+pontos"
    for (const f of this.faiscas) {
      ctx.globalAlpha = Math.max(0, f.vida / 0.6);
      ctx.fillStyle = f.cor;
      if (f.texto) {
        ctx.font = '800 22px system-ui, sans-serif';
        ctx.fillText(f.texto, f.x, f.y);
      } else {
        ctx.fillRect(f.x - 2, f.y - 2, 4, 4);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private retanguloRedondo(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  get coracoes(): number[] {
    return [0, 1, 2];
  }
}
