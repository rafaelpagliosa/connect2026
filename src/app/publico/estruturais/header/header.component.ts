import { Component, DoCheck, ElementRef, Input, OnDestroy, OnInit } from '@angular/core';
import { PresencaService } from '../../../core/presenca.service';
import { NavegacaoService } from '../../../core/navegacao.service';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { EnvioService } from '../../../core/envio.service';
import { BackendService } from '../../../core/backend.service';
import { Notificacao, NotificacoesService } from '../../services/notificacoes.service';
import { TipoEvento, diaCurto, situacaoEvento, recursoLigado } from '../../../core/modelos';

/**
 * Header estilo Instagram: logo centralizado com o ID do evento embaixo.
 * As opções do usuário ficam no "Perfil" da barra de baixo (footer).
 */
/** Último aviso de moderador mostrado (as telas escondidas também têm topo). */
let avisoModerador = '';

@Component({
    selector: 'app-header',
    templateUrl: './header.component.html',
    styleUrls: ['./header.component.scss'],
    standalone: false
})
export class HeaderComponent implements OnInit, OnDestroy, DoCheck {

  constructor(
    private router: Router,
    private nav: NavegacaoService,
    private route: ActivatedRoute,
    private backend: BackendService,
    private presenca: PresencaService,
    private notif: NotificacoesService,
    private envio: EnvioService,
    private el: ElementRef<HTMLElement>,
  ) { }

  /**
   * Evento acabou: marca a PÁGINA com "evento-fim". O que tem a classe
   * "so-aberto" some (mandar recado, pedir música, curtir…), o que tem
   * "so-trava" fica visível mas sem toque (hype, votos) e "so-fim" aparece
   * (o aviso de que agora é só pra ver). O banco também recusa, isso é só a tela.
   */
  private fimMarcado?: boolean;

  ngDoCheck(): void {
    const fim = !this.isInicioRoute && !!this.idEvento && this.finalizado;
    if (fim === this.fimMarcado) return;
    this.fimMarcado = fim;
    const pagina = this.el.nativeElement.closest('.ion-page') || this.el.nativeElement.parentElement;
    pagina?.classList.toggle('evento-fim', fim);
  }

  // ------------------------------------------------------------ moderação
  painelModeracao = false;

  /** Moderador escolhido pelo artista (o dono não precisa do escudo aqui). */
  get souModerador(): boolean {
    return !!this.idEvento && this.backend.ehModerador(String(this.idEvento), this.sessaoId);
  }

  /** Um moderador me silenciou? (até quando) */
  get silenciadoAte(): number {
    return this.idEvento ? this.backend.silenciadoAte(String(this.idEvento), this.sessaoId) : 0;
  }
  private subMod?: Subscription;

  // ------------------------------------------------------------ notificações
  notifAberta = false;
  /** Lista congelada ao abrir (pra a bolinha "nova" não sumir na hora). */
  notificacoes: Notificacao[] = [];

  get notifNaoLidas(): number {
    return this.idEvento ? this.notif.naoLidas(String(this.idEvento)) : 0;
  }

  abrirNotificacoes(): void {
    const c = String(this.idEvento);
    this.notificacoes = this.notif.lista(c);
    this.notifAberta = true;
    this.notif.marcarTodasLidas(c);
  }

  abrirNotificacao(n: Notificacao): void {
    this.notifAberta = false;
    this.router.navigate([`evento/${this.idEvento}` + (n.rota ? '/' + n.rota : '')]);
  }

  /** Presente pro artista só existe em show. */
  ehShow = false;
  /** Modo do evento (define a marca: CONNECT fest / talk / lol). */
  tipo: TipoEvento | '' = '';

  idEvento: any;
  isDarkTheme: boolean = false;
  theme: string | null = null;
  isInicioRoute: boolean = false;
  /** Entrada com a pessoa logada: o menu de baixo já leva pra todo lugar, sem botão de voltar. */
  @Input() semVoltar = false;
  presenteAberto = false;

  /** Mensagens privadas ligadas nesse evento? */
  get temPrivado(): boolean {
    return recursoLigado(this.backend.evento(String(this.idEvento)), 'privado');
  }

  /** O artista me mandou mensagem (vale mesmo com o privado desligado). */
  get temDoArtista(): boolean {
    if (!this.idEvento) return false;
    const eu = this.sessaoId;
    return this.backend.mensagensArtista(String(this.idEvento)).some(m => m.para === eu);
  }

  get temPresentes(): boolean {
    return recursoLigado(this.backend.evento(String(this.idEvento)), 'presentes');
  }

  /** Mensagens privadas que ainda não li. */
  get naoLidas(): number {
    if ((!this.temPrivado && !this.temDoArtista) || !this.idEvento) return 0;
    return this.backend.naoLidas(String(this.idEvento), this.sessaoId);
  }

