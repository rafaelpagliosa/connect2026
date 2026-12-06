import { Component, EventEmitter, Input, Output } from '@angular/core';

import { BackendService } from '../../core/backend.service';
import { EnvioService } from '../../core/envio.service';

export type TipoDenuncia = 'pessoa' | 'recado' | 'foto' | 'mensagem' | 'privada' | 'publicacao';
type Motivo = 'spam' | 'ofensivo' | 'sexual' | 'violencia' | 'falso' | 'menor' | 'outro';

const NOMES: Record<TipoDenuncia, string> = {
  pessoa: 'perfil', recado: 'recado', foto: 'foto', mensagem: 'mensagem', privada: 'mensagem', publicacao: 'publicação',
};

/**
 * Denunciar pessoa ou conteúdo (vai pra equipe do CONNECT, no /adm).
 * Dá pra bloquear a pessoa junto: aí some tudo dela pra você.
 *
 *   <app-denunciar *ngIf="denuncia" [codigo]="codigo" tipo="recado" [denunciado]="r.autorId"
 *     [denunciadoNome]="r.nome" [alvoId]="r.id" [alvoTexto]="r.texto" (fechar)="denuncia = null"></app-denunciar>
 */
@Component({
    selector: 'app-denunciar',
    template: `
    <div class="dn" appFechaNoVoltar (voltar)="fechar.emit()">
      <div class="dn-fundo" (click)="fechar.emit()"></div>
      <section class="dn-painel" role="dialog" aria-modal="true" [attr.aria-label]="'Denunciar ' + nomeTipo">
        <span class="dn-grip" aria-hidden="true"></span>
        <header class="dn-topo">
          <span class="dn-ic"><ion-icon name="flag"></ion-icon></span>
          <div>
            <b>Denunciar {{ nomeTipo }}</b>
            <small>{{ denunciadoNome || 'Pessoa' }} não fica sabendo que foi você.</small>
          </div>
          <button type="button" class="dn-x" (click)="fechar.emit()" aria-label="Fechar"><ion-icon name="close"></ion-icon></button>
        </header>

        <p *ngIf="alvoTexto && tipo !== 'foto'" class="dn-citacao">“{{ alvoTexto }}”</p>

        <p class="dn-pergunta">O que está acontecendo?</p>
        <div class="dn-motivos" role="radiogroup">
          <button *ngFor="let m of motivos" type="button" class="dn-motivo" role="radio" [attr.aria-checked]="motivo === m.id"
            [class.on]="motivo === m.id" (click)="motivo = m.id">
            <ion-icon [name]="m.icone"></ion-icon>
            <span><b>{{ m.nome }}</b><small>{{ m.sub }}</small></span>
            <i class="dn-radio" aria-hidden="true"></i>
          </button>
        </div>

        <textarea *ngIf="motivo" class="dn-detalhe" [(ngModel)]="detalhe" maxlength="500" rows="2"
          placeholder="Quer contar mais? (opcional)" aria-label="Detalhes"></textarea>

        <label *ngIf="podeBloquear" class="dn-bloquear">
          <input type="checkbox" [(ngModel)]="bloquear">
          <span><b>Bloquear {{ denunciadoNome || 'essa pessoa' }}</b><small>Você não vê mais recados, fotos e mensagens dela.</small></span>
        </label>

        <button type="button" class="cf-btn cf-btn--block dn-enviar" [disabled]="!motivo || enviando" (click)="enviar()">
          {{ enviando ? 'Enviando…' : 'Enviar denúncia' }}
        </button>
      </section>
    </div>
  `,
    styles: [`
    .dn { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: flex-end; justify-content: center; }
    .dn-fundo { position: absolute; inset: 0; background: rgba(0,0,0,.55); animation: dnFundo .2s both; }
    @keyframes dnFundo { from { opacity: 0; } }
    .dn-painel { position: relative; width: min(480px, 100%); max-height: 92vh; overflow-y: auto; padding: 8px 18px calc(18px + env(safe-area-inset-bottom));
      border-radius: 24px 24px 0 0; background: var(--cf-surface); color: var(--cf-text); box-shadow: var(--cf-shadow-lg);
      animation: dnSobe .26s cubic-bezier(.2,.9,.25,1) both; }
    @keyframes dnSobe { from { transform: translateY(40px); opacity: 0; } }
    @media (min-width: 700px) { .dn { align-items: center; } .dn-painel { border-radius: 24px; } }
    .dn-grip { display: block; width: 40px; height: 4px; margin: 0 auto 10px; border-radius: 4px; background: var(--cf-border-strong); }
    .dn-topo { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .dn-topo > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .dn-topo b { font-size: 17px; font-weight: 800; }
    .dn-topo small { color: var(--cf-muted); font-size: 12.5px; }
    .dn-ic { width: 42px; height: 42px; flex-shrink: 0; display: grid; place-items: center; border-radius: 50%;
      background: color-mix(in srgb, var(--cf-hot, #f43f5e) 16%, transparent); color: var(--cf-hot, #f43f5e); font-size: 20px; }
    .dn-x { appearance: none; width: 34px; height: 34px; display: grid; place-items: center; border: 0; border-radius: 50%;
      background: var(--cf-surface-2); color: var(--cf-muted); font-size: 18px; cursor: pointer; }
    .dn-citacao { margin: 0 0 12px; padding: 10px 12px; border-left: 3px solid var(--cf-border-strong); border-radius: 8px;
      background: var(--cf-surface-2); color: var(--cf-muted); font-size: 13.5px; line-height: 1.4;
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .dn-pergunta { margin: 4px 0 8px; font-size: 14px; font-weight: 700; }
    .dn-motivos { display: flex; flex-direction: column; gap: 6px; }
    .dn-motivo { appearance: none; display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--cf-border);
      border-radius: 14px; background: none; color: var(--cf-text); font: inherit; text-align: left; cursor: pointer; transition: border-color .15s, background .15s; }
    .dn-motivo > ion-icon { font-size: 20px; color: var(--cf-muted); flex-shrink: 0; }
    .dn-motivo span { flex: 1; display: flex; flex-direction: column; gap: 1px; font-size: 14px; }
    .dn-motivo small { color: var(--cf-muted); font-size: 12px; }
    .dn-motivo.on { border-color: var(--cf-hot, #f43f5e); background: color-mix(in srgb, var(--cf-hot, #f43f5e) 8%, transparent); }
    .dn-motivo.on > ion-icon { color: var(--cf-hot, #f43f5e); }
    .dn-radio { width: 18px; height: 18px; flex-shrink: 0; border: 2px solid var(--cf-border-strong); border-radius: 50%; }
    .dn-motivo.on .dn-radio { border: 5px solid var(--cf-hot, #f43f5e); }
    .dn-detalhe { width: 100%; margin-top: 10px; padding: 10px 12px; border: 1px solid var(--cf-border); border-radius: 12px;
      background: none; color: var(--cf-text); font: 14px var(--cf-font-body); resize: none; outline: none; }
    .dn-detalhe:focus { border-color: var(--cf-muted); }
    .dn-bloquear { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; padding: 10px 12px; border-radius: 12px;
      background: var(--cf-surface-2); cursor: pointer; }
    .dn-bloquear input { width: 18px; height: 18px; margin-top: 2px; accent-color: var(--cf-hot, #f43f5e); }
    .dn-bloquear span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
    .dn-bloquear small { color: var(--cf-muted); font-size: 12px; }
    .dn-enviar { margin-top: 14px; }
  `],
    standalone: false
})
export class DenunciarComponent {
  @Input() codigo = '';
  @Input() tipo: TipoDenuncia = 'pessoa';
  @Input() denunciado = '';
  @Input() denunciadoNome = '';
  @Input() alvoId = '';
  @Input() alvoTexto = '';
  /** Mostra a opção "bloquear junto" (não faz sentido pra conta do artista). */
  @Input() podeBloquear = true;
  @Output() fechar = new EventEmitter<void>();
  /** Bloqueou junto (a tela pode fechar o que estava mostrando). */
  @Output() bloqueou = new EventEmitter<void>();

