import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { AvisosSeguindoService } from '../../core/avisos-seguindo.service';
import { SessaoService } from '../../core/sessao.service';
import { NavegacaoService } from '../../core/navegacao.service';

interface ItemMenu { rota: string; rotulo: string; icone: string; }

/**
 * Menu de baixo nas telas de fora do evento (início, mapa, seguindo, perfil),
 * conforme quem está logado:
 *  - público com conta: Início, Mapa, Entrar no evento (QR), Seguindo (bolinha dos avisos) e Perfil
 *  - artista / palestrante / comediante: Dashboard, Meus eventos, Criar evento e Perfil
 *  - parceiro: Dashboard, Meus eventos, Nova promoção e Perfil
 * Anônimo não vê menu. No PC vira barra lateral, igual à do evento.
 */
@Component({
  selector: 'app-menu-conta',
  standalone: false,
  template: `
    <nav *ngIf="modo" class="menu-conta" aria-label="Navegação da sua conta">
      <app-logo class="mc-logo"></app-logo>
      <button *ngFor="let it of itens" type="button" class="mc-tab" [class.ativo]="ativo(it.rota)" (click)="ir(it.rota)"
        [attr.aria-label]="it.rotulo + (it.rota === '/seguindo' && novos ? ', ' + novos + ' avisos novos' : '')"
        [attr.aria-current]="ativo(it.rota) ? 'page' : null">
        <span class="mc-ic">
          <ion-icon [name]="ativo(it.rota) ? it.icone : it.icone + '-outline'"></ion-icon>
          <i *ngIf="it.rota === '/seguindo' && novos" class="mc-bolinha">{{ novos > 9 ? '9+' : novos }}</i>
        </span>
        <span class="mc-rotulo">{{ it.rotulo }}</span>
      </button>
      <button type="button" class="mc-tab" [class.ativo]="ativo(rotaPerfil)" (click)="ir(rotaPerfil)" aria-label="Seu perfil"
        [attr.aria-current]="ativo(rotaPerfil) ? 'page' : null">
        <span class="mc-avatar">
          <img *ngIf="foto" [src]="foto" alt="">
          <span *ngIf="!foto" [class.emoji]="emoji">{{ emoji || inicial }}</span>
        </span>
        <span class="mc-rotulo">Perfil</span>
      </button>
    </nav>
  `,
  styles: [`
    :host { display: contents; }

    .menu-conta {
      position: fixed;
      z-index: 900;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
      max-width: var(--cf-app-w);
      margin: 0 auto;
      height: calc(var(--cf-dock-h) + env(safe-area-inset-bottom));
      padding: 0 8px env(safe-area-inset-bottom);
      display: flex;
      align-items: center;
      justify-content: space-around;
      background: var(--cf-glass);
      backdrop-filter: saturate(160%) blur(20px);
      -webkit-backdrop-filter: saturate(160%) blur(20px);
      border-top: 1px solid var(--cf-border);
    }

    .mc-tab {
      appearance: none;
      flex: 1;
      height: 100%;
      display: grid;
      place-items: center;
      border: 0;
      background: none;
      color: var(--cf-text);
      font-size: 26px;
      cursor: pointer;
      transition: transform .15s var(--cf-ease);
    }
    .mc-tab:active { transform: scale(.86); }

    .mc-ic { position: relative; display: grid; place-items: center; }

    .mc-bolinha {
      position: absolute;
      top: -5px;
      right: -9px;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      display: grid;
      place-items: center;
      border: 2px solid var(--cf-bg);
      border-radius: 999px;
      background: var(--cf-hot, #FF3D7F);
      color: #fff;
      font: 700 10px/1 var(--cf-font-body);
      font-style: normal;
    }

    .mc-avatar {
      width: 30px;
      height: 30px;
      padding: 2px;
      border-radius: 50%;
      border: 2px solid transparent;
      transition: border-color .2s;
    }
    .mc-avatar img, .mc-avatar span {
      width: 100%;
      height: 100%;
      display: grid;
      place-items: center;
      border-radius: 50%;
      object-fit: cover;
      background: var(--cf-grad);
      color: var(--cf-on-grad);
      font: 700 11px var(--cf-font-display);
      text-transform: uppercase;
    }
    .mc-avatar span.emoji { background: var(--cf-surface-2); font-size: 15px; }
    .ativo .mc-avatar { border-color: var(--cf-text); }

    .mc-logo, .mc-rotulo { display: none; }

    /* PC: barra lateral com logo e nomes (igual à do evento) */
    @media (min-width: 1024px) {
      .menu-conta {
        top: 0;
        right: auto;
        width: var(--cf-lateral);
        max-width: none;
        height: auto;
        margin: 0;
        padding: 20px 12px;
        flex-direction: column;
        align-items: stretch;
        justify-content: flex-start;
        gap: 2px;
        border-top: 0;
        border-right: 1px solid var(--cf-border);
        background: var(--cf-surface);
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
      .mc-logo { display: block; height: 22px; margin: 4px 10px 24px; }
      .mc-tab {
        flex: none;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 12px;
        padding: 0 10px;
        border-radius: var(--cf-radius-sm);
        font-size: 20px;
        color: var(--cf-muted);
        transition: background .15s, color .15s;
      }
      .mc-tab:hover, .mc-tab.ativo { background: var(--cf-surface-2); color: var(--cf-text); }
      .mc-tab:active { transform: none; }
      .mc-rotulo { display: inline; font: 500 14px var(--cf-font-body); }
      .ativo .mc-rotulo { font-weight: 600; }
      .mc-avatar { width: 24px; height: 24px; padding: 1px; border-width: 1.5px; }
      .mc-bolinha { top: -6px; right: -10px; }
    }
  `],
})
export class MenuContaComponent implements OnInit, OnDestroy {

