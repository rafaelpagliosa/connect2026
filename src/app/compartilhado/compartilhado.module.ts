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
import { VistoNaTelaDirective } from './visto-na-tela.directive';
import { FechaNoVoltarDirective } from './fecha-no-voltar.directive';
import { LeitorQrComponent } from './leitor-qr/leitor-qr.component';
import { SemaforoComponent, SemaforoEscolhaComponent } from './semaforo/semaforo.component';
import { OnlineComponent } from './semaforo/online.component';
import { ModalStoriesComponent } from '../publico/estruturais/modal-stories/modal-stories.component';
import { StoryArteComponent } from './story-arte/story-arte.component';
import { ReacoesComponent } from './reacoes/reacoes.component';
import { SeloComponent } from './selo/selo.component';
import { ModerarComponent } from './moderar/moderar.component';
import { PainelModeradorComponent } from './painel-moderador/painel-moderador.component';
import { MenuContaComponent } from './menu-conta/menu-conta.component';
import { AjudaComponent } from './ajuda/ajuda.component';

/** Peças usadas tanto pelo público quanto pela área do organizador. */
import { EditorFotoComponent } from './editor-foto/editor-foto.component';
import { EnvioComponent } from './envio/envio.component';
import { LetraComponent } from './letra/letra.component';
import { DenunciarComponent } from './denunciar/denunciar.component';
@NgModule({
  imports: [CommonModule, FormsModule, IonicModule],
  declarations: [
    VistoNaTelaDirective, LogoComponent, TempoPipe, ModalStoriesComponent, RolagemSetasDirective, MapaLocalComponent, SkeletonComponent, ProporcaoDirective, FechaNoVoltarDirective, LeitorQrComponent, SemaforoComponent, SemaforoEscolhaComponent, OnlineComponent, StoryArteComponent, ReacoesComponent, SeloComponent, EditorFotoComponent, EnvioComponent, LetraComponent, DenunciarComponent, ModerarComponent, PainelModeradorComponent, MenuContaComponent, AjudaComponent],
  exports: [
    VistoNaTelaDirective, CommonModule, FormsModule, IonicModule, LogoComponent, TempoPipe, ModalStoriesComponent, RolagemSetasDirective, MapaLocalComponent, SkeletonComponent, ProporcaoDirective, FechaNoVoltarDirective, LeitorQrComponent, SemaforoComponent, SemaforoEscolhaComponent, OnlineComponent, StoryArteComponent, ReacoesComponent, SeloComponent, EditorFotoComponent, EnvioComponent, LetraComponent, DenunciarComponent, ModerarComponent, PainelModeradorComponent, MenuContaComponent, AjudaComponent],
})
export class CompartilhadoModule { }
