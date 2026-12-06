import { PerfilPessoaComponent } from './estruturais/perfil-pessoa/perfil-pessoa.component';
import { MensagensComponent } from './telas/mensagens/mensagens.component';
import { NgModule } from '@angular/core';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { PublicoPageRoutingModule } from './publico-routing.module';

// Telas — comuns a todos os eventos
import { InicioComponent } from './telas/inicio/inicio.component';
import { HomeComponent } from './telas/home/home.component';
import { ArtistaComponent } from './telas/artista/artista.component';
import { PerfilComponent } from './telas/perfil/perfil.component';
import { SobreComponent } from './telas/sobre/sobre.component';
import { ConfiguracoesComponent } from './telas/configuracoes/configuracoes.component';
import { CompartilharComponent } from './telas/compartilhar/compartilhar.component';
import { MesasComponent } from './telas/mesas/mesas.component';

// Telas — show
import { ComentariosComponent } from './telas/comentarios/comentarios.component';
import { MusicasComponent } from './telas/musicas/musicas.component';
import { FotosComponent } from './telas/fotos/fotos.component';

// Telas — palestra
import { ChatComponent } from './telas/chat/chat.component';
import { EnquetesComponent } from './telas/enquetes/enquetes.component';

// Telas — humor
import { ReacoesComponent } from './telas/reacoes/reacoes.component';
import { TemasComponent } from './telas/temas/temas.component';

// Estruturais
import { CarregamentoComponent } from './estruturais/carregamento/carregamento.component';
import { FooterComponent } from './estruturais/footer/footer.component';
import { HeaderComponent } from './estruturais/header/header.component';
import { PresentesComponent } from './estruturais/presentes/presentes.component';
import { PresenteFlutuanteComponent } from './estruturais/presente-flutuante/presente-flutuante.component';
import { EsperaJogoComponent } from './estruturais/espera-jogo/espera-jogo.component';
import { ReacoesAoVivoComponent } from './estruturais/reacoes-ao-vivo/reacoes-ao-vivo.component';
import { RespostaRapidaComponent } from './estruturais/resposta-rapida/resposta-rapida.component';

import { JoguinhosComponent } from './estruturais/joguinhos/joguinhos.component';
@NgModule({
  imports: [
    CompartilhadoModule,
    PublicoPageRoutingModule,
  ],
  declarations: [
    JoguinhosComponent,
    InicioComponent,
    HomeComponent,
    ArtistaComponent,
    PerfilComponent,
    SobreComponent,
    ConfiguracoesComponent,
    CompartilharComponent,
    MesasComponent,
    ComentariosComponent,
    MusicasComponent,
    FotosComponent,
    ChatComponent,
    EnquetesComponent,
    ReacoesComponent,
    TemasComponent,
    CarregamentoComponent,
    FooterComponent,
    HeaderComponent,
    PresentesComponent,
    PresenteFlutuanteComponent,
    ReacoesAoVivoComponent,
    EsperaJogoComponent,
    RespostaRapidaComponent,
    PerfilPessoaComponent,
    MensagensComponent,
  ],
})
export class PublicoPageModule { }
