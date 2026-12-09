import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';
import { NavegacaoService } from '../../core/navegacao.service';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import * as L from 'leaflet';

import { SessaoService } from '../../core/sessao.service';
import { AvisosSeguindoService } from '../../core/avisos-seguindo.service';
import { EnvioService } from '../../core/envio.service';
import { BackendService } from '../../core/backend.service';
import { Conta, Evento, NOMES_TIPO, TipoEvento, dataEvento, diaCurto, situacaoEvento } from '../../core/modelos';
import { CENTRO_BRASIL, camadaMapa, iconeTipo, minhaPosicao, pino } from '../../compartilhado/mapa';

type Filtro = 'todos' | 'aovivo' | 'hoje' | 'amanha' | 'fds' | 'semana' | 'data' | 'seguindo';
type FiltroTipo = 'todos' | TipoEvento;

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
    standalone: false
})
export class MapaEventosComponent implements AfterViewInit, OnDestroy {

  @ViewChild('mapa') mapaEl!: ElementRef<HTMLDivElement>;

  /** Já recebeu a primeira lista (pra não mostrar "vazio" piscando). */
  pronto = false;

  readonly nomesTipo = NOMES_TIPO;
  eventos: Evento[] = [];
  escolhido?: Evento;
  aviso = '';

  private mapa?: L.Map;
  private camadaPinos = L.layerGroup();
  eu?: L.CircleMarker;
  private sub?: Subscription;
  private ajuste: any;
  private tamanho?: ResizeObserver;

  constructor(private backend: BackendService, private router: Router,
    private nav: NavegacaoService, private zone: NgZone, private sessao: SessaoService, private envio: EnvioService,
    private avisos: AvisosSeguindoService) { }

  /** Logado (público ou conta): tem o menu de baixo, então some o voltar. */
  get logado(): boolean {
    return !!this.sessao.conta || this.avisos.contaPublica;
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.mapa = L.map(this.mapaEl.nativeElement, { zoomControl: false }).setView(CENTRO_BRASIL, 4);
      camadaMapa(this.mapa).addTo(this.mapa);
      L.control.zoom({ position: 'bottomright' }).addTo(this.mapa);
      this.camadaPinos.addTo(this.mapa);
      this.mapa.on('click', () => this.zone.run(() => this.fecharCartao()));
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
      this.pronto = true;
      if (this.escolhido && !lista.some(e => e.codigo === this.escolhido!.codigo)) this.escolhido = undefined;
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
  readonly filtros: { id: Filtro; rotulo: string; icone?: string }[] = [
    { id: 'todos', rotulo: 'Todos', icone: 'apps-outline' },
    { id: 'aovivo', rotulo: 'Ao vivo' },
    { id: 'hoje', rotulo: 'Hoje', icone: 'sunny-outline' },
    { id: 'amanha', rotulo: 'Amanhã' },
    { id: 'fds', rotulo: 'Fim de semana', icone: 'sparkles-outline' },
    { id: 'semana', rotulo: 'Próximos 7 dias' },
  ];
  readonly tipos: { id: FiltroTipo; rotulo: string; icone: string }[] = [
    { id: 'todos', rotulo: 'Tudo', icone: 'grid-outline' },
    { id: 'show', rotulo: 'Shows', icone: 'musical-notes' },
    { id: 'palestra', rotulo: 'Palestras', icone: 'mic' },
    { id: 'humor', rotulo: 'Humor', icone: 'happy' },
  ];
  tipo: FiltroTipo = 'todos';

  escolherTipo(t: FiltroTipo): void {
    this.tipo = t;
    this.aplicarFiltro();
  }

  limparFiltros(): void {
    this.tipo = 'todos';
    this.escolherFiltro('todos');
  }

  /** Ao vivo agora (aberto hoje e com o "no ar" ligado). */
  noAr(e: Evento): boolean {
    return e.aoVivo && situacaoEvento(e) === 'aberto';
  }

  get qtdAoVivo(): number {
    return this.eventos.filter(e => this.noAr(e)).length;
  }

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
      .filter(e => this.filtro !== 'aovivo' || this.noAr(e))
      .filter(e => this.tipo === 'todos' || e.tipo === this.tipo)
      .filter(e => this.filtro !== 'seguindo' || this.backend.sigo(e.donoId) || e.parceiros.some(p => this.backend.sigo(p)))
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

  /** Tocou no pino: destaca, centraliza e abre o cartão. */
  escolher(e: Evento): void {
    this.escolhido = e;
    this.desenhar(false);
    this.mapa?.flyTo([e.lat!, e.lng!], Math.max(this.mapa.getZoom(), 13), { duration: .6 });
  }

  fecharCartao(): void {
    this.escolhido = undefined;
    this.desenhar(false);
  }

  // ------------------------------------------------ seguir
  sigo(contaId: string): boolean {
    return this.backend.sigo(contaId);
  }

  get sigoAlguem(): boolean {
    return this.backend.contasQueSigo().length > 0;
  }

  ehMinhaConta(contaId: string): boolean {
    return this.sessao.contaId === contaId;
  }

  async alternarSeguir(d: Conta): Promise<void> {
    const seguir = !this.sigo(d.id);
    try {
      await this.backend.seguir(d.id, seguir);
      if (seguir) this.envio.aviso(`Seguindo ${d.nome}: os próximos eventos aparecem em "Seguindo"`, 'sucesso');
      if (!seguir && this.filtro === 'seguindo') this.aplicarFiltro();
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora. Tente de novo.', 'erro');
    }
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
      this.eu = L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#00c6ff', fillOpacity: 1, className: 'cf-eu-ponto' }).addTo(this.mapa);
      this.mapa.setView([p.lat, p.lng], 13);
    } catch (e: any) {
      this.aviso = e.message;
      setTimeout(() => this.aviso = '', 5000);
    }
  }

  /** Não entra direto pelo mapa: a pessoa digita o número que pega no local. */
  jaTenhoNumero(): void {
    this.router.navigate(['/evento/inicio']);
  }

  /** Abre o app de mapas do celular com a rota até o lugar (iPhone: Mapas da Apple). */
  rota(e: Evento): string {
    const destino = `${e.lat},${e.lng}`;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    return ios
      ? `https://maps.apple.com/?daddr=${destino}&dirflg=d`
      : `https://www.google.com/maps/dir/?api=1&destination=${destino}`;
  }

  voltar(): void {
    this.nav.voltar('/');
  }
}
