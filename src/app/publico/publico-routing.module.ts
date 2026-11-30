import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { ArtistaComponent } from './telas/artista/artista.component';
import { ComentariosComponent } from './telas/comentarios/comentarios.component';
import { InicioComponent } from './telas/inicio/inicio.component';
import { HomeComponent } from './telas/home/home.component';
import { SobreComponent } from './telas/sobre/sobre.component';
import { MusicasComponent } from './telas/musicas/musicas.component';
import { FotosComponent } from './telas/fotos/fotos.component';
import { CompartilharComponent } from './telas/compartilhar/compartilhar.component';
import { MesasComponent } from './telas/mesas/mesas.component';
import { PerfilComponent } from './telas/perfil/perfil.component';
import { ChatComponent } from './telas/chat/chat.component';
import { EnquetesComponent } from './telas/enquetes/enquetes.component';
import { ReacoesComponent } from './telas/reacoes/reacoes.component';
import { TemasComponent } from './telas/temas/temas.component';


const routes: Routes = [
  { path: '', component: InicioComponent },
  { path: 'inicio', component: InicioComponent },

  // comuns
  { path: ':id/home', component: HomeComponent },
  { path: ':id/artista', component: ArtistaComponent }, // perfil de quem comanda o evento
  { path: ':id/perfil', component: PerfilComponent },
  { path: ':id/sobre', component: SobreComponent },
  { path: ':id/compartilhar', component: CompartilharComponent },
  { path: ':id/mesas', component: MesasComponent },

  // show
  { path: ':id/comentarios', component: ComentariosComponent },
  { path: ':id/musicas', component: MusicasComponent },
  { path: ':id/fotos', component: FotosComponent },

  // palestra
  { path: ':id/chat', component: ChatComponent },
  { path: ':id/enquetes', component: EnquetesComponent },

  // humor
  { path: ':id/reacoes', component: ReacoesComponent },
  { path: ':id/temas', component: TemasComponent },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class PublicoPageRoutingModule { }
