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
    })).subscribe(({ mensagens, enquete }) => {
      const chegouNova = mensagens.length !== this.mensagens.length;
      this.mensagens = mensagens;
      this.enqueteAberta = enquete;
      if (chegouNova) this.rolarProFim();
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
