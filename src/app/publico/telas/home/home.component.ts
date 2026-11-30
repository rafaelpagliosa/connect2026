import { Component, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../../core/presenca.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Conta, Enquete, Evento, FotoEvento, Mensagem, NOMES_PAPEL, Pedido, Publicacao, Sorteio, Story, Tema, dataEvento, aniversarioHoje, situacaoEvento } from '../../../core/modelos';
import { reduzirImagem } from '../../../core/imagem';
import { StoryItem } from '../../estruturais/modal-stories/modal-stories.component';
import { Perfil, PerfilService, Pessoa } from '../../services/perfil.service';
import { PresenteEnviado, PresenteService, PresenteTipo } from '../../services/presente.service';

/**
 * Home do evento (feed estilo Instagram). O conteúdo muda com o tipo:
 *  - show: stories, sua mesa, presentes pro artista, top pedidas
 *  - palestra: enquete ao vivo + prévia do chat
 *  - humor: termômetro de risadas + temas mais votados
 * Em todos: publicações do dono e dos parceiros (promoções).
 */
@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss'],
})
export class HomeComponent implements OnInit, OnDestroy {

  /** Feed e pedidos já chegaram do banco? (enquanto não, skeleton) */
  get feedPronto(): boolean {
    return this.backend.pronto('social', String(this.idEvento));
  }

  get pedidosProntos(): boolean {
    return this.backend.pronto('pedidos', String(this.idEvento));
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private toastController: ToastController,
    private backend: BackendService,
    private perfilService: PerfilService,
    private presenteService: PresenteService,
    private presenca: PresencaService
  ) { }

  idEvento: any;
  eu = '';
  evento?: Evento;
  dono?: Conta;
  perfil: Perfil | null = null;
  colegasDeMesa: Pessoa[] = [];

  // feed
  publicacoes: Publicacao[] = [];
  totalParticipantes = 0;
  totalInteracoes = 0;
  coracao: string | null = null; // publicação com o coração grande (duplo toque)
  infoAberta = false;             // descrição do evento (toque na capa)

  // show
  topPedidos: Pedido[] = [];
  tiposPresente: PresenteTipo[] = [];
  presentesRecentes: PresenteEnviado[] = [];
  presenteAberto = false;
  presenteTipo?: string;

  // palestra
  enqueteAberta?: Enquete;
  ultimasMsgs: Mensagem[] = [];

  // sorteio (palestra / humor)
  sorteio?: Sorteio;          // o mais recente
  ganhei?: Sorteio;           // abre a comemoração quando eu ganho

  // humor
  nivelRisadas = 0;
  topTemas: Tema[] = [];

  // stories do dono e dos parceiros (24h)
  contasStories: { conta: Conta; stories: Story[]; tudoVisto: boolean }[] = [];
  storiesAbertos: StoryItem[] | null = null;

  // fotos da festa (stories do público) — agrupadas por pessoa
  galera: { participanteId: string; nome: string; avatar: string; voce: boolean; fotos: FotoEvento[]; tudoVisto: boolean }[] = [];
  fotosAbertas: StoryItem[] | null = null;
  inicioFotos = 0;
  enviandoFoto = false;

  // capa do evento em carrossel: capa + fotos mais novas da galera
  slides: { img: string; autor?: string }[] = [];
  slideAtual = 0;
  private timerSlides: any;

  // arrastar a fileira de stories com o mouse
  isDragging = false;
  private startX = 0;
  private scrollLeft = 0;
  private arrastou = false;

  private sub?: Subscription;
  private subOnline?: Subscription;
  /** pessoas com o evento aberto agora */
  online = 0;

  /**
   * Feed inicial do evento: o que foi publicado NO evento + as publicações do
   * perfil do artista e de cada parceiro (sem repetir o que já foi publicado aqui).
   */
  private montarFeed(c: string): Publicacao[] {
    const doEvento = this.backend.publicacoes(c);
    const ev = this.backend.evento(c);
    if (!ev) return doEvento;
    const chave = (p: Publicacao) => p.autorId + '|' + p.texto.trim() + '|' + (p.imagem || '');
    const jaNoEvento = new Set(doEvento.map(chave));
    const doPerfil = [ev.donoId, ...ev.parceiros]
      .flatMap(id => this.backend.publicacoesDoPerfil(id))
      .filter(p => p.visivel !== false && !jaNoEvento.has(chave(p)));
    return [...doEvento, ...doPerfil].sort((a, b) => b.criadoEm - a.criadoEm);
  }

