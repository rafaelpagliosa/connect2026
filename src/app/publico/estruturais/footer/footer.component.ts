import { Component, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core';
import { NavegacaoService } from '../../../core/navegacao.service';
import { Subscription } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';

import { BackendService } from '../../../core/backend.service';
import { RECURSO_DA_ROTA, TipoEvento, recursoLigado } from '../../../core/modelos';
import { Perfil, PerfilService } from '../../services/perfil.service';

/** Abas da barra de baixo para cada tipo de evento (o Perfil é fixo no fim). */
const ABAS: Record<TipoEvento, { rota: string; icone: string; label: string }[]> = {
  show: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'comentarios', icone: 'chatbubble-ellipses', label: 'Recados' },
    { rota: 'fotos', icone: 'add-circle', label: 'Fotos' },
    { rota: 'musicas', icone: 'musical-notes', label: 'Músicas' },
  ],
  palestra: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'chat', icone: 'chatbubbles', label: 'Chat' },
    { rota: 'enquetes', icone: 'stats-chart', label: 'Enquetes' },
  ],
  humor: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'reacoes', icone: 'happy', label: 'Reações' },
    { rota: 'temas', icone: 'bulb', label: 'Temas' },
  ],
};

/**
 * Barra de navegação estilo Instagram (só ícones; o ativo fica preenchido).
 * Fica travada embaixo, fora da área que rola.
 * O último item é o Perfil (foto/emoji da pessoa) e leva pra página de perfil.
 */
@Component({
    selector: 'app-footer',
    templateUrl: './footer.component.html',
    styleUrls: ['./footer.component.scss'],
    standalone: false
})
export class FooterComponent implements OnInit, OnDestroy {

  /** Tipo do evento (o logo da barra lateral do PC ganha FEST/TALK/LOL). */
  get tipo(): TipoEvento | '' {
    return this.backend.evento(this.idEvento)?.tipo || '';
  }

  constructor(
    private router: Router,
    private nav: NavegacaoService,
    private route: ActivatedRoute,
    private perfilService: PerfilService,
    private backend: BackendService,
    private el: ElementRef<HTMLElement>
  ) { }

  currentRoute: any;
  idEvento: any;
  perfil: Perfil | null = null;
  private sub?: Subscription;

  itens = ABAS.show;

  // Telas que "moram" dentro do Perfil (deixa o avatar marcado)
  private rotasDoPerfil = ['perfil', 'mesas', 'artista', 'sobre', 'compartilhar'];

