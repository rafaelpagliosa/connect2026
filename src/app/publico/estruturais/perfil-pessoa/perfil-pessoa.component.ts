import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';

import { BackendService } from '../../../core/backend.service';
import { REDES } from '../../../core/exemplos';
import { Participante, recursoLigado } from '../../../core/modelos';
import { Router } from '@angular/router';
import { SessaoService } from '../../../core/sessao.service';
import { EnvioService } from '../../../core/envio.service';

/**
 * Perfil rápido de alguém do evento (abre ao tocar no nome ou na foto da pessoa):
 * foto/avatar, nome, mesa e as redes sociais que ela colocou.
 *
 *   <app-perfil-pessoa *ngIf="pessoaAberta" [codigo]="codigo" [pessoaId]="pessoaAberta.id"
 *     [nome]="pessoaAberta.nome" (fechar)="pessoaAberta = null"></app-perfil-pessoa>
 */
@Component({
    selector: 'app-perfil-pessoa',
    templateUrl: './perfil-pessoa.component.html',
    styleUrls: ['./perfil-pessoa.component.scss'],
    standalone: false
})
export class PerfilPessoaComponent implements OnChanges {
  @Input() codigo = '';
  @Input() pessoaId = '';
  /** Nome que aparece se a pessoa não estiver mais na lista do evento. */
  @Input() nome = '';
  @Output() fechar = new EventEmitter<void>();

  constructor(private backend: BackendService, private sessao: SessaoService, private router: Router, private envio: EnvioService) { }

  denunciando = false;
  /** Ações de moderação abertas. */
  moderando = false;

  /** Eu modero o evento e essa pessoa não é da equipe (nem eu). */
  get possoModerar(): boolean {
    return !this.souEu && this.backend.souModerador(String(this.codigo));
  }

  get ehModeradora(): boolean {
    return this.backend.ehModerador(String(this.codigo), this.pessoaId);
  }

  get silenciadaAte(): number {
    return this.backend.silenciadoAte(String(this.codigo), this.pessoaId);
  }

  /** Bloqueia (some tudo da pessoa pra você e ela não te manda mensagem) ou desbloqueia. */
  async alternarBloqueio(): Promise<void> {
    const bloquear = !this.bloqueada;
    try {
      await this.backend.bloquearNoPrivado(String(this.codigo), this.pessoaId, bloquear);
      this.envio.aviso(bloquear ? `${this.nomeExibido} foi bloqueado(a)` : `${this.nomeExibido} foi desbloqueado(a)`, 'sucesso', {
        acao: { texto: 'Desfazer', fazer: () => this.backend.bloquearNoPrivado(String(this.codigo), this.pessoaId, !bloquear).catch(() => undefined) },
      });
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora. Tente de novo.', 'erro');
    }
  }

  pessoa?: Participante;
  redes: { id: string; nome: string; icone: string; valor: string; link: string }[] = [];
  souEu = false;
  mostraMesa = false;

  ngOnChanges(): void {
    this.pessoa = this.backend.participante(this.pessoaId, String(this.codigo));
    this.souEu = this.pessoaId === this.sessao.pessoaId;
    this.mostraMesa = this.backend.evento(String(this.codigo))?.tipo === 'show' && !!this.pessoa?.mesa;
    const r = this.pessoa?.redes || {};
    this.redes = REDES
      .filter(x => x.id !== 'whatsapp' && r[x.id])
      .map(x => ({ id: x.id, nome: x.nome, icone: x.icone, valor: this.rotulo(x.id, r[x.id]!), link: x.link(r[x.id]!) }));
  }

  /** Eu bloqueei essa pessoa no privado? */
  get bloqueada(): boolean {
    return this.backend.bloqueei(this.pessoaId);
  }

  /** Mensagens privadas ligadas e a pessoa ainda está no evento. */
  get podeConversar(): boolean {
    return !!this.pessoa && recursoLigado(this.backend.evento(String(this.codigo)), 'privado');
  }

  conversar(): void {
    this.fechar.emit();
    this.router.navigate([`evento/${this.codigo}/mensagens/${this.pessoaId}`]);
  }

  get nomeExibido(): string {
    return this.pessoa?.nome || this.nome || 'Alguém do evento';
  }

  get inicial(): string {
    return this.nomeExibido.trim().charAt(0).toUpperCase() || '?';
  }

  /** "@usuario" pros perfis; link curto pro resto. */
  private rotulo(id: string, v: string): string {
    const t = v.trim();
    if ((id === 'instagram' || id === 'tiktok') && !/^https?:/i.test(t)) return '@' + t.replace(/^@/, '');
    return t.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  }
}
