import { Component, ElementRef, EventEmitter, NgZone, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import jsQR from 'jsqr';

/**
 * Leitor de QR code em tela cheia (câmera traseira).
 * Usa o leitor nativo do navegador (BarcodeDetector) quando existe e o jsQR
 * no resto (iPhone, navegadores sem suporte). Emite o TEXTO lido; quem usa
 * decide o que fazer com ele.
 *
 *   <app-leitor-qr *ngIf="lendo" (lido)="usar($event)" (fechar)="lendo = false"></app-leitor-qr>
 */
@Component({
    selector: 'app-leitor-qr',
    templateUrl: './leitor-qr.component.html',
    styleUrls: ['./leitor-qr.component.scss'],
    standalone: false
})
export class LeitorQrComponent implements OnInit, OnDestroy {
  @Output() lido = new EventEmitter<string>();
  @Output() fechar = new EventEmitter<void>();

  @ViewChild('video', { static: true }) video!: ElementRef<HTMLVideoElement>;

  erro = '';
  pronto = false;

  private stream?: MediaStream;
  private canvas = document.createElement('canvas');
  private detector: any;
  private parar = false;
  private timer: any;

  constructor(private zone: NgZone) { }

  async ngOnInit(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      this.erro = 'A câmera só abre em conexão segura (https). Use a câmera do celular para ler o QR code ou digite o número do evento.';
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e: any) {
      this.erro = /denied|NotAllowed/i.test(String(e?.name || e))
        ? 'Sem permissão para usar a câmera. Libere nas configurações do navegador ou digite o número do evento.'
        : 'Não deu pra abrir a câmera. Digite o número do evento.';
      return;
    }
    const v = this.video.nativeElement;
    v.srcObject = this.stream;
    v.setAttribute('playsinline', 'true');
    await v.play().catch(() => { });
    this.pronto = true;

    const BD = (window as any).BarcodeDetector;
    if (BD) {
      try { this.detector = new BD({ formats: ['qr_code'] }); } catch { this.detector = undefined; }
    }
    this.zone.runOutsideAngular(() => this.ler());
  }

  ngOnDestroy(): void {
    this.parar = true;
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach(t => t.stop());
  }

  /** Tenta ler ~6 vezes por segundo até achar um QR. */
  private async ler(): Promise<void> {
    if (this.parar) return;
    const v = this.video.nativeElement;
    let texto: string | null = null;
    if (v.readyState >= 2 && v.videoWidth) {
      try {
        if (this.detector) {
          const r = await this.detector.detect(v);
          texto = r?.[0]?.rawValue || null;
        } else {
          const w = Math.min(640, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
          this.canvas.width = w;
          this.canvas.height = h;
          const ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          texto = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data || null;
        }
      } catch { /* quadro ruim: tenta o próximo */ }
    }
    if (texto) {
      this.parar = true;
      try { navigator.vibrate?.(60); } catch { }
      this.zone.run(() => this.lido.emit(texto!));
      return;
    }
    this.timer = setTimeout(() => this.ler(), 160);
  }
}
