import { abrirEventoDeFora } from '../../core/entrar-evento';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, debounceTime } from 'rxjs';

import { BackendService } from '../../core/backend.service';
import { EnvioService } from '../../core/envio.service';
import { SessaoService } from '../../core/sessao.service';
import { REDES } from '../../core/exemplos';
import { Conta, Evento, NOMES_PAPEL, Publicacao, Redes, Story, dataEvento, situacaoEvento } from '../../core/modelos';
import { StoryItem } from '../../publico/estruturais/modal-stories/modal-stories.component';

/**
 * /perfil/:id — perfil público de um artista, palestrante, comediante ou parceiro,
 * fora de evento (aberto de "Quem eu sigo", por exemplo): stories, seguidores,
 * bio, redes, seguir, próximos eventos e as publicações do perfil.
 */
@Component({
  selector: 'app-perfil-conta',
  templateUrl: './perfil-conta.component.html',
  styleUrls: ['../../publico/telas/artista/artista.component.scss', './perfil-conta.component.scss'],
  standalone: false,
})
export class PerfilContaComponent implements OnInit, OnDestroy {

  dono?: Conta;
  carregando = true;
  publicacoes: Publicacao[] = [];
  proximos: Evento[] = [];
  totalEventos = 0;
  storiesDono: Story[] = [];
  storiesAbertos: StoryItem[] | null = null;
  inicioStories = 0;
  postsAbertos = false;
  coracao: string | null = null;

  private id = '';
  private sub?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private location: Location,
    private backend: BackendService,
    private envio: EnvioService,
    private sessao: SessaoService,
  ) { }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') || '';
    this.carregar();
    this.sub = this.backend.mudou$.pipe(debounceTime(200)).subscribe(() => this.carregar());
    // a conta pode demorar a chegar do banco ao abrir direto no link
    setTimeout(() => this.carregando = false, 4000);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  private carregar(): void {
    this.dono = this.backend.conta(this.id);
    if (!this.dono) return;
    this.carregando = false;
    const id = this.dono.id;
    this.storiesDono = this.backend.stories(id).filter(s => !(s as any).tipos?.length);
    this.publicacoes = this.backend.publicacoesDoPerfil(id).filter(p => p.visivel !== false);
    const eventos = this.backend.eventosDaConta(id);
    this.totalEventos = eventos.length;
    const dia = (e: Evento) => e.data ? new Date(e.data + 'T' + (e.hora || '00:00')).getTime() : Infinity;
    this.proximos = eventos.filter(e => !['depois', 'finalizado'].includes(situacaoEvento(e))).sort((a, b) => dia(a) - dia(b)).slice(0, 5);
  }

  // ------------------------------------------------------------ textos
  get papel(): string {
    return this.dono ? NOMES_PAPEL[this.dono.papel] || '' : '';
  }

  get seguidores(): number {
    return this.backend.totalSeguidores(this.dono?.id);
  }

  get sigo(): boolean {
    return this.backend.sigo(this.dono?.id);
  }

  get souDono(): boolean {
    return !!this.dono && this.dono.id === this.sessao.contaId;
  }

  get ehConnect(): boolean {
    return this.dono?.papel === 'connect';
  }

  get redes() {
    return REDES.filter(r => this.dono?.redes?.[r.id]);
  }

  link(id: keyof Redes): string {
    return REDES.find(r => r.id === id)!.link(this.dono?.redes?.[id] || '');
  }

  get temStoryNovo(): boolean {
    return this.storiesDono.some(s => !s.vistos.includes(this.sessao.pessoaId));
  }

  quando(e: Evento): string {
    return dataEvento(e) || 'Data a confirmar';
  }

  aoVivo(e: Evento): boolean {
    return !!e.aoVivo && situacaoEvento(e) === 'aberto';
  }

  inicial(nome?: string): string {
    return ((nome || '?').trim().charAt(0) || '?').toUpperCase();
  }

  // ------------------------------------------------------------ ações
  voltar(): void {
    if (history.length > 1) this.location.back();
    else this.router.navigateByUrl('/seguindo');
  }

  async alternarSeguir(): Promise<void> {
    if (!this.dono) return;
    const seguir = !this.sigo;
    try {
      await this.backend.seguir(this.dono.id, seguir);
      this.envio.aviso(seguir ? `Seguindo ${this.dono.nome}` : `Você deixou de seguir ${this.dono.nome}`, 'sucesso');
    } catch (e: any) {
      this.envio.aviso(e?.message || 'Não deu agora. Tente de novo.', 'erro');
    }
  }

  abrirEvento(e: Evento): void {
    abrirEventoDeFora(e, this.backend, this.router, this.envio);
  }


  abrirStories(): void {
    if (!this.dono || !this.storiesDono.length) return;
    const eu = this.sessao.pessoaId;
    this.storiesAbertos = this.storiesDono.map(s => ({
      id: s.id, title: this.dono!.nome, img: s.imagem, texto: s.texto, estilo: s.estilo,
      avatar: this.dono!.foto, emoji: this.dono!.emoji, criadoEm: s.criadoEm, meu: this.souDono,
    }));
    const i = this.storiesDono.findIndex(s => !s.vistos.includes(eu));
    this.inicioStories = i >= 0 ? i : 0;
  }

  marcarVisto(s: StoryItem): void {
    this.backend.verStory(String(s.id), this.sessao.pessoaId);
  }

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

  curtirDuplo(pub: Publicacao): void {
    if (!this.curti(pub)) this.curtir(pub);
    this.coracao = null;
    setTimeout(() => this.coracao = pub.id);
    setTimeout(() => this.coracao = null, 850);
  }

  trackEv = (_: number, e: Evento) => e.codigo;
}
