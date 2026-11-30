import { Component, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../core/presenca.service';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription, interval, merge } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { IMAGENS_EXEMPLO } from '../../core/exemplos';
import { reduzirImagem } from '../../core/imagem';
import {
  FotoEvento, Participante, idade, aniversarioHoje, situacaoEvento, diaCurto, Conta, Enquete, Evento, Mensagem, NOMES_PAPEL, NOMES_TIPO, Pedido, PerguntaRapida, Presente, Publicacao, Recado, Sorteio, StatusPedido, Tema,
  dataEvento, MOTIVOS_RECUSA,
} from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

type Aba = 'pedidos' | 'recados' | 'presentes' | 'chat' | 'enquetes' | 'reacoes' | 'temas' | 'rapida' | 'sorteio' | 'publico' | 'publicar' | 'parceiros' | 'evento';

const ROTULOS: Record<Aba, string> = {
  pedidos: 'Pedidos', recados: 'Recados', presentes: 'Presentes', chat: 'Chat', enquetes: 'Enquetes',
  reacoes: 'Reações', temas: 'Temas', rapida: 'Rápida', sorteio: 'Sorteio', publico: 'Público', publicar: 'Publicar', parceiros: 'Parceiros', evento: 'Evento',
};

/**
 * Painel do evento pra quem organiza.
 *  - dono: módulo do tipo (show/palestra/humor) + publicar + parceiros + config
 *  - parceiro: só publicar promoções
 */
@Component({
  selector: 'app-gerenciar',
  templateUrl: './gerenciar.component.html',
  styleUrls: ['./gerenciar.component.scss'],
})
export class GerenciarComponent implements OnInit, OnDestroy {

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private sessao: SessaoService,
    private toast: ToastController,
    private presenca: PresencaService
  ) { }

  readonly rotulos = ROTULOS;
  readonly icones: Record<Aba, string> = {
    pedidos: 'musical-notes-outline', recados: 'chatbubbles-outline', presentes: 'gift-outline', chat: 'chatbox-ellipses-outline',
    enquetes: 'bar-chart-outline', reacoes: 'happy-outline', temas: 'bulb-outline', rapida: 'flash-outline', sorteio: 'ticket-outline',
    publico: 'people-circle-outline',
    publicar: 'megaphone-outline', parceiros: 'people-outline', evento: 'settings-outline',
  };
  readonly nomesTipo = NOMES_TIPO;
  readonly imagensExemplo = IMAGENS_EXEMPLO;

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
    this.abas = this.ehDono ? this.abasDoDono() : ['publicar'];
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
      show: ['pedidos', 'recados', 'presentes'],
      palestra: ['chat', 'rapida', 'enquetes', 'sorteio'],
      humor: ['reacoes', 'rapida', 'temas', 'sorteio'],
    };
    return [...porTipo[this.evento!.tipo], 'publico', 'publicar', 'parceiros', 'evento'];
  }

  private carregar(): void {
    const c = this.codigo;
    this.evento = this.backend.evento(c);
    if (!this.evento) return;

    this.publicacoes = this.backend.publicacoes(c);
    this.fotos = this.backend.fotos(c);
    if (this.conta) this.prontas = this.backend.publicacoesDoPerfil(this.conta.id);
    if (this.evento.tipo !== 'show') {
      this.sorteios = this.backend.sorteios(c);
      this.rapidas = this.backend.perguntasRapidas(c);
    }
    this.parceiros = this.evento.parceiros.map(id => this.backend.conta(id)).filter((x): x is Conta => !!x);

    if (this.evento.tipo === 'show') {
      const ordem: Record<StatusPedido, number> = { tocando: 0, fila: 1, tocada: 2, recusada: 3 };
      this.pedidos = this.backend.pedidos(c)
        .sort((a, b) => ordem[a.status] - ordem[b.status] || b.hypes.length - a.hypes.length || a.criadoEm - b.criadoEm);
      this.recados = this.backend.recados(c);
      this.presentes = this.backend.presentes(c);
      const tot = new Map<string, { emoji: string; nome: string; qtd: number }>();
      this.presentes.forEach(p => {
        const t = tot.get(p.emoji) || { emoji: p.emoji, nome: p.tipoNome, qtd: 0 };
        t.qtd++;
        tot.set(p.emoji, t);
      });
      this.totaisPresentes = [...tot.values()].sort((a, b) => b.qtd - a.qtd);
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
      (await this.toast.create({ message: 'Enquete no ar!', duration: 1800, position: 'top' })).present();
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

  apagarEnquete(e: Enquete): void {
    if (confirm('Apagar essa enquete?')) this.backend.apagarEnquete(e.id);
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
      (await this.toast.create({ message: 'Pergunta no ar! Abriu na tela de todo mundo.', duration: 2000, position: 'top' })).present();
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
      (await this.toast.create({ message: 'Sorteio aberto! O público já pode participar.', duration: 2000, position: 'top' })).present();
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

  sortearDeNovo(s: Sorteio): void {
    if (confirm('Sortear outro vencedor pra esse brinde?')) this.sortear(s);
  }

  apagarSorteio(s: Sorteio): void {
    if (confirm('Apagar esse sorteio?')) this.backend.apagarSorteio(s.id);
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
      (await this.toast.create({
        message: this.ehDono ? 'Publicado no feed dos seus eventos' : 'Promoção publicada nos eventos em que você é parceiro',
        duration: 2200, position: 'top',
      })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 2500, position: 'top' })).present();
    }
  }

  podeApagar(p: Publicacao): boolean {
    return this.ehDono || p.autorId === this.conta?.id;
  }

  apagarPub(p: Publicacao): void {
    if (confirm('Apagar essa publicação?')) this.backend.apagarPublicacao(p.id);
  }

  autor(p: Publicacao): Conta | undefined {
    return this.backend.conta(p.autorId);
  }

  papel(c?: Conta): string {
    return c ? NOMES_PAPEL[c.papel] : '';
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

  removerParceiro(c: Conta): void {
    if (confirm(`Remover ${c.nome} dos parceiros?`)) this.backend.removerParceiro(this.codigo, c.id);
  }

  // ----------------------------------------------------------- evento
  // ---------------------------------------------------- finalizar evento
  finalizando = false;

  get resumo() {
    return this.backend.resumoEvento(this.codigo);
  }

  async finalizar(): Promise<void> {
    if (!confirm('Finalizar o evento?\n\nPedidos, recados, chat, reações e fotos ficam fechados. Enquetes e perguntas abertas são encerradas. Você pode reabrir depois.')) return;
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
    if (!confirm('Reabrir o evento? O público volta a poder interagir.')) return;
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
    (await this.toast.create({ message: 'Evento atualizado', duration: 1500, position: 'top' })).present();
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

  get restringidos(): number {
    return this.backend.participantes(this.codigo).filter(p => p.status === 'bloqueado').length;
  }

  async alternarRestricao(p: Participante): Promise<void> {
    const restringir = p.status !== 'bloqueado';
    const msg = restringir
      ? `Restringir ${p.nome}?\n\nA pessoa continua vendo o evento, mas não consegue mais pedir música, mandar recado, foto, chat, reagir ou participar de sorteio.`
      : `Liberar ${p.nome} pra interagir de novo?`;
    if (!confirm(msg)) return;
    try {
      await this.backend.restringirParticipante(this.codigo, p.id, restringir);
      (await this.toast.create({ message: restringir ? `${p.nome} foi restringido(a).` : `${p.nome} liberado(a).`, duration: 1800, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  async excluir(p: Participante): Promise<void> {
    if (!confirm(`Excluir ${p.nome} do evento?\n\nA pessoa sai do evento e precisa entrar de novo. Pra impedir que ela volte a interagir, use "Restringir".`)) return;
    try {
      await this.backend.excluirParticipante(this.codigo, p.id);
      (await this.toast.create({ message: `${p.nome} foi excluído(a) do evento.`, duration: 1800, position: 'top' })).present();
    } catch (e: any) {
      (await this.toast.create({ message: e.message, duration: 3000, position: 'top' })).present();
    }
  }

  // ----------------------------------------------------- fotos da galera
  fotos: FotoEvento[] = [];

  tirarFoto(f: FotoEvento): void {
    if (confirm(`Tirar do ar a foto de ${f.nome}? Ela some da capa, dos stories e do telão.`)) this.backend.apagarFoto(f.id);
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
    if (!confirm('Gerar outro código? Quem estiver com o código antigo não consegue abrir mais.')) return;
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
