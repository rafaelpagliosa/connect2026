import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../core/presenca.service';
import { ActivatedRoute } from '@angular/router';
import { Subscription, interval, merge } from 'rxjs';
import * as QRCode from 'qrcode';

import { BackendService } from '../../core/backend.service';
import {
  Conta, Enquete, Evento, FotoEvento, Mensagem, PerguntaRapida, Pedido, Presente, Recado, Sorteio, Tema, NOMES_TIPO,
  ConfigTelao, configTelao,
} from '../../core/modelos';

interface ItemFeed {
  id: string;
  icone: string;
  nome: string;
  texto: string;
  criadoEm: number;
}

interface Fogo {
  id: number;
  x: number;
  y: number;
  cor: string;
}

interface Gota {
  id: number;
  emoji: string;
  x: number;
  dur: number;
  size: number;
}

/**
 * /telao/:codigo — tela pra projetar no palco (TV, projetor, telão de LED).
 * Liberada com o código de acesso do evento (4 dígitos).
 * Mostra QR pra galera entrar, o que tá rolando no modo do evento e as
 * interações chegando ao vivo (presentes, recados, fotos, sorteio…).
 */
@Component({
    selector: 'app-telao',
    templateUrl: './telao.component.html',
    styleUrls: ['./telao.component.scss'],
    standalone: false
})
export class TelaoComponent implements OnInit, OnDestroy {

  constructor(
    private route: ActivatedRoute,
    private backend: BackendService,
    private presenca: PresencaService
  ) { }

  readonly nomesTipo = NOMES_TIPO;
  readonly teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

  codigo = '';
  evento?: Evento;
  dono?: Conta;

  // acesso
  liberado = false;
  pin = '';
  erroPin = false;

  // tela
  qrUrl = '';
  linkEntrada = '';
  agora = new Date();
  pessoas = 0;
  feed: ItemFeed[] = [];

  // show: lista dos mais pedidos
  proximas: Pedido[] = [];
  /** Show: música tocando agora. */
  tocando?: Pedido;

  /** O que o artista escolheu mostrar (com os padrões). */
  get cfg(): Required<ConfigTelao> {
    return configTelao(this.evento);
  }

  // palestra
  rapida?: PerguntaRapida;
  enquete?: Enquete;
  perguntasChat: Mensagem[] = [];

  // humor
  nivel = 0;
  temas: Tema[] = [];

  // fundo: fotos da galera / capa
  fundos: string[] = [];
  fundoAtual = 0;

  // momentos especiais
  presenteDaVez?: Presente;
  gotas: Gota[] = [];
  /** Fogos de artifício do presente. */
  fogos: Fogo[] = [];
  readonly raios = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  private readonly CORES_FOGO = ['#FFC400', '#FF3D7F', '#00C6FF', '#7CFF5B', '#FF9A3D', '#ffffff'];
  vencedor?: { premio: string; nome: string; rolando: boolean; nomeRolando: string };
  fotoNova?: FotoEvento;

  // ------------------------------------------------ telão novo
  /** Vídeo do artista no fundo (do perfil dele). */
  video = '';
  private videoComErro = '';
  /** O que está no ar: o artista (padrão) ou o álbum de fotos em tela cheia. */
  momento: 'artista' | 'fotos' = 'artista';
  albumFotos: FotoEvento[] = [];
  private idxAlbum = 0;
  private segundosNoMomento = 0;
  private inicioAlbum = 0;
  /** Coluna da direita: recados (show) ou o que está rolando. */
  lateral: ItemFeed[] = [];
  /** Recado novo em destaque por alguns segundos. */
  recadoDaVez?: Recado;
  private filaRecados: Recado[] = [];
  private mostrandoRecado = false;

  /** Segundos com o artista em destaque antes de passar o álbum. */
  private readonly TEMPO_ARTISTA = 45;
  /** Com vídeo: aos X segundos do artista, o vídeo ocupa a tela sozinho por Y segundos. */
  private readonly INICIO_CINEMA = 15;
  private readonly TEMPO_CINEMA = 15;
  /** Segundos de cada foto no álbum. */
  private readonly TEMPO_FOTO = 5;
  /** Fotos por passada do álbum. */
  private readonly FOTOS_POR_VEZ = 6;

