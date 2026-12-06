import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { PerguntaRapida } from '../../../core/modelos';
import { SessaoService } from '../../../core/sessao.service';

/**
 * Modal de "resposta rápida" (Sim/Não) — palestra e humor.
 * Fica no header, então abre sozinho em qualquer tela do evento quando o
 * artista dispara uma pergunta. Depois de responder mostra o resultado ao vivo.
 */
@Component({
    selector: 'app-resposta-rapida',
    templateUrl: './resposta-rapida.component.html',
    styleUrls: ['./resposta-rapida.component.scss'],
    standalone: false
})
export class RespostaRapidaComponent implements OnChanges, OnDestroy {

  @Input() codigo: string | null = null;

  constructor(
    private backend: BackendService,
    private sessao: SessaoService
  ) { }

  pergunta?: PerguntaRapida;
  visivel = false;
  private fechadoEm?: string; // id da pergunta que a pessoa dispensou
  private timer: any;
  private sub?: Subscription;

  ngOnChanges(): void {
    this.sub?.unsubscribe();
    if (!this.codigo) return;
    this.sub = this.backend.aoVivo(() => this.backend.perguntaRapidaAberta(this.codigo!)).subscribe(p => {
      const nova = p && p.id !== this.pergunta?.id;
      this.pergunta = p;
      if (!p) {
        this.visivel = false;
        return;
      }
      if (nova) {
        this.fechadoEm = this.lerDispensada();
        // abre se ainda não respondeu e não dispensou
        this.visivel = !this.respondeu && this.fechadoEm !== p.id;
      }
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.timer);
  }

  get eu(): string {
    return this.sessao.pessoaId;
  }

  get minhaResposta(): 'sim' | 'nao' | null {
    if (!this.pergunta) return null;
    if (this.pergunta.sim.includes(this.eu)) return 'sim';
    if (this.pergunta.nao.includes(this.eu)) return 'nao';
    return null;
  }

  get respondeu(): boolean {
    return !!this.minhaResposta;
  }

  get total(): number {
    return (this.pergunta?.sim.length || 0) + (this.pergunta?.nao.length || 0);
  }

  get pctSim(): number {
    return this.total ? Math.round((this.pergunta!.sim.length * 100) / this.total) : 0;
  }

  responder(r: 'sim' | 'nao'): void {
    if (!this.pergunta) return;
    this.backend.responderRapida(this.pergunta.id, this.eu, r);
    try { navigator.vibrate?.(15); } catch { }
    // mostra o resultado um pouquinho e fecha sozinho
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.visivel = false, 3500);
  }

  dispensar(): void {
    if (this.pergunta) {
      try { sessionStorage.setItem('cf-rapida-dispensada', this.pergunta.id); } catch { }
    }
    this.visivel = false;
  }

  private lerDispensada(): string | undefined {
    try { return sessionStorage.getItem('cf-rapida-dispensada') || undefined; } catch { return undefined; }
  }
}
