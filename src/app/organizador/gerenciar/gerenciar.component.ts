import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { PresencaService } from '../../core/presenca.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription, interval, merge } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { DialogoService } from '../../core/dialogo.service';
import { reduzirImagem } from '../../core/imagem';
import { StoryItem } from '../../publico/estruturais/modal-stories/modal-stories.component';
import { FotoEvento, Participante, idade, aniversarioHoje, situacaoEvento, diaCurto, Conta, Enquete, Evento, Mensagem, NOMES_PAPEL, NOMES_TIPO, Pedido, PerguntaRapida, Presente, Publicacao, Recado, Sorteio, StatusPedido, Tema, dataEvento, MOTIVOS_RECUSA, InfoRecurso, RECURSOS_POR_TIPO, Recurso, recursoLigado, ChamadoGarcom, StatusChamado, MensagemArtista, MensagemEquipe, MensagemPrivada, ConfigTelao, configTelao } from '../../core/modelos';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';

/** Item do painel de notificações (mesmo padrão do evento do público). */
interface NotifOrg { id: string; icone: string; cor: 'brand' | 'quente' | 'verde' | 'roxo'; texto: string; quando: number; nova: boolean; qtd?: number; aba: Aba; conversa?: string }

type Aba = 'pedidos' | 'recados' | 'presentes' | 'chat' | 'enquetes' | 'reacoes' | 'temas' | 'rapida' | 'sorteio' | 'garcom' | 'publico' | 'publicar' | 'equipe' | 'parceiros' | 'evento' | 'resumo';

/** Aba que depende de um recurso (se o dono desligar, a aba some). */
const ABA_RECURSO: Partial<Record<Aba, Recurso>> = {
  pedidos: 'pedidos', recados: 'recados', presentes: 'presentes', chat: 'chat', enquetes: 'enquetes',
  reacoes: 'reacoes', temas: 'temas', rapida: 'rapida', sorteio: 'sorteio',
};

const ROTULOS: Record<Aba, string> = {
  pedidos: 'Pedidos', recados: 'Recados', presentes: 'Presentes', chat: 'Chat', enquetes: 'Enquetes',
  reacoes: 'Reações', temas: 'Temas', rapida: 'Rápida', sorteio: 'Sorteio', garcom: 'Garçom', publico: 'Público', publicar: 'Publicar', equipe: 'Conversas', parceiros: 'Parceiros', evento: 'Evento', resumo: 'Home',
};

/**
 * Painel do evento pra quem organiza.
 *  - dono: módulo do tipo (show/palestra/humor) + publicar + parceiros + config
 *  - parceiro: home (stories, números, músicas e publicações) + recados (show, pode mandar) + garçom (show) + publicar + equipe
 */
@Component({
    selector: 'app-gerenciar',
    templateUrl: './gerenciar.component.html',
    styleUrls: ['./gerenciar.component.scss'],
    standalone: false
})
export class GerenciarComponent implements OnInit, OnDestroy {

  constructor(
    private envio: EnvioService,
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private sessao: SessaoService,
    private toast: ToastController,
    private presenca: PresencaService,
    private dialogo: DialogoService
  ) { }

  readonly rotulos = ROTULOS;
  readonly icones: Record<Aba, string> = {
    pedidos: 'musical-notes-outline', recados: 'chatbubbles-outline', presentes: 'gift-outline', chat: 'chatbox-ellipses-outline',
    enquetes: 'bar-chart-outline', reacoes: 'happy-outline', temas: 'bulb-outline', rapida: 'flash-outline', sorteio: 'ticket-outline',
    publico: 'people-circle-outline', garcom: 'restaurant-outline',
    publicar: 'megaphone-outline', equipe: 'chatbubbles', parceiros: 'people-outline', evento: 'settings-outline', resumo: 'home-outline',
  };
  readonly nomesTipo = NOMES_TIPO;

  codigo = '';
  conta?: Conta;
  evento?: Evento;
  ehDono = false;
  abas: Aba[] = [];
  aba: Aba = 'publicar';

  // dados
  pedidos: Pedido[] = [];
  recados: Recado[] = [];
  presentes: Presente[] = [];
  totaisPresentes: { emoji: string; nome: string; qtd: number }[] = [];
  mensagens: Mensagem[] = [];
  enquetes: Enquete[] = [];
  temas: Tema[] = [];
  reacoes30s = 0;
  totaisReacoes: { emoji: string; qtd: number }[] = [];
  publicacoes: Publicacao[] = [];
  prontas: Publicacao[] = [];
  parceiros: Conta[] = [];
  sorteios: Sorteio[] = [];
  rapidas: PerguntaRapida[] = [];
  textoRapida = '';
  readonly sugestoesRapida = ['Tá dando pra ouvir bem?', 'Querem mais 5 minutos?', 'Já conheciam esse assunto?', 'Bora de intervalo?'];

  // sorteio: animação de "roleta" antes de mostrar o vencedor
  premio = '';
  sorteando?: string;       // id do sorteio rodando
  nomeRolando = '';

  // formulários
  textoChat = '';
  novaPergunta = '';
  novasOpcoes: string[] = ['', ''];
  textoPub = '';
  imagemPub?: string;
  emailParceiro = '';
  tituloEv = '';
  localEv = '';
  latEv?: number;
  lngEv?: number;
  localMexido = false;
  dataEv = '';
  horaEv = '';
  descEv = '';
  capaEv?: string;

  private sub?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('codigo') || '';
    this.conta = this.sessao.conta;
    this.evento = this.backend.evento(this.codigo);

    if (!this.conta) {
      this.router.navigateByUrl('/conta/entrar');
      return;
    }
    if (!this.evento || (this.evento.donoId !== this.conta.id && !this.evento.parceiros.includes(this.conta.id))) {
      this.router.navigateByUrl('/conta');
      return;
    }

    this.ehDono = this.evento.donoId === this.conta.id;
    this.abas = this.ehDono ? this.abasDoDono() : (this.evento.tipo === 'show' ? ['resumo', 'recados', 'garcom', 'publicar'] : ['resumo', 'publicar']);
    this.aba = this.abas[0];
    this.tituloEv = this.evento.titulo;
    this.localEv = this.evento.local;
    this.latEv = this.evento.lat;
    this.lngEv = this.evento.lng;
    this.dataEv = this.evento.data || '';
    this.horaEv = this.evento.hora || '';
    this.descEv = this.evento.descricao || '';
    this.capaEv = this.evento.capa;

