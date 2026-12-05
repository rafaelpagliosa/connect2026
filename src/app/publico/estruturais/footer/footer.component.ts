import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavegacaoService } from '../../../core/navegacao.service';
import { Subscription } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';

import { BackendService } from '../../../core/backend.service';
import { RECURSO_DA_ROTA, TipoEvento, recursoLigado } from '../../../core/modelos';
import { Perfil, PerfilService } from '../../services/perfil.service';

/** Abas da barra de baixo para cada tipo de evento (o Perfil é fixo no fim). */
const ABAS: Record<TipoEvento, { rota: string; icone: string; label: string }[]> = {
  show: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'comentarios', icone: 'chatbubble-ellipses', label: 'Recados' },
    { rota: 'fotos', icone: 'add-circle', label: 'Fotos' },
    { rota: 'musicas', icone: 'musical-notes', label: 'Músicas' },
  ],
  palestra: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'chat', icone: 'chatbubbles', label: 'Chat' },
    { rota: 'enquetes', icone: 'stats-chart', label: 'Enquetes' },
  ],
  humor: [
    { rota: 'home', icone: 'home', label: 'Início' },
    { rota: 'reacoes', icone: 'happy', label: 'Reações' },
    { rota: 'temas', icone: 'bulb', label: 'Temas' },
  ],
};

/**
 * Barra de navegação estilo Instagram (só ícones; o ativo fica preenchido).
 * Fica travada embaixo, fora da área que rola.
 * O último item é o Perfil (foto/emoji da pessoa) e leva pra página de perfil.
 */
@Component({
  selector: 'app-footer',
  templateUrl: './footer.component.html',
  styleUrls: ['./footer.component.scss'],
})
export class FooterComponent implements OnInit, OnDestroy {

  /** Tipo do evento (o logo da barra lateral do PC ganha FEST/TALK/LOL). */
  get tipo(): TipoEvento | '' {
    return this.backend.evento(this.idEvento)?.tipo || '';
  }

  constructor(
    private router: Router,
    private nav: NavegacaoService,
    private route: ActivatedRoute,
    private perfilService: PerfilService,
    private backend: BackendService
  ) { }

  currentRoute: any;
  idEvento: any;
  perfil: Perfil | null = null;
  private sub?: Subscription;

  itens = ABAS.show;

  // Telas que "moram" dentro do Perfil (deixa o avatar marcado)
  private rotasDoPerfil = ['perfil', 'mesas', 'artista', 'sobre', 'compartilhar'];

  ngOnInit(): void {
    const segments = this.router.url.split('?')[0].split('/');
    this.currentRoute = segments.length > 1 ? segments[segments.length - 1] : '';

    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
      this.perfil = this.perfilService.obter(this.idEvento);
      const ev = this.backend.evento(this.idEvento);
      // aba de recurso que o dono desligou não aparece
      this.itens = ABAS[ev?.tipo || 'show'].filter(i => !RECURSO_DA_ROTA[i.rota] || recursoLigado(ev, RECURSO_DA_ROTA[i.rota]!));
    });

    // trocou foto/emoji/nome no perfil: atualiza o avatar da barra
    this.sub = this.perfilService.mudou.subscribe(() => {
      this.perfil = this.perfilService.obter(this.idEvento);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  get perfilAtivo(): boolean {
    return this.rotasDoPerfil.includes(this.currentRoute);
  }

  get inicial(): string {
    return (this.perfil?.nome || '').trim().charAt(0) || '?';
  }

  roteamento(rota: string) {
    // aba → aba não empilha; o voltar de qualquer aba leva pra Home do evento
    this.nav.aba(`/evento/${this.idEvento}/${rota}`, `/evento/${this.idEvento}/home`);
  }

}
