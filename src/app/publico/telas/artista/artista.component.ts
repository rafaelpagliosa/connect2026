import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { EnvioService } from '../../../core/envio.service';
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
    standalone: false
})
export class ArtistaComponent implements OnInit, OnDestroy {

  id: any;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private backend: BackendService,
    private envioSeguir: EnvioService,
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
      id: s.id, title: this.dono!.nome, img: s.imagem, texto: s.texto, estilo: s.estilo,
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

  // ------------------------------------------------ seguir
  get sigo(): boolean {
    return this.backend.sigo(this.dono?.id);
  }

  get seguidores(): number {
    return this.backend.totalSeguidores(this.dono?.id);
  }

  /** É a conta do próprio artista olhando (não se segue). */
  get souDono(): boolean {
    return !!this.dono && this.dono.id === this.sessao.contaId;
  }

  async alternarSeguir(): Promise<void> {
    if (!this.dono) return;
    const seguir = !this.sigo;
    try {
      await this.backend.seguir(this.dono.id, seguir);
      if (seguir) this.envioSeguir.aviso(`Seguindo ${this.dono.nome}`, 'sucesso');
    } catch (e: any) {
      this.envioSeguir.aviso(e?.message || 'Não deu agora. Tente de novo.', 'erro');
    }
  }
  curtidasTotais = 0;
  presenteAberto = false;
  /** Lista de publicações aberta (estilo feed do Instagram). */
  postsAbertos = false;
  /** Publicação com o coração grande (duplo toque). */
  coracao: string | null = null;

  private sub?: Subscription;

  /** Conta aberta pelo ?conta= (parceiro ou perfil oficial do CONNECT). Sem ele: o artista. */
  private contaPedida: string | null = null;
  private subQuery?: Subscription;

  /** A página é do artista do evento? (parceiro e CONNECT não têm presente/pedidos) */
  get ehArtista(): boolean {
    return !!this.dono && this.dono.id === this.evento?.donoId;
  }

  get ehConnect(): boolean {
    return this.dono?.papel === 'connect';
  }

  ngOnInit() {
    this.id = this.route.snapshot.paramMap.get('id');
    this.subQuery = this.route.queryParamMap.subscribe(q => {
      this.contaPedida = q.get('conta');
      this.postsAbertos = false;
      this.carregar();
    });
    this.sub = this.backend.aoVivo(() => 0).subscribe(() => this.carregar());
  }

  /** Só abre conta que faz parte do evento (artista, parceiro) ou o CONNECT. */
  private contaDaPagina(ev: Evento): Conta | undefined {
    const pedida = this.contaPedida ? this.backend.conta(this.contaPedida) : undefined;
    if (pedida && (ev.parceiros.includes(pedida.id) || pedida.papel === 'connect' || pedida.id === ev.donoId)) return pedida;
    return this.backend.conta(ev.donoId);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.subQuery?.unsubscribe();
  }

  private carregar(): void {
    const c = String(this.id);
    this.evento = this.backend.evento(c);
    if (!this.evento) return;
    this.dono = this.contaDaPagina(this.evento);
    const id = this.dono?.id;
    const tipo = this.evento.tipo;
    const vale = (x: { tipos?: string[] }) => !this.ehConnect || this.backend.connectValePara(x, tipo);
    this.storiesDono = id ? this.backend.stories(id).filter(vale) : [];

    // a página da conta: posts dela neste evento + as publicações do perfil
    this.publicacoes = [
      ...this.backend.publicacoes(c).filter(p => p.autorId === id),
      ...(id ? this.backend.publicacoesDoPerfil(id).filter(p => p.visivel !== false && vale(p)) : []),
    ];
    this.curtidasTotais = this.publicacoes.reduce((t, p) => t + p.curtidas.length, 0);
    this.presentes = this.presenteService.recentes(c);

    this.numeroDestaque = !this.ehArtista ? this.curtidasTotais :
      this.evento.tipo === 'show' ? this.backend.pedidos(c).length :
      this.evento.tipo === 'palestra' ? this.backend.mensagens(c).length :
      Object.values(this.backend.totalReacoes(c)).reduce((a, b) => a + b, 0);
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
    if (!this.ehArtista) return this.curtidasTotais === 1 ? 'curtida' : 'curtidas';
    return this.evento?.tipo === 'show' ? 'pedidos' : this.evento?.tipo === 'palestra' ? 'mensagens' : 'risadas';
  }

  inicial(nome?: string): string {
    return (nome || '').trim().charAt(0) || '?';
  }

  /** Toque na grade: abre a lista de posts já no post tocado. */
  abrirPost(pub: Publicacao): void {
    this.postsAbertos = true;
    setTimeout(() => document.getElementById('post-' + pub.id)?.scrollIntoView({ block: 'start' }));
  }

  curti(pub: Publicacao): boolean {
    return pub.curtidas.includes(this.sessao.pessoaId);
  }

  curtir(pub: Publicacao): void {
    this.backend.curtirPublicacao(pub.id, this.sessao.pessoaId);
  }

  /** Duplo toque na foto: só curte (nunca descurte) e mostra o coração. */
  curtirDuplo(pub: Publicacao): void {
    if (!this.curti(pub)) this.curtir(pub);
    this.coracao = null;
    setTimeout(() => this.coracao = pub.id);
    setTimeout(() => this.coracao = null, 850);
  }

  fecharPresente(): void {
    this.presenteAberto = false;
  }

  roteamento(rota: string) {
    this.router.navigate([`evento/${this.id}/${rota}`]);
  }

}
