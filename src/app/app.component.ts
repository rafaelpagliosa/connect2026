import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { NavegacaoService } from './core/navegacao.service';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { Platform, ToastController } from '@ionic/angular';
import { App } from '@capacitor/app';
import { filter } from 'rxjs/operators';

import { BackendService } from './core/backend.service';
import { AparenciaService } from './core/aparencia.service';
import { ligarCameraNativa } from './core/nativo';
import { ligarPuxarParaRecarregar } from './core/puxar-recarregar';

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
    standalone: false
})
export class AppComponent implements OnInit, OnDestroy {
  constructor(
    private router: Router,
    private titleService: Title,
    private backend: BackendService,
    private nav: NavegacaoService, // (começa a acompanhar a pilha de telas já na abertura)
    private toast: ToastController,
    private platform: Platform,
    private aparencia: AparenciaService
  ) { }

  /** Último aviso de recusa mostrado (pra não repetir o mesmo aviso em sequência). */
  private ultimaRecusa = { texto: '', em: 0 };

  theme: string | null = null;

  private tituloAtual = 'CONNECT';
  private timerSaudade: any;

  ngOnInit(): void {
    ligarCameraNativa();          // no APK: câmera/galeria nativas nos inputs de imagem
    ligarPuxarParaRecarregar();   // puxar a tela no topo pra recarregar
    this.voltarDoAndroid();       // botão voltar do celular dentro do evento

    // Aparência salva (tema, cor de destaque, tamanho do texto, animações). Padrão: escuro.
    this.aparencia.carregar();
    this.theme = document.body.classList.contains('light') ? 'light' : 'dark';

    // O banco recusou algo (anti-spam, evento encerrado, restringido…): avisa na tela
    this.backend.recusa$.subscribe(async texto => {
      const agora = Date.now();
      if (texto === this.ultimaRecusa.texto && agora - this.ultimaRecusa.em < 4000) return;
      this.ultimaRecusa = { texto, em: agora };
      const t = await this.toast.create({ message: texto, duration: 3500, position: 'top', icon: 'alert-circle-outline', color: 'dark' });
      await t.present();
    });

    // Título da aba muda conforme a tela: "Músicas · #10 · CONNECT"
    this.router.events
      .pipe(filter(e => e instanceof NavigationEnd))
      .subscribe(() => {
        this.atualizarTitulo();
      });
  }

  /**
   * Botão "voltar" do Android (no APK):
   *  - popup aberto → fecha o popup (deixa o padrão agir: ele consome a entrada do histórico)
   *  - qualquer tela DENTRO do evento → volta pra Home do evento
   *  - na Home do evento → minimiza o app (sair do evento é só pelo Perfil)
   *  - fora de evento → comportamento padrão
   */
  private voltarDoAndroid(): void {
    this.platform.backButton.subscribeWithPriority(10, proximo => {
      if (history.state?.cfPopup) return proximo();
      const m = this.router.url.split('?')[0].match(/^\/evento\/([^/]+)\/([^/]+)/);
      if (m && m[2] === 'mensagens' && /\/mensagens\/[^/]+$/.test(this.router.url.split('?')[0])) {
        this.nav.voltar(`/evento/${m[1]}/mensagens`);
        return;
      }
      if (m && m[1] !== 'inicio' && m[2] !== 'home') {
        this.nav.voltar(`/evento/${m[1]}/home`);
        return;
      }
      // na Home do evento: o voltar não sai do evento — minimiza o app (igual Instagram/WhatsApp)
      if (m && m[1] !== 'inicio' && m[2] === 'home') {
        App.minimizeApp().catch(() => proximo());
        return;
      }
      proximo();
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
    const marca = 'CONNECT';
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