  get fotoDaVez(): FotoEvento | undefined {
    return this.albumFotos[this.idxAlbum];
  }

  /** Momento vídeo: some tudo e fica só o vídeo do artista na tela. */
  get cinema(): boolean {
    return !!this.video && this.momento === 'artista' && !this.vencedor
      && this.segundosNoMomento >= this.INICIO_CINEMA && this.segundosNoMomento < this.INICIO_CINEMA + this.TEMPO_CINEMA;
  }

  videoFalhou(): void {
    this.videoComErro = this.video;
    this.video = '';
  }

  /** Alguns navegadores só dão play sozinho com o vídeo mudo — garante. */
  garantirPlay(ev: Event): void {
    const v = ev.target as HTMLVideoElement;
    v.muted = true;
    v.play?.().catch(() => { });
  }

  private passarMomento(): void {
    this.segundosNoMomento++;
    const fotos = this.backend.fotos(this.codigo);
    if (this.momento === 'artista') {
      // sem fotos, o ciclo recomeça (o vídeo volta a ter o momento dele)
      const semAlbum = !fotos.length || !this.cfg.album;
      if (this.segundosNoMomento >= this.TEMPO_ARTISTA && semAlbum) this.segundosNoMomento = 0;
      if (this.segundosNoMomento >= this.TEMPO_ARTISTA && !semAlbum && !this.vencedor) {
        // cada passada mostra um pedaço diferente do álbum
        if (this.inicioAlbum >= fotos.length) this.inicioAlbum = 0;
        this.albumFotos = fotos.slice(this.inicioAlbum, this.inicioAlbum + this.FOTOS_POR_VEZ);
        if (this.albumFotos.length < Math.min(this.FOTOS_POR_VEZ, fotos.length)) {
          this.albumFotos = [...this.albumFotos, ...fotos.slice(0, this.FOTOS_POR_VEZ - this.albumFotos.length)];
        }
        this.inicioAlbum += this.FOTOS_POR_VEZ;
        this.idxAlbum = 0;
        this.momento = 'fotos';
        this.segundosNoMomento = 0;
      }
      return;
    }
    if (this.segundosNoMomento >= this.TEMPO_FOTO) {
      this.segundosNoMomento = 0;
      this.idxAlbum++;
      if (this.idxAlbum >= this.albumFotos.length) {
        this.momento = 'artista';
        this.idxAlbum = 0;
      }
    }
  }

  private mostrarProximoRecado(): void {
    if (this.mostrandoRecado) return;
    const r = this.filaRecados.shift();
    if (!r) return;
    this.mostrandoRecado = true;
    this.recadoDaVez = r;
    setTimeout(() => {
      this.recadoDaVez = undefined;
      setTimeout(() => { this.mostrandoRecado = false; this.mostrarProximoRecado(); }, 600);
    }, 8000);
  }

  private inicio = Date.now();
  private vistos = new Set<string>();
  private filaPresentes: Presente[] = [];
  private mostrandoPresente = false;
  private sorteiosVistos = new Map<string, number | undefined>();
  private subs: Subscription[] = [];
  private seqGota = 0;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('codigo') || '';
    this.evento = this.backend.evento(this.codigo);

