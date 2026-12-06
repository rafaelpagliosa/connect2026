import { AlvoModeracao } from '../../../compartilhado/moderar/moderar.component';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { PerfilService } from '../../services/perfil.service';

@Component({
    selector: 'app-fotos',
    templateUrl: './fotos.component.html',
    styleUrls: ['./fotos.component.scss'],
    standalone: false
})
export class FotosComponent implements OnInit, OnDestroy {
  /** Foto aberta nas ações de moderação. */
  moderando: AlvoModeracao | null = null;

  get souModerador(): boolean {
    return !!this.idEvento && this.backend.souModerador(String(this.idEvento));
  }

  moderarFoto(f: { id: string | number; autorId?: string; title: string; img: string }): void {
    if (!f.autorId) return;
    this.moderando = { tipo: 'foto', id: String(f.id), autorId: f.autorId, autorNome: f.title, imagem: f.img };
  }


  /** Os dados já chegaram do banco? (enquanto não, mostra o skeleton) */
  get pronto(): boolean {
    return this.backend.pronto('fotos', String(this.idEvento));
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private perfilService: PerfilService,
    private toast: ToastController
  ) { }

  idEvento: any;
  storyAberto: number | null = null;
  enviando = false;

  /** Fotos que a galera mandou pros stories da festa (ao vivo). */
  fotos: { id: string; title: string; img: string; likes: number; criadoEm: number; meu: boolean; autorId?: string; avatar?: string; emoji?: string }[] = [];
  tituloEvento = '';
  private sub?: Subscription;

  ngOnInit() {
    this.idEvento = this.route.snapshot.paramMap.get('id');
    this.sub = this.backend.aoVivo(() => this.backend.fotos(String(this.idEvento))).subscribe(lista => {
      const eu = this.perfilService.pessoaId;
      const c = String(this.idEvento);
      this.tituloEvento = this.backend.evento(c)?.titulo || '';
      // terminou de subir? (a minha foto já tem id de verdade no banco)
      const pp = this.postando;
      if (pp && !pp.pronto && lista.some(f => f.participanteId === eu && !f.id.startsWith('tmp-') && f.criadoEm >= pp.inicio - 60000 && !pp.antes.has(f.id))) {
        this.concluirPostagem();
      }
      this.fotos = lista.filter(f => !(this.postando && f.id.startsWith('tmp-'))).map(f => {
        const quem = this.backend.participante(f.participanteId, c);
        return {
          id: f.id, title: f.nome, img: f.imagem, likes: f.vistos.length, criadoEm: f.criadoEm, meu: f.participanteId === eu, autorId: f.participanteId,
          avatar: quem?.foto, emoji: quem?.emoji,
        };
      });
    });
  }

  inicial(nome: string | undefined): string {
    return ((nome || '').trim().charAt(0) || '?').toUpperCase();
  }

  trackFoto(_: number, f: { id: string }) {
    return f.id;
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** Publicação subindo (cartão "Publicando…" no topo do álbum, no lugar do aviso). */
  postando?: { img: string; inicio: number; pronto: boolean; antes: Set<string> };
  private tempoPostagem?: any;

  private concluirPostagem(): void {
    if (!this.postando || this.postando.pronto) return;
    const falta = Math.max(0, 1200 - (Date.now() - this.postando.inicio)); // a barra anda pelo menos um pouco
    clearTimeout(this.tempoPostagem);
    setTimeout(() => {
      if (!this.postando) return;
      this.postando.pronto = true;
      this.tempoPostagem = setTimeout(() => this.postando = undefined, 1600);
    }, falta);
  }

  /** Foto escolhida, aberta no editor. */
  arquivoEditando?: File;

  get dadosEvento() {
    const e = this.backend.evento(String(this.idEvento));
    return { titulo: e?.titulo || '', codigo: String(this.idEvento || ''), local: e?.local || '' };
  }

  get nomeAutor(): string {
    return this.perfilService.participante(this.idEvento)?.nome || '';
  }

  /** Escolheu/tirou a foto → abre o editor. */
  escolher(ev: Event): void {
    if (!this.backend.exigirConta()) return; // sem conta: abre "Crie sua conta"
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (!this.perfilService.participante(this.idEvento)) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.idEvento }, replaceUrl: true });
      return;
    }
    if (arq) this.arquivoEditando = arq;
  }

  /** Saiu do editor com a foto pronta (já com filtro, texto, moldura…). */
  async publicar(imagem: string): Promise<void> {
    this.arquivoEditando = undefined;
    const p = this.perfilService.participante(this.idEvento);
    if (!p) return;
    this.enviando = true;
    const antes = new Set(this.backend.fotos(String(this.idEvento)).map(f => f.id));
    this.postando = { img: imagem, inicio: Date.now(), pronto: false, antes };
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      this.backend.enviarFoto(String(this.idEvento), p, imagem);
      // sem banco (modo local) a foto já está salva; com banco, espera o id de verdade (máx. 25 s)
      this.tempoPostagem = setTimeout(() => this.concluirPostagem(), 25000);
      if (!this.backend.fotos(String(this.idEvento)).some(f => f.id.startsWith('tmp-'))) this.concluirPostagem();
    } catch {
      this.postando = undefined;
      (await this.toast.create({ message: 'Não deu pra usar essa foto. Tenta outra?', duration: 2500, position: 'top' })).present();
    }
    this.enviando = false;
  }
}
