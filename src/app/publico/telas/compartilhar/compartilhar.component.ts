import { Component, OnInit, Renderer2 } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

import * as QRCode from 'qrcode';

import { BackendService } from '../../../core/backend.service';
import { TipoEvento } from '../../../core/modelos';


@Component({
    selector: 'app-compartilhar',
    templateUrl: './compartilhar.component.html',
    styleUrls: ['./compartilhar.component.scss'],
    standalone: false
})
export class CompartilharComponent implements OnInit {

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private renderer: Renderer2,
    private snackBar: MatSnackBar,
    private toastController: ToastController,
    private backend: BackendService
  ) { }

  idEvento: any;
  isInicioRoute: boolean = false;
  urlCompartilhar: any;
  qrCodeUrl: any;
  tipo: TipoEvento | '' = '';
  podeCompartilhar = typeof navigator !== 'undefined' && !!(navigator as any).share;

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      this.idEvento = params.get('id');
      this.tipo = this.backend.evento(this.idEvento)?.tipo || '';
    });
    this.urlCompartilhar = `${window.location.origin}/evento/${this.idEvento}/home`;
    this.criaQrcode();
  }

  criaQrcode() {
    QRCode.toDataURL(this.urlCompartilhar, { errorCorrectionLevel: 'H', margin: 1, width: 480 })
      .then((url: any) => {
        // Aqui você pode definir a URL do QR Code, por exemplo, para exibir no componente
        this.qrCodeUrl = url;
      })
      .catch((err: any) => {
        console.error('Erro ao gerar QR Code: ', err);
      });
  }

  async compartilhar() {
    try {
      await (navigator as any).share({
        title: 'CONNECT',
        text: `Bora? Entra no evento #${this.idEvento} no CONNECT!`,
        url: this.urlCompartilhar,
      });
    } catch {
      // usuário cancelou o compartilhamento
    }
  }

  copiarLink() {
    const link = this.urlCompartilhar;

    if (navigator.clipboard) {
      navigator.clipboard.writeText(link).then(async () => {
        const toast = await this.toastController.create({
          message: 'Link copiado para a área de transferência!',
          duration: 2500,
          position: 'top',
          buttons: [
            {
              text: 'Fechar',
              role: 'cancel'
            }
          ]
        });
        toast.present();
      }, (err) => {
        console.error('Erro ao copiar o link: ', err);
      });
    } else {
      // Alternativa para navegadores que não suportam navigator.clipboard
      this.copiarTextoFallback(link);
    }
  }

  async copiarTextoFallback(texto: string) {
    const textarea = document.createElement('textarea');
    textarea.value = texto;
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      const toast = await this.toastController.create({
        message: 'Link copiado para a área de transferência!',
        duration: 2500,
          position: 'top',
        buttons: [
          {
            text: 'Fechar',
            role: 'cancel'
          }
        ]
      });
      toast.present();
    } catch (err) {
      console.error('Erro ao copiar o texto manualmente: ', err);
    }
    document.body.removeChild(textarea);
  }

}
