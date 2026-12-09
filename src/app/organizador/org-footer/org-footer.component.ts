import { Component } from '@angular/core';
import { NavegacaoService } from '../../core/navegacao.service';
import { Router } from '@angular/router';

import { SessaoService } from '../../core/sessao.service';

/**
 * Barra de baixo da área do organizador (estilo Instagram): Eventos | ＋ | Perfil.
 * O ＋ do meio cria EVENTO (artista/palestrante/comediante).
 * Pro parceiro (que não cria eventos) o ＋ é nova promoção.
 */
@Component({
    selector: 'app-org-footer',
    templateUrl: './org-footer.component.html',
    styleUrls: ['./org-footer.component.scss'],
    standalone: false
})
export class OrgFooterComponent {

  constructor(
    public sessao: SessaoService,
    private router: Router,
    private nav: NavegacaoService
  ) { }

  get ehParceiro(): boolean {
    return this.sessao.conta?.papel === 'parceiro';
  }

  /** Destino do ＋ do meio. */
  get rotaMais(): string {
    return this.ehParceiro ? '/conta/nova' : '/conta/evento-novo';
  }

  ativo(rota: string): boolean {
    const url = this.router.url.split('?')[0];
    if (rota === '/conta') return url === '/conta' || (url.startsWith('/conta/evento/'));
    return url.startsWith(rota);
  }

  ir(rota: string): void {
    // aba → aba não empilha; o voltar de qualquer aba leva pra Meus eventos
    this.nav.aba(rota, '/conta/dashboard');
  }

  inicial(): string {
    return (this.sessao.conta?.nome || '?').charAt(0);
  }
}
