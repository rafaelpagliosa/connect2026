import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output, ViewChild } from '@angular/core';

/**
 * Editor de foto do álbum (estilo story): filtros, ajustes, textos, adesivos,
 * molduras e formato. Tudo é desenhado num canvas e "gravado" na imagem final,
 * então a foto editada aparece igual em qualquer lugar (álbum, stories, telão).
 *
 * Filtros/ajustes são feitos por matriz de cor (pixel a pixel), não por ctx.filter,
 * pra funcionar também no Safari/iPhone.
 */

// ------------------------------------------------------------------ cor (matriz 3x4)
type Op = ['cinza' | 'sepia' | 'sat' | 'matiz' | 'brilho' | 'contraste', number];
type Matriz = number[]; // 12 números: [r0 r1 r2 ro, g0 g1 g2 go, b0 b1 b2 bo] (offsets em 0..255)

const IDENT: Matriz = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function matrizDe(op: Op): Matriz {
  const [t, v] = op;
  if (t === 'brilho') return [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0];
  if (t === 'contraste') { const o = (0.5 - 0.5 * v) * 255; return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o]; }
  if (t === 'cinza') {
    const a = 1 - v;
    return [.2126 + .7874 * a, .7152 - .7152 * a, .0722 - .0722 * a, 0,
      .2126 - .2126 * a, .7152 + .2848 * a, .0722 - .0722 * a, 0,
      .2126 - .2126 * a, .7152 - .7152 * a, .0722 + .9278 * a, 0];
  }
  if (t === 'sepia') {
    const a = 1 - v;
    return [.393 + .607 * a, .769 - .769 * a, .189 - .189 * a, 0,
      .349 - .349 * a, .686 + .314 * a, .168 - .168 * a, 0,
      .272 - .272 * a, .534 - .534 * a, .131 + .869 * a, 0];
  }
  if (t === 'sat') {
    return [.213 + .787 * v, .715 - .715 * v, .072 - .072 * v, 0,
      .213 - .213 * v, .715 + .285 * v, .072 - .072 * v, 0,
      .213 - .213 * v, .715 - .715 * v, .072 + .928 * v, 0];
  }
  // matiz (graus)
  const r = v * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [.213 + c * .787 - s * .213, .715 - c * .715 - s * .715, .072 - c * .072 + s * .928, 0,
    .213 - c * .213 + s * .143, .715 + c * .285 + s * .140, .072 - c * .072 - s * .283, 0,
    .213 - c * .213 - s * .787, .715 - c * .715 + s * .715, .072 + c * .928 + s * .072, 0];
}

/** f depois de m (aplica m, depois f). */
function compor(f: Matriz, m: Matriz): Matriz {
  const o: Matriz = new Array(12).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      o[i * 4 + j] = f[i * 4] * m[j] + f[i * 4 + 1] * m[4 + j] + f[i * 4 + 2] * m[8 + j];
    }
    o[i * 4 + 3] = f[i * 4] * m[3] + f[i * 4 + 1] * m[7] + f[i * 4 + 2] * m[11] + f[i * 4 + 3];
  }
  return o;
}

function cssDe(ops: Op[]): string {
  if (!ops.length) return 'none';
  return ops.map(([t, v]) => t === 'cinza' ? `grayscale(${v})` : t === 'sepia' ? `sepia(${v})` : t === 'sat' ? `saturate(${v})`
    : t === 'matiz' ? `hue-rotate(${v}deg)` : t === 'brilho' ? `brightness(${v})` : `contrast(${v})`).join(' ');
}

// ------------------------------------------------------------------ catálogos
export interface FiltroFoto { id: string; nome: string; ops: Op[] }

