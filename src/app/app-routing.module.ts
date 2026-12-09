import { NgModule } from '@angular/core';
import { PreloadAllModules, RouterModule, Routes } from '@angular/router';

const routes: Routes = [
  // Home (apresentação do CONNECT)
  {
    path: '',
    pathMatch: 'full',
    loadChildren: () => import('./site/site.module').then(m => m.SiteModule)
  },
  // Mapa dos próximos eventos
  {
    path: 'mapa',
    loadChildren: () => import('./site/site-mapa.module').then(m => m.SiteMapaModule)
  },
  // Perfil da conta do público (fora de evento) + histórico de eventos
  {
    path: 'eu',
    loadChildren: () => import('./site/site-meu-perfil.module').then(m => m.SiteMeuPerfilModule)
  },
  // Quem a conta do público segue + avisos dos shows deles
  {
    path: 'seguindo',
    loadChildren: () => import('./site/site-seguindo.module').then(m => m.SiteSeguindoModule)
  },
  // Perfil público de artista / parceiro fora de evento
  {
    path: 'perfil',
    loadChildren: () => import('./site/site-perfil-conta.module').then(m => m.SitePerfilContaModule)
  },
  // Termos de uso e Política de privacidade
  {
    path: 'termos',
    data: { doc: 'termos' },
    loadChildren: () => import('./site/site-legal.module').then(m => m.SiteLegalModule)
  },
  {
    path: 'privacidade',
    data: { doc: 'privacidade' },
    loadChildren: () => import('./site/site-legal.module').then(m => m.SiteLegalModule)
  },
  // Painel administrativo
  {
    path: 'adm',
    loadChildren: () => import('./adm/adm.module').then(m => m.AdmModule)
  },
  // Público (quem está no evento)
  {
    path: 'evento',
    loadChildren: () => import('./publico/publico.module').then(m => m.PublicoPageModule)
  },
  // Organizador (artista, palestrante, comediante, parceiro)
  {
    path: '',
    loadChildren: () => import('./organizador/organizador.module').then(m => m.OrganizadorModule)
  },
  // endereço que não existe → home
  { path: '**', redirectTo: '' },
];

@NgModule({
  imports: [
    RouterModule.forRoot(routes, {
      preloadingStrategy: PreloadAllModules,
      // voltar bloqueado (ex.: sair do evento) devolve o histórico pro lugar certo
      canceledNavigationResolution: 'computed',
    })
  ],
  exports: [RouterModule]
})
export class AppRoutingModule { }
