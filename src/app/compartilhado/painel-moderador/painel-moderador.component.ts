import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { DialogoService } from '../../core/dialogo.service';
import { EnvioService } from '../../core/envio.service';
import { AcaoModeracao, Participante } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

/**
 * Painel do moderador (abre pelo escudo no topo do evento):
 *  - quem está silenciado agora (e tirar o silêncio)
 *  - registro do que a moderação fez
 *  - quem são os moderadores + guia rápido de como moderar
 */
@Component({
  selector: 'app-painel-moderador',
  standalone: false,
  template: `
    <div #folha class="pm" (click)="fechar.emit()">
      <section class="pm-painel" role="dialog" aria-modal="true" aria-label="Moderação do evento" (click)="$event.stopPropagation()">
        <span class="pm-grip" aria-hidden="true"></span>
        <header class="pm-topo">
          <span class="pm-escudo"><ion-icon name="shield-checkmark"></ion-icon></span>
          <span><b>Moderação do evento</b><small>{{ souDono ? 'Você é o organizador' : souParceiro ? 'Você é parceiro: modera o evento' : 'Você é moderador(a) deste evento' }}</small></span>
          <button type="button" class="pm-x" (click)="fechar.emit()" aria-label="Fechar"><ion-icon name="close"></ion-icon></button>
        </header>

        <nav class="pm-abas">
          <button type="button" [class.on]="aba === 'silenciados'" (click)="aba = 'silenciados'">Silenciados <b *ngIf="silenciados.length">{{ silenciados.length }}</b></button>
          <button type="button" [class.on]="aba === 'registro'" (click)="abrirRegistro()">Registro</button>
          <button type="button" [class.on]="aba === 'guia'" (click)="aba = 'guia'">Como moderar</button>
        </nav>

        <!-- silenciados -->
        <div *ngIf="aba === 'silenciados'" class="pm-lista">
          <div *ngFor="let p of silenciados" class="pm-item">
            <span class="pm-av"><img *ngIf="p.foto" [src]="p.foto" alt=""><span *ngIf="!p.foto">{{ p.emoji || p.nome.charAt(0) }}</span></span>
            <span class="pm-txt"><b>{{ p.nome }}</b><small><ion-icon name="volume-mute"></ion-icon> até {{ p.silenciadoAte | date:'HH:mm' }}</small></span>
            <button type="button" class="cf-btn cf-btn--sm cf-btn--ghost" (click)="tirarSilencio(p)">Tirar</button>
          </div>
          <p *ngIf="!silenciados.length" class="pm-vazio"><ion-icon name="happy-outline"></ion-icon> Ninguém silenciado agora.</p>
          <p class="pm-nota">Pra silenciar alguém, toque no <ion-icon name="shield-checkmark-outline"></ion-icon> ao lado do recado, mensagem, foto, tema ou pedido — ou no perfil da pessoa.</p>
        </div>

        <!-- registro -->
        <div *ngIf="aba === 'registro'" class="pm-lista">
          <p *ngIf="carregando" class="pm-vazio">Carregando…</p>
          <p *ngIf="erro" class="pm-vazio">{{ erro }}</p>
          <div *ngFor="let a of registro" class="pm-log">
            <span class="pm-log-ic" [ngClass]="a.acao"><ion-icon [name]="icone(a)"></ion-icon></span>
            <span class="pm-txt">
              <span><b>{{ a.quem === eu ? 'Você' : a.quemNome }}</b> {{ frase(a) }}</span>
              <small *ngIf="a.detalhe" class="pm-detalhe">“{{ a.detalhe }}”</small>
              <small>{{ a.criadoEm | tempo }}</small>
            </span>
          </div>
          <p *ngIf="!carregando && !erro && !registro.length" class="pm-vazio">Nada por aqui ainda.</p>
        </div>

        <!-- guia -->
        <div *ngIf="aba === 'guia'" class="pm-guia">
          <h3>Moderadores <small>{{ moderadores.length }}</small></h3>
          <div class="pm-mods">
            <span *ngFor="let m of moderadores" class="pm-mod"><ion-icon name="shield-checkmark"></ion-icon> {{ m.id === eu ? 'Você' : m.nome }}</span>
            <span *ngIf="!moderadores.length" class="pm-nota">O organizador ainda não escolheu moderadores.</span>
          </div>

          <h3>O que você pode fazer</h3>
          <ul>
            <li><ion-icon name="trash-outline"></ion-icon> Apagar recado, mensagem do chat, foto da galera e tema</li>
            <li><ion-icon name="close-circle-outline"></ion-icon> Recusar pedido de música</li>
            <li><ion-icon name="volume-mute-outline"></ion-icon> Silenciar alguém por 10 min, 30 min, 1 h ou até o fim — e tirar o silêncio</li>
          </ul>
          <h3>Boas práticas</h3>
          <ul>
            <li><ion-icon name="leaf-outline"></ion-icon> Comece leve: apague e silencie 10 min. Só aumente se a pessoa continuar.</li>
            <li><ion-icon name="people-outline"></ion-icon> Brincadeira e crítica educada não são problema. O foco é spam, ofensa, assédio e conteúdo impróprio.</li>
            <li><ion-icon name="document-text-outline"></ion-icon> Tudo fica no registro, com o seu nome. O organizador acompanha.</li>
            <li><ion-icon name="hand-left-outline"></ion-icon> Você não mexe no organizador, nos parceiros nem nos outros moderadores.</li>
            <li><ion-icon name="flag-outline"></ion-icon> Coisa grave (ameaça, menor de idade, golpe)? Apague e use “Denunciar”, que vai pra equipe do CONNECT.</li>
          </ul>

          <button *ngIf="!souDono && !souParceiro" type="button" class="cf-btn cf-btn--ghost cf-btn--block pm-sair" (click)="sairDoCargo()">
            <ion-icon name="log-out-outline"></ion-icon> Deixar de ser moderador
          </button>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .pm { position: fixed; inset: 0; z-index: 2900; display: flex; align-items: flex-end; justify-content: center; background: rgba(0, 0, 0, .55); animation: pm-fundo .18s ease-out; }
    .pm-painel { width: 100%; max-width: 520px; height: min(82vh, 720px); display: flex; flex-direction: column; gap: 10px;
      padding: 10px 16px calc(14px + env(safe-area-inset-bottom)); border-radius: 22px 22px 0 0; background: var(--cf-surface, #141418); color: var(--cf-text, #fff);
      animation: pm-subir .22s cubic-bezier(.2, .9, .3, 1); }
    @media (min-width: 700px) { .pm { align-items: center; } .pm-painel { border-radius: 22px; } }
    @keyframes pm-fundo { from { opacity: 0; } }
    @keyframes pm-subir { from { transform: translateY(40px); opacity: 0; } }
    .pm-grip { align-self: center; width: 40px; height: 4px; border-radius: 2px; background: var(--cf-border, #333); flex-shrink: 0; }
    .pm-topo { display: flex; align-items: center; gap: 10px; }
    .pm-topo > span:nth-child(2) { display: flex; flex-direction: column; flex: 1; }
    .pm-topo small { color: var(--cf-muted); font-size: 12.5px; }
    .pm-escudo { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; font-size: 21px; color: #fff; background: linear-gradient(135deg, #5851DB, #22C1C3); }
    .pm-x { appearance: none; border: 0; background: none; color: var(--cf-muted); font-size: 22px; cursor: pointer; }
    .pm-abas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 4px; border-radius: 12px; background: rgba(127, 127, 127, .1); flex-shrink: 0; }
    .pm-abas button { appearance: none; height: 34px; border: 0; border-radius: 9px; background: none; color: var(--cf-muted); font: 700 12.5px var(--cf-font-body, inherit); cursor: pointer; }
    .pm-abas button.on { background: var(--cf-bg, #000); color: var(--cf-text); box-shadow: 0 1px 4px rgba(0, 0, 0, .25); }
    .pm-abas b { display: inline-grid; place-items: center; min-width: 18px; height: 18px; margin-left: 4px; padding: 0 5px; border-radius: 9px; background: #ff9f43; color: #000; font-size: 11px; }
    .pm-lista, .pm-guia { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .pm-item, .pm-log { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 14px; background: rgba(127, 127, 127, .07); }
    .pm-log { align-items: flex-start; }
    .pm-av { width: 38px; height: 38px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; flex-shrink: 0; background: rgba(127, 127, 127, .2); font-weight: 800; }
    .pm-av img { width: 100%; height: 100%; object-fit: cover; }
    .pm-txt { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 2px; font-size: 13.5px; }
    .pm-txt small { color: var(--cf-muted); font-size: 12px; display: inline-flex; align-items: center; gap: 4px; }
    .pm-detalhe { display: block !important; font-style: italic; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pm-log-ic { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0; font-size: 16px; background: rgba(127, 127, 127, .15); }
    .pm-log-ic.apagou, .pm-log-ic.recusou { background: rgba(255, 77, 109, .15); color: #ff4d6d; }
    .pm-log-ic.silenciou { background: rgba(255, 159, 67, .15); color: #ff9f43; }
    .pm-log-ic.tirou_silencio { background: rgba(52, 211, 153, .15); color: #34d399; }
    .pm-log-ic.nomeou, .pm-log-ic.removeu_moderador { background: rgba(88, 81, 219, .18); color: #8b85ff; }
    .pm-vazio { margin: 24px 0; text-align: center; color: var(--cf-muted); display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .pm-vazio ion-icon { font-size: 28px; }
    .pm-nota { margin: 4px 0 0; font-size: 12.5px; color: var(--cf-muted); line-height: 1.5; }
    .pm-guia h3 { margin: 8px 0 2px; font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: var(--cf-muted); }
    .pm-guia h3 small { font-weight: 600; }
    .pm-guia ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
    .pm-guia li { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; line-height: 1.4; }
    .pm-guia li ion-icon { flex-shrink: 0; font-size: 18px; margin-top: 1px; color: #22c1c3; }
    .pm-mods { display: flex; flex-wrap: wrap; gap: 6px; }
    .pm-mod { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 999px; background: rgba(88, 81, 219, .15); font-size: 13px; font-weight: 700; }
    .pm-mod ion-icon { color: #8b85ff; }
    .pm-sair { margin-top: 12px; color: #ff4d6d; }
  `],
})
export class PainelModeradorComponent implements OnInit, OnDestroy {
  @Input() codigo = '';
  @Output() fechar = new EventEmitter<void>();

