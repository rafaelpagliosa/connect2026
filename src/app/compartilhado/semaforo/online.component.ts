import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';

import { PresencaService } from '../../core/presenca.service';

/**
 * Bolinha verde de "online agora" no canto do avatar (está com o evento aberto).
 *   <app-online [codigo]="idEvento" [pessoa]="p.id"></app-online>   (dentro do .cf-avatar)
 */
@Component({
    selector: 'app-online',
    template: `<span *ngIf="online" class="on" role="img" aria-label="Online agora" title="Online agora"></span>`,
    styles: [`
    :host { position: absolute; right: -1px; bottom: -1px; z-index: 2; display: block; line-height: 0; }
    .on { display: block; width: 12px; height: 12px; border-radius: 50%; background: #22C55E;
      box-shadow: 0 0 0 2.5px var(--cf-bg); }
  `],
    standalone: false
})
export class OnlineComponent implements OnChanges, OnDestroy {
  @Input() codigo: any = '';
  @Input() pessoa = '';

  online = false;
  private sub?: Subscription;

  constructor(private presenca: PresencaService) { }

  ngOnChanges(): void {
    this.sub?.unsubscribe();
    this.online = false;
    if (!this.codigo || !this.pessoa) return;
    this.sub = this.presenca.estaOnline$(String(this.codigo), this.pessoa).subscribe(v => this.online = v);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
