import { AfterViewInit, Component, ElementRef, EventEmitter, Input, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import * as L from 'leaflet';

import { CENTRO_BRASIL, ResultadoEndereco, buscarEndereco, camadaMapa, minhaPosicao, pino } from '../mapa';

/**
 * Escolher onde é o evento: toque no mapa (ou arraste o pino), busque o
 * endereço ou use a localização do aparelho.
 *
 * <app-mapa-local [lat]="lat" [lng]="lng" (mudou)="lat = $event?.lat; lng = $event?.lng"></app-mapa-local>
 */
@Component({
    selector: 'app-mapa-local',
    templateUrl: './mapa-local.component.html',
    styleUrls: ['./mapa-local.component.scss'],
    standalone: false
})
export class MapaLocalComponent implements AfterViewInit, OnDestroy {

  @Input() lat?: number;
  @Input() lng?: number;
  /** Ponto escolhido (ou null quando a pessoa remove). */
  @Output() mudou = new EventEmitter<{ lat: number; lng: number } | null>();

  @ViewChild('mapa') mapaEl!: ElementRef<HTMLDivElement>;

  private mapa?: L.Map;
  private marcador?: L.Marker;
  private ajuste: any;
  private tamanho?: ResizeObserver;

  busca = '';
  resultados: ResultadoEndereco[] = [];
  buscando = false;
  aviso = '';

  constructor(private zone: NgZone) { }

  get temPonto(): boolean {
    return this.lat != null && this.lng != null;
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.mapa = L.map(this.mapaEl.nativeElement, { zoomControl: true, attributionControl: true })
        .setView(this.temPonto ? [this.lat!, this.lng!] : CENTRO_BRASIL, this.temPonto ? 16 : 4);
      camadaMapa(this.mapa).addTo(this.mapa);
      if (this.temPonto) this.colocarPino(this.lat!, this.lng!, false);
      this.mapa.on('click', (e: L.LeafletMouseEvent) => this.zone.run(() => this.marcar(e.latlng.lat, e.latlng.lng, false)));
      // o mapa nasce dentro de telas que ainda estão montando/animando:
      // sempre que o tamanho do mapa mudar, ele se reajusta
      this.tamanho = new ResizeObserver(() => this.mapa?.invalidateSize());
      this.tamanho.observe(this.mapaEl.nativeElement);
      this.ajuste = setTimeout(() => this.mapa?.invalidateSize(), 400);
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.ajuste);
    this.tamanho?.disconnect();
    this.mapa?.off();
    this.mapa?.remove();
    this.mapa = undefined; // nada agendado mexe mais nele
  }

  /** Marca o ponto, avisa a tela e (opcional) centraliza. */
  marcar(lat: number, lng: number, centralizar = true): void {
    this.lat = +lat.toFixed(6);
    this.lng = +lng.toFixed(6);
    this.aviso = '';
    this.colocarPino(this.lat, this.lng, centralizar);
    this.mudou.emit({ lat: this.lat, lng: this.lng });
  }

  remover(): void {
    this.lat = this.lng = undefined;
    this.marcador?.remove();
    this.marcador = undefined;
    this.mudou.emit(null);
  }

  async buscar(): Promise<void> {
    this.aviso = '';
    this.resultados = [];
    if (this.busca.trim().length < 3) {
      this.aviso = 'Digite pelo menos 3 letras do endereço.';
      return;
    }
    this.buscando = true;
    try {
      this.resultados = await buscarEndereco(this.busca);
      if (!this.resultados.length) this.aviso = 'Não achamos esse endereço. Tente com cidade e bairro, ou toque no mapa.';
    } catch (e: any) {
      this.aviso = e.message;
    } finally {
      this.buscando = false;
    }
  }

  escolher(r: ResultadoEndereco): void {
    this.resultados = [];
    this.marcar(r.lat, r.lng);
  }

  async usarMinhaPosicao(): Promise<void> {
    this.aviso = '';
    try {
      const p = await minhaPosicao();
      this.marcar(p.lat, p.lng);
    } catch (e: any) {
      this.aviso = e.message;
    }
  }

  private colocarPino(lat: number, lng: number, centralizar: boolean): void {
    if (!this.mapa) return;
    if (!this.marcador) {
      this.marcador = L.marker([lat, lng], { icon: pino('location', true), draggable: true }).addTo(this.mapa);
      this.marcador.on('dragend', () => {
        const p = this.marcador!.getLatLng();
        this.zone.run(() => this.marcar(p.lat, p.lng, false));
      });
    } else {
      this.marcador.setLatLng([lat, lng]);
    }
    if (centralizar) this.mapa.setView([lat, lng], Math.max(this.mapa.getZoom(), 16));
  }
}
