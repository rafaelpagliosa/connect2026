import { Component, EventEmitter, HostListener, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { ToastController } from '@ionic/angular';

import { BackendService } from '../../../core/backend.service';
import { gerarStoryInstagram, salvarOuCompartilhar } from '../../../compartilhado/story-instagram';
import { AlvoReacao, EMOJIS_REACAO, EstiloStory, Evento, FILTROS_STORY } from '../../../core/modelos';

export interface StoryItem {
  id: number | string;
  title: string;      // nome de quem postou
  img: string;
  texto?: string;     // texto por cima da imagem
  avatar?: string;    // foto de quem postou (senão usa a própria imagem)
  emoji?: string;     // avatar de emoji
  criadoEm?: number;  // pra mostrar "há 20 min"
  meu?: boolean;      // story da própria pessoa (aí pode salvar pro Instagram)
  autorId?: string;   // quem mandou (foto da galera: dá pra denunciar)
  estilo?: EstiloStory; // personalização do organizador (fonte, cor, filtro, adesivos…)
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
    standalone: false
})
export class ModalStoriesComponent implements OnInit, OnChanges {

  @Input() stories: StoryItem[] = [];
  @Input() startIndex = 0;
  @Input() idEvento: any;
  /** Marca no rodapé (CONNECT fest / talk / lol). */
  @Input() modo: 'show' | 'palestra' | 'humor' | '' = 'show';
  @Output() fechar = new EventEmitter<void>();
  /** Janela de denúncia aberta (foto da galera). */
  denunciando = false;
  /** Ações de moderação abertas (foto da galera). */
  moderando = false;

  get souModerador(): boolean {
    return !!this.idEvento && this.backend.souModerador(String(this.idEvento));
  }
  /** O que são esses stories (pra reagir): story do organizador ou foto do álbum. Sem = sem reações. */
  @Input() alvo: AlvoReacao | null = null;
  /** Quem está vendo é o autor (organizador no perfil): mostra o resumo das reações em vez da barra. */
  @Input() souAutor = false;
  /** Avisa cada story exibido (pra marcar como visto). */
  @Output() visto = new EventEmitter<StoryItem>();
  /** Acabaram os stories desta pessoa: quem usa troca pra próxima (sem isso, fecha). */
  @Output() proximo = new EventEmitter<void>();
  /** Voltou antes do primeiro: quem usa abre a pessoa anterior (sem isso, fecha). */
  @Output() anterior = new EventEmitter<void>();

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
        artista: this.backend.conta(evento?.donoId)?.nome, local: evento?.local,
      });
      const r = await salvarOuCompartilhar(blob, `connect-story-${evento?.codigo || 'perfil'}.jpg`);
      if (r === 'baixado') {
        (await this.toast.create({ message: 'Imagem salva no celular! Agora é só postar no seu story do Instagram.', duration: 2800, position: 'top' })).present();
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

  /** Trocou de pessoa com o visualizador aberto: recomeça nos stories novos. */
  ngOnChanges(ch: SimpleChanges): void {
    if (!ch['stories'] || ch['stories'].firstChange) return;
    this.currentIndex = Math.min(Math.max(0, this.startIndex || 0), Math.max(0, this.stories.length - 1));
    this.inteira = false;
    this.pausado = false;
    this.avisarVisto();
  }

  private avisarVisto(): void {
    this.reagirAberto = false;
    const s = this.stories[this.currentIndex];
    if (s) this.visto.emit(s);
  }

  // --------------------------------------------------------------- reações
  readonly emojis = EMOJIS_REACAO;
  /** Emoji subindo na tela depois de reagir (animação). */
  voando: { id: number; emoji: string; x: number }[] = [];
  private seqVoo = 0;

  get evento(): Evento | undefined {
    return this.idEvento ? this.backend.evento(String(this.idEvento)) : undefined;
  }

  get podeReagir(): boolean {
    const s = this.atual;
    return !!this.alvo && !!s && !s.meu && !this.souAutor;
  }

  get mostraResumo(): boolean {
    const s = this.atual;
    return !!this.alvo && !!s && (!!s.meu || this.souAutor);
  }

  minha(): string | null {
    const s = this.atual;
    return s && this.alvo ? this.backend.minhaReacao(this.alvo, String(s.id)) : null;
  }

  resumo(): { emoji: string; qtd: number }[] {
    const s = this.atual;
    return s && this.alvo ? this.backend.reacoesResumo(this.alvo, String(s.id)) : [];
  }

  /** Fileira de emojis aberta (a bola no canto abre/fecha). Pausa o story enquanto escolhe. */
  reagirAberto = false;

  alternarReacoes(ev: Event): void {
    ev.stopPropagation();
    this.reagirAberto = !this.reagirAberto;
    this.pausado = this.reagirAberto;
  }

  reagir(emoji: string, ev: Event): void {
    ev.stopPropagation();
    const s = this.atual;
    if (!s || !this.alvo) return;
    const tirando = this.minha() === emoji;
    this.backend.reagirConteudo(this.alvo, String(s.id), emoji);
    this.reagirAberto = false;
    this.pausado = false;
    if (tirando) return;
    const id = ++this.seqVoo;
    this.voando.push({ id, emoji, x: 20 + Math.random() * 60 });
    setTimeout(() => this.voando = this.voando.filter(v => v.id !== id), 1400);
  }

  /** Filtro do story (P&B, quente, frio…). */
  get filtro(): string {
    return FILTROS_STORY[this.atual?.estilo?.filtro || 'normal']?.css || 'none';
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
    } else if (this.proximo.observed) {
      this.proximo.emit();
    } else {
      this.closeDialog();
    }
  }

  prevImage(): void {
    if (this.currentIndex > 0) {
      this.currentIndex--;
      this.avisarVisto();
    } else if (this.anterior.observed) {
      this.anterior.emit();
    } else {
      this.closeDialog();
    }
  }

  closeDialog(): void {
    this.fechar.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (this.denunciando) return; // a janela de denúncia cuida das teclas
    if (event.key === 'Escape') this.closeDialog();
    if (event.key === 'ArrowRight') this.nextImage();
    if (event.key === 'ArrowLeft') this.prevImage();
  }
}