  /** O evento está acontecendo agora? (no dia dele, não finalizado e ao vivo) */
  get noAr(): boolean {
    const ev = this.backend.evento(String(this.idEvento));
    return situacaoEvento(ev) === 'aberto' && !!ev?.aoVivo;
  }

  /** Hoje é meu aniversário? (pela data que informei na entrada) */
  get meuAniversario(): string {
    const eu = this.perfilService.participante(this.idEvento);
    return eu && aniversarioHoje(eu.nascimento) ? eu.nome.split(' ')[0] : '';
  }

  ngOnInit(): void {
    this.eu = this.perfilService.pessoaId;
    this.tiposPresente = this.presenteService.tipos;

    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
      if (!this.verificarEntrada()) return;

      this.sub?.unsubscribe();
      this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
      this.subOnline?.unsubscribe();
      this.subOnline = this.presenca.online$(String(this.idEvento)).subscribe(n => this.online = n);
    });
  }

  ionViewWillEnter() {
    this.verificarEntrada();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.subOnline?.unsubscribe();
    clearInterval(this.timerSlides);
  }

  get quando(): string {
    return this.evento ? dataEvento(this.evento) : '';
  }

  get tipo() {
    return this.evento?.tipo || 'show';
  }

  /** Evento existe e a pessoa já se identificou? Senão, manda pra entrada. */
  private verificarEntrada(): boolean {
    if (!this.idEvento) return false;
    this.evento = this.backend.evento(this.idEvento);
    this.perfil = this.perfilService.obter(this.idEvento);
    if (!this.evento || !this.perfil?.aceitouPrivacidade) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.idEvento }, replaceUrl: true });
      return false;
    }
    return true;
  }

  private carregar(): void {
    const c = String(this.idEvento);
    this.evento = this.backend.evento(c);
    if (!this.evento) return;
    this.dono = this.backend.conta(this.evento.donoId);
    this.perfil = this.perfilService.obter(c);

    this.publicacoes = this.montarFeed(c);
    this.carregarFotos(c);
    this.contasStories = [this.evento.donoId, ...this.evento.parceiros]
      .map(id => this.backend.conta(id))
      .filter((x): x is Conta => !!x)
      .map(conta => {
        const stories = this.backend.stories(conta.id);
        return { conta, stories, tudoVisto: stories.every(s => s.vistos.includes(this.eu)) };
      })
      .filter(x => x.stories.length > 0)
      // não vistos primeiro (como no Instagram)
      .sort((a, b) => Number(a.tudoVisto) - Number(b.tudoVisto));
    this.totalParticipantes = this.backend.participantes(c).length;
    this.totalInteracoes =
      this.backend.pedidos(c).length + this.backend.recados(c).length + this.backend.presentes(c).length +
      this.backend.mensagens(c).length + this.backend.temas(c).length +
      Object.values(this.backend.totalReacoes(c)).reduce((a, b) => a + b, 0) +
      this.backend.enquetes(c).reduce((a, e) => a + Object.keys(e.votos).length, 0);

    const minha = this.perfilService.mesas(c).find(m => m.numero === this.perfil?.mesa);
    this.colegasDeMesa = minha ? minha.pessoas.filter(p => !p.voce) : [];

    if (this.tipo === 'show') {
      this.topPedidos = this.backend.topPedidos(c, 3);
      this.presentesRecentes = this.presenteService.recentes(c);
    }
    if (this.tipo === 'palestra') {
      this.enqueteAberta = this.backend.enquetes(c).find(e => e.aberta);
      this.ultimasMsgs = this.backend.mensagens(c).slice(-3);
    }
    if (this.tipo !== 'show') {
      this.sorteio = this.backend.sorteios(c)[0];
      this.verificarSeGanhei();
    }
    if (this.tipo === 'humor') {
      this.nivelRisadas = Math.min(100, Math.round(this.backend.reacoesRecentes(c, 30).length * 100 / 40));
      this.topTemas = this.backend.temas(c).filter(t => !t.usado).slice(0, 3);
    }
  }

  // ------------------------------------------------------------ autores
  autor(pub: Publicacao): Conta | undefined {
    return this.backend.conta(pub.autorId);
  }

  papel(conta?: Conta): string {
    return conta ? NOMES_PAPEL[conta.papel] : '';
  }

  inicial(nome: string | undefined): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  // ---------------------------------------------------------- publicações
  curti(pub: Publicacao): boolean {
    return pub.curtidas.includes(this.eu);
  }

  curtir(pub: Publicacao): void {
    this.backend.curtirPublicacao(pub.id, this.eu);
  }

  /** Duplo toque na foto: só curte (nunca descurte) e mostra o coração. */
  curtirDuplo(pub: Publicacao): void {
    if (!this.curti(pub)) this.backend.curtirPublicacao(pub.id, this.eu);
    this.coracao = null;
    setTimeout(() => this.coracao = pub.id);
    setTimeout(() => this.coracao = null, 850);
  }

  abrirAutor(pub: Publicacao): void {
    if (pub.autorId === this.evento?.donoId) this.roteamento('artista');
  }

  /** O balão de comentário leva pra conversa do tipo de evento. */
  comentar(): void {
    this.roteamento(this.tipo === 'palestra' ? 'chat' : this.tipo === 'humor' ? 'temas' : 'comentarios');
  }

  // ---------------------------------------------------------------- show
  hypei(p: Pedido): boolean {
    return p.hypes.includes(this.eu);
  }

  async hype(p: Pedido): Promise<void> {
    const vaiHypar = !this.hypei(p);
    this.backend.hypePedido(p.id, this.eu);
    if (vaiHypar) {
      (await this.toastController.create({ message: `${p.musica} foi hypada!`, duration: 1500, position: 'top' })).present();
    }
  }

  abrirPresente(tipo?: string): void {
    this.presenteTipo = tipo;
    this.presenteAberto = true;
  }

  fecharPresente(): void {
    this.presenteAberto = false;
  }

  // ------------------------------------------------------------ sorteio
  get participando(): boolean {
    return !!this.sorteio?.participantes.includes(this.eu);
  }

  get euGanhei(): boolean {
    return this.sorteio?.vencedorId === this.eu;
  }

  vencedorNome(s: Sorteio): string {
    return s.vencedorId ? s.nomes[s.vencedorId] : '';
  }

  participar(): void {
    const p = this.perfilService.participante(this.idEvento);
    if (this.sorteio && p) this.backend.participarSorteio(this.sorteio.id, p);
  }

  /** Mostra a comemoração uma vez por sorteio ganho. */
  private verificarSeGanhei(): void {
    const s = this.sorteio;
    if (!s || s.vencedorId !== this.eu) return;
    const chave = `cf-ganhei-${s.id}-${s.sorteadoEm}`;
    try {
      if (sessionStorage.getItem(chave)) return;
      sessionStorage.setItem(chave, '1');
    } catch { }
    this.ganhei = s;
  }

  // --------------------------------------------------------------- nav
  roteamento(rota: string) {
    this.router.navigate([`evento/${this.idEvento}/${rota}`]);
  }

  // ------------------------------------------------------------ stories

  // ------------------------------------------------- fotos da festa
  private carregarFotos(c: string): void {
    const fotos = this.backend.fotos(c);

    // fileira: uma bolinha por pessoa (a sua primeiro, depois quem tem novidade)
    const porPessoa = new Map<string, FotoEvento[]>();
    fotos.forEach(f => porPessoa.set(f.participanteId, [...(porPessoa.get(f.participanteId) || []), f]));
    this.galera = [...porPessoa.entries()].map(([pid, lista]) => {
      const pessoa = this.backend.participante(pid, c);
      const ordem = [...lista].sort((a, b) => a.criadoEm - b.criadoEm);
      return {
        participanteId: pid, nome: lista[0].nome, avatar: pessoa?.foto || ordem[ordem.length - 1].imagem,
        voce: pid === this.eu, fotos: ordem, tudoVisto: ordem.every(f => f.vistos.includes(this.eu)),
      };
    }).sort((a, b) => Number(b.voce) - Number(a.voce) || Number(a.tudoVisto) - Number(b.tudoVisto));

    // capa: a capa do evento + as 8 fotos mais novas
    const novos = [
      ...(this.evento?.capa ? [{ img: this.evento.capa }] : []),
      ...fotos.slice(0, 8).map(f => ({ img: f.imagem, autor: f.nome })),
    ];
    const mudou = novos.map(s => s.img).join('|') !== this.slides.map(s => s.img).join('|');
    if (mudou) {
      // chegou foto nova: pula direto pra ela
      const chegouNova = this.slides.length && novos.length > this.slides.length;
      this.slides = novos;
      this.slideAtual = chegouNova && this.evento?.capa ? 1 : Math.min(this.slideAtual, novos.length - 1);
      this.reiniciarCarrossel();
    }
  }

  private reiniciarCarrossel(): void {
    clearInterval(this.timerSlides);
    if (this.slides.length < 2) return;
    this.timerSlides = setInterval(() => this.slideAtual = (this.slideAtual + 1) % this.slides.length, 4000);
  }

  trackSlide(_: number, s: { img: string }) {
    return s.img;
  }

  trackGalera(_: number, g: { participanteId: string }) {
    return g.participanteId;
  }

  abrirFotosDe(g: { nome: string; voce: boolean; fotos: FotoEvento[] }): void {
    if (this.arrastou) return;
    this.fotosAbertas = g.fotos.map(f => ({ id: f.id, title: g.voce ? 'Você' : g.nome, img: f.imagem, criadoEm: f.criadoEm, meu: f.participanteId === this.eu }));
    const i = g.fotos.findIndex(f => !f.vistos.includes(this.eu));
    this.inicioFotos = i >= 0 ? i : 0;
  }

  marcarFotoVista(s: StoryItem): void {
    this.backend.verFoto(String(s.id), this.eu);
  }

  /** "Seu story": tira/escolhe a foto e manda pros stories da festa (e pra capa). */
  async enviarFotoStory(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    const p = this.perfilService.participante(this.idEvento);
    if (!arq || !p) return;
    this.enviandoFoto = true;
    try {
      const imagem = await reduzirImagem(arq, 900);
      this.backend.enviarFoto(String(this.idEvento), p, imagem);
      (await this.toastController.create({ message: 'Sua foto tá nos stories da festa (e passando na capa)!', duration: 2500, position: 'top' })).present();
    } catch {
      (await this.toastController.create({ message: 'Não deu pra usar essa foto. Tenta outra?', duration: 2500, position: 'top' })).present();
    }
    this.enviandoFoto = false;
  }

  /** Abre os stories de uma conta (começa no primeiro não visto). */
  abrirStoriesDe(item: { conta: Conta; stories: Story[] }): void {
    if (this.arrastou) return;
    this.storiesAbertos = item.stories.map(s => ({
      id: s.id, title: item.conta.nome, img: s.imagem, texto: s.texto,
      avatar: item.conta.foto, emoji: item.conta.emoji, criadoEm: s.criadoEm,
      meu: item.conta.id === this.eu, // o artista vendo o próprio story
    }));
    const primeiroNaoVisto = item.stories.findIndex(s => !s.vistos.includes(this.eu));
    this.inicioStories = primeiroNaoVisto >= 0 ? primeiroNaoVisto : 0;
  }

  inicioStories = 0;

  marcarVisto(s: StoryItem): void {
    this.backend.verStory(String(s.id), this.eu);
  }

  onMouseDown(event: MouseEvent): void {
    const el = event.currentTarget as HTMLElement;
    this.isDragging = true;
    this.arrastou = false;
    this.startX = event.pageX;
    this.scrollLeft = el.scrollLeft;
  }

  onMouseMove(event: MouseEvent): void {
    if (!this.isDragging) return;
    const walk = event.pageX - this.startX;
    if (Math.abs(walk) > 5) this.arrastou = true;
    event.preventDefault();
    (event.currentTarget as HTMLElement).scrollLeft = this.scrollLeft - walk * 1.5;
  }

  onMouseUp(): void {
    this.isDragging = false;
    setTimeout(() => this.arrastou = false);
  }
}
