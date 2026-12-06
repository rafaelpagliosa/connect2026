import { AlvoModeracao } from '../../../compartilhado/moderar/moderar.component';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { Enquete, Mensagem } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';

/** Palestra: chat em tempo real com quem está no evento e a palestrante. */
@Component({
    selector: 'app-chat',
    templateUrl: './chat.component.html',
    styleUrls: ['./chat.component.scss'],
    standalone: false
})
export class ChatComponent implements OnInit, OnDestroy {

  @ViewChild('lista') lista?: ElementRef<HTMLElement>;

  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('palestra', String(this.codigo));
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private perfilService: PerfilService
  ) { }

  codigo = '';

  /** Perfil rápido aberto (tocou no nome/foto de alguém). */
  pessoaAberta: { id: string; nome: string } | null = null;
  /** Mensagem aberta nas ações de moderação. */
  moderando: AlvoModeracao | null = null;

  get souModerador(): boolean {
    return this.backend.souModerador(String(this.codigo));
  }

  moderar(m: { id: string; autorId: string; nome: string; texto: string }): void {
    this.moderando = { tipo: 'mensagem', id: m.id, autorId: m.autorId, autorNome: m.nome, texto: m.texto };
  }
  eu = '';
  mensagens: Mensagem[] = [];
  enqueteAberta?: Enquete;
  texto = '';
  private sub?: Subscription;

  ngOnInit(): void {
    this.codigo = this.route.snapshot.paramMap.get('id') || '';
    this.eu = this.perfilService.pessoaId;

    this.sub = this.backend.aoVivo(() => ({
      mensagens: this.backend.mensagens(this.codigo),
      enquete: this.backend.enquetes(this.codigo).find(e => e.aberta),
      reacoes: this.backend.reacoesRecentes(this.codigo, 20),
    })).subscribe(({ mensagens, enquete, reacoes }) => {
      const chegouNova = mensagens.length !== this.mensagens.length;
      this.mensagens = mensagens;
      this.enqueteAberta = enquete;
      if (chegouNova) this.rolarProFim();
      // reações da galera sobem no chat (as minhas já subiram na hora do toque)
      for (const r of reacoes) {
        if (this.reacoesVistas.has(r.id)) continue;
        this.reacoesVistas.add(r.id);
        if (this.primeiraLeva || r.participanteId === this.eu) continue;
        this.soltar(r.emoji);
      }
      this.primeiraLeva = false;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  enviar(): void {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (o texto digitado fica)
    const texto = this.texto.trim();
    if (!texto) return;
    const p = this.perfilService.participante(this.codigo);
    if (!p) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.codigo }, replaceUrl: true });
      return;
    }
    this.backend.enviarMensagem(this.codigo, p.id, p.nome, texto);
    this.texto = '';
  }

  // ------------------------------------------------ reações (estilo live do YouTube)
  readonly emojisReacao = ['❤️', '🔥', '👏', '😂', '😮', '🙌', '🎉'];
  reagindo = false;
  voando: { id: number; emoji: string; x: number; dur: number; giro: number }[] = [];
  private reacoesVistas = new Set<string>();
  private primeiraLeva = true;
  private seqVoo = 0;

  reagir(emoji: string): void {
    if (!this.backend.exigirConta()) return;
    const p = this.perfilService.participante(this.codigo);
    if (!p) return;
    this.backend.reagir(this.codigo, p.id, emoji);
    this.soltar(emoji, true);
    try { navigator.vibrate?.(12); } catch { /* sem vibração */ }
  }

  /** Emoji subindo pelo chat (os meus saem do botão; os da galera, espalhados). */
  private soltar(emoji: string, meu = false): void {
    if (this.voando.length > 40 || document.body.classList.contains('cf-leve')) return;
    const v = { id: ++this.seqVoo, emoji, x: meu ? 82 + Math.random() * 10 : 55 + Math.random() * 38, dur: 2200 + Math.random() * 1200, giro: Math.random() * 30 - 15 };
    this.voando.push(v);
    setTimeout(() => this.voando = this.voando.filter(x => x.id !== v.id), v.dur + 50);
  }

  trackVoo(_: number, v: { id: number }) {
    return v.id;
  }

  ehMinha(m: Mensagem): boolean {
    return m.autorId === this.eu;
  }

  /** Agrupa mensagens seguidas da mesma pessoa (não repete o nome). */
  mostraNome(i: number): boolean {
    const m = this.mensagens[i];
    const anterior = this.mensagens[i - 1];
    return !this.ehMinha(m) && (!anterior || anterior.autorId !== m.autorId);
  }

  irParaEnquete(): void {
    this.router.navigate([`evento/${this.codigo}/enquetes`]);
  }

  private rolarProFim(): void {
    setTimeout(() => {
      const main = this.lista?.nativeElement;
      if (main) main.scrollTo({ top: main.scrollHeight, behavior: 'smooth' });
    });
  }
}
