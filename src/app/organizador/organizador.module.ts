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
import { CompletarComponent } from './completar/completar.component';
import { NovaSenhaComponent } from './nova-senha/nova-senha.component';
import { DashboardComponent } from './dashboard/dashboard.component';
import { RelatorioEventoComponent } from './relatorio/relatorio-evento.component';
import { cadastroCompletoGuard } from '../core/cadastro.guard';

const routes: Routes = [
  // (área do organizador: quem não completou o cadastro vai pra "Complete seu cadastro")
  { path: 'conta', component: PainelComponent, canActivate: [cadastroCompletoGuard] },              // meus eventos
  { path: 'conta/dashboard', component: DashboardComponent, canActivate: [cadastroCompletoGuard] }, // números do artista
  { path: 'conta/entrar', component: EntrarComponent },       // login / cadastro
  { path: 'conta/nova-senha', component: NovaSenhaComponent },  // link "redefinir senha" do e-mail
  { path: 'conta/completar', component: CompletarComponent },  // cadastro completo (CPF, endereço…)
  { path: 'conta/perfil', component: ContaPerfilComponent, canActivate: [cadastroCompletoGuard] },  // meu perfil
  { path: 'conta/nova', component: NovaComponent, canActivate: [cadastroCompletoGuard] },           // nova publicação
  { path: 'conta/evento-novo', component: NovoEventoComponent, canActivate: [cadastroCompletoGuard] }, // criar evento
  { path: 'conta/evento/:codigo', component: GerenciarComponent, canActivate: [cadastroCompletoGuard] }, // gerenciar evento
  { path: 'telao/:codigo', component: TelaoComponent },       // telão (projetar no palco)
];

@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild(routes)],
  declarations: [
    RelatorioEventoComponent,
    OrgHeaderComponent,
    EntrarComponent,
    PainelComponent,
    GerenciarComponent,
    ContaPerfilComponent,
    OrgFooterComponent,
    NovaComponent,
    NovoEventoComponent,
    TelaoComponent,
    CompletarComponent,
    NovaSenhaComponent,
    DashboardComponent,
  ],
})
export class OrganizadorModule { }