    // ?pin=1234 libera direto (botão "Abrir telão" do dono); senão, lembra nesta aba
    const pinUrl = this.route.snapshot.queryParamMap.get('pin');
    let lembrado = false;
    try { lembrado = sessionStorage.getItem('cf-telao-' + this.codigo) === '1'; } catch { }
    if (lembrado) {
      this.liberar();
    } else if (pinUrl) {
      this.backend.validarPinTelao(this.codigo, pinUrl).then(ok => { if (ok) this.liberar(); });
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.timerMouse);
    this.subs.forEach(s => s.unsubscribe());
  }

  // ================================================================ acesso
  tecla(t: string): void {
    if (!t) return;
    this.erroPin = false;
    if (t === '⌫') {
      this.pin = this.pin.slice(0, -1);
      return;
    }
    if (this.pin.length >= 4) return;
    this.pin += t;
    if (this.pin.length === 4) this.conferirPin();
  }

  /** Mouse escondido depois de 3 s parado; mexeu, volta. */
  mouseParado = false;
  private timerMouse: any;

  @HostListener('document:mousemove')
  mexeuMouse(): void {
    this.mouseParado = false;
    clearTimeout(this.timerMouse);
    this.timerMouse = setTimeout(() => this.mouseParado = true, 3000);
  }

  @HostListener('document:keydown', ['$event'])
  teclado(ev: KeyboardEvent): void {
    if (this.liberado) {
      if (ev.key === 'f' || ev.key === 'F') this.telaCheia();
      return;
    }
    if (/^[0-9]$/.test(ev.key)) this.tecla(ev.key);
    if (ev.key === 'Backspace') this.tecla('⌫');
  }

  private async conferirPin(): Promise<void> {
    if (await this.backend.validarPinTelao(this.codigo, this.pin)) {
      try { sessionStorage.setItem('cf-telao-' + this.codigo, '1'); } catch { }
      this.liberar();
    } else {
      this.erroPin = true;
      setTimeout(() => this.pin = '', 500);
    }
  }

  private liberar(): void {
    this.liberado = true;
    this.inicio = Date.now();
    this.linkEntrada = `${location.origin}/evento/inicio?codigo=${this.codigo}`;
    QRCode.toDataURL(this.linkEntrada, { errorCorrectionLevel: 'M', margin: 1, width: 600 })
      .then((url: string) => this.qrUrl = url)
      .catch(() => { });

    // o que já existia antes de abrir não "chega" de novo
    this.marcarExistentesComoVistos();

    // pessoas com o evento aberto AGORA
    this.subs.push(this.presenca.online$(this.codigo).subscribe(n => this.pessoas = n));
    this.subs.push(
      this.backend.aoVivo(() => 0).subscribe(() => this.carregar()),
      interval(1000).subscribe(() => {
        this.agora = new Date();
        this.passarMomento();
        if (this.evento?.tipo === 'humor') this.nivel = this.calcularNivel();
      }),
      interval(6000).subscribe(() => {
        if (this.fundos.length > 1) this.fundoAtual = (this.fundoAtual + 1) % this.fundos.length;
      }),
    );
  }

  telaCheia(): void {
    const el = document.documentElement as any;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
  }

  // ================================================================ dados
  /**
   * Hora em que o telão abriu. Só vira animação (chuva de presente, foto em
   * destaque, revelação de sorteio) o que acontecer DEPOIS disso — os dados do
   * banco chegam um pouco depois da abertura e não podem "chover" tudo de novo.
   */
  private readonly abertoEm = Date.now() - 3000;

  private ehNovo(quando?: number): boolean {
    return !!quando && quando >= this.abertoEm;
  }

  private marcarExistentesComoVistos(): void {
    const c = this.codigo;
    this.backend.presentes(c).forEach(p => this.vistos.add('g' + p.id));
    this.backend.fotos(c).forEach(f => this.vistos.add('f' + f.id));
    this.backend.recados(c).forEach(r => this.vistos.add('rc' + r.id));
    this.backend.reacoesRecentes(c, 3600).forEach(r => this.vistos.add('r' + r.id));
    this.backend.sorteios(c).forEach(s => this.sorteiosVistos.set(s.id, s.sorteadoEm));
  }

  private carregar(): void {
    const c = this.codigo;
    this.evento = this.backend.evento(c);
    if (!this.evento) return;
    this.dono = this.backend.conta(this.evento.donoId);
    const cfg = this.cfg;
    const v = cfg.fundo === 'video' ? this.dono?.videoTelao || '' : '';
    if (v !== this.videoComErro) this.video = v;

    const fotos = this.backend.fotos(c);
    this.fundos = cfg.fundo === 'capa' && this.evento.capa
      ? [this.evento.capa]
      : [...fotos.slice(0, 10).map(f => f.imagem), ...(this.evento.capa ? [this.evento.capa] : [])];
    if (this.fundoAtual >= this.fundos.length) this.fundoAtual = 0;

    // ---------------------------------------------------- por modo
    if (this.evento.tipo === 'show') {
      const pedidos = this.backend.pedidos(c);
      this.proximas = pedidos.filter(p => p.status === 'fila')
        .sort((a, b) => b.hypes.length - a.hypes.length || a.criadoEm - b.criadoEm).slice(0, 8);
      this.tocando = pedidos.find(p => p.status === 'tocando');
    }
    if (this.evento.tipo === 'palestra') {
      this.rapida = this.backend.perguntaRapidaAberta(c);
      this.enquete = this.backend.enquetes(c).find(e => e.aberta);
      this.perguntasChat = this.backend.mensagens(c).filter(m => !m.organizador).slice(-4).reverse();
    }
    if (this.evento.tipo === 'humor') {
      this.rapida = this.backend.perguntaRapidaAberta(c);
      this.temas = this.backend.temas(c).filter(t => !t.usado).slice(0, 5);
      this.nivel = this.calcularNivel();
    }
    {
      // reações novas (humor, chat da palestra, recados do show) viram bolhas subindo
      this.backend.reacoesRecentes(c, 5).forEach(r => {
        if (this.vistos.has('r' + r.id)) return;
        this.vistos.add('r' + r.id);
        if (this.ehNovo(r.criadoEm) && cfg.reacoes) this.soltarGota(r.emoji, 40 + Math.random() * 30);
      });
    }

    // ---------------------------------------------------- feed (todos)
    const feed: ItemFeed[] = [
      ...this.backend.recados(c).map(r => ({ id: 'r' + r.id, icone: 'chatbubble', nome: r.nome, texto: r.texto, criadoEm: r.criadoEm })),
      ...this.backend.mensagens(c).filter(m => !m.organizador)
        .map(m => ({ id: 'm' + m.id, icone: 'chatbubble', nome: m.nome, texto: m.texto, criadoEm: m.criadoEm })),
      ...this.backend.presentes(c).map(p => ({ id: 'p' + p.id, icone: p.emoji, nome: p.nome, texto: `mandou ${p.tipoNome}`, criadoEm: p.criadoEm })),
      ...this.backend.pedidos(c).map(p => ({ id: 'd' + p.id, icone: 'musical-notes', nome: p.nome, texto: `pediu ${p.musica}`, criadoEm: p.criadoEm })),
      ...this.backend.temas(c).map(t => ({ id: 't' + t.id, icone: 'bulb', nome: t.nome, texto: `sugeriu "${t.texto}"`, criadoEm: t.criadoEm })),
      ...fotos.map(f => ({ id: 'f' + f.id, icone: 'camera', nome: f.nome, texto: 'mandou uma foto', criadoEm: f.criadoEm })),
    ];
    this.feed = feed.sort((a, b) => b.criadoEm - a.criadoEm).slice(0, 7);
    // lateral: no show, só os recados (o fixado primeiro); nos outros, o que está rolando
    this.lateral = this.evento.tipo === 'show'
      ? this.backend.recados(c).slice(0, 5).map(r => ({ id: 'r' + r.id, icone: r.fixadoEm ? 'pin' : 'chatbubble', nome: r.nome, texto: r.texto, criadoEm: r.criadoEm }))
      : this.feed.slice(0, 5);

    // recado novo → destaque grande por alguns segundos
    this.backend.recados(c).slice().reverse().forEach(r => {
      if (this.vistos.has('rc' + r.id)) return;
      this.vistos.add('rc' + r.id);
      if (this.ehNovo(r.criadoEm) && this.evento?.tipo !== 'show') this.filaRecados.push(r);
    });
    this.mostrarProximoRecado();

    // ---------------------------------------------------- momentos
    // presentes novos → fila de "chegando"
    this.backend.presentes(c).slice().reverse().forEach(p => {
      if (this.vistos.has('g' + p.id)) return;
      this.vistos.add('g' + p.id);
      if (this.ehNovo(p.criadoEm) && cfg.presentes) this.filaPresentes.push(p);
    });
    this.mostrarProximoPresente();

    // foto nova → aparece em destaque por alguns segundos
    const fotoNova = cfg.fotoNova ? fotos.find(f => !this.vistos.has('f' + f.id) && this.ehNovo(f.criadoEm)) : undefined;
    fotos.forEach(f => this.vistos.add('f' + f.id));
    if (fotoNova) {
      this.fotoNova = fotoNova;
      this.fundoAtual = 0;
      setTimeout(() => { if (this.fotoNova?.id === fotoNova.id) this.fotoNova = undefined; }, 6000);
    }

    // sorteio que acabou de ser sorteado → revelação em tela cheia
    for (const s of this.backend.sorteios(c)) {
      const antes = this.sorteiosVistos.get(s.id);
      this.sorteiosVistos.set(s.id, s.sorteadoEm);
      if (s.status === 'sorteado' && s.sorteadoEm && s.sorteadoEm !== antes && this.ehNovo(s.sorteadoEm)) this.revelar(s);
    }
  }

  private calcularNivel(): number {
    return Math.min(100, Math.round(this.backend.reacoesRecentes(this.codigo, 30).length * 100 / 40));
  }

  // ------------------------------------------------------- presentes
  private mostrarProximoPresente(): void {
    if (this.mostrandoPresente) return;
    const p = this.filaPresentes.shift();
    if (!p) return;
    this.mostrandoPresente = true;
    this.presenteDaVez = p;
    for (let i = 0; i < 16; i++) setTimeout(() => this.soltarGota(p.emoji), i * 90);
    for (let i = 0; i < 7; i++) setTimeout(() => this.soltarFogo(), i * 420);
    setTimeout(() => {
      this.presenteDaVez = undefined;
      this.mostrandoPresente = false;
      setTimeout(() => this.mostrarProximoPresente(), 300);
    }, 3800);
  }

  private soltarFogo(): void {
    const f: Fogo = {
      id: ++this.seqGota,
      x: 10 + Math.random() * 80,
      y: 20 + Math.random() * 35,
      cor: this.CORES_FOGO[Math.floor(Math.random() * this.CORES_FOGO.length)],
    };
    this.fogos.push(f);
    setTimeout(() => this.fogos = this.fogos.filter(x => x.id !== f.id), 2000);
  }

  private soltarGota(emoji: string, size = 50 + Math.random() * 50): void {
    if (this.gotas.length > 60) return;
    const g: Gota = { id: ++this.seqGota, emoji, x: 4 + Math.random() * 92, dur: 2600 + Math.random() * 1600, size };
    this.gotas.push(g);
    setTimeout(() => this.gotas = this.gotas.filter(x => x.id !== g.id), g.dur + 100);
  }

  trackGota(_: number, g: Gota) {
    return g.id;
  }

  trackFeed(_: number, f: ItemFeed) {
    return f.id;
  }

  // --------------------------------------------------------- sorteio
  private revelar(s: Sorteio): void {
    const nomes = s.participantes.map(id => s.nomes[id]);
    const final = s.vencedorId ? s.nomes[s.vencedorId] : '';
    this.vencedor = { premio: s.premio, nome: final, rolando: true, nomeRolando: nomes[0] || '' };
    let i = 0;
    const roleta = setInterval(() => {
      if (this.vencedor) this.vencedor.nomeRolando = nomes[i++ % nomes.length];
    }, 80);
    setTimeout(() => {
      clearInterval(roleta);
      if (this.vencedor) this.vencedor.rolando = false;
      for (let k = 0; k < 24; k++) setTimeout(() => this.soltarGota(['🎉', '🏆', '✨', '🎁'][k % 4]), k * 70);
    }, 2600);
    setTimeout(() => this.vencedor = undefined, 11000);
  }

  // ----------------------------------------------------------- util
  totalVotos(e: Enquete): number {
    return Object.keys(e.votos).length;
  }

  pct(e: Enquete, opcaoId: string): number {
    const t = this.totalVotos(e);
    return t ? Math.round(Object.values(e.votos).filter(v => v === opcaoId).length * 100 / t) : 0;
  }

  pctSim(r: PerguntaRapida): number {
    const t = r.sim.length + r.nao.length;
    return t ? Math.round(r.sim.length * 100 / t) : 0;
  }

  get hora(): string {
    return this.agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  get rotuloNivel(): string {
    const n = this.nivel;
    if (n < 10) return 'Silêncio…';
    if (n < 35) return 'Uns risinhos';
    if (n < 65) return 'A sala tá rindo!';
    if (n < 90) return 'Gargalhada geral!';
    return 'NINGUÉM RESPIRA';
  }

  /** No feed, ícone (nome do ion-icon) ou emoji (presentes). */
  ehIcone(s: string): boolean {
    return /^[a-z-]+$/.test(s);
  }
}
