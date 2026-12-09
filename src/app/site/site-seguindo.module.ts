import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { SeguindoComponent } from './seguindo/seguindo.component';

/** Conta do público (/seguindo): avisos dos shows de quem a pessoa segue + lista de quem ela segue. */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: SeguindoComponent }])],
  declarations: [SeguindoComponent],
})
export class SiteSeguindoModule { }
