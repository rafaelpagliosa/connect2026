import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';
import { NavegacaoService } from '../../core/navegacao.service';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import * as L from 'leaflet';

import { BackendService } from '../../core/backend.service';
import { Conta, Evento, NOMES_TIPO, dataEvento, diaCurto, situacaoEvento } from '../../core/modelos';
import { CENTRO_BRASIL, camadaMapa, iconeTipo, minhaPosicao, pino } from '../../compartilhado/mapa';

type Filtro = 'todos' | 'hoje' | 'amanha' | 'fds' | 'semana' | 'data';

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Mapa com os próximos eventos (os que têm localização).
 * Tocar no pino abre o cartão do evento com o botão de entrar.
 */
@Component({
  selector: 'app-mapa-eventos',
  templateUrl: './mapa-eventos.component.html',
  styleUrls: ['./mapa-eventos.component.scss'],
})
export class MapaEventosComponent implements AfterViewInit, OnDestroy {

  @ViewChild('mapa') mapaEl!: ElementRef<HTMLDivElement>;

  readonly nomesTipo = NOMES_TIPO;
  eventos: Evento[] = [];
  escolhido?: Evento;
  aviso = '';

  private mapa?: L.Map;
  private camadaPinos = L.layerGroup();
  private eu?: L.CircleMarker;
  private sub?: Subscription;
  private ajuste: any;
  private tamanho?: ResizeObserver;

  constructor(private backend: BackendService, private router: Router,
    private nav: NavegacaoService, private zone: NgZone) { }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.mapa = L.map(this.mapaEl.nativeElement, { zoomControl: false }).setView(CENTRO_BRASIL, 4);
      camadaMapa(this.mapa).addTo(this.mapa);
      L.control.zoom({ position: 'bottomright' }).addTo(this.mapa);
      this.camadaPinos.addTo(this.mapa);
      this.mapa.on('click', () => this.zone.run(() => this.escolhido = undefined));
      // o mapa nasce dentro de telas que ainda estão montando/animando:
      // sempre que o tamanho do mapa mudar, ele se reajusta
      this.tamanho = new ResizeObserver(() => this.mapa?.invalidateSize());
      this.tamanho.observe(this.mapaEl.nativeElement);
      this.ajuste = setTimeout(() => this.mapa?.invalidateSize(), 400);
    });
    // eventos chegam do banco (e atualizam sozinhos)
    let primeira = true;
    this.sub = this.backend.aoVivo(() => this.proximos()).subscribe(lista => {
      this.eventos = lista;
      this.desenhar(primeira);
      if (lista.length) primeira = false;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.ajuste);
    this.tamanho?.disconnect();
    this.mapa?.off();
    this.mapa?.remove();
    this.mapa = undefined;
  }

  // ------------------------------------------------------- filtro de datas
  readonly filtros: { id: Filtro; rotulo: string }[] = [
    { id: 'todos', rotulo: 'Todos' },
    { id: 'hoje', rotulo: 'Hoje' },
    { id: 'amanha', rotulo: 'Amanhã' },
    { id: 'fds', rotulo: 'Fim de semana' },
    { id: 'semana', rotulo: 'Próximos 7 dias' },
  ];
  filtro: Filtro = 'todos';
  /** 'AAAA-MM-DD' quando a pessoa escolhe um dia */
  dataEscolhida = '';
  readonly hojeIso = iso(new Date());

  escolherFiltro(f: Filtro): void {
    this.filtro = f;
    if (f !== 'data') this.dataEscolhida = '';
    this.aplicarFiltro();
  }

  escolheuData(): void {
    this.filtro = this.dataEscolhida ? 'data' : 'todos';
    this.aplicarFiltro();
  }

  get rotuloData(): string {
    return this.dataEscolhida ? diaCurto(this.dataEscolhida) : 'Escolher data';
  }

  private aplicarFiltro(): void {
    this.escolhido = undefined;
    this.eventos = this.proximos();
    this.desenhar(true);
  }

  /** Intervalo de datas do filtro (inclusive). Sem data no evento = só em "Todos". */
  private intervalo(): [string, string] | null {
    const hoje = new Date();
    const dia = (n: number) => iso(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + n));
    switch (this.filtro) {
      case 'hoje': return [dia(0), dia(0)];
      case 'amanha': return [dia(1), dia(1)];
      case 'semana': return [dia(0), dia(6)];
      case 'fds': {
        const dow = hoje.getDay(); // 0 dom … 6 sáb
        if (dow === 0) return [dia(0), dia(0)];               // domingo: só hoje
        if (dow === 6) return [dia(0), dia(1)];               // sábado: sáb e dom
        const ateSexta = 5 - dow;
        return [dia(Math.max(0, ateSexta)), dia(ateSexta + 2)]; // sex → dom
      }
      case 'data': return this.dataEscolhida ? [this.dataEscolhida, this.dataEscolhida] : null;
      default: return null;
    }
  }

  /** Com localização, ainda abertos (ou por acontecer) e dentro do filtro de datas. */
  private proximos(): Evento[] {
    const faixa = this.intervalo();
    return this.backend.eventosTodos()
      .filter(e => e.lat != null && e.lng != null)
      .filter(e => {
        const s = situacaoEvento(e);
        return s === 'aberto' || s === 'antes';
      })
      .filter(e => !faixa || (!!e.data && e.data >= faixa[0] && e.data <= faixa[1]))
      .sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999'));
  }

  private desenhar(enquadrar: boolean): void {
    if (!this.mapa) return;
    this.camadaPinos.clearLayers();
    for (const e of this.eventos) {
      const m = L.marker([e.lat!, e.lng!], { icon: pino(iconeTipo(e.tipo), e.codigo === this.escolhido?.codigo), title: e.titulo });
      m.on('click', ev => {
        L.DomEvent.stopPropagation(ev);
        this.zone.run(() => this.escolher(e));
      });
      this.camadaPinos.addLayer(m);
    }
    if (enquadrar && this.eventos.length) {
      const limites = L.latLngBounds(this.eventos.map(e => [e.lat!, e.lng!] as L.LatLngTuple));
      this.mapa.fitBounds(limites, { padding: [48, 48], maxZoom: 14 });
    }
  }

  escolher(e: Evento): void {
    this.escolhido = e;
    this.desenhar(false);
    this.mapa?.panTo([e.lat!, e.lng!]);
  }

  dono(e: Evento): Conta | undefined {
    return this.backend.conta(e.donoId);
  }

  quando(e: Evento): string {
    return dataEvento(e);
  }

  icone(e: Evento): string {
    return iconeTipo(e.tipo);
  }

  async pertoDeMim(): Promise<void> {
    this.aviso = '';
    try {
      const p = await minhaPosicao();
      if (!this.mapa) return;
      this.eu?.remove();
      this.eu = L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#00c6ff', fillOpacity: 1 }).addTo(this.mapa);
      this.mapa.setView([p.lat, p.lng], 13);
    } catch (e: any) {
      this.aviso = e.message;
      setTimeout(() => this.aviso = '', 5000);
    }
  }

  entrar(e: Evento): void {
    this.router.navigate(['/evento/inicio'], { queryParams: { codigo: e.codigo } });
  }

  voltar(): void {
    this.nav.voltar('/');
  }
}
