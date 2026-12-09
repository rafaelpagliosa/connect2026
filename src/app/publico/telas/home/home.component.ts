import { Component, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../../core/presenca.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Conta, Enquete, Evento, FotoEvento, Mensagem, NOMES_PAPEL, Pedido, Publicacao, Sorteio, Story, Tema, dataEvento, aniversarioHoje, situacaoEvento, Recurso, recursoLigado } from '../../../core/modelos';
import { reduzirImagem } from '../../../core/imagem';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { gerarStoryInstagram, salvarOuCompartilhar } from '../../../compartilhado/story-instagram';
import { StoryItem } from '../../estruturais/modal-stories/modal-stories.component';
import { Perfil, PerfilService, Pessoa } from '../../services/perfil.service';
import { EnvioService } from '../../../core/envio.service';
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
    standalone: false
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
    private envio: EnvioService,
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
  totalMesas = 0;
  assentosMesa: { eu: boolean; pessoa: Pessoa | null }[] = [];

  /** Algum parceiro ligou o garçom neste evento? */
  get garcomAtivo(): boolean {
    return this.backend.garcomAtivo(String(this.idEvento));
  }

  // feed
  publicacoes: Publicacao[] = [];

  // ---------------------------------------------------- ocultar publicação
  /** Publicações que a pessoa escondeu do próprio feed (só neste aparelho). */
  ocultas = new Set<string>(lerOcultas());
  qtdOcultas = 0;
  verOcultas = false;
  /** Publicação com o menu "⋯" aberto. */
  menuPub: Publicacao | null = null;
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
    // perfil oficial do CONNECT: aparece em todo evento (ou só nos tipos escolhidos no /adm)
    const connect = this.backend.contaConnect();
    const doConnect = connect
      ? this.backend.publicacoesDoPerfil(connect.id).filter(p => p.visivel !== false && this.backend.connectValePara(p, ev.tipo))
      : [];
    return this.embaralhar([...doEvento, ...doPerfil, ...doConnect]);
  }

  /**
   * Feed embaralhado: cada publicação ganha uma posição sorteada uma vez só
   * (o feed não fica pulando a cada atualização; ao abrir de novo, outra ordem).
   * Evita o mesmo autor duas vezes seguidas quando dá.
   */
  private ordemFeed = new Map<string, number>();
  private embaralhar(lista: Publicacao[]): Publicacao[] {
    for (const p of lista) if (!this.ordemFeed.has(p.id)) this.ordemFeed.set(p.id, Math.random());
    const ordem = [...lista].sort((a, b) => this.ordemFeed.get(a.id)! - this.ordemFeed.get(b.id)!);
    for (let i = 1; i < ordem.length; i++) {
      if (ordem[i].autorId !== ordem[i - 1].autorId) continue;
      const j = ordem.findIndex((x, k) => k > i && x.autorId !== ordem[i - 1].autorId);
      if (j > 0) [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
    }
    return ordem;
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

  // ------------------------------------------------------- compartilhar o evento
  compartilharAberto = false;
  gerandoStory = false;

  private get linkEvento(): string {
    return `${window.location.origin}/evento/${this.idEvento}/home`;
  }

  /** Convite pronto: "Bora? Dezembro Eletrônico com Dj Rafael · Sex, 04 de dez · 16:00 · Bar do Belo". */
  private get convite(): string {
    const ev = this.evento;
    const partes = [
      ev?.titulo ? `Bora? ${ev.titulo}${this.dono?.nome ? ' com ' + this.dono.nome : ''}` : 'Bora pro evento?',
      [this.quando, ev?.local].filter(Boolean).join(' · '),
      `Entra no CONNECT com o número #${this.idEvento}`,
    ];
    return partes.filter(Boolean).join('\n');
  }

  compartilharWhatsapp(): void {
    const texto = `${this.convite}\n${this.linkEvento}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
    this.compartilharAberto = false;
  }

  async compartilharStory(): Promise<void> {
    if (this.gerandoStory || !this.evento) return;
    this.gerandoStory = true;
    try {
      const blob = await gerarStoryInstagram({
        imagem: this.evento.capa || 'assets/brand/icon.svg', modo: this.evento.tipo,
        eventoTitulo: this.evento.titulo, eventoCodigo: this.evento.codigo,
        artista: this.dono?.nome, local: this.evento.local,
      });
      const r = await salvarOuCompartilhar(blob, `connect-evento-${this.evento.codigo}.jpg`);
      if (r === 'baixado') this.avisar('Imagem salva! Agora é só postar no seu story.');
      this.compartilharAberto = false;
    } catch (e: any) {
      this.avisar(e?.message || 'Não deu pra gerar a imagem.');
    } finally {
      this.gerandoStory = false;
    }
  }

  async copiarLinkEvento(): Promise<void> {
    const texto = `${this.convite}\n${this.linkEvento}`;
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const t = document.createElement('textarea');
      t.value = texto;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    this.compartilharAberto = false;
    this.avisar('Convite copiado! É só colar onde quiser.');
  }

  /** Compartilhar do sistema (Telegram, e-mail, SMS…). */
  async compartilharMais(): Promise<void> {
    const dados = { title: this.evento?.titulo || 'CONNECT', text: this.convite, url: this.linkEvento };
    try {
      if (Capacitor.isNativePlatform()) await Share.share({ ...dados, dialogTitle: 'Compartilhar o evento' });
      else if ((navigator as any).share) await (navigator as any).share(dados);
      else return this.copiarLinkEvento();
      this.compartilharAberto = false;
    } catch {
      // fechou o compartilhar
    }
  }

  private async avisar(message: string): Promise<void> {
    (await this.toastController.create({ message, duration: 2600 })).present();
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

    const feed = this.montarFeed(c);
    this.qtdOcultas = feed.filter(p => this.ocultas.has(p.id)).length;
    this.publicacoes = this.verOcultas ? feed : feed.filter(p => !this.ocultas.has(p.id));
    this.carregarFotos(c);
    const connect = this.backend.contaConnect();
    this.contasStories = [this.evento.donoId, ...this.evento.parceiros, ...(connect ? [connect.id] : [])]
      .map(id => this.backend.conta(id))
      .filter((x): x is Conta => !!x)
      .map(conta => {
        const stories = this.backend.stories(conta.id)
          .filter(s => conta.papel !== 'connect' || this.backend.connectValePara(s, this.evento?.tipo));
        return { conta, stories, tudoVisto: stories.every(s => s.vistos.includes(this.eu)) };
      })
      .filter(x => x.stories.length > 0);
    this.montarFileira();
    this.totalParticipantes = this.backend.participantes(c).length;
    this.totalInteracoes =
      this.backend.pedidos(c).length + this.backend.recados(c).length + this.backend.presentes(c).length +
      this.backend.mensagens(c).length + this.backend.temas(c).length +
      Object.values(this.backend.totalReacoes(c)).reduce((a, b) => a + b, 0) +
      this.backend.enquetes(c).reduce((a, e) => a + Object.keys(e.votos).length, 0);

    const minha = this.perfilService.mesas(c).find(m => m.numero === this.perfil?.mesa);
    this.colegasDeMesa = minha ? minha.pessoas.filter(p => !p.voce) : [];
    this.totalMesas = this.perfilService.mesas(c).length;
    // mesinha do card: você + até 5 da galera (mínimo 4 lugares, os vazios ficam tracejados)
    const galera = this.colegasDeMesa.slice(0, 5).map(p => ({ eu: false, pessoa: p as Pessoa | null }));
    const lugares = [{ eu: true, pessoa: null as Pessoa | null }, ...galera];
    while (lugares.length < 4) lugares.push({ eu: false, pessoa: null });
    this.assentosMesa = lugares;

    if (this.tipo === 'show') {
      this.topPedidos = this.backend.topPedidos(c, 3);
      this.presentesRecentes = this.presenteService.recentes(c);
    }
    if (this.tipo === 'palestra') {
      this.enqueteAberta = this.backend.enquetes(c).find(e => e.aberta);
      this.ultimasMsgs = this.backend.mensagens(c).slice(-3);
    }
    // sorteio vale pra todos os tipos (show também), se o dono deixou ligado
    this.sorteio = this.tem('sorteio') ? this.backend.sorteios(c)[0] : undefined;
    this.verificarSeGanhei();
    if (this.tipo === 'humor') {
      this.nivelRisadas = Math.min(100, Math.round(this.backend.reacoesRecentes(c, 30).length * 100 / 40));
      this.topTemas = this.backend.temas(c).filter(t => !t.usado).slice(0, 3);
    }
  }

  // ------------------------------------------------------------ ocultar
  abrirMenu(pub: Publicacao): void {
    this.menuPub = pub;
  }

  async ocultar(pub: Publicacao): Promise<void> {
    this.menuPub = null;
    this.ocultas.add(pub.id);
    gravarOcultas(this.ocultas);
    this.carregar();
    (await this.toastController.create({ message: 'Publicação ocultada. Ela não aparece mais no seu feed.', duration: 2600 })).present();
  }

  mostrar(pub: Publicacao): void {
    this.menuPub = null;
    this.ocultas.delete(pub.id);
    gravarOcultas(this.ocultas);
    this.carregar();
  }

  alternarOcultas(): void {
    this.verOcultas = !this.verOcultas;
    this.carregar();
  }

  // ------------------------------------------------------------ autores
  autor(pub: Publicacao): Conta | undefined {
    return this.backend.conta(pub.autorId);
  }

  /** Publicação do perfil oficial do CONNECT? */
  ehConnect(pub: Publicacao): boolean {
    return this.autor(pub)?.papel === 'connect';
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

  /** O post ficou na tela: conta a visualização pro autor (uma vez por pessoa). */
  marcarVista(pub: Publicacao): void {
    this.backend.verPublicacao(pub, String(this.idEvento), this.eu);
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
    else this.router.navigate([`evento/${this.idEvento}/artista`], { queryParams: { conta: pub.autorId } });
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

  /** O dono deixou esse recurso ligado no evento? */
  tem(r: Recurso): boolean {
    return recursoLigado(this.evento, r);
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

  /** Capa: toque na borda esquerda volta, na direita passa, no meio mostra a descrição. */
  tocarCapa(ev: MouseEvent): void {
    const el = ev.currentTarget as HTMLElement;
    const x = (ev.clientX - el.getBoundingClientRect().left) / el.clientWidth;
    if (this.slides.length > 1 && (x < .3 || x > .7)) {
      const n = this.slides.length;
      this.slideAtual = (this.slideAtual + (x < .3 ? n - 1 : 1)) % n;
      this.reiniciarCarrossel();   // recomeça a contagem pra não pular logo em seguida
      return;
    }
    this.infoAberta = !this.infoAberta;
  }

  private reiniciarCarrossel(): void {
    clearInterval(this.timerSlides);
    if (this.slides.length < 2) return;
    this.timerSlides = setInterval(() => {
      if (document.body.classList.contains('cf-leve')) return; // modo leve: a capa só troca no toque
      this.slideAtual = (this.slideAtual + 1) % this.slides.length;
    }, 4000);
  }

  trackSlide(_: number, s: { img: string }) {
    return s.img;
  }

  /**
   * Fileira dos stories: o seu primeiro (o botão "Seu story" + as suas fotos),
   * depois artista, bar e a galera pela hora da última postagem (mais nova antes).
   */
  fileiraStories: { id: string; quando: number; tag?: string; conta?: { conta: Conta; stories: Story[]; tudoVisto: boolean }; galera?: HomeComponent['galera'][number] }[] = [];

  minhaGalera?: HomeComponent['galera'][number];
  /** Joguinho aberto (tela cheia). */
  jogoAberto?: 'ritmo' | 'memoria' | 'holofote';

  private montarFileira(): void {
    const ultimo = (xs: { criadoEm: number }[]) => Math.max(0, ...xs.map(x => x.criadoEm));
    const contas = this.contasStories.map(cs => ({
      id: 'c' + cs.conta.id, quando: ultimo(cs.stories), conta: cs,
      tag: cs.conta.id === this.evento?.donoId ? 'artista' : cs.conta.papel === 'connect' ? 'connect' : 'parceiro',
    }));
    const galera = this.galera.map(g => ({ id: 'g' + g.participanteId, quando: ultimo(g.fotos), galera: g }));
    // as suas fotos ficam na bolinha "Seu story" (não repete)
    this.minhaGalera = this.galera.find(g => g.voce);
    this.fileiraStories = [...contas, ...galera.filter(g => !g.galera.voce)].sort((a, b) => b.quando - a.quando);
  }

  trackFileira(_: number, it: { id: string }) {
    return it.id;
  }

  trackGalera(_: number, g: { participanteId: string }) {
    return g.participanteId;
  }

  abrirFotosDe(g: { participanteId: string; nome: string; voce: boolean; fotos: FotoEvento[] }, noFim = false): void {
    if (this.arrastou) return;
    this.storiesAbertos = g.fotos.map(f => ({ id: f.id, title: g.voce ? 'Você' : g.nome, img: f.imagem, criadoEm: f.criadoEm, meu: f.participanteId === this.eu, autorId: f.participanteId }));
    const i = g.fotos.findIndex(f => !f.vistos.includes(this.eu));
    this.inicioStories = noFim ? g.fotos.length - 1 : i >= 0 ? i : 0;
    this.alvoAberto = 'foto';
    this.abertoId = g.voce ? 'meu' : 'g' + g.participanteId;
  }

  // ------------------------------------- stories em sequência (igual Instagram)
  /** Bolinha aberta agora ('meu', 'c<conta>' ou 'g<pessoa>'). */
  abertoId?: string;
  alvoAberto: 'story' | 'foto' = 'story';

  /** Ordem da fileira: o seu primeiro, depois artista/parceiros/galera pela hora. */
  private get sequenciaStories(): { id: string; conta?: { conta: Conta; stories: Story[] }; galera?: HomeComponent['galera'][number] }[] {
    const meu = this.minhaGalera ? [{ id: 'meu', galera: this.minhaGalera }] : [];
    return [...meu, ...this.fileiraStories];
  }

  /** Acabou (ou voltou antes do começo): abre a pessoa seguinte/anterior; no fim da fileira, fecha. */
  pularPessoa(passo: 1 | -1): void {
    const seq = this.sequenciaStories;
    const i = seq.findIndex(x => x.id === this.abertoId);
    const prox = i >= 0 ? seq[i + passo] : undefined;
    if (!prox) {
      if (passo === 1) this.fecharStories();
      return; // voltar no primeiro de todos: fica onde está
    }
    if (prox.conta) this.abrirStoriesDe(prox.conta, passo === -1);
    else if (prox.galera) this.abrirFotosDe(prox.galera, passo === -1);
  }

  fecharStories(): void {
    this.storiesAbertos = null;
    this.abertoId = undefined;
  }

  vistoAberto(s: StoryItem): void {
    if (this.alvoAberto === 'foto') this.marcarFotoVista(s); else this.marcarVisto(s);
  }

  marcarFotoVista(s: StoryItem): void {
    this.backend.verFoto(String(s.id), this.eu);
  }

  /** "Seu story": escolhe a foto → abre o editor (filtro, texto, adesivo, moldura). */
  arquivoStory?: File;

  get dadosEditor() {
    return { titulo: this.evento?.titulo || '', codigo: String(this.idEvento || ''), local: this.evento?.local || '' };
  }

  escolherFotoStory(ev: Event): void {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta"
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq && this.perfilService.participante(this.idEvento)) this.arquivoStory = arq;
  }

  /** Saiu do editor: manda pros stories da festa (e pra capa). */
  async publicarFotoStory(imagem: string): Promise<void> {
    this.arquivoStory = undefined;
    const p = this.perfilService.participante(this.idEvento);
    if (!p) return;
    this.enviandoFoto = true;
    try {
      this.backend.enviarFoto(String(this.idEvento), p, imagem);
      this.envio.enviado('Foto enviada!', { sub: 'Já está nos stories da festa', img: imagem });
    } catch {
      (await this.toastController.create({ message: 'Não deu pra usar essa foto. Tenta outra?', duration: 2500, position: 'top' })).present();
    }
    this.enviandoFoto = false;
  }

  /** Abre os stories de uma conta (começa no primeiro não visto). */
  abrirStoriesDe(item: { conta: Conta; stories: Story[] }, noFim = false): void {
    if (this.arrastou) return;
    this.alvoAberto = 'story';
    this.abertoId = 'c' + item.conta.id;
    this.storiesAbertos = item.stories.map(s => ({
      id: s.id, title: item.conta.nome, img: s.imagem, texto: s.texto, estilo: s.estilo,
      avatar: item.conta.foto, emoji: item.conta.emoji, criadoEm: s.criadoEm,
      meu: item.conta.id === this.eu, // o artista vendo o próprio story
    }));
    const primeiroNaoVisto = item.stories.findIndex(s => !s.vistos.includes(this.eu));
    this.inicioStories = noFim ? item.stories.length - 1 : primeiroNaoVisto >= 0 ? primeiroNaoVisto : 0;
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

/** Ocultas ficam guardadas no aparelho (é uma preferência de quem vê, não muda nada pra mais ninguém). */
const CHAVE_OCULTAS = 'cf-pubs-ocultas';

function lerOcultas(): string[] {
  try { return JSON.parse(localStorage.getItem(CHAVE_OCULTAS) || '[]'); } catch { return []; }
}

function gravarOcultas(ids: Set<string>): void {
  try { localStorage.setItem(CHAVE_OCULTAS, JSON.stringify([...ids].slice(-500))); } catch { }
}
