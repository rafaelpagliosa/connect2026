import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { MeuPerfilComponent } from './meu-perfil/meu-perfil.component';

/** Perfil da conta do público, fora de evento (/eu): editar + histórico de eventos. */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: MeuPerfilComponent }])],
  declarations: [MeuPerfilComponent],
})
export class SiteMeuPerfilModule { }
