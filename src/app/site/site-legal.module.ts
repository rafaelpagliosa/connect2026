import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';

import { CompartilhadoModule } from '../compartilhado/compartilhado.module';
import { LegalComponent } from './legal/legal.component';

/** Termos de uso e Política de privacidade (o tipo vem do "data" da rota). */
@NgModule({
  imports: [CompartilhadoModule, RouterModule.forChild([{ path: '', component: LegalComponent }])],
  declarations: [LegalComponent],
})
export class SiteLegalModule { }
