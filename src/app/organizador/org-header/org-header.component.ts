import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NavegacaoService } from '../../core/navegacao.service';
import { Location } from '@angular/common';
import { Router } from '@angular/router';

import { SessaoService } from '../../core/sessao.service';

/** Header da área do organizador: voltar | título | avatar da conta. */
@Component({
    selector: 'app-org-header',
    templateUrl: './org-header.component.html',
    styleUrls: ['./org-header.component.scss'],
    standalone: false
})
export class OrgHeaderComponent {
  @Input() titulo = '';
  /** Rota pra onde o "voltar" leva (se não tiver, mostra o logo). */
  @Input() voltarPara?: string;
  /** true = o "voltar" não sai da tela: só avisa (voltou) e a tela decide (ex.: volta pra primeira aba). */
  @Input() segurarVoltar = false;
  @Output() voltou = new EventEmitter<void>();

  constructor(
    public sessao: SessaoService,
    private router: Router,
    private nav: NavegacaoService,
    private location: Location
  ) { }

  voltar(): void {
    if (this.segurarVoltar) { this.voltou.emit(); return; }
    if (this.voltarPara) this.nav.voltar(this.voltarPara);
    else this.location.back();
  }

  /**
   * Logo = "início" da área do organizador (nunca joga pra entrada do público).
   * Logado → Meus eventos; sem conta → tela de login.
   */
  irInicio(): void {
    this.nav.voltar(this.sessao.conta ? '/conta' : '/conta/entrar');
  }

  irPerfil(): void {
    this.router.navigateByUrl(this.sessao.conta ? '/conta/perfil' : '/conta/entrar');
  }

  inicial(): string {
    return (this.sessao.conta?.nome || '?').charAt(0);
  }
}