  aba: 'silenciados' | 'registro' | 'guia' = 'silenciados';
  silenciados: Participante[] = [];
  moderadores: { id: string; nome: string }[] = [];
  registro: AcaoModeracao[] = [];
  carregando = false;
  erro = '';
  private sub?: Subscription;
  private el?: HTMLElement;

  constructor(private backend: BackendService, private sessao: SessaoService, private envio: EnvioService, private dialogo: DialogoService) { }

  @ViewChild('folha') set folha(ref: ElementRef<HTMLElement> | undefined) {
    if (ref) { this.el = ref.nativeElement; document.body.appendChild(this.el); }
  }

  get eu(): string { return this.sessao.pessoaId; }
  get souDono(): boolean { return this.backend.evento(this.codigo)?.donoId === this.eu; }
  /** Parceiro do evento: modera sempre (não tem cargo pra sair). */
  get souParceiro(): boolean { return !!this.backend.evento(this.codigo)?.parceiros.includes(this.eu as string); }

  ngOnInit(): void {
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.atualizar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.el?.remove();
  }

  private atualizar(): void {
    const agora = Date.now();
    const pessoas = this.backend.participantes(this.codigo);
    this.silenciados = pessoas.filter(p => (p.silenciadoAte || 0) > agora).sort((a, b) => (a.silenciadoAte || 0) - (b.silenciadoAte || 0));
    this.moderadores = this.backend.moderadores(this.codigo)
      .map(id => ({ id, nome: pessoas.find(p => p.id === id)?.nome || 'Moderador' }));
  }

