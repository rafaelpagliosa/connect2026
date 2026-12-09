import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { Letra, ServicoMusicService } from '../../publico/services/servico-music.service';

/**
 * Letra da música pro artista (LRCLIB, grátis). Se a letra for sincronizada,
 * "Acompanhar" vai acendendo o verso da vez e rolando sozinho.
 * Só o artista vê (não vai pro público nem pro telão).
 */
@Component({
    selector: 'app-letra',
    templateUrl: './letra.component.html',
    styleUrls: ['./letra.component.scss'],
    standalone: false
})
export class LetraComponent implements OnInit, OnDestroy {
  @Input() musica = '';
  @Input() artista = '';
  @Output() fechar = new EventEmitter<void>();

  /** Busca da cifra no Cifra Club (abre o site deles; não copiamos a cifra). */
  get linkCifra(): string {
    return 'https://www.cifraclub.com.br/?q=' + encodeURIComponent(`${this.musica} ${this.artista}`.trim());
  }

  carregando = true;
  letra: Letra | null = null;
  tamanho = 18;
  // acompanhar (letra sincronizada)
  tocando = false;
  segundos = 0;
  atual = -1;
  private inicio = 0;
  private timer?: any;

  constructor(private musicas: ServicoMusicService, private el: ElementRef<HTMLElement>) { }

  async ngOnInit(): Promise<void> {
    this.letra = await this.musicas.letra(this.musica, this.artista);
    this.carregando = false;
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  get linkBusca(): string {
    return 'https://www.google.com/search?q=' + encodeURIComponent(`letra ${this.musica} ${this.artista}`);
  }

  get tempo(): string {
    const s = Math.max(0, Math.floor(this.segundos));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  alternar(): void {
    if (this.tocando) { this.tocando = false; clearInterval(this.timer); return; }
    this.tocando = true;
    this.inicio = performance.now() - this.segundos * 1000;
    this.timer = setInterval(() => this.passo(), 200);
  }

  /** Ajuste fino: a música começou antes/depois do "Acompanhar". */
  ajustar(d: number): void {
    this.segundos = Math.max(0, this.segundos + d);
    this.inicio = performance.now() - this.segundos * 1000;
    this.passo();
  }

  /** Toca num verso: o tempo pula pra ele. */
  irPara(i: number): void {
    const l = this.letra?.linhas?.[i];
    if (!l) return;
    this.segundos = l.t;
    this.inicio = performance.now() - l.t * 1000;
    this.passo();
  }

  private passo(): void {
    if (this.tocando) this.segundos = (performance.now() - this.inicio) / 1000;
    const ls = this.letra?.linhas || [];
    let i = -1;
    while (i + 1 < ls.length && ls[i + 1].t <= this.segundos) i++;
    if (i !== this.atual) {
      this.atual = i;
      setTimeout(() => this.el.nativeElement.querySelector('.lt-linha.on')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }
  }
}
