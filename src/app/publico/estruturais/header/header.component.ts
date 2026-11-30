import { Component, OnInit } from '@angular/core';
import { NavegacaoService } from '../../../core/navegacao.service';
import { ActivatedRoute, Router } from '@angular/router';

import { BackendService } from '../../../core/backend.service';
import { TipoEvento } from '../../../core/modelos';

/**
 * Header estilo Instagram: logo centralizado com o ID do evento embaixo.
 * As opções do usuário ficam no "Perfil" da barra de baixo (footer).
 */
@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss'],
})
export class HeaderComponent implements OnInit {

  constructor(
    private router: Router,
    private nav: NavegacaoService,
    private route: ActivatedRoute,
    private backend: BackendService
  ) { }

  /** Presente pro artista só existe em show. */
  ehShow = false;
  /** Modo do evento (define a marca: CONNECT fest / talk / lol). */
  tipo: TipoEvento | '' = '';

  idEvento: any;
  isDarkTheme: boolean = false;
  theme: string | null = null;
  isInicioRoute: boolean = false;
  presenteAberto = false;

  /** O dono do evento me restringiu? (vejo tudo, mas não interajo) */
  get restringido(): boolean {
    const eu = this.backend.participante(this.sessaoId, String(this.idEvento));
    return eu?.status === 'bloqueado';
  }

  private get sessaoId(): string {
    try { return localStorage.getItem('cf-pessoa') || ''; } catch { return ''; }
  }

  /** O dono finalizou o evento? */
  get finalizado(): boolean {
    return !!this.backend.evento(this.idEvento)?.encerradoEm;
  }

  /** Nas telas de entrada: tipo do evento digitado (?codigo=), pro logo ganhar o sufixo. */
  get tipoEntrada(): TipoEvento | '' {
    const codigo = this.route.snapshot.queryParamMap.get('codigo');
    return (codigo && this.backend.evento(codigo)?.tipo) || '';
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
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
