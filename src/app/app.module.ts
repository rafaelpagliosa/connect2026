import { APP_INITIALIZER, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { RouteReuseStrategy } from '@angular/router';
import { IonicModule, IonicRouteStrategy, ToastController } from '@ionic/angular';
import { HttpClientModule } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

import { MatIconModule } from '@angular/material/icon';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialogModule } from '@angular/material/dialog';


import { AppComponent } from './app.component';
import { AppRoutingModule } from './app-routing.module';
import { BackendService } from './core/backend.service';
import { iniciarApp } from './core/inicializacao';
import { AvisosToastController } from './core/avisos-toast';
import { ContaPublicoComponent } from './core/conta-publico/conta-publico.component';
import { CompartilhadoModule } from './compartilhado/compartilhado.module';
import { SessaoService } from './core/sessao.service';
import { SupabaseService } from './core/supabase.service';


@NgModule({
  declarations: [
    AppComponent,
    ContaPublicoComponent,
  ],
  imports: [
    BrowserModule,
    IonicModule.forRoot(),
    AppRoutingModule,
    HttpClientModule,
    FormsModule,
    MatIconModule,
    MatSnackBarModule,
    MatDialogModule,
    CompartilhadoModule, // (a gaveta de conta usa o appFechaNoVoltar)
  ],
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    // todos os toasts com o mesmo visual (sucesso / erro / aviso)
    { provide: ToastController, useClass: AvisosToastController },
    // antes do app aparecer: login anônimo no Supabase
    { provide: APP_INITIALIZER, useFactory: iniciarApp, deps: [SupabaseService, BackendService], multi: true },
  ],
  bootstrap: [AppComponent],
})
export class AppModule { }