  private readonly itensPublico: ItemMenu[] = [
    { rota: '/', rotulo: 'Início', icone: 'home' },
    { rota: '/mapa', rotulo: 'Mapa', icone: 'map' },
    { rota: '/evento', rotulo: 'Entrar no evento', icone: 'qr-code' },
    { rota: '/seguindo', rotulo: 'Seguindo', icone: 'heart' },
  ];

  /** 'publico' (conta do público), 'org' (artista, parceiro…) ou null (anônimo: sem menu). */
  get modo(): 'publico' | 'org' | null {
    if (this.sessao.conta) return 'org';
    return this.avisos.contaPublica ? 'publico' : null;
  }

  get ehParceiro(): boolean {
    return this.sessao.conta?.papel === 'parceiro';
  }

  /** Itens do meio (o Perfil é sempre o último). */
  get itens(): ItemMenu[] {
    if (this.modo !== 'org') return this.itensPublico;
    const lista: ItemMenu[] = [
      { rota: '/conta/dashboard', rotulo: 'Dashboard', icone: 'stats-chart' },
      { rota: '/conta', rotulo: 'Meus eventos', icone: 'calendar' },
    ];
    lista.push(this.ehParceiro
      ? { rota: '/conta/nova', rotulo: 'Nova promoção', icone: 'add-circle' }
      : { rota: '/conta/evento-novo', rotulo: 'Criar evento', icone: 'add-circle' });
    return lista;
  }

  get rotaPerfil(): string {
    return this.modo === 'org' ? '/conta/perfil' : '/eu';
  }

  url = '';
  novos = 0;
  private subs: Subscription[] = [];
  private carregarPerfil?: any;

  constructor(private router: Router, private backend: BackendService, public avisos: AvisosSeguindoService,
    private sessao: SessaoService, private nav: NavegacaoService) { }

  ngOnInit(): void {
    this.url = this.router.url;
    this.subs.push(this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      this.url = this.router.url;
      this.contar();
    }));
    this.subs.push(this.backend.mudou$.subscribe(() => this.contar()));
    this.contar();
    // foto do perfil pro botão "Perfil" (carrega quando a conta aparece)
    this.carregarPerfil = setInterval(() => {
      if (this.modo !== 'publico') return;
      if (!this.perfil) this.backend.meuPerfilSalvo();
      this.contar();
    }, 1500);
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    clearInterval(this.carregarPerfil);
  }

  private contar(): void {
    this.novos = this.url.startsWith('/seguindo') ? 0 : this.avisos.naoVistos();
  }

  get perfil() {
    return this.backend.perfilSalvoAtual;
  }

  get foto(): string | undefined {
    return this.modo === 'org' ? this.sessao.conta?.foto : this.perfil?.foto;
  }

  get emoji(): string | undefined {
    return this.modo === 'org' ? this.sessao.conta?.emoji : this.perfil?.emoji;
  }

  get inicial(): string {
    const nome = this.modo === 'org' ? this.sessao.conta?.nome : this.perfil?.nome;
    return ((nome || '?').trim().charAt(0) || '?').toUpperCase();
  }

  ativo(rota: string): boolean {
    const u = this.url.split('?')[0];
    if (rota === '/') return u === '/';
    if (rota === '/conta') return u === '/conta' || u.startsWith('/conta/evento/');
    return u.startsWith(rota);
  }

  ir(rota: string): void {
    if (this.modo === 'org') { this.nav.aba(rota, '/conta/dashboard'); return; }
    if (this.url !== rota) this.router.navigateByUrl(rota);
  }
}
