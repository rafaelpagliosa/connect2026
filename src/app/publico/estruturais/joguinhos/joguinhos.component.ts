import { Component, EventEmitter, Input, NgZone, OnDestroy, Output } from '@angular/core';

/**
 * Joguinhos do show (tela cheia): Ritmo do DJ, Memória do Palco e Acende o Holofote.
 * Rodadas curtas (30 s) pra jogar entre uma música e outra. O recorde fica no aparelho.
 */
export type Jogo = 'ritmo' | 'memoria' | 'holofote';

interface Nota { id: number; pista: number; y: number; ok?: boolean; errou?: boolean }
interface Carta { id: number; e: string; virada: boolean; achada: boolean }

const CHAVE_RECORDE = 'cf-jogos-recorde';

@Component({
    selector: 'app-joguinhos',
    templateUrl: './joguinhos.component.html',
    styleUrls: ['./joguinhos.component.scss'],
    standalone: false
})
export class JoguinhosComponent implements OnDestroy {
  /** Abre direto num jogo (ou no menu). */
  @Input() jogo?: Jogo;
  @Output() fechar = new EventEmitter<void>();

  readonly jogos: { id: Jogo; nome: string; desc: string; emoji: string }[] = [
    { id: 'ritmo', nome: 'Ritmo do DJ', desc: 'Toca na pista quando a nota chegar na linha', emoji: '🎧' },
    { id: 'memoria', nome: 'Memória do Palco', desc: 'Acha os pares antes do show acabar', emoji: '🎸' },
    { id: 'holofote', nome: 'Acende o Holofote', desc: 'Toca no holofote que acender, rapidão', emoji: '🔦' },
  ];

  fase: 'menu' | 'pronto' | 'jogando' | 'fim' = 'menu';
  pontos = 0;
  tempo = 30;
  combo = 0;
  recordeNovo = false;
  private recordes: Record<string, number> = {};
  private loop = 0;
  private relogio?: any;
  private seq = 0;

  constructor(private zone: NgZone) {
    try { this.recordes = JSON.parse(localStorage.getItem(CHAVE_RECORDE) || '{}'); } catch { this.recordes = {}; }
  }

  ngOnInit(): void {
    if (this.jogo) this.fase = 'pronto';
  }

  ngOnDestroy(): void {
    this.parar();
  }

  recorde(j?: Jogo): number {
    return this.recordes[j || this.jogo || ''] || 0;
  }

  get infoJogo() {
    return this.jogos.find(j => j.id === this.jogo);
  }

  escolher(j: Jogo): void {
    this.jogo = j;
    this.fase = 'pronto';
  }

  voltarMenu(): void {
    this.parar();
    this.fase = 'menu';
    this.jogo = undefined;
  }

  comecar(): void {
    this.parar();
    this.pontos = 0;
    this.combo = 0;
    this.tempo = 30;
    this.recordeNovo = false;
    this.fase = 'jogando';
    if (this.jogo === 'ritmo') this.iniciarRitmo();
    if (this.jogo === 'memoria') this.iniciarMemoria();
    if (this.jogo === 'holofote') this.iniciarHolofote();
    this.relogio = setInterval(() => {
      this.tempo--;
      if (this.tempo <= 0) this.terminar();
    }, 1000);
  }

  private terminar(): void {
    this.parar();
    this.fase = 'fim';
    const j = this.jogo!;
    if (this.pontos > (this.recordes[j] || 0)) {
      this.recordes[j] = this.pontos;
      this.recordeNovo = true;
      try { localStorage.setItem(CHAVE_RECORDE, JSON.stringify(this.recordes)); } catch { /* sem espaço */ }
    }
    this.vibrar(this.recordeNovo ? [40, 60, 40] : 30);
  }

  private parar(): void {
    clearInterval(this.relogio);
    cancelAnimationFrame(this.loop);
    clearTimeout(this.timerHolofote);
  }

  private vibrar(p: number | number[]): void {
    try { navigator.vibrate?.(p); } catch { /* sem vibração */ }
  }

  get frase(): string {
    const p = this.pontos;
    if (this.recordeNovo) return 'Recorde novo! A pista é sua 🔥';
    if (p === 0) return 'Bora de novo, o show tá só começando!';
    if (this.jogo === 'memoria') return p >= 6 ? 'Memória de roadie profissional!' : 'Quase lá, mais uma rodada?';
    return p >= 20 ? 'Isso é nível headliner! 🎤' : p >= 10 ? 'Mandou bem, plateia aplaudindo 👏' : 'Aquecendo… mais uma?';
  }

  // ================================================================ RITMO DO DJ
  notas: Nota[] = [];
  pistaAcesa = -1;
  private ultimoQuadro = 0;
  private proximaNota = 0;
  readonly LINHA = 82;      // % da altura onde fica a linha
  private velocidade = 34;  // % por segundo