  async abrirRegistro(): Promise<void> {
    this.aba = 'registro';
    this.carregando = true;
    this.erro = '';
    try {
      this.registro = await this.backend.registroModeracao(this.codigo);
    } catch (e: any) {
      this.erro = e?.message || 'Não deu pra carregar agora.';
    } finally {
      this.carregando = false;
    }
  }

  async tirarSilencio(p: Participante): Promise<void> {
    try {
      await this.backend.silenciar(this.codigo, p.id, 0);
      this.envio.aviso(`${p.nome.split(' ')[0]} pode mandar coisas de novo`, 'sucesso');
      this.atualizar();
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora.', 'erro');
    }
  }

  async sairDoCargo(): Promise<void> {
    if (!await this.dialogo.confirmar('Deixar de ser moderador deste evento?\n\nSó o organizador consegue te colocar de novo.')) return;
    try {
      await this.backend.definirModerador(this.codigo, this.eu, false);
      this.envio.aviso('Você não é mais moderador deste evento', 'sucesso');
      this.fechar.emit();
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora.', 'erro');
    }
  }

  icone(a: AcaoModeracao): string {
    return ({ apagou: 'trash', recusou: 'close-circle', silenciou: 'volume-mute', tirou_silencio: 'volume-high', nomeou: 'shield-checkmark', removeu_moderador: 'shield-outline' } as Record<string, string>)[a.acao] || 'ellipse';
  }

  frase(a: AcaoModeracao): string {
    const alvo = a.alvoNome || 'alguém';
    const tipo = ({ recado: 'um recado', mensagem: 'uma mensagem', foto: 'uma foto', tema: 'um tema', pedido: 'um pedido' } as Record<string, string>)[a.tipo || ''] || 'um conteúdo';
    switch (a.acao) {
      case 'apagou': return `apagou ${tipo} de ${alvo}`;
      case 'recusou': return `recusou o pedido de ${alvo}`;
      case 'silenciou': return `silenciou ${alvo}`;
      case 'tirou_silencio': return `tirou o silêncio de ${alvo}`;
      case 'nomeou': return `colocou ${alvo} como moderador(a)`;
      default: return a.alvoId === a.quem ? 'saiu do cargo de moderador' : `tirou ${alvo} da moderação`;
    }
  }
}
