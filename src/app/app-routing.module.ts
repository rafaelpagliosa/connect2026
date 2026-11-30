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
    RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules })
  ],
  exports: [RouterModule]
})
export class AppRoutingModule { }
