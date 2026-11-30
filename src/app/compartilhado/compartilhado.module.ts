import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { LogoComponent } from '../publico/estruturais/logo/logo.component';
import { TempoPipe } from './tempo.pipe';
import { RolagemSetasDirective } from './rolagem-setas.directive';
import { MapaLocalComponent } from './mapa-local/mapa-local.component';
import { SkeletonComponent } from './skeleton/skeleton.component';
import { ProporcaoDirective } from './proporcao.directive';
import { FechaNoVoltarDirective } from './fecha-no-voltar.directive';
import { ModalStoriesComponent } from '../publico/estruturais/modal-stories/modal-stories.component';

/** Peças usadas tanto pelo público quanto pela área do organizador. */
@NgModule({
  imports: [CommonModule, FormsModule, IonicModule],
  declarations: [LogoComponent, TempoPipe, ModalStoriesComponent, RolagemSetasDirective, MapaLocalComponent, SkeletonComponent, ProporcaoDirective, FechaNoVoltarDirective],
  exports: [CommonModule, FormsModule, IonicModule, LogoComponent, TempoPipe, ModalStoriesComponent, RolagemSetasDirective, MapaLocalComponent, SkeletonComponent, ProporcaoDirective, FechaNoVoltarDirective],
})
export class CompartilhadoModule { }