export const FILTROS_FOTO: FiltroFoto[] = [
  { id: 'normal', nome: 'Normal', ops: [] },
  { id: 'vivo', nome: 'Vivo', ops: [['sat', 1.6], ['contraste', 1.1]] },
  { id: 'verao', nome: 'Verão', ops: [['sat', 1.35], ['brilho', 1.08], ['matiz', -5]] },
  { id: 'quente', nome: 'Quente', ops: [['sepia', .35], ['sat', 1.3], ['matiz', -10]] },
  { id: 'dourado', nome: 'Dourado', ops: [['sepia', .55], ['sat', 1.7], ['matiz', -12], ['brilho', 1.04]] },
  { id: 'frio', nome: 'Frio', ops: [['sat', 1.1], ['matiz', 15], ['brilho', 1.03]] },
  { id: 'neon', nome: 'Neon', ops: [['sat', 2], ['matiz', -25], ['contraste', 1.2]] },
  { id: 'rosa', nome: 'Rosé', ops: [['sepia', .25], ['sat', 1.4], ['matiz', -35]] },
  { id: 'balada', nome: 'Balada', ops: [['matiz', 40], ['sat', 1.6], ['contraste', 1.15], ['brilho', .92]] },
  { id: 'noite', nome: 'Noite', ops: [['brilho', .8], ['contraste', 1.2], ['sat', 1.2]] },
  { id: 'drama', nome: 'Drama', ops: [['contraste', 1.45], ['sat', .8], ['brilho', .9]] },
  { id: 'vintage', nome: 'Vintage', ops: [['sepia', .5], ['contraste', .9], ['brilho', 1.05], ['sat', .8]] },
  { id: 'desbotado', nome: 'Desbotado', ops: [['contraste', .82], ['brilho', 1.1], ['sat', .7]] },
  { id: 'pb', nome: 'P&B', ops: [['cinza', 1], ['contraste', 1.1]] },
  { id: 'noir', nome: 'Noir', ops: [['cinza', 1], ['contraste', 1.6], ['brilho', .85]] },
];

export interface FonteFoto { id: string; nome: string; familia: string; peso: string; estilo?: string; maiuscula?: boolean; google?: string }

export const FONTES_FOTO: FonteFoto[] = [
  { id: 'moderna', nome: 'Moderna', familia: 'Inter, system-ui, sans-serif', peso: '800' },
  { id: 'forte', nome: 'Forte', familia: 'Anton, Impact, sans-serif', peso: '400', maiuscula: true },
  { id: 'bebas', nome: 'Cartaz', familia: '"Bebas Neue", Impact, sans-serif', peso: '400', maiuscula: true, google: 'Bebas+Neue' },
  { id: 'marcador', nome: 'Marcador', familia: '"Permanent Marker", cursive', peso: '400', google: 'Permanent+Marker' },
  { id: 'pacifico', nome: 'Surf', familia: 'Pacifico, cursive', peso: '400', google: 'Pacifico' },
  { id: 'lobster', nome: 'Retrô', familia: 'Lobster, cursive', peso: '400', google: 'Lobster' },
  { id: 'caneta', nome: 'Caneta', familia: 'Caveat, cursive', peso: '700', google: 'Caveat:wght@700' },
  { id: 'elegante', nome: 'Elegante', familia: '"Playfair Display", Georgia, serif', peso: '700', estilo: 'italic', google: 'Playfair+Display:ital,wght@1,700' },
  { id: 'neon', nome: 'Letreiro', familia: 'Monoton, cursive', peso: '400', maiuscula: true, google: 'Monoton' },
  { id: 'redonda', nome: 'Redonda', familia: 'Righteous, sans-serif', peso: '400', google: 'Righteous' },
  { id: 'gamer', nome: 'Gamer', familia: '"Press Start 2P", monospace', peso: '400', maiuscula: true, google: 'Press+Start+2P' },
  { id: 'maquina', nome: 'Máquina', familia: '"Courier New", monospace', peso: '700' },
];

export const CORES_FOTO = ['#FFFFFF', '#0B0B0F', '#22C3EE', '#7CFF5B', '#FACC15', '#FB923C', '#EF4444', '#F472B6', '#A78BFA', '#3B82F6', '#10B981', '#F5E6C8'];

export type EstiloTexto = 'nada' | 'sombra' | 'caixa' | 'contorno' | 'neon';
export const ESTILOS_TEXTO: { id: EstiloTexto; nome: string }[] = [
  { id: 'nada', nome: 'Simples' }, { id: 'sombra', nome: 'Sombra' }, { id: 'caixa', nome: 'Caixa' },
  { id: 'contorno', nome: 'Contorno' }, { id: 'neon', nome: 'Neon' },
];

export const EMOJIS_FOTO = ['🔥', '🎉', '🎶', '❤️', '😎', '🍻', '🥂', '🍾', '✨', '🙌', '💃', '🕺', '🎧', '🤘', '😍', '🤩',
  '👑', '💥', '⚡', '🌙', '🌈', '🎤', '📸', '💯', '🥳', '😂', '🫶', '💖', '⭐', '🎸', '🪩', '🌟'];

