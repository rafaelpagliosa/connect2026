import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../core/backend.service';
import { IMAGENS_EXEMPLO } from '../../core/exemplos';
import { reduzirImagem } from '../../core/imagem';
import { Conta, Evento } from '../../core/modelos';
import { SessaoService } from '../../core/sessao.service';

/**
 * /conta/nova — nova publicação (estilo Instagram).
 * Guarda como "pronta" no perfil e/ou publica direto em eventos.
 */
@Component({
  selector: 'app-nova',
  templateUrl: './nova.component.html',
  styleUrls: ['./nova.component.scss'],
})
export class NovaComponent implements OnInit {

  constructor(
    private backend: BackendService,
    private sessao: SessaoService,
    private router: Router,
    private route: ActivatedRoute,
    private toast: ToastController
  ) { }

  /** O que está criando: publicação (feed/perfil) ou story (24h). */
  modo: 'publicacao' | 'story' = 'publicacao';

  readonly exemplos = IMAGENS_EXEMPLO;

  conta?: Conta;
  eventos: Evento[] = [];
  imagem?: string;
  texto = '';
  guardarNoPerfil = true;
  publicarEm = new Set<string>();

  ngOnInit(): void {
    this.conta = this.sessao.conta;
    if (!this.conta) {
      this.router.navigateByUrl('/conta/entrar');
      return;
    }
    this.eventos = this.backend.eventosDaConta(this.conta.id);
  }

  /** O Ionic reaproveita a tela: relê ?tipo=story e limpa o formulário a cada entrada. */
  ionViewWillEnter(): void {
    this.modo = this.route.snapshot.queryParamMap.get('tipo') === 'story' ? 'story' : 'publicacao';
    this.texto = '';
    this.imagem = this.modo === 'story' ? this.exemplos[0].url : undefined;
    this.publicarEm.clear();
    this.ngOnInit();
  }

  trocarModo(m: 'publicacao' | 'story'): void {
    this.modo = m;
    if (m === 'story' && !this.imagem) this.imagem = this.exemplos[0].url;
  }

  async publicarStory(): Promise<void> {
    if (!this.conta) return;
    if (!this.imagem) {
      (await this.toast.create({ message: 'Escolhe uma imagem pro story.', duration: 1800, position: 'top' })).present();
      return;
    }
    this.backend.criarStory(this.conta.id, this.imagem, this.texto);
    (await this.toast.create({ message: 'Story no ar por 24h. Aparece nos stories dos seus eventos.', duration: 2200, position: 'top' })).present();
    this.router.navigateByUrl('/conta/perfil');
  }

  get ehParceiro(): boolean {
    return this.conta?.papel === 'parceiro';
  }

  async escolheuFoto(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const arq = input.files?.[0];
    input.value = '';
    if (arq) this.imagem = await reduzirImagem(arq, 900);
  }

  alternarEvento(codigo: string): void {
    this.publicarEm.has(codigo) ? this.publicarEm.delete(codigo) : this.publicarEm.add(codigo);
  }

  async compartilhar(): Promise<void> {
    if (!this.conta) return;
    if (!this.texto.trim()) {
      (await this.toast.create({ message: 'Escreve uma legenda.', duration: 1800, position: 'top' })).present();
      return;
    }
    if (!this.guardarNoPerfil && this.publicarEm.size === 0) {
      (await this.toast.create({ message: 'Guarda no perfil ou escolhe um evento pra publicar.', duration: 2200, position: 'top' })).present();
      return;
    }
    if (this.guardarNoPerfil) this.backend.salvarNoPerfil(this.conta.id, this.texto, this.imagem);
    this.publicarEm.forEach(codigo => this.backend.publicar(codigo, this.conta!.id, this.texto, this.imagem));

    const n = this.publicarEm.size;
    (await this.toast.create({
      message: n ? `Publicado em ${n} ${n === 1 ? 'evento' : 'eventos'}` : 'Guardado nas suas publicações prontas',
      duration: 2000, position: 'top',
    })).present();
    this.router.navigateByUrl('/conta/perfil');
  }
}
