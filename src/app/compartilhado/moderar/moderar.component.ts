import { Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';
import { TipoModeravel } from '../../core/modelos';

/** O que o moderador tocou: um conteúdo (recado, chat, foto, tema, pedido) ou só a pessoa. */
export interface AlvoModeracao {
  tipo: TipoModeravel | 'pedido' | 'pessoa';
  id?: string;
  autorId: string;
  autorNome: string;
  texto?: string;
  imagem?: string;
}

const NOME_TIPO: Record<string, string> = { recado: 'recado', mensagem: 'mensagem', foto: 'foto', tema: 'tema', pedido: 'pedido' };

/**
 * Ações do moderador (e do dono) sobre um conteúdo ou uma pessoa do evento:
 * apagar, recusar pedido, silenciar por um tempo ou tirar o silêncio.
 * Tudo passa pelo banco (script 038), que confere a permissão e grava no registro.
 */
@Component({
  selector: 'app-moderar',
  standalone: false,
  template: `
    <div #folha class="mdr" (click)="fechar.emit()">
      <section class="md-painel" role="dialog" aria-modal="true" aria-label="Moderação" (click)="$event.stopPropagation()">
        <span class="md-grip" aria-hidden="true"></span>
        <header class="md-topo">
          <span class="md-escudo"><ion-icon name="shield-checkmark"></ion-icon></span>
          <span><b>Moderação</b><small>{{ alvo.tipo === 'pessoa' ? alvo.autorNome : nomeTipo + ' de ' + alvo.autorNome }}</small></span>
          <button type="button" class="md-x" (click)="fechar.emit()" aria-label="Fechar"><ion-icon name="close"></ion-icon></button>
        </header>

        <!-- prévia do conteúdo -->
        <div *ngIf="alvo.tipo !== 'pessoa' && (alvo.texto || alvo.imagem)" class="md-previa">
          <img *ngIf="alvo.imagem" [src]="alvo.imagem" alt="">
          <p *ngIf="alvo.texto">{{ alvo.texto }}</p>
        </div>

        <p *ngIf="protegido" class="md-aviso"><ion-icon name="information-circle-outline"></ion-icon>
          {{ alvo.autorNome }} é da equipe do evento (organizador, parceiro ou moderador). Só o organizador mexe aqui.</p>

        <ng-container *ngIf="!protegido">
          <!-- conteúdo -->
          <button *ngIf="podeApagar" type="button" class="md-acao perigo" [disabled]="ocupado" (click)="apagar()">
            <ion-icon name="trash-outline"></ion-icon>
            <span><b>Apagar {{ nomeTipo }}</b><small>Some pra todo mundo na hora.</small></span>
          </button>
          <button *ngIf="alvo.tipo === 'pedido'" type="button" class="md-acao perigo" [disabled]="ocupado" (click)="recusar()">
            <ion-icon name="close-circle-outline"></ion-icon>
            <span><b>Recusar pedido</b><small>Sai da fila. A pessoa vê que não vai tocar.</small></span>
          </button>

          <!-- pessoa -->
          <ng-container *ngIf="!souEu">
            <div *ngIf="silenciadoAte" class="md-silenciado">
              <ion-icon name="volume-mute"></ion-icon>
              <span><b>{{ alvo.autorNome }} está silenciado(a)</b><small>até {{ silenciadoAte | date:'HH:mm' }}</small></span>
              <button type="button" class="cf-btn cf-btn--sm cf-btn--ghost" [disabled]="ocupado" (click)="silenciar(0)">Tirar silêncio</button>
            </div>

            <span class="md-rotulo">{{ silenciadoAte ? 'Mudar o tempo do silêncio' : 'Silenciar ' + primeiroNome }}</span>
            <p class="md-dica">Continua vendo o evento, mas não manda recado, chat, foto, pedido nem reação.</p>
            <div class="md-tempos">
              <button type="button" *ngFor="let t of tempos" class="md-tempo" [disabled]="ocupado" (click)="silenciar(t.min)">{{ t.nome }}</button>
            </div>
            <input class="cf-field md-motivo" [(ngModel)]="motivo" maxlength="80" placeholder="Motivo (opcional, fica no registro)">

            <button *ngIf="podeApagar" type="button" class="md-acao" [disabled]="ocupado" (click)="apagarESilenciar()">
              <ion-icon name="flash-outline"></ion-icon>
              <span><b>Apagar e silenciar 10 min</b><small>O atalho pra spam e ofensa.</small></span>
            </button>
          </ng-container>
        </ng-container>

        <p class="md-rodape"><ion-icon name="document-text-outline"></ion-icon> Toda ação fica no registro da moderação, que o organizador vê.</p>
      </section>
    </div>
  `,
  styles: [`
    .mdr { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: flex-end; justify-content: center; background: rgba(0, 0, 0, .55); animation: md-fundo .18s ease-out; }
    .md-painel { width: 100%; max-width: 480px; max-height: 88vh; overflow-y: auto; display: flex; flex-direction: column; gap: 10px;
      padding: 10px 16px calc(16px + env(safe-area-inset-bottom)); border-radius: 22px 22px 0 0; background: var(--cf-surface, #141418); color: var(--cf-text, #fff);
      animation: md-subir .22s cubic-bezier(.2, .9, .3, 1); }
    @media (min-width: 700px) { .mdr { align-items: center; } .md-painel { border-radius: 22px; } }
    @keyframes md-fundo { from { opacity: 0; } }
    @keyframes md-subir { from { transform: translateY(40px); opacity: 0; } }
    .md-grip { align-self: center; width: 40px; height: 4px; border-radius: 2px; background: var(--cf-border, #333); }
    .md-topo { display: flex; align-items: center; gap: 10px; }
    .md-topo > span:nth-child(2) { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    .md-topo small { color: var(--cf-muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .md-escudo { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; font-size: 20px; color: #fff; background: linear-gradient(135deg, #5851DB, #22C1C3); }
    .md-x { appearance: none; border: 0; background: none; color: var(--cf-muted); font-size: 22px; cursor: pointer; }
    .md-previa { display: flex; gap: 10px; align-items: center; padding: 10px; border-radius: 14px; background: rgba(127, 127, 127, .1); }
    .md-previa img { width: 56px; height: 56px; border-radius: 10px; object-fit: cover; flex-shrink: 0; }
    .md-previa p { margin: 0; font-size: 14px; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
    .md-aviso, .md-dica, .md-rodape { margin: 0; font-size: 12.5px; color: var(--cf-muted); display: flex; gap: 6px; align-items: flex-start; }
    .md-aviso { padding: 10px; border-radius: 12px; background: rgba(127, 127, 127, .1); color: var(--cf-text); }
    .md-acao { appearance: none; display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 14px; border: 1px solid var(--cf-border, #333);
      background: none; color: var(--cf-text); text-align: left; cursor: pointer; font: inherit; }
    .md-acao ion-icon { font-size: 22px; flex-shrink: 0; }
    .md-acao span { display: flex; flex-direction: column; }
    .md-acao small { color: var(--cf-muted); font-size: 12px; }
    .md-acao.perigo { color: #ff4d6d; border-color: rgba(255, 77, 109, .35); }
    .md-acao.perigo small { color: var(--cf-muted); }
    .md-acao:disabled, .md-tempo:disabled { opacity: .5; }
    .md-rotulo { margin-top: 4px; font-size: 11.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--cf-muted); }
    .md-tempos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .md-tempo { appearance: none; height: 42px; border-radius: 12px; border: 1px solid var(--cf-border, #333); background: rgba(127, 127, 127, .08); color: var(--cf-text);
      font: 700 13px var(--cf-font-body, inherit); cursor: pointer; }
    .md-tempo:active { transform: scale(.97); }
    .md-silenciado { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; background: rgba(255, 159, 67, .12); color: #ff9f43; }
    .md-silenciado span { display: flex; flex-direction: column; flex: 1; color: var(--cf-text); }
    .md-silenciado small { color: var(--cf-muted); }
    .md-silenciado ion-icon { font-size: 20px; }
  `],
})
export class ModerarComponent implements OnDestroy {
  @Input() codigo = '';
  @Input({ required: true }) alvo!: AlvoModeracao;
  @Output() fechar = new EventEmitter<void>();
  /** Fez alguma coisa (a tela pode atualizar). */
  @Output() feito = new EventEmitter<'apagou' | 'recusou' | 'silenciou'>();

  readonly tempos = [
    { min: 10, nome: '10 min' }, { min: 30, nome: '30 min' }, { min: 60, nome: '1 hora' }, { min: -1, nome: 'Até o fim' },
  ];
  motivo = '';
  ocupado = false;
  private el?: HTMLElement;

  constructor(private backend: BackendService, private envio: EnvioService, private sessao: SessaoService) { }

  /** Joga a folha pro <body> (por cima de qualquer tela, até do visualizador de stories). */
  @ViewChild('folha') set folha(ref: ElementRef<HTMLElement> | undefined) {
    if (ref) { this.el = ref.nativeElement; document.body.appendChild(this.el); }
  }

  ngOnDestroy(): void {
    this.el?.remove();
  }

  get nomeTipo(): string {
    return NOME_TIPO[this.alvo.tipo] || 'conteúdo';
  }

  get primeiroNome(): string {
    return (this.alvo.autorNome || 'a pessoa').split(' ')[0];
  }

  get souEu(): boolean {
    return this.alvo.autorId === this.sessao.pessoaId;
  }

  /** O dono pode tudo; o moderador não mexe na equipe. */
  get protegido(): boolean {
    const ev = this.backend.evento(this.codigo);
    const souDono = !!ev && ev.donoId === this.sessao.pessoaId;
    if (ev?.donoId === this.alvo.autorId) return true;
    return !souDono && this.backend.ehEquipe(this.codigo, this.alvo.autorId);
  }

  get podeApagar(): boolean {
    return !!this.alvo.id && ['recado', 'mensagem', 'foto', 'tema'].includes(this.alvo.tipo);
  }

  get silenciadoAte(): number {
    return this.backend.silenciadoAte(this.codigo, this.alvo.autorId);
  }

  async apagar(): Promise<void> {
    await this.fazer(async () => {
      await this.backend.moderarApagar(this.codigo, this.alvo.tipo as TipoModeravel, this.alvo.id!);
      this.envio.aviso(`${this.nomeTipo[0].toUpperCase() + this.nomeTipo.slice(1)} apagado`, 'sucesso');
      this.feito.emit('apagou');
    });
  }

  async recusar(): Promise<void> {
    await this.fazer(async () => {
      await this.backend.moderarRecusarPedido(this.codigo, this.alvo.id!);
      this.envio.aviso('Pedido recusado', 'sucesso');
      this.feito.emit('recusou');
    });
  }

  async silenciar(minutos: number): Promise<void> {
    await this.fazer(async () => {
      const ate = await this.backend.silenciar(this.codigo, this.alvo.autorId, minutos, this.motivo);
      const nome = this.primeiroNome;
      if (!ate) this.envio.aviso(`${nome} pode mandar coisas de novo`, 'sucesso');
      else this.envio.aviso(`${nome} silenciado(a) até ${new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, 'sucesso', {
        acao: { texto: 'Desfazer', fazer: () => this.backend.silenciar(this.codigo, this.alvo.autorId, 0).catch(() => undefined) },
      });
      this.feito.emit('silenciou');
    });
  }

  async apagarESilenciar(): Promise<void> {
    await this.fazer(async () => {
      await this.backend.moderarApagar(this.codigo, this.alvo.tipo as TipoModeravel, this.alvo.id!);
      const ate = await this.backend.silenciar(this.codigo, this.alvo.autorId, 10, this.motivo || 'apagado e silenciado');
      this.envio.aviso(`Apagado e ${this.primeiroNome} silenciado(a) até ${new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, 'sucesso');
      this.feito.emit('apagou');
    });
  }

  private async fazer(acao: () => Promise<void>): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      await acao();
      this.fechar.emit();
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora. Tente de novo.', 'erro');
    } finally {
      this.ocupado = false;
    }
  }
}
