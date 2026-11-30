import { Component, EventEmitter, HostListener, Input, OnInit, Output } from '@angular/core';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { gerarStoryInstagram, salvarOuCompartilhar } from '../../../compartilhado/story-instagram';

export interface StoryItem {
  id: number | string;
  title: string;      // nome de quem postou
  img: string;
  texto?: string;     // texto por cima da imagem
  avatar?: string;    // foto de quem postou (senão usa a própria imagem)
  emoji?: string;     // avatar de emoji
  criadoEm?: number;  // pra mostrar "há 20 min"
  meu?: boolean;      // story da própria pessoa (aí pode salvar pro Instagram)
}

/**
 * Visualizador de stories em tela cheia.
 * - Avança sozinho (a barrinha de progresso é uma animação CSS; quando ela
 *   termina, passa para o próximo).
 * - Toque na esquerda volta, na direita avança.
 * - Segurar o dedo pausa.
 */
@Component({
  selector: 'app-modal-stories',
  templateUrl: './modal-stories.component.html',
  styleUrls: ['./modal-stories.component.scss'],
})
export class ModalStoriesComponent implements OnInit {

  @Input() stories: StoryItem[] = [];
  @Input() startIndex = 0;
  @Input() idEvento: any;
  /** Marca no rodapé (CONNECT fest / talk / lol). */
  @Input() modo: 'show' | 'palestra' | 'humor' | '' = 'show';
  @Output() fechar = new EventEmitter<void>();
  /** Avisa cada story exibido (pra marcar como visto). */
  @Output() visto = new EventEmitter<StoryItem>();

  constructor(private backend: BackendService, private toast: ToastController) { }

  currentIndex = 0;
  salvando = false;

  /** Monta a imagem 1080×1920 com a marca e o evento e manda pro Instagram (ou baixa). */
  async salvarProInstagram(ev: Event): Promise<void> {
    ev.stopPropagation();
    const s = this.atual;
    if (!s || this.salvando) return;
    this.salvando = true;
    this.pausado = true;
    try {
      const evento = this.idEvento ? this.backend.evento(String(this.idEvento)) : undefined;
      const blob = await gerarStoryInstagram({
        imagem: s.img, texto: s.texto, modo: evento?.tipo || this.modo || '',
        eventoTitulo: evento?.titulo, eventoCodigo: evento?.codigo, autor: s.title,
      });
      const r = await salvarOuCompartilhar(blob, `connect-story-${evento?.codigo || 'perfil'}.jpg`);
      if (r === 'baixado') {
        (await this.toast.create({ message: 'Imagem salva! Agora é só postar no seu story do Instagram.', duration: 2800, position: 'top' })).present();
      }
    } catch (e: any) {
      (await this.toast.create({ message: e?.message || 'Não deu pra gerar a imagem.', duration: 3000, position: 'top' })).present();
    } finally {
      this.salvando = false;
      this.pausado = false;
    }
  }
  pausado = false;
  readonly duracaoMs = 5000;

  ngOnInit(): void {
    this.currentIndex = this.startIndex || 0;
    this.avisarVisto();
  }

  private avisarVisto(): void {
    const s = this.stories[this.currentIndex];
    if (s) this.visto.emit(s);
  }

  /** A foto atual é deitada/quadrada? Aí mostra inteira (sem cortar). */
  inteira = false;

  mediu(ev: Event): void {
    const img = ev.target as HTMLImageElement;
    this.inteira = !!img.naturalHeight && img.naturalWidth / img.naturalHeight > 0.75;
  }

  get atual(): StoryItem | undefined {
    return this.stories[this.currentIndex];
  }

  nextImage(): void {
    if (this.currentIndex < this.stories.length - 1) {
      this.currentIndex++;
      this.avisarVisto();
    } else {
      this.closeDialog();
    }
  }

  prevImage(): void {
    if (this.currentIndex > 0) {
      this.currentIndex--;
    } else {
      this.closeDialog();
    }
  }

  closeDialog(): void {
    this.fechar.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.closeDialog();
    if (event.key === 'ArrowRight') this.nextImage();
    if (event.key === 'ArrowLeft') this.prevImage();
  }
}
