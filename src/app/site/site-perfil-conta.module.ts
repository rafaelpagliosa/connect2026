import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { PerfilContaComponent } from './perfil-conta/perfil-conta.component';

/** /perfil/:id — perfil público de artista/parceiro fora de evento. */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: ':id', component: PerfilContaComponent }])],
  declarations: [PerfilContaComponent],
})
export class SitePerfilContaModule { }