  ngOnInit(): void {
    const segments = this.router.url.split('?')[0].split('/');
    this.currentRoute = segments.length > 1 ? segments[segments.length - 1] : '';

    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
      this.perfil = this.perfilService.obter(this.idEvento);
      const ev = this.backend.evento(this.idEvento);
      // aba de recurso que o dono desligou não aparece
      this.itens = ABAS[ev?.tipo || 'show'].filter(i => !RECURSO_DA_ROTA[i.rota] || recursoLigado(ev, RECURSO_DA_ROTA[i.rota]!));
    });

    // trocou foto/emoji/nome no perfil: atualiza o avatar da barra
    this.sub = this.perfilService.mudou.subscribe(() => {
      this.perfil = this.perfilService.obter(this.idEvento);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get perfilAtivo(): boolean {
    return this.rotasDoPerfil.includes(this.currentRoute);
  }

  get inicial(): string {
    return (this.perfil?.nome || '').trim().charAt(0) || '?';
  }

  // ------------------------------------------------ arrastar o dedo troca de aba
  /** Gesto em andamento. `rumo`: ainda decidindo, de lado (troca aba) ou vertical (é rolagem, larga). */
  private toque?: { x: number; y: number; t: number; rumo: '?' | 'lado' | 'vertical'; main: HTMLElement | null; dx: number; vx: number; ultT: number; ultX: number };

  /** Aba vizinha pro lado do gesto (dx < 0 = próxima). */
  private vizinha(dx: number): string | undefined {
    const abas = [...this.itens.map(i => i.rota), 'perfil'];
    const atual = abas.indexOf(this.perfilAtivo ? 'perfil' : this.currentRoute);
    if (atual < 0) return undefined;
    return abas[atual + (dx < 0 ? 1 : -1)];
  }

  @HostListener('window:touchstart', ['$event'])
  comecouToque(ev: TouchEvent): void {
    this.soltarConteudo();
    this.toque = undefined;
    if (ev.touches.length !== 1 || !this.estouVisivel()) return;
    const t = ev.touches[0];
    // bordas: no iPhone é o gesto de voltar do sistema
    if (t.clientX < 16 || t.clientX > window.innerWidth - 16) return;
    if (this.ignorar(ev.target as HTMLElement)) return;
    const main = this.el.nativeElement.closest('.cf-page')?.querySelector<HTMLElement>(':scope > main') || null;
    this.toque = { x: t.clientX, y: t.clientY, t: Date.now(), rumo: '?', main, dx: 0, vx: 0, ultT: Date.now(), ultX: t.clientX };
  }

  @HostListener('window:touchmove', ['$event'])
  moveuToque(ev: TouchEvent): void {
    const g = this.toque;
    if (!g || g.rumo === 'vertical' || ev.touches.length !== 1) return;
    const t = ev.touches[0];
    const dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (g.rumo === '?') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      g.rumo = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'lado' : 'vertical';
      if (g.rumo === 'vertical') { this.toque = undefined; return; }
    }
    // velocidade (px/ms) pra aceitar o "peteleco" rápido
    const agora = Date.now();
    if (agora > g.ultT) { g.vx = (t.clientX - g.ultX) / (agora - g.ultT); g.ultT = agora; g.ultX = t.clientX; }
    g.dx = dx;
    // o conteúdo acompanha o dedo (sem vizinha pro lado: só um puxãozinho elástico)
    if (g.main && !document.body.classList.contains('cf-sem-animacao')) {
      const temVizinha = !!this.vizinha(dx);
      const desloc = temVizinha ? dx * .45 : dx * .12;
      g.main.style.transition = 'none';
      g.main.style.transform = `translateX(${desloc}px)`;
      g.main.style.opacity = temVizinha ? String(Math.max(.35, 1 - Math.abs(dx) / 420)) : '';
    }
  }

  @HostListener('window:touchend', ['$event'])
  terminouToque(ev: TouchEvent): void {
    const g = this.toque;
    this.toque = undefined;
    if (!g || g.rumo !== 'lado' || !ev.changedTouches.length) { if (g) this.voltarConteudo(g.main); return; }
    const dx = ev.changedTouches[0].clientX - g.x;
    const rapido = Math.abs(dx) > 30 && Math.abs(g.vx) > .35 && Math.sign(g.vx) === Math.sign(dx);
    const prox = this.vizinha(dx);
    if (!prox || (Math.abs(dx) < 60 && !rapido)) { this.voltarConteudo(g.main); return; }
    this.nav.aba(`/evento/${this.idEvento}/${prox}`, `/evento/${this.idEvento}/home`, dx < 0 ? 1 : -1);
  }

  @HostListener('window:touchcancel')
  cancelouToque(): void {
    const g = this.toque;
    this.toque = undefined;
    if (g) this.voltarConteudo(g.main);
  }

  /** Desistiu do gesto: o conteúdo volta pro lugar. */
  private voltarConteudo(main: HTMLElement | null): void {
    if (!main || !main.style.transform) return;
    main.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s';
    main.style.transform = '';
    main.style.opacity = '';
    setTimeout(() => { if (!main.style.transform) main.style.transition = ''; }, 260);
  }

  /** Começou outro toque com algo pendurado (não deveria, mas garante). */
  private soltarConteudo(): void {
    const m = this.toque?.main;
    if (m) { m.style.transition = ''; m.style.transform = ''; m.style.opacity = ''; }
  }

  /** Esta barra é da tela que está aberta? (o Ionic mantém outras vivas, escondidas) */
  private estouVisivel(): boolean {
    const host = this.el.nativeElement;
    return !host.closest('.ion-page-hidden') && host.getBoundingClientRect().height > 0;
  }

  /** Lugares onde arrastar de lado já faz outra coisa (rolar fileira, mapa, editor, janelas…). */
  private ignorar(alvo: HTMLElement | null): boolean {
    const aberta = document.querySelector('[aria-modal="true"], app-modal-stories, app-editor-foto, app-joguinhos, app-presentes, app-letra, .sheet, .nt-fundo');
    if (aberta && (aberta as HTMLElement).getBoundingClientRect().height > 0) return true;
    for (let el = alvo; el && el !== document.body; el = el.parentElement) {
      if (el.matches('app-presente-flutuante, .pf, input, textarea, select, [contenteditable], ion-range, canvas, video, .leaflet-container, .sem-swipe')) return true;
      if (el.scrollWidth > el.clientWidth + 2) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
    }
    return false;
  }

  roteamento(rota: string) {
    // aba → aba não empilha; o voltar de qualquer aba leva pra Home do evento
    this.nav.aba(`/evento/${this.idEvento}/${rota}`, `/evento/${this.idEvento}/home`);
  }

}
