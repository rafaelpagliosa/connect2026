import { AlvoModeracao } from '../../../compartilhado/moderar/moderar.component';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { tempoRelativo } from '../../../core/modelos';
import { PerfilService } from '../../services/perfil.service';

/** Formato que a tela usa pra mostrar um recado do mural. */
interface RecadoVisao {
  id: string;
  autorId: string;
  nome: string;
  mesa: string;
  tempo: string;
  texto: string;
  likes: number;
  curtido: boolean;
  meu: boolean;
  fixado: boolean;
}

/** Show: recados pro artista / pra galera (mural ao vivo). */
@Component({
    selector: 'app-comentarios',
    templateUrl: './comentarios.component.html',
    styleUrls: ['./comentarios.component.scss'],
    standalone: false
})
export class ComentariosComponent implements OnInit, OnDestroy {

  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('show', String(this.idEvento));
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private toastController: ToastController,
    private perfilService: PerfilService,
    private backend: BackendService
  ) { }

  idEvento: any;

  /** Perfil rápido aberto (tocou no nome/foto de alguém). */
  pessoaAberta: { id: string; nome: string } | null = null;
  /** Recado sendo denunciado. */
  denuncia: RecadoVisao | null = null;
  /** Recado aberto nas ações de moderação. */
  moderando: AlvoModeracao | null = null;

  /** Recado do artista ou de um parceiro: mostra isso no lugar da mesa. */
  papelEquipe(id: string): string {
    const ev = this.backend.evento(this.idEvento);
    if (!ev) return '';
    if (id === ev.donoId) return 'Artista';
    return ev.parceiros.includes(id) ? 'Parceiro' : '';
  }

  /** Eu modero esse evento? (moderador escolhido pelo artista) */
  get souModerador(): boolean {
    return this.backend.souModerador(String(this.idEvento));
  }

  moderar(r: RecadoVisao): void {
    this.moderando = { tipo: 'recado', id: r.id, autorId: r.autorId, autorNome: r.nome, texto: r.texto };
  }
  nome: any;
  comentario: any;
  mesa: any;

  readonly limite = 280;
  minhaFoto?: string;
  meuEmoji?: string;
  erroNome = false;
  erroComentario = false;

  recados: RecadoVisao[] = [];
  /** Nome de quem se apresenta (DJ, cantor, banda…). */
  artista = 'artista';
  private sub?: Subscription;

  ionViewWillEnter() {
    const para = this.route.snapshot.queryParamMap.get('para');
    this.comentario = para ? `@${para} ` : '';
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
      this.artista = this.backend.conta(this.backend.evento(this.idEvento)?.donoId)?.nome || 'artista';
      const perfil = this.perfilService.obter(this.idEvento);
      if (perfil) {
        this.nome = this.nome || perfil.nome;
        this.mesa = this.mesa || (perfil.mesa ? String(perfil.mesa) : '');
        this.minhaFoto = perfil.foto;
        this.meuEmoji = perfil.emoji;
      }

      // mural ao vivo
      const eu = this.perfilService.pessoaId;
      this.sub?.unsubscribe();
      this.sub = this.backend.aoVivo(() => this.backend.recados(String(this.idEvento))).subscribe(lista => {
        // como uma conversa: o fixado em cima e o resto do mais antigo pro mais novo (o novo fica embaixo)
        const ordem = [...lista].sort((a, b) => (+!!b.fixadoEm - +!!a.fixadoEm) || (a.criadoEm - b.criadoEm));
        const ultimoAntes = this.recados[this.recados.length - 1]?.id;
        this.recados = ordem.map(r => ({
          id: r.id, autorId: r.participanteId, nome: r.nome, mesa: r.mesa, tempo: tempoRelativo(r.criadoEm), texto: r.texto,
          likes: r.curtidas.length, curtido: r.curtidas.includes(eu), meu: r.participanteId === eu, fixado: !!r.fixadoEm,
        }));
        // chegou recado novo (ou abriu a tela): desce até o último
        const ultimo = this.recados[this.recados.length - 1];
        if (ultimo && ultimo.id !== ultimoAntes) this.descerProFim(!ultimoAntes);
      });
    });

    // "Mandar salve pra mesa" no mapa das mesas
    this.route.queryParamMap.subscribe(params => {
      const para = params.get('para');
      if (para) {
        this.comentario = `@${para} `;
      }
    });
  }

  /** Rola até o último recado (logo acima do campo de escrever). */
  private descerProFim(primeiraVez: boolean): void {
    setTimeout(() => {
      const itens = document.querySelectorAll('app-comentarios .comentario');
      itens[itens.length - 1]?.scrollIntoView({ behavior: primeiraVez ? 'auto' : 'smooth', block: 'end' });
    }, primeiraVez ? 150 : 60);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  inicial(nome: string | null | undefined): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  curtirRecado(r: RecadoVisao): void {
    this.backend.curtirRecado(r.id, this.perfilService.pessoaId);
  }

  responder(r: RecadoVisao): void {
    this.comentario = `@${r.nome} `;
    document.getElementById('comentario')?.focus();
    document.querySelector('.composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async enviarComentario() {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta" (o texto digitado fica)
    // sem perfil neste evento? manda pra entrada (nome/mesa vêm do perfil)
    if (!this.perfilService.participante(String(this.idEvento))) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.idEvento }, replaceUrl: true });
      return;
    }
    const missingFields = [];

    this.erroNome = !this.nome;
    if (this.erroNome) {
      missingFields.push('Nome');
    }

    this.erroComentario = !String(this.comentario || '').trim();
    if (this.erroComentario) {
      missingFields.push('Recado');
    }

    if (missingFields.length) {
      const toast = await this.toastController.create({
        message: `Preencha: ${missingFields.join(', ')}`,
        duration: 3000,
        position: 'top',
        buttons: [{ text: 'Fechar', role: 'cancel' }]
      });
      toast.present();
      return;
    }

    const codigo = String(this.idEvento);
    const p = this.perfilService.participante(codigo)
      || { id: this.perfilService.pessoaId, codigo, nome: this.nome, mesa: null, criadoEm: Date.now() };
    this.backend.recadar(codigo, { ...p, nome: String(this.nome).trim() }, this.comentario, String(this.mesa || ''));
    this.comentario = '';

  }

  // mantém os cards ao atualizar ao vivo (sem piscar a animação de entrada)
  trackRecado(_: number, r: RecadoVisao) {
    return r.id;
  }

  onNome() {
    this.erroNome = false;
  }

  onComentario() {
    this.erroComentario = false;
  }
}
