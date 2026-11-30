import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { MapaEventosComponent } from './mapa-eventos/mapa-eventos.component';

/** Tela do mapa com os próximos eventos (/mapa). */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: MapaEventosComponent }])],
  declarations: [MapaEventosComponent],
})
export class SiteMapaModule { }
