import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { ArtistaComponent } from './telas/artista/artista.component';
import { ComentariosComponent } from './telas/comentarios/comentarios.component';
import { InicioComponent } from './telas/inicio/inicio.component';
import { HomeComponent } from './telas/home/home.component';
import { SobreComponent } from './telas/sobre/sobre.component';
import { ConfiguracoesComponent } from './telas/configuracoes/configuracoes.component';
import { MusicasComponent } from './telas/musicas/musicas.component';
import { FotosComponent } from './telas/fotos/fotos.component';
import { CompartilharComponent } from './telas/compartilhar/compartilhar.component';
import { MesasComponent } from './telas/mesas/mesas.component';
import { PerfilComponent } from './telas/perfil/perfil.component';
import { ChatComponent } from './telas/chat/chat.component';
import { EnquetesComponent } from './telas/enquetes/enquetes.component';
import { ReacoesComponent } from './telas/reacoes/reacoes.component';
import { TemasComponent } from './telas/temas/temas.component';
import { MensagensComponent } from './telas/mensagens/mensagens.component';
import { ficarNoEvento } from './ficar-no-evento.guard';
import { recursoLigadoGuard } from './recurso-ligado.guard';


// dentro do evento, o "voltar" não tira a pessoa do evento (só "Sair do evento" no Perfil)
const routes: Routes = [
  { path: '', component: InicioComponent },
  { path: 'inicio', component: InicioComponent },

  // comuns
  { path: ':id/home', component: HomeComponent, canDeactivate: [ficarNoEvento] },
  { path: ':id/artista', component: ArtistaComponent, canDeactivate: [ficarNoEvento] }, // perfil de quem comanda o evento
  { path: ':id/perfil', component: PerfilComponent, canDeactivate: [ficarNoEvento] },
  { path: ':id/sobre', component: SobreComponent, canDeactivate: [ficarNoEvento] },
  { path: ':id/configuracoes', component: ConfiguracoesComponent, canDeactivate: [ficarNoEvento] },
  { path: ':id/compartilhar', component: CompartilharComponent, canDeactivate: [ficarNoEvento] },
  { path: ':id/mesas', component: MesasComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },

  // show
  { path: ':id/comentarios', component: ComentariosComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
  { path: ':id/musicas', component: MusicasComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
  { path: ':id/fotos', component: FotosComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },

  // palestra
  { path: ':id/chat', component: ChatComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
  { path: ':id/enquetes', component: EnquetesComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },

  // mensagens privadas (qualquer tipo de evento)
  { path: ':id/mensagens', component: MensagensComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
  { path: ':id/mensagens/:pessoa', component: MensagensComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },

  // humor
  { path: ':id/reacoes', component: ReacoesComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
  { path: ':id/temas', component: TemasComponent, canActivate: [recursoLigadoGuard], canDeactivate: [ficarNoEvento] },
];


@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class PublicoPageRoutingModule { }