  readonly motivos: { id: Motivo; nome: string; sub: string; icone: string }[] = [
    { id: 'ofensivo', nome: 'Ofensa ou assédio', sub: 'Xingamento, ameaça, preconceito, perseguição', icone: 'sad-outline' },
    { id: 'sexual', nome: 'Conteúdo sexual', sub: 'Nudez ou conteúdo sexual explícito', icone: 'eye-off-outline' },
    { id: 'violencia', nome: 'Violência', sub: 'Violência, armas, autolesão', icone: 'warning-outline' },
    { id: 'spam', nome: 'Spam ou golpe', sub: 'Propaganda, links suspeitos, golpe', icone: 'megaphone-outline' },
    { id: 'falso', nome: 'Perfil falso', sub: 'Fingindo ser outra pessoa', icone: 'person-remove-outline' },
    { id: 'menor', nome: 'Menor de idade', sub: 'Parece ter menos de 18 anos', icone: 'shield-outline' },
    { id: 'outro', nome: 'Outro motivo', sub: 'Conte nos detalhes', icone: 'ellipsis-horizontal-circle-outline' },
  ];
  motivo: Motivo | null = null;
  detalhe = '';
  bloquear = false;
  enviando = false;

  constructor(private backend: BackendService, private envio: EnvioService) { }

  get nomeTipo(): string {
    return NOMES[this.tipo] || 'conteúdo';
  }

  async enviar(): Promise<void> {
    if (!this.motivo || this.enviando) return;
    this.enviando = true;
    try {
      await this.backend.denunciar({
        codigo: this.codigo, tipo: this.tipo, denunciado: this.denunciado, denunciadoNome: this.denunciadoNome,
        alvoId: this.alvoId || undefined, alvoTexto: this.alvoTexto || undefined, motivo: this.motivo, detalhe: this.detalhe,
      });
      if (this.bloquear && this.podeBloquear) {
        await this.backend.bloquearNoPrivado(this.codigo, this.denunciado, true).catch(() => undefined);
        this.bloqueou.emit();
      }
      this.envio.enviado('Denúncia enviada', {
        sub: this.bloquear ? 'E a pessoa foi bloqueada pra você' : 'A equipe do CONNECT vai analisar', icone: 'flag',
      });
      this.fechar.emit();
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu pra enviar a denúncia agora.', 'erro');
    } finally {
      this.enviando = false;
    }
  }
}