export type MolduraFoto = 'nenhuma' | 'polaroid' | 'neon' | 'filme' | 'connect' | 'ingresso' | 'revista';
export const MOLDURAS_FOTO: { id: MolduraFoto; nome: string; icone: string }[] = [
  { id: 'nenhuma', nome: 'Nenhuma', icone: 'ban-outline' },
  { id: 'connect', nome: 'CONNECT', icone: 'link-outline' },
  { id: 'polaroid', nome: 'Polaroid', icone: 'image-outline' },
  { id: 'neon', nome: 'Neon', icone: 'flash-outline' },
  { id: 'filme', nome: 'Filme', icone: 'film-outline' },
  { id: 'ingresso', nome: 'Ingresso', icone: 'ticket-outline' },
  { id: 'revista', nome: 'Capa', icone: 'newspaper-outline' },
];

export type FormatoFoto = 'original' | '1:1' | '4:5' | '9:16' | '16:9';
export const FORMATOS_FOTO: { id: FormatoFoto; nome: string }[] = [
  { id: 'original', nome: 'Original' }, { id: '1:1', nome: 'Quadrado' }, { id: '4:5', nome: 'Retrato' },
  { id: '9:16', nome: 'Story' }, { id: '16:9', nome: 'Paisagem' },
];

interface Item {
  id: number;
  tipo: 'texto' | 'emoji';
  texto: string;
  x: number; y: number;   // centro, 0..1 do canvas
  tam: number;            // altura da letra, fração da largura
  rot: number;            // graus
  fonte: string;
  cor: string;
  estilo: EstiloTexto;
  caixa?: { x: number; y: number; w: number; h: number }; // última área desenhada (px do canvas de preview)
}

type Aba = 'filtros' | 'ajustes' | 'texto' | 'adesivos' | 'moldura';

@Component({
    selector: 'app-editor-foto',
    templateUrl: './editor-foto.component.html',
    styleUrls: ['./editor-foto.component.scss'],
    standalone: false
})
export class EditorFotoComponent implements AfterViewInit, OnDestroy {
  /** Foto escolhida pela pessoa. */
  @Input() arquivo?: File;
  /** Dados pros adesivos/molduras. */
  @Input() evento = { titulo: '', codigo: '', local: '' };
  @Input() autor = '';
  /** Texto do botão final. */
  @Input() botao = 'Publicar';

  @Output() pronto = new EventEmitter<string>();
  @Output() cancelar = new EventEmitter<void>();

  @ViewChild('tela') telaRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('area') areaRef!: ElementRef<HTMLElement>;

  readonly filtros = FILTROS_FOTO;
  readonly fontes = FONTES_FOTO;
  readonly cores = CORES_FOTO;
  readonly estilos = ESTILOS_TEXTO;
  readonly emojis = EMOJIS_FOTO;
  readonly molduras = MOLDURAS_FOTO;
  readonly formatos = FORMATOS_FOTO;
  readonly abas: { id: Aba; nome: string; icone: string }[] = [
    { id: 'filtros', nome: 'Filtros', icone: 'color-filter-outline' },
    { id: 'ajustes', nome: 'Ajustes', icone: 'options-outline' },
    { id: 'texto', nome: 'Texto', icone: 'text-outline' },
    { id: 'adesivos', nome: 'Adesivos', icone: 'happy-outline' },
    { id: 'moldura', nome: 'Moldura', icone: 'albums-outline' },
  ];

  aba: Aba = 'filtros';
  carregando = true;
  salvando = false;
  miniatura = '';

  // estado da edição
  filtro = 'normal';
  ajustes = { brilho: 1, contraste: 1, saturacao: 1, temperatura: 0, vinheta: 0 };
  moldura: MolduraFoto = 'nenhuma';
  formato: FormatoFoto = 'original';
  zoom = 1;
  pan = { x: 0, y: 0 };
  itens: Item[] = [];
  selecionado?: Item;

  private seq = 0;
  private fonte?: HTMLCanvasElement;      // original (até 1600 px)
  private previa?: HTMLCanvasElement;     // original reduzido (preview)
  private previaFiltrada?: HTMLCanvasElement;
  private quadro = 0;
  private arrasto?: { tipo: 'item' | 'pan'; item?: Item; x: number; y: number; ix: number; iy: number; px: number; py: number };
  private observador?: ResizeObserver;

  get itemTexto(): Item | undefined {
    return this.selecionado?.tipo === 'texto' ? this.selecionado : undefined;
  }

  get stickersInfo(): { rotulo: string; texto: string }[] {
    const agora = new Date();
    const hora = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const data = agora.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const l = [
      { rotulo: 'Evento', texto: this.evento.titulo },
      { rotulo: 'Número', texto: this.evento.codigo ? `#${this.evento.codigo} no CONNECT` : '' },
      { rotulo: 'Local', texto: this.evento.local ? `📍 ${this.evento.local}` : '' },
      { rotulo: 'Hora', texto: `🕒 ${hora}` },
      { rotulo: 'Data', texto: `📅 ${data}` },
      { rotulo: 'Eu fui', texto: 'EU FUI! 🙌' },
      { rotulo: 'Melhor noite', texto: 'MELHOR NOITE ✨' },
      { rotulo: 'Com a galera', texto: 'COM A GALERA 🫶' },
    ];
    return l.filter(s => s.texto);
  }