    // ao vivo + relógio (reações "esfriam" com o tempo)
    this.sub = merge(this.backend.aoVivo(() => 0), interval(2000)).subscribe(() => this.carregar());
    this.subOnline = this.presenca.online$(this.codigo).subscribe(n => this.online = n);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.subOnline?.unsubscribe();
  }

  private abasDoDono(): Aba[] {
    const porTipo: Record<string, Aba[]> = {
      show: ['pedidos', 'recados', 'presentes', 'sorteio'], // (garçom fica só com os parceiros)
      palestra: ['chat', 'rapida', 'enquetes', 'sorteio'],
      humor: ['reacoes', 'rapida', 'temas', 'sorteio'],
    };
    // abas de recurso desligado somem (o dono liga de novo na aba "Evento")
    const doTipo = porTipo[this.evento!.tipo].filter(a => !(a in ABA_RECURSO) || recursoLigado(this.evento, ABA_RECURSO[a]!));
    // as conversas (equipe + privado) abrem pelo ícone do topo, não pela barra
    // Home (feed do evento: stories, números, músicas e publicações) primeiro, igual ao parceiro
    // "Evento" (telão, ao vivo, finalizar) fica na barra, não escondido no "Mais"
    return ['resumo', ...doTipo.slice(0, 2), 'evento', ...doTipo.slice(2), 'publico', 'publicar', 'parceiros'];
  }

  // -------------------------------------------------------- telão personalizado
  readonly fundosTelao: { id: 'video' | 'fotos' | 'capa'; nome: string; icone: string }[] = [
    { id: 'video', nome: 'Vídeo', icone: 'videocam-outline' },
    { id: 'fotos', nome: 'Fotos', icone: 'images-outline' },
    { id: 'capa', nome: 'Capa', icone: 'image-outline' },
  ];

  get telaoCfg(): Required<ConfigTelao> {
    return configTelao(this.evento);
  }

  get temFotos(): boolean {
    return recursoLigado(this.evento, 'fotos');
  }

  get temPresentes(): boolean {
    return this.evento?.tipo === 'show' && recursoLigado(this.evento, 'presentes');
  }

  async mudarTelao(patch: ConfigTelao): Promise<void> {
    if (!this.evento) return;
    try {
      await this.backend.salvarTelao(this.codigo, { ...this.telaoCfg, ...patch });
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu pra salvar o telão.', 'erro');
    }
  }

  // -------------------------------------------------------- recursos
  /** Recursos que esse tipo de evento tem (pra lista de liga/desliga). */
  get recursosDoTipo(): InfoRecurso[] {
    return this.evento ? RECURSOS_POR_TIPO[this.evento.tipo] : [];
  }

  ligado(r: Recurso): boolean {
    return recursoLigado(this.evento, r);
  }

  salvandoRecurso = false;

  async alternarRecurso(r: InfoRecurso): Promise<void> {
    if (!this.evento || this.salvandoRecurso) return;
    const novo = { ...(this.evento.recursos || {}), [r.id]: !this.ligado(r.id) };
    this.salvandoRecurso = true;
    try {
      await this.backend.salvarRecursos(this.codigo, novo);
      this.abas = this.abasDoDono();
      (await this.toast.create({ message: `${r.nome} ${novo[r.id] ? 'ligado' : 'desligado'} no evento.`, duration: 1800 })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500 })).present();
    } finally {
      this.salvandoRecurso = false;
    }
  }

  private carregar(): void {
    const c = this.codigo;
    this.evento = this.backend.evento(c);
    if (!this.evento) return;

    this.publicacoes = this.backend.publicacoes(c);
    this.fotos = this.backend.fotos(c);
    this.montarStoriesResumo();
    // conversa aberta com alguém do público: marca como lidas
    if (this.conta && this.conversaAberta && this.conversaAberta !== 'equipe'
      && this.backend.privadas(c).some(m => m.de === this.conversaAberta && m.para === this.conta!.id && !m.lida)) {
      this.backend.marcarPrivadasLidas(c, this.conta.id, this.conversaAberta);
    }
    if (this.conta) this.prontas = this.backend.publicacoesDoPerfil(this.conta.id);
    this.sorteios = this.backend.sorteios(c);   // sorteio vale pra todos os tipos (show também)
    if (this.evento.tipo !== 'show') {
      this.rapidas = this.backend.perguntasRapidas(c);
    }
    this.parceiros = this.evento.parceiros.map(id => this.backend.conta(id)).filter((x): x is Conta => !!x);

    if (this.evento.tipo === 'show') {
      const ordem: Record<StatusPedido, number> = { tocando: 0, fila: 1, tocada: 2, recusada: 3 };
      this.pedidos = this.backend.pedidos(c)
        .sort((a, b) => ordem[a.status] - ordem[b.status] || b.hypes.length - a.hypes.length || a.criadoEm - b.criadoEm);
      this.recados = this.backend.recados(c);
      const antes = this.recadosChat.length;
      this.recadosChat = [...this.recados].sort((a, b) => a.criadoEm - b.criadoEm);
      if (this.recadosChat.length > antes) this.descerRecados(antes > 0);
      this.presentes = this.backend.presentes(c);
      const tot = new Map<string, { emoji: string; nome: string; qtd: number }>();
      this.presentes.forEach(p => {
        const t = tot.get(p.emoji) || { emoji: p.emoji, nome: p.tipoNome, qtd: 0 };
        t.qtd++;
        tot.set(p.emoji, t);
      });
      this.totaisPresentes = [...tot.values()].sort((a, b) => b.qtd - a.qtd);
    }
    if (this.evento.tipo === 'palestra' || this.evento.tipo === 'show') {
      // reações (chat da palestra / recados do show) sobem na tela do artista
      for (const r of this.backend.reacoesRecentes(c, 20)) {
        if (this.reacoesVistas.has(r.id)) continue;
        this.reacoesVistas.add(r.id);
        if (!this.primeiraLevaReacoes) this.soltarReacao(r.emoji);
      }
      this.primeiraLevaReacoes = false;
    }
    if (this.evento.tipo === 'palestra') {
      this.mensagens = this.backend.mensagens(c);
      this.enquetes = this.backend.enquetes(c);
    }
    if (this.evento.tipo === 'humor') {
      this.reacoes30s = this.backend.reacoesRecentes(c, 30).length;
      this.totaisReacoes = Object.entries(this.backend.totalReacoes(c))
        .map(([emoji, qtd]) => ({ emoji, qtd })).sort((a, b) => b.qtd - a.qtd);
      this.temas = this.backend.temas(c);
    }
  }

  // ------------------------------------------------------------- show
  readonly motivos = MOTIVOS_RECUSA;
  recusando?: Pedido;   // abre a gaveta de motivos

  get filaCount(): number {
    return this.fila.length;
  }

  /** Fila: mais hypados primeiro; empate → quem pediu antes. */
  get fila(): Pedido[] {
    return this.pedidos.filter(p => p.status === 'fila')
      .sort((a, b) => b.hypes.length - a.hypes.length || a.criadoEm - b.criadoEm);
  }

  get tocadas(): Pedido[] {
    return this.pedidos.filter(p => p.status === 'tocada');
  }

  get recusadas(): Pedido[] {
    return this.pedidos.filter(p => p.status === 'recusada');
  }

  trackPedido(_: number, p: Pedido) {
    return p.id;
  }

  status(p: Pedido, s: StatusPedido): void {
    this.backend.statusPedido(p.id, s);
  }

  /** ✓ Já toquei. */
  async tocada(p: Pedido): Promise<void> {
    this.backend.statusPedido(p.id, 'tocada');
    await this.desfazer(`✓ “${p.musica}” tocada`, () => this.backend.statusPedido(p.id, 'fila'));
  }

  pedirMotivo(p: Pedido): void {
    this.recusando = p;
  }

  async recusar(p: Pedido, motivo: string): Promise<void> {
    this.recusando = undefined;
    this.backend.statusPedido(p.id, 'recusada', motivo);
    await this.desfazer(`✕ “${p.musica}” não vai tocar`, () => this.backend.statusPedido(p.id, 'fila'));
  }

  /** Toast com "Desfazer" (o dedo escorrega no meio do show). */
  private async desfazer(msg: string, acao: () => void): Promise<void> {
    const t = await this.toast.create({
      message: msg, duration: 3500, position: 'top',
      buttons: [{ text: 'Desfazer', handler: () => acao() }],
    });
    t.present();
  }

  // ---------------------------------------------------------- palestra
  enviarChat(): void {
    if (!this.textoChat.trim() || !this.conta) return;
    this.backend.enviarMensagem(this.codigo, this.conta.id, this.conta.nome, this.textoChat, true);
    this.textoChat = '';
  }

  addOpcao(): void {
    if (this.novasOpcoes.length < 6) this.novasOpcoes = [...this.novasOpcoes, ''];
  }

  trackIndex(i: number) {
    return i;
  }

  async criarEnquete(): Promise<void> {
    try {
      if (!this.novaPergunta.trim()) throw new Error('Escreve a pergunta da enquete.');
      this.backend.criarEnquete(this.codigo, this.novaPergunta, this.novasOpcoes);
      this.novaPergunta = '';
      this.novasOpcoes = ['', ''];
      this.envio.enviado('Enquete no ar!', { sub: 'Já aparece pra galera votar', icone: 'stats-chart' });
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2500, position: 'top' })).present();
    }
  }

  totalVotos(e: Enquete): number {
    return Object.keys(e.votos).length;
  }

  pct(e: Enquete, opcaoId: string): number {
    const total = this.totalVotos(e);
    return total ? Math.round(Object.values(e.votos).filter(v => v === opcaoId).length * 100 / total) : 0;
  }

  votos(e: Enquete, opcaoId: string): number {
    return Object.values(e.votos).filter(v => v === opcaoId).length;
  }

  abrirFechar(e: Enquete): void {
    this.backend.abrirFecharEnquete(e.id, !e.aberta);
  }

  async apagarEnquete(e: Enquete): Promise<void> {
    if (await this.dialogo.confirmar('Apagar essa enquete?')) this.backend.apagarEnquete(e.id);
  }

  // ------------------------------------------------------------- humor
  get nivel(): number {
    return Math.min(100, Math.round(this.reacoes30s * 100 / 40));
  }

  usarTema(t: Tema): void {
    this.backend.marcarTemaUsado(t.id, !t.usado);
  }

  // --------------------------------------------------- resposta rápida
  get rapidaAberta(): PerguntaRapida | undefined {
    return this.rapidas.find(r => r.aberta);
  }

  totalRapida(r: PerguntaRapida): number {
    return r.sim.length + r.nao.length;
  }

  pctSim(r: PerguntaRapida): number {
    const t = this.totalRapida(r);
    return t ? Math.round(r.sim.length * 100 / t) : 0;
  }

  async lancarRapida(texto = this.textoRapida): Promise<void> {
    try {
      this.backend.lancarPerguntaRapida(this.codigo, texto);
      this.textoRapida = '';
      this.envio.enviado('Pergunta no ar!', { sub: 'Abriu na tela de todo mundo', icone: 'help-circle' });
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2000, position: 'top' })).present();
    }
  }

  encerrarRapida(r: PerguntaRapida): void {
    this.backend.encerrarPerguntaRapida(r.id);
  }

  // ----------------------------------------------------------- sorteio
  async criarSorteio(): Promise<void> {
    try {
      this.backend.criarSorteio(this.codigo, this.premio);
      this.premio = '';
      this.envio.enviado('Sorteio aberto!', { sub: 'O público já pode participar', icone: 'trophy' });
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2500, position: 'top' })).present();
    }
  }

  /** "Roleta" de nomes por ~2,5s e depois sorteia de verdade. */
  async sortear(s: Sorteio): Promise<void> {
    if (!s.participantes.length) {
      (await this.toast.create({ message: 'Ninguém entrou no sorteio ainda.', duration: 2000, position: 'top' })).present();
      return;
    }
    this.sorteando = s.id;
    const nomes = s.participantes.map(id => s.nomes[id]);
    let i = 0;
    const roleta = setInterval(() => this.nomeRolando = nomes[i++ % nomes.length], 90);
    setTimeout(() => {
      clearInterval(roleta);
      this.backend.sortear(s.id);
      this.sorteando = undefined;
    }, 2500);
  }

  async sortearDeNovo(s: Sorteio): Promise<void> {
    if (await this.dialogo.confirmar('Sortear outro vencedor pra esse brinde?')) this.sortear(s);
  }

  async apagarSorteio(s: Sorteio): Promise<void> {
    if (await this.dialogo.confirmar('Apagar esse sorteio?')) this.backend.apagarSorteio(s.id);
  }

  vencedor(s: Sorteio): string {
    return s.vencedorId ? s.nomes[s.vencedorId] : '';
  }

  // --------------------------------------------------------- publicar
  /** Mostra/oculta uma publicação do perfil em todos os eventos. */
  async alternarVisivel(p: Publicacao): Promise<void> {
    try {
      await this.backend.alternarVisibilidade(p.id, p.visivel === false);
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  async escolheuImagem(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq) this.imagemPub = await reduzirImagem(arq, 900);
  }

  async publicar(): Promise<void> {
    if (!this.conta || !this.textoPub.trim()) {
      (await this.toast.create({ message: 'Escreve alguma coisa pra publicar.', duration: 2000, position: 'top' })).present();
      return;
    }
    try {
      // a publicação é do perfil: aparece em todos os eventos (dá pra ocultar depois)
      this.backend.salvarNoPerfil(this.conta.id, this.textoPub, this.imagemPub);
      this.textoPub = '';
      this.imagemPub = undefined;
      this.envio.enviado(this.ehDono ? 'Publicado!' : 'Promoção publicada!',
        { sub: this.ehDono ? 'No feed dos seus eventos' : 'Nos eventos em que você é parceiro', icone: 'megaphone' });
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2500, position: 'top' })).present();
    }
  }

  podeApagar(p: Publicacao): boolean {
    return this.ehDono || p.autorId === this.conta?.id;
  }

  async apagarPub(p: Publicacao): Promise<void> {
    if (await this.dialogo.confirmar('Apagar essa publicação?')) this.backend.apagarPublicacao(p.id);
  }

  autor(p: Publicacao): Conta | undefined {
    return this.backend.conta(p.autorId);
  }

  papel(c?: Conta): string {
    return c ? NOMES_PAPEL[c.papel] : '';
  }

  // -------------------------------------------------------- garçom
  /** Chamados esperando (abertos primeiro, depois a caminho; mais antigos primeiro). */
  get chamadosAtivos(): ChamadoGarcom[] {
    const ordem: Record<string, number> = { aberto: 0, a_caminho: 1 };
    return this.backend.chamadosGarcom(this.codigo)
      .filter(c => c.status === 'aberto' || c.status === 'a_caminho')
      .sort((a, b) => ordem[a.status] - ordem[b.status] || a.criadoEm - b.criadoEm);
  }

  get chamadosFeitos(): ChamadoGarcom[] {
    return this.backend.chamadosGarcom(this.codigo).filter(c => c.status === 'atendido' || c.status === 'cancelado');
  }

  get garcomLigado(): boolean {
    return this.backend.garcomLigadoPorMim(this.codigo);
  }

  /** Tem algum garçom ligado (por qualquer parceiro)? */
  get garcomAtivoNoEvento(): boolean {
    return this.backend.garcomAtivo(this.codigo);
  }

  salvandoGarcom = false;

  async alternarGarcom(): Promise<void> {
    if (this.salvandoGarcom) return;
    const ligar = !this.garcomLigado;
    this.salvandoGarcom = true;
    try {
      await this.backend.ligarGarcom(this.codigo, ligar);
      (await this.toast.create({
        message: ligar ? 'Garçom ligado: a galera já pode chamar pela tela de Mesas.' : 'Garçom desligado neste evento.',
        duration: 2400,
      })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500 })).present();
    } finally {
      this.salvandoGarcom = false;
    }
  }

  async andamento(c: ChamadoGarcom, status: StatusChamado): Promise<void> {
    try {
      await this.backend.mudarChamado(this.codigo, c.id, status);
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000 })).present();
    }
  }

  /** Minutos esperando (pra destacar quem está há muito tempo). */
  esperando(c: ChamadoGarcom): number {
    return Math.floor((Date.now() - c.criadoEm) / 60000);
  }

  trackChamado(_: number, c: ChamadoGarcom) {
    return c.id;
  }

  // -------------------------------------------------------- parceiros
  async adicionarParceiro(): Promise<void> {
    try {
      const c = await this.backend.adicionarParceiroAsync(this.codigo, this.emailParceiro);
      this.emailParceiro = '';
      (await this.toast.create({ message: `${c.nome} agora é parceiro do evento`, duration: 2200, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  async removerParceiro(c: Conta): Promise<void> {
    if (await this.dialogo.confirmar(`Remover ${c.nome} dos parceiros?`)) this.backend.removerParceiro(this.codigo, c.id);
  }

  // ----------------------------------------------------------- evento
  // ---------------------------------------------------- finalizar evento
  finalizando = false;
  /** Relatório completo aberto (tela cheia). */
  relatorioAberto = false;

  get resumo() {
    return this.backend.resumoEvento(this.codigo);
  }

  async finalizar(): Promise<void> {
    if (!await this.dialogo.confirmar('Finalizar o evento?\n\nPedidos, recados, chat, reações e fotos ficam fechados. Enquetes e perguntas abertas são encerradas. Você pode reabrir depois.')) return;
    this.finalizando = true;
    try {
      await this.backend.finalizarEvento(this.codigo);
      (await this.toast.create({ message: 'Evento finalizado. Veja o resumo abaixo.', duration: 2200, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500, position: 'top' })).present();
    } finally {
      this.finalizando = false;
    }
  }

  async reabrir(): Promise<void> {
    if (!await this.dialogo.confirmar('Reabrir o evento? O público volta a poder interagir.')) return;
    this.finalizando = true;
    try {
      await this.backend.reabrirEvento(this.codigo);
      (await this.toast.create({ message: 'Evento reaberto e ao vivo de novo.', duration: 2000, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500, position: 'top' })).present();
    } finally {
      this.finalizando = false;
    }
  }

  alternarAoVivo(): void {
    if (this.evento) this.backend.atualizarEvento(this.codigo, { aoVivo: !this.evento.aoVivo });
  }

  async salvarEvento(): Promise<void> {
    this.backend.atualizarEvento(this.codigo, {
      titulo: this.tituloEv.trim() || this.evento?.titulo, local: this.localEv.trim(),
      data: this.dataEv, hora: this.horaEv, descricao: this.descEv.trim(), capa: this.capaEv,
      // a localização só vai quando foi mexida no mapa
      ...(this.localMexido ? { lat: this.latEv, lng: this.lngEv } : {}),
    });
    this.localMexido = false;
    this.envio.enviado('Evento atualizado', { icone: 'checkmark-done' });
  }

  get quando(): string {
    return this.evento ? dataEvento(this.evento) : '';
  }

  async escolheuCapa(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq) this.capaEv = await reduzirImagem(arq, 1000);
  }

  /** Dados do módulo já chegaram do banco? (enquanto não, skeleton) */
  pronto(modulo: 'pedidos' | 'show' | 'palestra' | 'fotos' | 'humor' | 'participantes'): boolean {
    return this.backend.pronto(modulo, this.codigo);
  }

  // ------------------------------------------------- online / aniversários
  private subOnline?: Subscription;
  online = 0;
  verAniversariantes = true;

  /** Quem faz aniversário hoje (o dono vê pela data informada na entrada). */
  get aniversariantes(): Participante[] {
    return this.backend.participantes(this.codigo).filter(p => aniversarioHoje(p.nascimento));
  }

  /** Texto da situação do evento (no dia / antes / depois / finalizado). */
  get situacao(): string {
    const ev = this.evento;
    switch (situacaoEvento(ev)) {
      case 'antes': return 'Começa ' + diaCurto(ev?.data);
      case 'depois': return 'Já aconteceu';
      case 'finalizado': return 'Finalizado';
      default: return ev?.aoVivo ? 'Ao vivo' : 'Fora do ar';
    }
  }

  /** Evento finalizado: ninguém manda mais nada (o banco também barra). */
  get encerrado(): boolean {
    return situacaoEvento(this.evento) === 'finalizado';
  }

  get noAr(): boolean {
    return situacaoEvento(this.evento) === 'aberto' && !!this.evento?.aoVivo;
  }

  // ------------------------------------------------------------ público
  buscaPublico = '';
  readonly idade = idade;

  /** Quem entrou no evento (restringidos por último), com busca por nome. */
  get publico(): Participante[] {
    const q = this.buscaPublico.trim().toLowerCase();
    return this.backend.participantes(this.codigo)
      .filter(p => !q || p.nome.toLowerCase().includes(q) || String(p.mesa ?? '').includes(q))
      .sort((a, b) => (a.status === 'bloqueado' ? 1 : 0) - (b.status === 'bloqueado' ? 1 : 0) || a.nome.localeCompare(b.nome));
  }

  get totalPublico(): number {
    return this.backend.participantes(this.codigo).length;
  }

  // ------------------------------------------------------------ resumo (parceiro)
  /** Quem comanda o evento (artista). */
  get donoEvento(): Conta | undefined {
    return this.backend.conta(this.evento?.donoId);
  }

  /** Mesas com alguém sentado. */
  get mesasOcupadas(): number {
    return new Set(this.backend.participantes(this.codigo).map(p => p.mesa).filter(m => m != null)).size;
  }

  // ------------------------------------------------ mapa das mesas (toque no número de mesas)
  mapaMesasAberto = false;

  /** Mesas com gente (ilustrativo: a posição não é a do salão), em ordem de número. */
  get mapaMesas(): { numero: number; pessoas: Participante[]; chamando: boolean }[] {
    const por = new Map<number, Participante[]>();
    for (const p of this.backend.participantes(this.codigo)) {
      if (p.mesa == null) continue;
      por.set(Number(p.mesa), [...(por.get(Number(p.mesa)) || []), p]);
    }
    const chamando = new Set(this.chamadosAtivos.map(c => Number(c.mesa)));
    return [...por.entries()].sort((a, b) => a[0] - b[0])
      .map(([numero, pessoas]) => ({ numero, pessoas, chamando: chamando.has(numero) }));
  }

  /** Posição (%) do assento k numa mesa redonda com n lugares visíveis. */
  assento(k: number, n: number): { x: number; y: number } {
    const ang = (-90 + (360 / Math.max(n, 1)) * k) * Math.PI / 180;
    return { x: 50 + 41 * Math.cos(ang), y: 50 + 41 * Math.sin(ang) };
  }

  get chamadosTotal(): number {
    return this.backend.chamadosGarcom(this.codigo).length;
  }

  /** Tudo que a galera fez no evento (pedidos, recados, fotos, curtidas…). */
  get interacoesEvento(): number {
    let n = 0;
    this.backend.interacoesDoEvento(this.codigo).forEach(v => n += v);
    return n;
  }

  /** Quem interagiu pelo menos uma vez. */
  get pessoasInteragiram(): number {
    return this.backend.interacoesDoEvento(this.codigo).size;
  }

  // ------------------------------------------------ stories do evento (resumo)
  /** Fileira igual à da home do público: uma bolinha por pessoa (artista, você, galera). */
  fileiraResumo: { id: string; nome: string; foto?: string; emoji?: string; tag: string; views: number; stories: StoryItem[]; meu?: boolean }[] = [];
  /** Stories da bolinha aberta em tela cheia (null = fechado). */
  storiesAbertosResumo: StoryItem[] | null = null;
  /** Stories da galera (fotos): liga o escudo de moderar no visualizador. */
  alvoStoriesResumo: 'foto' | null = null;

  private montarStoriesResumo(): void {
    const ev = this.evento;
    if (!ev || this.storiesAbertosResumo) return; // não troca a lista com o visualizador aberto
    const fileira: typeof this.fileiraResumo = [];
    // eu primeiro (pra criar story), depois o artista e os parceiros
    const contas = [...new Set([...(this.conta ? [this.conta.id] : []), ev.donoId, ...ev.parceiros])];
    for (const id of contas) {
      const c = this.backend.conta(id);
      const sts = this.backend.stories(id);
      const meu = id === this.conta?.id;
      if (!sts.length && !meu) continue; // o parceiro sempre vê o próprio círculo (pra criar story)
      fileira.push({ meu,
        id, nome: meu ? 'Seu story' : (c?.nome || ''), foto: c?.foto, emoji: c?.emoji,
        tag: id === ev.donoId ? 'artista' : 'parceiro',
        views: sts.reduce((a, st) => a + st.vistos.length, 0),
        stories: sts.map(st => ({ id: st.id, title: c?.nome || '', img: st.imagem, texto: st.texto, estilo: st.estilo, avatar: c?.foto, emoji: c?.emoji, criadoEm: st.criadoEm, autorId: id })),
      });
    }
    // galera: as fotos de cada pessoa viram os stories dela (mais recente primeiro)
    const porPessoa = new Map<string, FotoEvento[]>();
    for (const f of [...this.fotos].sort((a, b) => a.criadoEm - b.criadoEm)) {
      porPessoa.set(f.participanteId, [...(porPessoa.get(f.participanteId) || []), f]);
    }
    const galera = [...porPessoa.entries()].map(([pid, fs]) => {
      const quem = this.backend.participante(pid, this.codigo);
      return {
        id: pid, nome: quem?.nome || fs[0].nome, foto: quem?.foto || fs[fs.length - 1].imagem, emoji: quem?.emoji, tag: '',
        views: fs.reduce((a, f) => a + f.vistos.length, 0), ultimo: fs[fs.length - 1].criadoEm,
        stories: fs.map(f => ({ id: f.id, title: f.nome, img: f.imagem, avatar: quem?.foto, emoji: quem?.emoji, criadoEm: f.criadoEm, autorId: pid })),
      };
    }).sort((a, b) => b.ultimo - a.ultimo);
    this.fileiraResumo = [...fileira, ...galera];
  }

  /** Toque num círculo: o meu sem story abre a criação; o resto abre o visualizador. */
  tocarStoryResumo(x: { stories: StoryItem[]; meu?: boolean }): void {
    if (x.meu && !x.stories.length) this.novoStoryParceiro();
    else {
      this.alvoStoriesResumo = (x as any).tag ? null : 'foto';   // sem tag = galera
      this.storiesAbertosResumo = x.stories;
    }
  }

  novoStoryParceiro(ev?: Event): void {
    ev?.stopPropagation();
    this.router.navigate(['/conta/nova'], { queryParams: { tipo: 'story', volta: '/conta/evento/' + this.codigo } });
  }

  /** Músicas: tocando agora primeiro, depois a fila (mais hype primeiro). */
  get musicasResumo(): Pedido[] {
    return this.pedidos.filter(p => p.status === 'tocando' || p.status === 'fila').slice(0, 6);
  }

  get tocadasResumo(): number {
    return this.pedidos.filter(p => p.status === 'tocada').length;
  }

  /** Publicações do evento feitas pelo artista e por mim (parceiro), mais novas primeiro. */
  get publicacoesResumo(): Publicacao[] {
    // o feed do evento: artista + todos os parceiros (igual o público vê)
    const ids = [this.evento?.donoId, ...(this.evento?.parceiros || [])].filter((x): x is string => !!x);
    const quem = new Set(ids);
    const doEvento = this.publicacoes.filter(p => quem.has(p.autorId));
    // as do perfil (valem pra todo evento) também aparecem no feed do público, igual à home do evento
    const chave = (p: Publicacao) => p.autorId + '|' + p.texto.trim() + '|' + (p.imagem || '');
    const ja = new Set(doEvento.map(chave));
    const doPerfil = [...quem].flatMap(id => this.backend.publicacoesDoPerfil(id))
      .filter(p => p.visivel !== false && !ja.has(chave(p)));
    return [...doEvento, ...doPerfil].sort((a, b) => b.criadoEm - a.criadoEm);
  }

  autorPub(p: Publicacao): Conta | undefined {
    return this.backend.conta(p.autorId);
  }

  // ------------------------------------------------ parceiro manda recado
  recadoParceiro = '';
  mandandoRecado = false;

  async mandarRecadoParceiro(): Promise<void> {
    const texto = this.recadoParceiro.trim();
    if (!texto || !this.conta || this.mandandoRecado) return;
    this.mandandoRecado = true;
    try {
      const eu = { id: this.conta.id, codigo: this.codigo, nome: this.conta.nome, mesa: null, criadoEm: Date.now() } as unknown as Participante;
      this.backend.recadar(this.codigo, eu, texto, '–');
      this.recadoParceiro = '';
      this.descerRecados(true);
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu pra mandar o recado.', 'erro');
    } finally {
      this.mandandoRecado = false;
    }
  }

  @ViewChild('campoRecado') campoRecado?: ElementRef<HTMLInputElement>;

  curtiRecado(r: Recado): boolean {
    return !!this.conta && r.curtidas.includes(this.conta.id);
  }

  curtirRecadoOrg(r: Recado): void {
    if (this.conta) this.backend.curtirRecado(r.id, this.conta.id);
  }

  /** Responder = recado novo marcando a pessoa (@Nome), igual a galera faz. */
  responderRecado(r: Recado): void {
    const marca = '@' + r.nome.trim() + ' ';
    if (!this.recadoParceiro.startsWith(marca)) this.recadoParceiro = marca + this.recadoParceiro.replace(/^@\S+\s/, '');
    setTimeout(() => this.campoRecado?.nativeElement.focus());
  }

  /** Recado da equipe: mostra "Artista"/"Parceiro" no lugar da mesa. */
  papelRecado(r: Recado): string {
    if (r.participanteId === this.evento?.donoId) return 'Artista';
    if (this.evento?.parceiros.includes(r.participanteId)) return 'Parceiro';
    return '';
  }

  /** Recado que eu (parceiro) mandei: posso apagar. */
  meuRecado(r: Recado): boolean {
    return r.participanteId === this.conta?.id;
  }

  get totalStoriesResumo(): number {
    return this.fileiraResumo.reduce((a, x) => a + x.stories.length, 0);
  }

  trackFileiraResumo = (_: number, x: { id: string }) => x.id;

  fecharStoriesResumo(): void {
    this.storiesAbertosResumo = null;
    setTimeout(() => this.montarStoriesResumo());
  }

  get restringidos(): number {
    return this.backend.participantes(this.codigo).filter(p => p.status === 'bloqueado').length;
  }

  // ------------------------------------------------------------ moderadores
  /** Registro/painel da moderação aberto. */
  painelModeracao = false;

  ehModerador(p: Participante): boolean {
    return this.backend.ehModerador(this.codigo, p.id);
  }

  get moderadores(): Participante[] {
    const ids = this.backend.moderadores(this.codigo);
    return this.backend.participantes(this.codigo).filter(p => ids.includes(p.id));
  }

  silenciado(p: Participante): number {
    return this.backend.silenciadoAte(this.codigo, p.id);
  }

  async alternarModerador(p: Participante): Promise<void> {
    const ligar = !this.ehModerador(p);
    const msg = ligar
      ? `Colocar ${p.nome} como moderador(a)?\n\nNo app do evento, a pessoa vai poder apagar recados, mensagens do chat, fotos e temas, recusar pedidos e silenciar quem passar dos limites. Tudo fica no registro da moderação.`
      : `Tirar ${p.nome} da moderação?`;
    if (!await this.dialogo.confirmar(msg)) return;
    try {
      await this.backend.definirModerador(this.codigo, p.id, ligar);
      (await this.toast.create({ message: ligar ? `${p.nome} agora é moderador(a).` : `${p.nome} saiu da moderação.`, duration: 2000, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3500, position: 'top' })).present();
    }
  }

  async tirarSilencio(p: Participante): Promise<void> {
    try {
      await this.backend.silenciar(this.codigo, p.id, 0);
      (await this.toast.create({ message: `${p.nome} pode mandar coisas de novo.`, duration: 1800, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  async alternarRestricao(p: Participante): Promise<void> {
    const restringir = p.status !== 'bloqueado';
    const msg = restringir
      ? `Restringir ${p.nome}?\n\nA pessoa continua vendo o evento, mas não consegue mais pedir música, mandar recado, foto, chat, reagir ou participar de sorteio.`
      : `Liberar ${p.nome} pra interagir de novo?`;
    if (!await this.dialogo.confirmar(msg)) return;
    try {
      await this.backend.restringirParticipante(this.codigo, p.id, restringir);
      (await this.toast.create({ message: restringir ? `${p.nome} foi restringido(a).` : `${p.nome} liberado(a).`, duration: 1800, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  /** Pedido com a letra aberta. */
  letraDe?: { musica: string; artista: string };

  // ------------------------------------------------- barra do celular: principais + "Mais"
  maisAberto = false;

  /** As 4 primeiras abas ficam na barra; se tiver 5, cabem todas. */
  get abasPrincipais(): Aba[] {
    return this.abas.length <= 5 ? this.abas : this.abas.slice(0, 4);
  }

  get abasMais(): Aba[] {
    return this.abas.length <= 5 ? [] : this.abas.slice(4);
  }

  /** A aba aberta está dentro do "Mais"? (o botão fica aceso com ela) */
  get abaNoMais(): Aba | undefined {
    return this.abasMais.includes(this.aba) ? this.aba : undefined;
  }

  /** Fora da primeira aba (Home do parceiro / primeira do artista): o voltar traz pra ela antes de sair. */
  get foraDaHome(): boolean {
    return !!this.abas.length && (this.aba !== this.abas[0] || !!this.conversaAberta);
  }

  voltarPraHome(): void {
    this.conversaAberta = null;
    this.irPraAba(this.abas[0]);
  }

  irPraAba(a: Aba): void {
    this.aba = a;
    this.maisAberto = false;
    if (a === 'recados') this.descerRecados(false);
  }

  // ------------------------------------------------- chat da equipe (dono + parceiros)
  textoEquipe = '';

  get equipe(): MensagemEquipe[] {
    return this.backend.mensagensEquipe(this.codigo);
  }

  /** Quem é cada um no chat da equipe. */
  papelNaEquipe(id: string): string {
    return id === this.evento?.donoId ? 'Artista' : 'Parceiro';
  }

  enviarEquipe(): void {
    if (!this.conta || !this.textoEquipe.trim()) return;
    this.backend.enviarEquipe(this.codigo, this.conta, this.textoEquipe);
    this.textoEquipe = '';
  }

  // ------------------------------------------------- conversas (equipe fixa + público no privado)
  /** null = lista · 'equipe' = chat da equipe · id = conversa com essa pessoa. */
  conversaAberta: string | null = null;
  textoPrivada = '';

  get ultimaEquipe(): MensagemEquipe | undefined {
    const e = this.equipe;
    return e[e.length - 1];
  }

  /** Conversas no privado (parceiro ↔ público), a mais recente primeiro. */
  get conversasOrg(): { pessoaId: string; nome: string; foto?: string; emoji?: string; mesa?: any; ultima: MensagemPrivada; naoLidas: number }[] {
    const eu = this.conta?.id;
    if (!eu) return [];
    const por = new Map<string, { pessoaId: string; nome: string; foto?: string; emoji?: string; mesa?: any; ultima: MensagemPrivada; naoLidas: number }>();
    for (const m of this.backend.privadas(this.codigo)) {
      const outro = m.de === eu ? m.para : m.de;
      const naoLida = m.para === eu && !m.lida ? 1 : 0;
      const c = por.get(outro);
      if (c) { c.ultima = m; c.naoLidas += naoLida; if (m.de === outro) c.nome = c.nome || m.deNome; continue; }
      const p = this.backend.participante(outro, this.codigo);
      por.set(outro, { pessoaId: outro, nome: p?.nome || (m.de === outro ? m.deNome : 'Pessoa do evento'), foto: p?.foto, emoji: p?.emoji, mesa: p?.mesa, ultima: m, naoLidas: naoLida });
    }
    return [...por.values()].sort((a, b) => b.ultima.criadoEm - a.ultima.criadoEm);
  }

  get privadasAbertas(): MensagemPrivada[] {
    const eu = this.conta?.id, outro = this.conversaAberta;
    return this.backend.privadas(this.codigo).filter(m => (m.de === eu && m.para === outro) || (m.de === outro && m.para === eu));
  }

  get pessoaConversa(): Participante | undefined {
    return this.conversaAberta ? this.backend.participante(this.conversaAberta, this.codigo) : undefined;
  }

  get nomeConversa(): string {
    return this.pessoaConversa?.nome || this.conversasOrg.find(c => c.pessoaId === this.conversaAberta)?.nome || 'Pessoa do evento';
  }

  abrirConversa(id: string): void {
    this.conversaAberta = id;
    if (this.conta) this.backend.marcarPrivadasLidas(this.codigo, this.conta.id, id);
  }

  // ------------------------------------------------- notificações do evento (sino no topo)
  notifsAbertas = false;

  /** Conversas (ícone do topo): parceiro sempre; artista quando já tem parceiro (chat da equipe). */
  get temConversas(): boolean {
    return !this.ehDono || !!this.evento?.parceiros.length;
  }

  get privadasNaoLidas(): number {
    const eu = this.conta?.id;
    return eu ? this.backend.privadas(this.codigo).filter(m => m.para === eu && !m.lida).length : 0;
  }

  get notifs(): NotifOrg[] {
    const lista: NotifOrg[] = [];
    const tem = (a: Aba) => this.abas.includes(a);
    if (this.temConversas) {
      for (const c of this.conversasOrg.filter(x => x.naoLidas)) {
        lista.push({ id: 'dm:' + c.pessoaId, icone: 'paper-plane', cor: 'brand', nova: true, qtd: c.naoLidas, quando: c.ultima.criadoEm,
          texto: `${c.nome} te mandou ${c.naoLidas === 1 ? 'uma mensagem' : c.naoLidas + ' mensagens'}: “${c.ultima.texto}”`, aba: 'equipe', conversa: c.pessoaId });
      }
      const ue = this.ultimaEquipe;
      if (ue && ue.de !== this.conta?.id && Date.now() - ue.criadoEm < 2 * 3600e3) {
        lista.push({ id: 'eq', icone: 'people', cor: 'roxo', nova: false, quando: ue.criadoEm,
          texto: `${ue.deNome} na equipe: “${ue.texto}”`, aba: 'equipe', conversa: 'equipe' });
      }
    }
    if (tem('garcom')) {
      for (const ch of this.chamadosAtivos) {
        lista.push({ id: 'garcom:' + ch.id, icone: 'hand-left', cor: 'quente', nova: ch.status === 'aberto', quando: ch.criadoEm,
          texto: `Mesa ${ch.mesa} chamando o garçom${ch.pedido ? ': ' + ch.pedido : ''}`, aba: 'garcom' });
      }
    }
    if (tem('recados') && this.naoVistos) {
      const ult = [...this.recados].sort((a, b) => b.criadoEm - a.criadoEm)[0];
      lista.push({ id: 'recados', icone: 'chatbubbles', cor: 'verde', nova: true, qtd: this.naoVistos, quando: ult?.criadoEm || Date.now(),
        texto: this.naoVistos === 1 ? 'Chegou 1 recado novo da galera' : `Chegaram ${this.naoVistos} recados novos da galera`, aba: 'recados' });
    }
    return lista.sort((a, b) => b.quando - a.quando);
  }

  get totalNotifs(): number {
    return this.notifs.filter(n => n.nova).reduce((a, n) => a + (n.qtd || 1), 0);
  }

  abrirNotif(n: { aba: Aba; conversa?: string }): void {
    this.notifsAbertas = false;
    this.irPraAba(n.aba);
    if (n.conversa === 'equipe') this.conversaAberta = 'equipe';
    else if (n.conversa) this.abrirConversa(n.conversa);
    else this.conversaAberta = null;
  }

  async alternarMensagensPublico(liga: boolean): Promise<void> {
    if (!this.conta) return;
    try {
      await this.backend.definirAceitaMensagens(this.conta.id, liga);
      this.envio.aviso(liga ? 'Mensagens do público ligadas' : 'Mensagens do público desligadas');
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu pra salvar.', 'erro');
    }
  }

  enviarPrivadaOrg(): void {
    const t = this.textoPrivada.trim();
    if (!this.conta || !t || !this.conversaAberta || this.conversaAberta === 'equipe') return;
    const eu = { id: this.conta.id, codigo: this.codigo, nome: this.conta.nome, mesa: null, criadoEm: Date.now() } as unknown as Participante;
    this.backend.enviarPrivada(this.codigo, eu, this.conversaAberta, t);
    this.textoPrivada = '';
  }

  /** Mensagens rápidas (um toque). */
  readonly atalhosEquipe = ['Tô chegando', 'Pode liberar a entrada', 'Precisa de mais gelo', 'Intervalo de 10 min', 'Tudo certo por aqui 👍'];

  enviarAtalho(t: string): void {
    if (!this.conta) return;
    this.backend.enviarEquipe(this.codigo, this.conta, t);
  }

  // ------------------------------------------------- reações do chat (palestra)
  reacoesVoando: { id: number; emoji: string; x: number; dur: number }[] = [];
  private reacoesVistas = new Set<string>();
  private primeiraLevaReacoes = true;
  private seqReacao = 0;

  private soltarReacao(emoji: string): void {
    if (this.reacoesVoando.length > 40) return;
    const v = { id: ++this.seqReacao, emoji, x: 8 + Math.random() * 84, dur: 2400 + Math.random() * 1200 };
    this.reacoesVoando.push(v);
    setTimeout(() => this.reacoesVoando = this.reacoesVoando.filter(x => x.id !== v.id), v.dur + 50);
  }

  /** Reações dos últimos 60 s (contador no topo do chat). */
  get reacoesMinuto(): number {
    return this.codigo ? this.backend.reacoesRecentes(this.codigo, 60).length : 0;
  }

  // ------------------------------------------------- recados: em forma de conversa
  /** Recados do mais antigo pro mais novo (o mais recente embaixo). */
  recadosChat: Recado[] = [];
  private recChat?: ElementRef<HTMLElement>;
  /** Quando o chat aparece na tela, já abre no recado mais novo (embaixo). */
  @ViewChild('recChat') set recChatEl(el: ElementRef<HTMLElement> | undefined) {
    const novo = el && el !== this.recChat;
    this.recChat = el;
    if (novo) this.descerRecados(false);
  }

  get recadoFixado(): Recado | undefined {
    return this.recados.find(r => r.fixadoEm);
  }

  get naoVistos(): number {
    return this.recados.filter(r => !this.foiVisto(r)).length;
  }

  /** Rola o chat até o fim (recado novo: só se já estava perto do fim). */
  private descerRecados(soSePerto: boolean): void {
    setTimeout(() => {
      const el = this.recChat?.nativeElement;
      if (!el) return;
      if (soSePerto && el.scrollHeight - el.scrollTop - el.clientHeight > 160) return;
      el.scrollTo({ top: el.scrollHeight, behavior: soSePerto ? 'smooth' : 'auto' });
    }, 30);
  }

  irProRecado(r: Recado): void {
    const el = document.getElementById('rec-' + r.id);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.classList.add('piscar');
    setTimeout(() => el?.classList.remove('piscar'), 1200);
  }

  /** Mesmo autor do recado anterior, em menos de 5 min (agrupa os balões). */
  mesmaPessoa(i: number): boolean {
    const a = this.recadosChat[i - 1], b = this.recadosChat[i];
    return !!a && a.participanteId === b.participanteId && b.criadoEm - a.criadoEm < 5 * 60_000 && !this.diaDe(b, i);
  }

  /** Separador de dia quando muda a data. */
  diaDe(r: Recado, i: number): string {
    const ant = this.recadosChat[i - 1];
    const d = new Date(r.criadoEm).toDateString();
    if (ant && new Date(ant.criadoEm).toDateString() === d) return '';
    if (d === new Date().toDateString()) return 'Hoje';
    if (d === new Date(Date.now() - 864e5).toDateString()) return 'Ontem';
    return new Date(r.criadoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  }

  /** Recado com o menu de ações aberto (toque no balão). */
  recSel?: string;

  /** Cor fixa por pessoa (texto: um tom mais claro pra ler no balão). */
  corDe(nome: string, texto = false): string {
    let h = 0;
    for (const ch of nome || '?') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return texto ? `hsl(${h} 75% var(--rec-luz, 62%))` : `hsl(${h} 65% 45%)`;
  }

  /** Foto de quem mandou (se a pessoa tiver). */
  fotoDe(r: Recado): string | undefined {
    return this.backend.participante(r.participanteId, this.codigo)?.foto;
  }

  marcarTodosVistos(): void {
    if (!this.recados.length) return;
    this.foiVisto(this.recados[0]);
    this.recados.forEach(r => this.vistos!.add(r.id));
    try { localStorage.setItem(this.chaveVistos, JSON.stringify([...this.vistos!].slice(-500))); } catch { /* cheio */ }
  }

  // ------------------------------------------------- recados: fixar / excluir
  fixarRecado(r: Recado): void {
    this.backend.fixarRecado(this.codigo, r.id, !r.fixadoEm);
  }

  /** Recados que o artista já marcou como vistos (guardado neste aparelho). */
  private vistos?: Set<string>;

  private get chaveVistos(): string {
    return 'cf-recados-vistos-' + this.codigo;
  }

  foiVisto(r: Recado): boolean {
    if (!this.vistos) {
      try { this.vistos = new Set(JSON.parse(localStorage.getItem(this.chaveVistos) || '[]')); } catch { this.vistos = new Set(); }
    }
    return this.vistos.has(r.id);
  }

  alternarVisto(r: Recado): void {
    if (this.foiVisto(r)) this.vistos!.delete(r.id); else this.vistos!.add(r.id);
    try { localStorage.setItem(this.chaveVistos, JSON.stringify([...this.vistos!].slice(-500))); } catch { /* cheio */ }
  }

  async apagarRecado(r: Recado): Promise<void> {
    if (!await this.dialogo.confirmar(`Excluir o recado de ${r.nome}?\n\n"${r.texto}"`)) return;
    try {
      // parceiro modera: apaga o recado dos outros pela moderação (fica no registro)
      if (this.ehDono || this.meuRecado(r)) await this.backend.apagarRecado(this.codigo, r.id);
      else await this.backend.moderarApagar(this.codigo, 'recado', r.id);
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu pra apagar o recado.', 'erro');
    }
  }

  // ------------------------------------------- mensagem pra uma pessoa (só de ida)
  msgPara: Participante | null = null;
  textoArtista = '';

  abrirMensagem(p: Participante): void {
    this.msgPara = p;
    this.textoArtista = '';
  }

  get conversaArtista(): MensagemArtista[] {
    const para = this.msgPara?.id;
    return para ? this.backend.mensagensArtista(this.codigo).filter(m => m.para === para) : [];
  }

  enviarMensagemArtista(): void {
    if (!this.msgPara || !this.textoArtista.trim()) return;
    this.backend.enviarMensagemArtista(this.codigo, this.msgPara.id, this.textoArtista);
    this.textoArtista = '';
  }

  async excluir(p: Participante): Promise<void> {
    if (!await this.dialogo.confirmar(`Excluir ${p.nome} do evento?\n\nA pessoa sai do evento e precisa entrar de novo. Pra impedir que ela volte a interagir, use "Restringir".`)) return;
    try {
      await this.backend.excluirParticipante(this.codigo, p.id);
      (await this.toast.create({ message: `${p.nome} foi excluído(a) do evento.`, duration: 1800, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  // ----------------------------------------------------- fotos da galera
  fotos: FotoEvento[] = [];

  async tirarFoto(f: FotoEvento): Promise<void> {
    if (!await this.dialogo.confirmar(`Tirar do ar a foto de ${f.nome}? Ela some da capa, dos stories e do telão.`)) return;
    if (this.ehDono) { this.backend.apagarFoto(f.id); return; }
    // parceiro: pela moderação (fica no registro)
    try { await this.backend.moderarApagar(this.codigo, 'foto', f.id); }
    catch (e: any) { this.envio.aviso(e?.message || 'Não deu pra tirar a foto agora.', 'erro'); }
  }

  // ------------------------------------------------------------- telão
  get pinTelao(): string {
    return this.backend.pinTelao(this.codigo);
  }

  get linkTelao(): string {
    return `${location.origin}/telao/${this.codigo}`;
  }

  /** Abre o telão numa aba nova já liberado (o dono não precisa digitar o código). */
  abrirTelao(): void {
    window.open(`/telao/${this.codigo}?pin=${this.pinTelao}`, '_blank');
  }

  async copiarTelao(): Promise<void> {
    const texto = `Telão do evento #${this.codigo}: ${this.linkTelao} — código ${this.pinTelao}`;
    try { await navigator.clipboard.writeText(texto); } catch { }
    (await this.toast.create({ message: 'Link e código do telão copiados', duration: 1800, position: 'top' })).present();
  }

  async novoPinTelao(): Promise<void> {
    if (!await this.dialogo.confirmar('Gerar outro código? Quem estiver com o código antigo não consegue abrir mais.')) return;
    try {
      const pin = await this.backend.gerarNovoPinTelao(this.codigo);
      (await this.toast.create({ message: `Novo código do telão: ${pin}`, duration: 2500, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  abrirComoPublico(): void {
    window.open(`/evento/inicio?codigo=${this.codigo}`, '_blank');
  }

  async copiarLink(): Promise<void> {
    const link = `${location.origin}/evento/${this.codigo}/home`;
    try { await navigator.clipboard.writeText(link); } catch { }
    (await this.toast.create({ message: 'Link do evento copiado', duration: 1500, position: 'top' })).present();
  }
}
