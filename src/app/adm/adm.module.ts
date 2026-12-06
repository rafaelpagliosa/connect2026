import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { AdmComponent } from './adm.component';
import { AdmMapaComponent } from './adm-mapa.component';

/** Painel administrativo (/adm). Quem não é admin só vê a tela de acesso. */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: AdmComponent }])],
  declarations: [AdmComponent, AdmMapaComponent],
})
export class AdmModule { }
