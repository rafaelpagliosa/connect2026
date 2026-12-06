import { Pipe, PipeTransform } from '@angular/core';

import { tempoRelativo } from '../core/modelos';

/** {{ criadoEm | tempo }} → "agora", "3 min", "2 h" */
@Pipe({
    name: 'tempo', pure: false,
    standalone: false
})
export class TempoPipe implements PipeTransform {
  transform(ts: number | null | undefined): string {
    return ts ? tempoRelativo(ts) : '';
  }
}
