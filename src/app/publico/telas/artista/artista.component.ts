import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { BackendService } from '../../../core/backend.service';
import { REDES } from '../../../core/exemplos';
import { Conta, Evento, NOMES_PAPEL, Publicacao, Redes, Story } from '../../../core/modelos';
import { StoryItem } from '../../estruturais/modal-stories/modal-stories.component';
import { SessaoService } from '../../../core/sessao.service';
import { PresenteEnviado, PresenteService } from '../../services/presente.service';

/**
 * Perfil de quem comanda o evento (artista, palestrante ou comediante):
 * dados da conta + a página de publicações dele.
 */
@Component({
  selector: 'app-artista',
  templateUrl: './artista.component.html',
  styleUrls: ['./artista.component.scss'],
})
export class ArtistaComponent implements OnInit, OnDestroy {

  id: any;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private presenteService: PresenteService,
    private sessao: SessaoService
  ) { }

  // stories do artista (24h)
  storiesDono: Story[] = [];
  storiesAbertos: StoryItem[] | null = null;
  inicioStories = 0;

  get temStoryNovo(): boolean {
    return this.storiesDono.some(s => !s.vistos.includes(this.sessao.pessoaId));
  }

  abrirStories(): void {
    if (!this.dono || !this.storiesDono.length) return;
    const eu = this.sessao.pessoaId;
    this.storiesAbertos = this.storiesDono.map(s => ({
      id: s.id, title: this.dono!.nome, img: s.imagem, texto: s.texto,
      avatar: this.dono!.foto, emoji: this.dono!.emoji, criadoEm: s.criadoEm,
      meu: this.dono!.id === this.sessao.pessoaId,
    }));
    const i = this.storiesDono.findIndex(s => !s.vistos.includes(eu));
    this.inicioStories = i >= 0 ? i : 0;
  }

  marcarVisto(s: StoryItem): void {
    this.backend.verStory(String(s.id), this.sessao.pessoaId);
  }

  evento?: Evento;
  dono?: Conta;
  publicacoes: Publicacao[] = [];
  presentes: PresenteEnviado[] = [];
  numeroDestaque = 0; // pedidos / mensagens / risadas, conforme o tipo
  curtidasTotais = 0;
  presenteAberto = false;
  storyAberto: number | null = null;
  fotosComoStories: { id: number; title: string; img: string }[] = [];

  private sub?: Subscription;

  ngOnInit() {
    this.id = this.route.snapshot.paramMap.get('id');
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private carregar(): void {
    const c = String(this.id);
    this.evento = this.backend.evento(c);
    if (!this.evento) return;
    this.dono = this.backend.conta(this.evento.donoId);
    this.storiesDono = this.dono ? this.backend.stories(this.dono.id) : [];

    // a página dele: posts do dono neste evento + as publicações prontas do perfil
    // (promo de parceiro fica só no feed do evento)
    this.publicacoes = [
      ...this.backend.publicacoes(c).filter(p => p.autorId === this.evento?.donoId),
      ...(this.dono ? this.backend.publicacoesDoPerfil(this.dono.id).filter(p => p.visivel !== false) : []),
    ];
    this.curtidasTotais = this.publicacoes.reduce((t, p) => t + p.curtidas.length, 0);
    this.presentes = this.presenteService.recentes(c);

    this.numeroDestaque =
      this.evento.tipo === 'show' ? this.backend.pedidos(c).length :
      this.evento.tipo === 'palestra' ? this.backend.mensagens(c).length :
      Object.values(this.backend.totalReacoes(c)).reduce((a, b) => a + b, 0);

    this.fotosComoStories = this.publicacoes
      .filter(p => p.imagem)
      .map((p, i) => ({ id: i, title: this.dono?.nome || '', img: p.imagem! }));
  }

  get redes() {
    return REDES.filter(r => this.dono?.redes?.[r.id]);
  }

  link(id: keyof Redes): string {
    return REDES.find(r => r.id === id)!.link(this.dono?.redes?.[id] || '');
  }

  get papel(): string {
    return this.dono ? NOMES_PAPEL[this.dono.papel] : '';
  }

  get rotuloDestaque(): string {
    return this.evento?.tipo === 'show' ? 'pedidos' : this.evento?.tipo === 'palestra' ? 'mensagens' : 'risadas';
  }

  inicial(nome?: string): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  abrirPost(pub: Publicacao): void {
    if (!pub.imagem) return;
    this.storyAberto = this.fotosComoStories.findIndex(f => f.img === pub.imagem);
  }

  fecharPresente(): void {
    this.presenteAberto = false;
  }

  roteamento(rota: string) {
    this.router.navigate([`evento/${this.id}/${rota}`]);
  }

}
