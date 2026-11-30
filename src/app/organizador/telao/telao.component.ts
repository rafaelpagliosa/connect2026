import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../core/presenca.service';
import { ActivatedRoute } from '@angular/router';
import { Subscription, interval, merge } from 'rxjs';
import * as QRCode from 'qrcode';

import { BackendService } from '../../core/backend.service';
import {
  Conta, Enquete, Evento, FotoEvento, Mensagem, PerguntaRapida, Pedido, Presente, Sorteio, Tema, NOMES_TIPO,
} from '../../core/modelos';

interface ItemFeed {
  id: string;
  icone: string;
  nome: string;
  texto: string;
  criadoEm: number;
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
  vencedor?: { premio: string; nome: string; rolando: boolean; nomeRolando: string };
  fotoNova?: FotoEvento;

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
    this.backend.reacoesRecentes(c, 3600).forEach(r => this.vistos.add('r' + r.id));
    this.backend.sorteios(c).forEach(s => this.sorteiosVistos.set(s.id, s.sorteadoEm));
  }

  private carregar(): void {
    const c = this.codigo;
    this.evento = this.backend.evento(c);
    if (!this.evento) return;
    this.dono = this.backend.conta(this.evento.donoId);

    const fotos = this.backend.fotos(c);
    this.fundos = [...fotos.slice(0, 10).map(f => f.imagem), ...(this.evento.capa ? [this.evento.capa] : [])];
    if (this.fundoAtual >= this.fundos.length) this.fundoAtual = 0;

    // ---------------------------------------------------- por modo
    if (this.evento.tipo === 'show') {
      const pedidos = this.backend.pedidos(c);
      this.proximas = pedidos.filter(p => p.status === 'fila')
        .sort((a, b) => b.hypes.length - a.hypes.length || a.criadoEm - b.criadoEm).slice(0, 8);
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
      // reações novas viram bolhas subindo
      this.backend.reacoesRecentes(c, 5).forEach(r => {
        if (this.vistos.has('r' + r.id)) return;
        this.vistos.add('r' + r.id);
        if (this.ehNovo(r.criadoEm)) this.soltarGota(r.emoji, 40 + Math.random() * 30);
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

    // ---------------------------------------------------- momentos
    // presentes novos → fila de "chegando"
    this.backend.presentes(c).slice().reverse().forEach(p => {
      if (this.vistos.has('g' + p.id)) return;
      this.vistos.add('g' + p.id);
      if (this.ehNovo(p.criadoEm)) this.filaPresentes.push(p);
    });
    this.mostrarProximoPresente();

    // foto nova → aparece em destaque por alguns segundos
    const fotoNova = fotos.find(f => !this.vistos.has('f' + f.id) && this.ehNovo(f.criadoEm));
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
    setTimeout(() => {
      this.presenteDaVez = undefined;
      this.mostrandoPresente = false;
      setTimeout(() => this.mostrarProximoPresente(), 300);
    }, 3800);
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