  private iniciarRitmo(): void {
    this.notas = [];
    this.velocidade = 34;
    this.proximaNota = 0;
    this.ultimoQuadro = performance.now();
    const passo = (agora: number) => {
      const dt = Math.min(.05, (agora - this.ultimoQuadro) / 1000);
      this.ultimoQuadro = agora;
      this.zone.run(() => {
        this.velocidade = 34 + (30 - this.tempo) * 1.1; // acelera com o tempo
        this.proximaNota -= dt;
        if (this.proximaNota <= 0) {
          this.notas.push({ id: ++this.seq, pista: Math.floor(Math.random() * 3), y: -6 });
          this.proximaNota = Math.max(.38, .85 - (30 - this.tempo) * .015) * (.7 + Math.random() * .6);
        }
        for (const n of this.notas) {
          n.y += this.velocidade * dt;
          if (!n.ok && !n.errou && n.y > this.LINHA + 9) { n.errou = true; this.combo = 0; }
        }
        this.notas = this.notas.filter(n => n.y < 110 && !(n.ok && n.y > this.LINHA + 4));
      });
      if (this.fase === 'jogando') this.loop = requestAnimationFrame(passo);
    };
    this.zone.runOutsideAngular(() => this.loop = requestAnimationFrame(passo));
  }

  tocarPista(p: number): void {
    if (this.fase !== 'jogando' || this.jogo !== 'ritmo') return;
    this.pistaAcesa = p;
    setTimeout(() => { if (this.pistaAcesa === p) this.pistaAcesa = -1; }, 120);
    const alvo = this.notas
      .filter(n => n.pista === p && !n.ok && !n.errou && Math.abs(n.y - this.LINHA) < 9)
      .sort((a, b) => Math.abs(a.y - this.LINHA) - Math.abs(b.y - this.LINHA))[0];
    if (alvo) {
      alvo.ok = true;
      this.combo++;
      this.pontos += Math.abs(alvo.y - this.LINHA) < 3.5 ? 2 : 1; // em cima da linha vale 2
      if (this.combo % 10 === 0) this.vibrar(25);
    } else {
      this.combo = 0;
    }
  }

  // ================================================================ MEMÓRIA DO PALCO
  cartas: Carta[] = [];
  private abertas: Carta[] = [];
  private travado = false;
  private readonly EMOJIS_MEMORIA = ['🎸', '🎤', '🎧', '🥁', '🎹', '🎺', '🪩', '🎷', '🔊', '🎶', '🍻', '🌟'];

  private iniciarMemoria(): void {
    this.abertas = [];
    this.travado = false;
    this.novaMesa();
  }

  private novaMesa(): void {
    const seis = [...this.EMOJIS_MEMORIA].sort(() => Math.random() - .5).slice(0, 6);
    this.cartas = [...seis, ...seis].sort(() => Math.random() - .5).map(e => ({ id: ++this.seq, e, virada: false, achada: false }));
  }

  virar(c: Carta): void {
    if (this.fase !== 'jogando' || this.travado || c.virada || c.achada) return;
    c.virada = true;
    this.abertas.push(c);
    if (this.abertas.length < 2) return;
    const [a, b] = this.abertas;
    this.abertas = [];
    if (a.e === b.e) {
      a.achada = b.achada = true;
      this.pontos++;
      this.vibrar(20);
      // achou tudo: mesa nova e +5 s de bônus
      if (this.cartas.every(x => x.achada)) {
        this.tempo = Math.min(60, this.tempo + 5);
        setTimeout(() => this.novaMesa(), 450);
      }
    } else {
      this.travado = true;
      setTimeout(() => { a.virada = b.virada = false; this.travado = false; }, 650);
    }
  }

  // ================================================================ ACENDE O HOLOFOTE
  readonly holofotes = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  aceso = -1;
  errado = -1;
  private timerHolofote?: any;

  private iniciarHolofote(): void {
    this.aceso = -1;
    this.acenderOutro();
  }

  private acenderOutro(): void {
    clearTimeout(this.timerHolofote);
    let n = this.aceso;
    while (n === this.aceso) n = Math.floor(Math.random() * 9);
    this.aceso = n;
    // fica menos tempo aceso conforme o show esquenta
    const dura = Math.max(520, 1100 - this.pontos * 22);
    this.timerHolofote = setTimeout(() => { this.combo = 0; this.acenderOutro(); }, dura);
  }

  tocarHolofote(i: number): void {
    if (this.fase !== 'jogando' || this.jogo !== 'holofote') return;
    if (i === this.aceso) {
      this.pontos++;
      this.combo++;
      this.acenderOutro();
    } else {
      this.combo = 0;
      this.errado = i;
      this.pontos = Math.max(0, this.pontos - 1);
      setTimeout(() => { if (this.errado === i) this.errado = -1; }, 250);
      this.vibrar(40);
    }
  }

  trackId(_: number, x: { id: number }) {
    return x.id;
  }
}
