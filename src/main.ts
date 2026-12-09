import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';

// teste de dev (/adm → Configurações): ?ver-carregamento deixa a tela de abertura rodando sem iniciar o app
if (!new URLSearchParams(location.search).has('ver-carregamento')) {
  platformBrowserDynamic().bootstrapModule(AppModule)
    .catch(err => console.log(err));
}
