import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';

import { OrgHeaderComponent } from './org-header/org-header.component';
import { EntrarComponent } from './entrar/entrar.component';
import { PainelComponent } from './painel/painel.component';
import { GerenciarComponent } from './gerenciar/gerenciar.component';
import { ContaPerfilComponent } from './conta-perfil/conta-perfil.component';
import { OrgFooterComponent } from './org-footer/org-footer.component';
import { NovaComponent } from './nova/nova.component';
import { NovoEventoComponent } from './novo-evento/novo-evento.component';
import { TelaoComponent } from './telao/telao.component';

const routes: Routes = [
  { path: 'conta', component: PainelComponent },              // meus eventos
  { path: 'conta/entrar', component: EntrarComponent },       // login / cadastro
  { path: 'conta/perfil', component: ContaPerfilComponent },  // meu perfil (estilo Instagram)
  { path: 'conta/nova', component: NovaComponent },           // nova publicação
  { path: 'conta/evento-novo', component: NovoEventoComponent }, // criar evento
  { path: 'conta/evento/:codigo', component: GerenciarComponent }, // gerenciar evento
  { path: 'telao/:codigo', component: TelaoComponent },       // telão (projetar no palco)
];

@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild(routes)],
  declarations: [
    OrgHeaderComponent,
    EntrarComponent,
    PainelComponent,
    GerenciarComponent,
    ContaPerfilComponent,
    OrgFooterComponent,
    NovaComponent,
    NovoEventoComponent,
    TelaoComponent,
  ],
})
export class OrganizadorModule { }
