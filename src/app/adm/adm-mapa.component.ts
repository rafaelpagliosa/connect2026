import { AfterViewInit, Component, ElementRef, EventEmitter, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import * as L from 'leaflet';

import { BackendService } from '../core/backend.service';
import { Evento, NOMES_TIPO, dataEvento, situacaoEvento } from '../core/modelos';
import { CENTRO_BRASIL, camadaMapa, iconeTipo, pino } from '../compartilhado/mapa';

type Filtro = 'todos' | 'aovivo' | 'hoje' | 'proximos' | 'passados';

/**
 * Mapa da Visão geral do /adm: todos os eventos que têm localização.
 * Pino destacado = acontecendo agora. Tocar abre o resumo do evento.
 */
@Component({
  selector: 'app-adm-mapa',
  standalone: false,
  template: `
    <section class="am">
      <header class="am-topo">
        <h2><ion-icon name="map-outline"></ion-icon> Eventos no mapa <small>{{ visiveis.length }} de {{ comLocal.length }}</small></h2>
        <div class="am-filtros" appSetas>
          <button type="button" *ngFor="let f of filtros" class="am-chip" [class.on]="filtro === f.id" (click)="trocar(f.id)">
            <i *ngIf="f.id === 'aovivo'" class="am-pulso"></i>{{ f.nome }} <b>{{ contar(f.id) }}</b>
          </button>
        </div>
      </header>

      <div class="am-caixa">
        <div #mapa class="am-mapa"></div>

        <article *ngIf="escolhido as e" class="am-cartao">
          <button type="button" class="am-fechar" (click)="escolhido = undefined" aria-label="Fechar"><ion-icon name="close"></ion-icon></button>
          <span class="am-tipo"><ion-icon [name]="icone(e.tipo)"></ion-icon> {{ nomesTipo[e.tipo] }} · #{{ e.codigo }}</span>
          <b class="am-titulo">{{ e.titulo }}</b>
          <small>{{ quando(e) }}<ng-container *ngIf="e.local"> · {{ e.local }}</ng-container></small>
          <small>Por {{ dono(e) }}</small>
          <span class="am-sit" [ngClass]="'s-' + situacao(e)">{{ nomeSituacao(e) }}</span>
          <button type="button" class="cf-btn cf-btn--sm" (click)="abrirEvento.emit(e.codigo)">
            <ion-icon name="calendar-outline"></ion-icon> Ver na aba Eventos</button>
        </article>

        <p *ngIf="!comLocal.length" class="am-vazio">Nenhum evento com localização ainda.</p>
      </div>
      <p *ngIf="semLocal" class="am-nota"><ion-icon name="information-circle-outline"></ion-icon>
        {{ semLocal }} {{ semLocal === 1 ? 'evento não tem' : 'eventos não têm' }} localização e não {{ semLocal === 1 ? 'aparece' : 'aparecem' }} no mapa.</p>
    </section>
  `,
  styles: [`
    .am { display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: var(--cf-radius); background: var(--cf-surface); border: 1px solid var(--cf-border); }
    .am-topo { display: flex; flex-direction: column; gap: 10px; }
    .am-topo h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 16px; font-weight: 700; }
    .am-topo h2 small { font-size: 12px; font-weight: 600; color: var(--cf-muted); }
    .am-filtros { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
    .am-chip { appearance: none; flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
      border-radius: 999px; border: 1px solid var(--cf-border); background: transparent; color: var(--cf-text); font: 700 12.5px var(--cf-font-body); cursor: pointer; }
    .am-chip b { font-weight: 600; opacity: .6; }
    .am-chip.on { background: var(--cf-text); border-color: var(--cf-text); color: var(--cf-bg); }
    .am-pulso { width: 8px; height: 8px; border-radius: 50%; background: #ff3d5a; box-shadow: 0 0 0 0 rgba(255, 61, 90, .6); animation: am-pulsar 1.6s infinite; }
    @keyframes am-pulsar { 70% { box-shadow: 0 0 0 7px rgba(255, 61, 90, 0); } 100% { box-shadow: 0 0 0 0 rgba(255, 61, 90, 0); } }
    .am-caixa { position: relative; border-radius: 14px; overflow: hidden; }
    .am-mapa { height: 380px; width: 100%; z-index: 0; }
    @media (min-width: 1024px) { .am-mapa { height: 460px; } }
    .am-cartao { position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 500; max-width: 340px; display: flex; flex-direction: column; gap: 4px;
      padding: 14px; border-radius: 14px; background: var(--cf-surface); border: 1px solid var(--cf-border); box-shadow: 0 10px 30px rgba(0, 0, 0, .35); }
    .am-cartao small { color: var(--cf-muted); font-size: 12.5px; }
    .am-cartao .cf-btn { align-self: flex-start; margin-top: 6px; }
    .am-fechar { position: absolute; top: 8px; right: 8px; appearance: none; border: 0; background: none; color: var(--cf-muted); font-size: 18px; cursor: pointer; }
    .am-tipo { font-size: 12px; font-weight: 700; color: var(--cf-muted); display: inline-flex; align-items: center; gap: 5px; }
    .am-titulo { font-size: 15.5px; padding-right: 22px; }
    .am-sit { align-self: flex-start; margin-top: 4px; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; background: rgba(127, 127, 127, .15); }
    .am-sit.s-aovivo { background: rgba(255, 61, 90, .15); color: #ff3d5a; }
    .am-sit.s-hoje { background: rgba(34, 193, 195, .15); color: #22c1c3; }
    .am-vazio { position: absolute; inset: 0; z-index: 400; display: grid; place-items: center; margin: 0; background: rgba(0, 0, 0, .35); color: #fff; font-weight: 700; }
    .am-nota { margin: 0; font-size: 12.5px; color: var(--cf-muted); display: flex; gap: 6px; align-items: center; }
  `],
})
export class AdmMapaComponent implements AfterViewInit, OnDestroy {
  @ViewChild('mapa') mapaEl!: ElementRef<HTMLDivElement>;
  /** Pede pra abrir a aba Eventos já buscando esse código. */
  @Output() abrirEvento = new EventEmitter<string>();

  readonly nomesTipo = NOMES_TIPO;
  readonly filtros: { id: Filtro; nome: string }[] = [
    { id: 'todos', nome: 'Todos' }, { id: 'aovivo', nome: 'Ao vivo' }, { id: 'hoje', nome: 'Hoje' },
    { id: 'proximos', nome: 'Próximos' }, { id: 'passados', nome: 'Já foram' },
  ];
  filtro: Filtro = 'todos';
  comLocal: Evento[] = [];
  visiveis: Evento[] = [];
  semLocal = 0;
  escolhido?: Evento;

  private mapa?: L.Map;
  private pinos = L.layerGroup();
  private sub?: Subscription;
  private enquadrou = false;

  constructor(private backend: BackendService, private zone: NgZone) { }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.mapa = L.map(this.mapaEl.nativeElement, { zoomControl: false }).setView(CENTRO_BRASIL, 4);
      camadaMapa(this.mapa).addTo(this.mapa);
      L.control.zoom({ position: 'topright' }).addTo(this.mapa);
      this.pinos.addTo(this.mapa);
      this.mapa.on('click', () => this.zone.run(() => this.escolhido = undefined));
      setTimeout(() => this.mapa?.invalidateSize(), 200);
    });
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.zone.run(() => this.atualizar()));
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.mapa?.remove();
  }

  icone = iconeTipo;

  situacao(e: Evento): 'aovivo' | 'hoje' | 'proximo' | 'passado' {
    const s = situacaoEvento(e);
    if (s === 'aberto') return e.aoVivo ? 'aovivo' : 'hoje';
    return s === 'antes' ? 'proximo' : 'passado';
  }

  nomeSituacao(e: Evento): string {
    const s = situacaoEvento(e);
    return s === 'finalizado' ? 'Finalizado' : ({ aovivo: 'Ao vivo agora', hoje: 'Hoje', proximo: 'Em breve', passado: 'Já aconteceu' })[this.situacao(e)];
  }

  quando(e: Evento): string {
    return dataEvento(e) || 'Sem data';
  }

  dono(e: Evento): string {
    const c = this.backend.conta(e.donoId);
    return c ? `${c.nome} (@${c.handle})` : 'conta removida';
  }

  private passa(e: Evento, f: Filtro): boolean {
    const s = this.situacao(e);
    return f === 'todos' || (f === 'aovivo' && s === 'aovivo') || (f === 'hoje' && (s === 'hoje' || s === 'aovivo'))
      || (f === 'proximos' && s === 'proximo') || (f === 'passados' && s === 'passado');
  }

  contar(f: Filtro): number {
    return this.comLocal.filter(e => this.passa(e, f)).length;
  }

  trocar(f: Filtro): void {
    this.filtro = f;
    this.escolhido = undefined;
    this.enquadrou = false;
    this.desenhar();
  }

  private atualizar(): void {
    const todos = this.backend.eventosTodos();
    this.comLocal = todos.filter(e => typeof e.lat === 'number' && typeof e.lng === 'number');
    this.semLocal = todos.length - this.comLocal.length;
    this.desenhar();
  }

  private desenhar(): void {
    this.visiveis = this.comLocal.filter(e => this.passa(e, this.filtro));
    if (!this.mapa) return;
    this.pinos.clearLayers();
    for (const e of this.visiveis) {
      const m = L.marker([e.lat!, e.lng!], { icon: pino(iconeTipo(e.tipo), this.situacao(e) === 'aovivo'), title: e.titulo });
      m.on('click', ev => {
        L.DomEvent.stopPropagation(ev);
        this.zone.run(() => this.escolhido = e);
        this.mapa?.panTo([e.lat!, e.lng!]);
      });
      this.pinos.addLayer(m);
    }
    if (!this.enquadrou && this.visiveis.length) {
      this.enquadrou = true;
      const limites = L.latLngBounds(this.visiveis.map(e => [e.lat!, e.lng!] as L.LatLngTuple));
      this.mapa.fitBounds(limites, { padding: [40, 40], maxZoom: 13 });
    }
  }
}
