import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { reduzirImagem } from '../../../core/imagem';
import { PerfilService } from '../../services/perfil.service';

@Component({
  selector: 'app-fotos',
  templateUrl: './fotos.component.html',
  styleUrls: ['./fotos.component.scss'],
})
export class FotosComponent implements OnInit, OnDestroy {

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
  fotos: { id: string; title: string; img: string; likes: number; criadoEm: number; meu: boolean }[] = [];
  private sub?: Subscription;

  ngOnInit() {
    this.idEvento = this.route.snapshot.paramMap.get('id');
    this.sub = this.backend.aoVivo(() => this.backend.fotos(String(this.idEvento))).subscribe(lista => {
      const eu = this.perfilService.pessoaId;
      this.fotos = lista.map(f => ({ id: f.id, title: f.nome, img: f.imagem, likes: f.vistos.length, criadoEm: f.criadoEm, meu: f.participanteId === eu }));
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  async enviar(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    const p = this.perfilService.participante(this.idEvento);
    if (!p) {
      this.router.navigate(['evento/inicio'], { queryParams: { codigo: this.idEvento }, replaceUrl: true });
      return;
    }
    if (!arq) return;
    this.enviando = true;
    try {
      this.backend.enviarFoto(String(this.idEvento), p, await reduzirImagem(arq, 900));
      (await this.toast.create({ message: 'Foto nos stories da festa e passando na capa!', duration: 2500, position: 'top' })).present();
    } catch {
      (await this.toast.create({ message: 'Não deu pra usar essa foto. Tenta outra?', duration: 2500, position: 'top' })).present();
    }
    this.enviando = false;
  }
}