  async ngAfterViewInit(): Promise<void> {
    this.carregarFontesGoogle();
    (document as any).fonts?.addEventListener?.('loadingdone', this.aoCarregarFonte);
    this.observador = new ResizeObserver(() => this.ajustarTela());
    this.observador.observe(this.areaRef.nativeElement);
    if (!this.arquivo) return;
    try {
      const img = await this.lerImagem(this.arquivo);
      this.fonte = this.reduzir(img, 1600);
      this.previa = this.reduzir(img, 900);
      this.miniatura = this.reduzir(img, 140).toDataURL('image/jpeg', .7);
      this.refiltrar();
      this.carregando = false;
      setTimeout(() => this.ajustarTela());
    } catch {
      this.cancelar.emit();
    }
  }

  /** Quando uma fonte do Google termina de carregar, redesenha. */
  private aoCarregarFonte = () => this.redesenhar();

  ngOnDestroy(): void {
    (document as any).fonts?.removeEventListener?.('loadingdone', this.aoCarregarFonte);
    this.observador?.disconnect();
    cancelAnimationFrame(this.quadro);
  }

  @HostListener('document:keydown.escape')
  esc(): void {
    this.cancelar.emit();
  }

  // ---------------------------------------------------------------- carregar
  private lerImagem(arq: File): Promise<HTMLImageElement> {
    return new Promise((ok, erro) => {
      const url = URL.createObjectURL(arq);
      const img = new Image();
      img.onload = () => { ok(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
      img.onerror = erro;
      img.src = url;
    });
  }

  private reduzir(img: CanvasImageSource & { width: number; height: number }, max: number): HTMLCanvasElement {
    const e = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * e));
    c.height = Math.max(1, Math.round(img.height * e));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  /** Fontes do editor vêm do Google só quando o editor abre. */
  private carregarFontesGoogle(): void {
    const id = 'cf-fontes-editor';
    if (document.getElementById(id)) return;
    const familias = this.fontes.filter(f => f.google).map(f => 'family=' + f.google).join('&');
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${familias}&display=swap`;
    document.head.appendChild(link);
  }

  // ---------------------------------------------------------------- filtros
  cssFiltro(f: FiltroFoto): string {
    return cssDe(f.ops);
  }

  private matrizAtual(): Matriz {
    const f = this.filtros.find(x => x.id === this.filtro) || this.filtros[0];
    const a = this.ajustes;
    const ops: Op[] = [...f.ops, ['brilho', a.brilho], ['contraste', a.contraste], ['sat', a.saturacao]];
    let m = IDENT;
    for (const op of ops) m = compor(matrizDe(op), m);
    // temperatura: puxa o vermelho e tira o azul (ou o contrário)
    const t = a.temperatura * 28;
    m = compor([1, 0, 0, t, 0, 1, 0, t * .25, 0, 0, 1, -t], m);
    return m;
  }

  private aplicarMatriz(origem: HTMLCanvasElement): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = origem.width;
    c.height = origem.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(origem, 0, 0);
    const m = this.matrizAtual();
    if (m.every((v, i) => Math.abs(v - IDENT[i]) < 1e-6)) return c;
    const dados = ctx.getImageData(0, 0, c.width, c.height);
    const d = dados.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
      d[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
      d[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
    }
    ctx.putImageData(dados, 0, 0);
    return c;
  }

  private refiltrar(): void {
    if (!this.previa) return;
    this.previaFiltrada = this.aplicarMatriz(this.previa);
    this.redesenhar();
  }

  escolherFiltro(id: string): void {
    this.filtro = id;
    this.refiltrar();
  }

  mudouAjuste(): void {
    this.refiltrar();
  }

  zerarAjustes(): void {
    this.ajustes = { brilho: 1, contraste: 1, saturacao: 1, temperatura: 0, vinheta: 0 };
    this.refiltrar();
  }

  // ---------------------------------------------------------------- formato / moldura
  escolherFormato(f: FormatoFoto): void {
    this.formato = f;
    this.pan = { x: 0, y: 0 };
    this.ajustarTela();
  }

  escolherMoldura(m: MolduraFoto): void {
    this.moldura = m;
    this.redesenhar();
  }

  private proporcao(): number {
    const p: Record<FormatoFoto, number> = { original: 0, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9 };
    return p[this.formato] || (this.fonte ? this.fonte.width / this.fonte.height : 1);
  }

  /** Tamanho do canvas de preview: cabe na área, na proporção escolhida. */
  ajustarTela(): void {
    const area = this.areaRef?.nativeElement;
    const tela = this.telaRef?.nativeElement;
    if (!area || !tela || !this.fonte) return;
    const pr = this.proporcao();
    const aw = Math.max(50, area.clientWidth - 16), ah = Math.max(50, area.clientHeight - 16);
    let w = aw, h = aw / pr;
    if (h > ah) { h = ah; w = ah * pr; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    tela.style.width = Math.round(w) + 'px';
    tela.style.height = Math.round(h) + 'px';
    tela.width = Math.round(w * dpr);
    tela.height = Math.round(h * dpr);
    this.redesenhar();
  }

  // ---------------------------------------------------------------- itens
  adicionarTexto(texto = 'Seu texto aqui', estilo: EstiloTexto = 'sombra', fonte = 'moderna', cor = '#FFFFFF', tam = .085): void {
    const it: Item = { id: ++this.seq, tipo: 'texto', texto, x: .5, y: .5 + (this.itens.length % 4) * .06, tam, rot: 0, fonte, cor, estilo };
    this.itens.push(it);
    this.selecionado = it;
    this.aba = 'texto';
    this.redesenhar();
  }

  adicionarEmoji(e: string): void {
    const it: Item = {
      id: ++this.seq, tipo: 'emoji', texto: e, x: .3 + Math.random() * .4, y: .3 + Math.random() * .4,
      tam: .16, rot: Math.round(Math.random() * 30 - 15), fonte: 'moderna', cor: '#FFFFFF', estilo: 'nada',
    };
    this.itens.push(it);
    this.selecionado = it;
    this.redesenhar();
  }

  adicionarInfo(texto: string): void {
    const it: Item = { id: ++this.seq, tipo: 'texto', texto, x: .5, y: .2 + (this.itens.length % 5) * .1, tam: .05, rot: -3, fonte: 'moderna', cor: '#FFFFFF', estilo: 'caixa' };
    this.itens.push(it);
    this.selecionado = it;
    this.redesenhar();
  }

  mudarItem(m: Partial<Item>): void {
    if (!this.selecionado) return;
    Object.assign(this.selecionado, m);
    this.redesenhar();
    // fonte nova: espera baixar e desenha de novo
    const f = m.fonte && this.fontes.find(x => x.id === m.fonte);
    if (f) (document as any).fonts?.load?.(`${f.estilo || 'normal'} ${f.peso} 40px ${f.familia}`).then(() => this.redesenhar()).catch(() => null);
  }

  apagarItem(): void {
    if (!this.selecionado) return;
    this.itens = this.itens.filter(i => i !== this.selecionado);
    this.selecionado = undefined;
    this.redesenhar();
  }

  trazerPraFrente(): void {
    const s = this.selecionado;
    if (!s) return;
    this.itens = [...this.itens.filter(i => i !== s), s];
    this.redesenhar();
  }

  fonteCss(id: string): Record<string, string> {
    const f = this.fontes.find(x => x.id === id) || this.fontes[0];
    return { 'font-family': f.familia, 'font-weight': f.peso, 'font-style': f.estilo || 'normal', 'text-transform': f.maiuscula ? 'uppercase' : 'none' };
  }

  // ---------------------------------------------------------------- arrastar
  private ponto(ev: PointerEvent): { x: number; y: number } {
    const tela = this.telaRef.nativeElement;
    const r = tela.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * tela.width / r.width, y: (ev.clientY - r.top) * tela.height / r.height };
  }

  apertou(ev: PointerEvent): void {
    const p = this.ponto(ev);
    const alvo = [...this.itens].reverse().find(i => i.caixa && p.x >= i.caixa.x && p.x <= i.caixa.x + i.caixa.w && p.y >= i.caixa.y && p.y <= i.caixa.y + i.caixa.h);
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    if (alvo) {
      this.selecionado = alvo;
      if (alvo.tipo === 'texto' && this.aba !== 'texto') this.aba = 'texto';
      this.arrasto = { tipo: 'item', item: alvo, x: p.x, y: p.y, ix: alvo.x, iy: alvo.y, px: 0, py: 0 };
    } else {
      this.selecionado = undefined;
      this.arrasto = { tipo: 'pan', x: p.x, y: p.y, ix: 0, iy: 0, px: this.pan.x, py: this.pan.y };
    }
    this.redesenhar();
  }

  moveu(ev: PointerEvent): void {
    const a = this.arrasto;
    if (!a) return;
    const tela = this.telaRef.nativeElement;
    const p = this.ponto(ev);
    if (a.tipo === 'item' && a.item) {
      a.item.x = Math.min(1, Math.max(0, a.ix + (p.x - a.x) / tela.width));
      a.item.y = Math.min(1, Math.max(0, a.iy + (p.y - a.y) / tela.height));
    } else {
      const g = this.geometria(tela.width, tela.height);
      if (g.folgaX > 0) this.pan.x = Math.min(1, Math.max(-1, a.px + (p.x - a.x) / g.folgaX));
      if (g.folgaY > 0) this.pan.y = Math.min(1, Math.max(-1, a.py + (p.y - a.y) / g.folgaY));
    }
    this.redesenhar();
  }

  soltou(): void {
    this.arrasto = undefined;
  }

  // ---------------------------------------------------------------- desenhar
  redesenhar(): void {
    cancelAnimationFrame(this.quadro);
    this.quadro = requestAnimationFrame(() => {
      const tela = this.telaRef?.nativeElement;
      if (!tela || !this.previaFiltrada) return;
      this.desenhar(tela.getContext('2d')!, tela.width, tela.height, this.previaFiltrada, true);
    });
  }

  /** Área da foto dentro da moldura + folga pra arrastar. */
  private geometria(W: number, H: number) {
    const m = this.moldura;
    let r = { x: 0, y: 0, w: W, h: H };
    if (m === 'polaroid') r = { x: W * .05, y: W * .05, w: W * .9, h: H - W * .05 - H * .17 };
    else if (m === 'neon') r = { x: W * .035, y: W * .035, w: W * .93, h: H - W * .07 };
    else if (m === 'filme') r = { x: 0, y: H * .09, w: W, h: H * .82 };
    else if (m === 'ingresso') r = { x: W * .04, y: W * .04, w: W * .92, h: H - W * .04 - H * .2 };
    const src = this.fonte!;
    const esc = Math.max(r.w / src.width, r.h / src.height) * this.zoom;
    const dw = src.width * esc, dh = src.height * esc;
    return { r, dw, dh, folgaX: (dw - r.w) / 2, folgaY: (dh - r.h) / 2 };
  }

  private desenhar(ctx: CanvasRenderingContext2D, W: number, H: number, foto: HTMLCanvasElement, previa: boolean): void {
    const g = this.geometria(W, H);
    const { r } = g;
    const m = this.moldura;
    ctx.save();
    ctx.clearRect(0, 0, W, H);

    // fundo da moldura
    if (m === 'polaroid') { ctx.fillStyle = '#FBFAF6'; ctx.fillRect(0, 0, W, H); }
    else if (m === 'neon') {
      const gr = ctx.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, '#00C6FF'); gr.addColorStop(.5, '#7CFF5B'); gr.addColorStop(1, '#FF3D7F');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    } else if (m === 'filme') { ctx.fillStyle = '#0B0B0F'; ctx.fillRect(0, 0, W, H); }
    else if (m === 'ingresso') {
      const gr = ctx.createLinearGradient(0, 0, W, 0);
      gr.addColorStop(0, '#FF3D7F'); gr.addColorStop(1, '#FF9A3D');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    }

    // foto
    ctx.save();
    ctx.beginPath();
    if (m === 'neon' || m === 'ingresso') this.retArredondado(ctx, r.x, r.y, r.w, r.h, W * .03); else ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    const dx = r.x + (r.w - g.dw) / 2 + this.pan.x * g.folgaX;
    const dy = r.y + (r.h - g.dh) / 2 + this.pan.y * g.folgaY;
    ctx.drawImage(foto, dx, dy, g.dw, g.dh);
    if (this.ajustes.vinheta > 0) {
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2, raio = Math.hypot(r.w, r.h) / 2;
      const v = ctx.createRadialGradient(cx, cy, raio * .45, cx, cy, raio);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, `rgba(0,0,0,${this.ajustes.vinheta})`);
      ctx.fillStyle = v;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.restore();

    // detalhes da moldura (por cima da foto)
    this.desenharMoldura(ctx, W, H, r);

    // textos e adesivos
    for (const it of this.itens) this.desenharItem(ctx, it, W, H, previa);

    ctx.restore();
  }

  private desenharMoldura(ctx: CanvasRenderingContext2D, W: number, H: number, r: { x: number; y: number; w: number; h: number }): void {
    const m = this.moldura;
    const ev = this.evento;
    if (m === 'polaroid') {
      const base = r.y + r.h;
      ctx.fillStyle = '#26262b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${W * .065}px Caveat, "Segoe Script", cursive`;
      ctx.fillText(this.cortar(ctx, ev.titulo || 'CONNECT', W * .85), W / 2, base + (H - base) * .42);
      ctx.font = `500 ${W * .03}px Inter, sans-serif`;
      ctx.fillStyle = '#8a8a90';
      const data = new Date().toLocaleDateString('pt-BR');
      ctx.fillText(`${data}${ev.codigo ? '  ·  #' + ev.codigo : ''}`, W / 2, base + (H - base) * .75);
    } else if (m === 'filme') {
      ctx.fillStyle = '#F5F5F5';
      const furo = H * .035, passo = furo * 1.9;
      for (let x = passo * .4; x < W; x += passo) {
        this.retArredondado(ctx, x, H * .025, furo, furo * .9, furo * .2); ctx.fill();
        this.retArredondado(ctx, x, H - H * .025 - furo * .9, furo, furo * .9, furo * .2); ctx.fill();
      }
      ctx.font = `600 ${H * .022}px "Courier New", monospace`;
      ctx.fillStyle = '#FACC15';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`CONNECT ${ev.codigo ? '#' + ev.codigo : ''}  ▸ ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, W * .03, H * .91 + H * .022);
    } else if (m === 'connect') {
      const alt = H * .14;
      const gr = ctx.createLinearGradient(0, H - alt * 1.6, 0, H);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.82)');
      ctx.fillStyle = gr; ctx.fillRect(0, H - alt * 1.6, W, alt * 1.6);
      const y = H - alt * .45;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = `400 ${W * .07}px Anton, Impact, sans-serif`;
      const logo = ctx.createLinearGradient(W * .05, 0, W * .4, 0);
      logo.addColorStop(0, '#FFFFFF'); logo.addColorStop(1, '#22C3EE');
      ctx.fillStyle = logo;
      ctx.fillText('CONNECT', W * .05, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${W * .04}px Inter, sans-serif`;
      if (ev.codigo) ctx.fillText('#' + ev.codigo, W * .95, y - W * .02);
      ctx.font = `500 ${W * .028}px Inter, sans-serif`;
      ctx.fillStyle = '#d4d4d8';
      ctx.fillText(this.cortar(ctx, ev.titulo, W * .45), W * .95, y + W * .028);
    } else if (m === 'ingresso') {
      const topo = r.y + r.h;
      // picote
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let x = W * .05; x < W * .95; x += W * .03) ctx.fillRect(x, topo + H * .025, W * .015, H * .004);
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.font = `400 ${W * .075}px Anton, Impact, sans-serif`;
      ctx.fillText(this.cortar(ctx, (ev.titulo || 'CONNECT').toUpperCase(), W * .62), W * .06, topo + (H - topo) * .45);
      ctx.font = `600 ${W * .03}px Inter, sans-serif`;
      ctx.fillText(this.cortar(ctx, `ADMIT ONE · ${this.autor || 'VIP'}`.toUpperCase(), W * .6), W * .06, topo + (H - topo) * .75);
      ctx.textAlign = 'right';
      ctx.font = `800 ${W * .06}px Inter, sans-serif`;
      ctx.fillText(ev.codigo ? '#' + ev.codigo : '★', W * .94, topo + (H - topo) * .55);
    } else if (m === 'revista') {
      const gr = ctx.createLinearGradient(0, 0, 0, H * .3);
      gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H * .3);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `400 ${W * .2}px Anton, Impact, sans-serif`;
      ctx.fillText('CONNECT', W / 2, H * .025, W * .92);
      ctx.font = `700 ${W * .032}px Inter, sans-serif`;
      ctx.fillText(this.cortar(ctx, `EDIÇÃO ${ev.titulo || 'ESPECIAL'}`.toUpperCase(), W * .9), W / 2, H * .025 + W * .21);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.font = `800 ${W * .045}px Inter, sans-serif`;
      ctx.fillStyle = '#FACC15';
      ctx.fillText(this.cortar(ctx, (this.autor || 'A GALERA').toUpperCase(), W * .8), W * .05, H * .93);
      ctx.font = `600 ${W * .03}px Inter, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('NA NOITE MAIS FALADA DA CIDADE', W * .05, H * .965);
    }
  }

  private desenharItem(ctx: CanvasRenderingContext2D, it: Item, W: number, H: number, previa: boolean): void {
    const f = this.fontes.find(x => x.id === it.fonte) || this.fontes[0];
    const tam = it.tam * W;
    const linhas = (f.maiuscula && it.tipo === 'texto' ? it.texto.toUpperCase() : it.texto).split('\n');
    ctx.save();
    ctx.translate(it.x * W, it.y * H);
    ctx.rotate(it.rot * Math.PI / 180);
    ctx.font = it.tipo === 'emoji' ? `${tam}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`
      : `${f.estilo || 'normal'} ${f.peso} ${tam}px ${f.familia}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const alt = tam * 1.2;
    const larg = Math.max(...linhas.map(l => ctx.measureText(l).width), tam * .5);
    const totalH = alt * linhas.length;
    const pad = tam * .35;

