import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { HomeSiteComponent } from './home-site/home-site.component';
import { JogoComponent } from './jogo/jogo.component';

/** Página inicial do CONNECT (apresentação do produto). */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: HomeSiteComponent }])],
  declarations: [HomeSiteComponent, JogoComponent],
})
export class SiteModule { }