  irParaMensagens(): void {
    if (!this.temPrivado) {
      this.router.navigate([`evento/${this.idEvento}/mensagens/artista`]);
      return;
    }
    this.router.navigate([`evento/${this.idEvento}/mensagens`]);
  }

  /** O dono do evento me restringiu? (vejo tudo, mas não interajo) */
  get restringido(): boolean {
    const eu = this.backend.participante(this.sessaoId, String(this.idEvento));
    return eu?.status === 'bloqueado';
  }

  private get sessaoId(): string {
    try { return localStorage.getItem('cf-pessoa') || ''; } catch { return ''; }
  }

  private presente = '';
  private subExcluido?: Subscription;
  private jaMandouPraEntrada = false;

  ngOnDestroy(): void {
    if (this.presente) this.presenca.sair(this.presente);
    this.subExcluido?.unsubscribe();
    this.subMod?.unsubscribe();
  }

  /**
   * Se o dono do evento me EXCLUIR (com a tela aberta), volto pra entrada
   * na hora — sem esperar eu tentar mandar alguma coisa.
   */
  private vigiarExclusao(): void {
    this.subExcluido?.unsubscribe();
    this.subExcluido = this.backend.mudou$.subscribe(() => {
      const c = String(this.idEvento || '');
      if (!c || this.isInicioRoute || this.jaMandouPraEntrada) return;
      if (!this.backend.pronto('participantes', c)) return;
      if (this.backend.participante(this.sessaoId, c)) return;
      this.jaMandouPraEntrada = true;
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: c }, replaceUrl: true });
    });
  }

  /** O evento já acabou? (finalizado pelo dono ou o dia dele já passou) */
  get finalizado(): boolean {
    const s = situacaoEvento(this.backend.evento(this.idEvento));
    return s === 'finalizado' || s === 'depois';
  }

  /** Ainda não é o dia do evento? */
  get antesDoDia(): string {
    const ev = this.backend.evento(this.idEvento);
    return situacaoEvento(ev) === 'antes' ? diaCurto(ev?.data) : '';
  }

  /** Nas telas de entrada: tipo do evento digitado (?codigo=), pro logo ganhar o sufixo. */
  get tipoEntrada(): TipoEvento | '' {
    const codigo = this.route.snapshot.queryParamMap.get('codigo');
    return (codigo && this.backend.evento(codigo)?.tipo) || '';
  }

  ngOnInit(): void {
    // virei (ou deixei de ser) moderador: avisa uma vez só (cada tela tem o seu topo)
    this.subMod = this.backend.virouModerador$.subscribe(({ codigo, agora }) => {
      if (codigo !== String(this.idEvento) || avisoModerador === codigo + agora) return;
      avisoModerador = codigo + agora;
      if (agora) this.envio.aviso('Você agora é moderador(a) deste evento', 'sucesso', {
        duracao: 7000, acao: { texto: 'Ver', fazer: () => this.painelModeracao = true },
      });
      else this.envio.aviso('Você não é mais moderador(a) deste evento', 'aviso');
    });

    this.route.paramMap.subscribe(params => {
      if (this.presente) this.presenca.sair(this.presente);
      this.presente = '';
      this.idEvento = params.get('id');
      // esta tela do evento conta como "online" enquanto estiver aberta
      if (this.idEvento) {
        this.jaMandouPraEntrada = false;
        this.vigiarExclusao();
        this.presente = String(this.idEvento);
        const eu = this.backend.participante(this.sessaoId, this.presente);
        this.presenca.entrar(this.presente, eu?.nome || '');
      }
      this.tipo = this.backend.evento(this.idEvento)?.tipo || '';
      this.ehShow = this.tipo === 'show';
    });

    this.isInicioRoute = /^\/evento(\/inicio)?\/?(\?|$)/.test(this.router.url);
    this.router.events.subscribe(() => {
      this.isInicioRoute = /^\/evento(\/inicio)?\/?(\?|$)/.test(this.router.url);
    });

    this.theme = localStorage.getItem('theme') || 'dark';
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(this.theme);
    this.isDarkTheme = this.theme === 'dark';
  }

  /** Seta do topo na tela de entrada: volta pra home do CONNECT. */
  voltarHome(): void {
    this.nav.voltar('/');
  }

  irParaHome() {
    // Na tela de entrada ainda não existe evento escolhido.
    if (!this.isInicioRoute && this.idEvento) {
      this.nav.voltar(`/evento/${this.idEvento}/home`);
    }
  }

  toggleTheme(): void {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', this.theme);
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(this.theme);
    this.isDarkTheme = this.theme === 'dark';
  }

}
