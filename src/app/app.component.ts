import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { NavegacaoService } from './core/navegacao.service';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';
import { filter } from 'rxjs/operators';

import { BackendService } from './core/backend.service';
import { SUFIXO_MODO } from './publico/estruturais/logo/logo.component';

/** Nome de cada tela no título da aba. */
const TITULOS: Record<string, string> = {
  inicio: 'Bora pro rolê?',
  home: 'Ao vivo',
  comentarios: 'Recados',
  mesas: 'Mesas',
  musicas: 'Músicas',
  fotos: 'Fotos',
  artista: 'Artista da noite',
  compartilhar: 'Chama a galera',
  sobre: 'Sobre',
  perfil: 'Seu perfil',
  adm: 'Administração',
  termos: 'Termos de uso',
  privacidade: 'Privacidade',
};

/** Mensagens que alternam no título quando a pessoa sai da aba. */
const SAUDADE = ['Volta pro rolê!', 'A festa continua…', 'O show tá rolando…'];

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
})
export class AppComponent implements OnInit, OnDestroy {
  constructor(
    private router: Router,
    private titleService: Title,
    private backend: BackendService,
    private nav: NavegacaoService, // (começa a acompanhar a pilha de telas já na abertura)
    private toast: ToastController
  ) { }

  /** Último aviso de recusa mostrado (pra não repetir o mesmo aviso em sequência). */
  private ultimaRecusa = { texto: '', em: 0 };

  theme: string | null = null;

  private tituloAtual = 'CONNECT';
  private timerSaudade: any;

  ngOnInit(): void {
    // Padrão é o modo escuro (cara de festa); a escolha do usuário fica salva.
    try {
      this.theme = localStorage.getItem('theme') || 'dark';
    } catch {
      this.theme = 'dark';
    }
    document.body.classList.remove('dark', 'light');
    document.body.classList.add(this.theme);

    // O banco recusou algo (anti-spam, evento encerrado, restringido…): avisa na tela
    this.backend.recusa$.subscribe(async texto => {
      const agora = Date.now();
      if (texto === this.ultimaRecusa.texto && agora - this.ultimaRecusa.em < 4000) return;
      this.ultimaRecusa = { texto, em: agora };
      const t = await this.toast.create({ message: texto, duration: 3500, position: 'top', icon: 'alert-circle-outline', color: 'dark' });
      await t.present();
    });

    // Título da aba muda conforme a tela: "Músicas · #10 · CONNECTfest"
    this.router.events
      .pipe(filter(e => e instanceof NavigationEnd))
      .subscribe(() => {
        this.atualizarTitulo();
      });
  }

  ngOnDestroy(): void {
    clearInterval(this.timerSaudade);
  }

  private atualizarTitulo(): void {
    const partes = this.router.url.split('?')[0].split('/').filter(Boolean); // ['evento', '10', 'musicas']
    if (partes[0] === 'telao') {
      this.tituloAtual = `Telão · #${partes[1] || ''} · CONNECT`;
      if (!document.hidden) this.titleService.setTitle(this.tituloAtual);
      return;
    }
    const tela = partes[partes.length - 1] || 'inicio';
    const idEvento = partes.length === 3 ? partes[1] : null;

    const nome = TITULOS[tela];
    const tipo = idEvento ? this.backend.evento(idEvento)?.tipo : undefined;
    const marca = 'CONNECT' + (tipo ? SUFIXO_MODO[tipo].toLowerCase() : '');
    this.tituloAtual = [nome, idEvento && `#${idEvento}`, marca].filter(Boolean).join(' · ');

    if (!document.hidden) {
      this.titleService.setTitle(this.tituloAtual);
    }
  }

  // Saiu da aba: o título fica chamando de volta. Voltou: restaura.
  @HostListener('document:visibilitychange')
  aoTrocarDeAba(): void {
    clearInterval(this.timerSaudade);

    if (document.hidden) {
      let i = 0;
      this.titleService.setTitle(SAUDADE[0]);
      this.timerSaudade = setInterval(() => {
        i = (i + 1) % SAUDADE.length;
        this.titleService.setTitle(SAUDADE[i]);
      }, 2000);
    } else {
      this.titleService.setTitle(this.tituloAtual);
    }
  }

}