    if (it.estilo === 'caixa') {
      ctx.fillStyle = it.cor;
      this.retArredondado(ctx, -larg / 2 - pad, -totalH / 2 - pad * .6, larg + pad * 2, totalH + pad * 1.2, tam * .3);
      ctx.fill();
    }

    linhas.forEach((l, i) => {
      const y = -totalH / 2 + alt * (i + .5);
      if (it.tipo === 'emoji') { ctx.fillText(l, 0, y); return; }
      if (it.estilo === 'caixa') {
        ctx.fillStyle = this.claro(it.cor) ? '#0B0B0F' : '#FFFFFF';
        ctx.fillText(l, 0, y);
      } else if (it.estilo === 'contorno') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = tam * .14;
        ctx.strokeStyle = this.claro(it.cor) ? '#0B0B0F' : '#FFFFFF';
        ctx.strokeText(l, 0, y);
        ctx.fillStyle = it.cor;
        ctx.fillText(l, 0, y);
      } else if (it.estilo === 'neon') {
        ctx.shadowColor = it.cor;
        ctx.fillStyle = it.cor;
        for (const b of [tam * .9, tam * .45, tam * .2]) { ctx.shadowBlur = b; ctx.fillText(l, 0, y); }
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = .85;
        ctx.fillText(l, 0, y);
        ctx.globalAlpha = 1;
      } else {
        if (it.estilo === 'sombra') { ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = tam * .35; ctx.shadowOffsetY = tam * .06; }
        ctx.fillStyle = it.cor;
        ctx.fillText(l, 0, y);
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      }
    });
    ctx.restore();

    // área pra tocar/arrastar (sem rotação, com folga)
    const bw = larg + pad * 2.4, bh = totalH + pad * 1.6;
    it.caixa = { x: it.x * W - bw / 2, y: it.y * H - bh / 2, w: bw, h: bh };
    if (previa && it === this.selecionado) {
      ctx.save();
      ctx.setLineDash([W * .012, W * .01]);
      ctx.lineWidth = Math.max(1.5, W * .004);
      ctx.strokeStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0,0,0,.6)';
      ctx.shadowBlur = 4;
      this.retArredondado(ctx, it.caixa.x, it.caixa.y, bw, bh, W * .015);
      ctx.stroke();
      ctx.restore();
    }
  }

  private retArredondado(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private claro(hex: string): boolean {
    const n = parseInt(hex.replace('#', ''), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (r * 299 + g * 587 + b * 114) / 1000 > 150;
  }

  private cortar(ctx: CanvasRenderingContext2D, t: string, max: number): string {
    if (ctx.measureText(t).width <= max) return t;
    while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }

  // ---------------------------------------------------------------- terminar
  async concluir(): Promise<void> {
    if (!this.fonte || this.salvando) return;
    this.salvando = true;
    try {
      await this.esperarFontes();
      const pr = this.proporcao();
      const LADO = 1440;
      const W = pr >= 1 ? LADO : Math.round(LADO * pr);
      const H = pr >= 1 ? Math.round(LADO / pr) : LADO;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      // a caixa de toque é recalculada no tamanho final; guarda pra refazer o preview
      this.desenhar(c.getContext('2d')!, W, H, this.aplicarMatriz(this.fonte), false);
      this.pronto.emit(c.toDataURL('image/jpeg', .86));
    } finally {
      this.salvando = false;
      this.redesenhar();
    }
  }

  private async esperarFontes(): Promise<void> {
    const usadas = new Set(this.itens.map(i => i.fonte));
    const fs = (document as any).fonts;
    if (!fs?.load) return;
    await Promise.all([...usadas].map(id => {
      const f = this.fontes.find(x => x.id === id);
      return f ? fs.load(`${f.estilo || 'normal'} ${f.peso} 40px ${f.familia}`).catch(() => null) : null;
    }).concat([fs.load('400 40px Anton').catch(() => null), fs.load('700 40px Caveat').catch(() => null)]));
  }

}
