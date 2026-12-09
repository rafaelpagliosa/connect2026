import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';

export type PapelAjuda = 'publico' | 'artista' | 'parceiro';

interface ItemAjuda { icone: string; titulo: string; texto: string; }
interface SecaoAjuda { id: PapelAjuda; icone: string; titulo: string; sub: string; itens: ItemAjuda[]; }

/**
 * Ajuda: o que é o CONNECT e o que dá pra fazer — só a parte de quem está vendo
 * (público, artista ou parceiro; um não vê o que o outro faz).
 */
@Component({
  selector: 'app-ajuda',
  standalone: false,
  templateUrl: './ajuda.component.html',
  styleUrls: ['./ajuda.component.scss'],
})
export class AjudaComponent implements OnInit, OnDestroy {

  constructor(private el: ElementRef<HTMLElement>) { }

  // vai pro <body>: dentro da página do Ionic (contain/transform) a rolagem por gesto não funciona
  ngOnInit(): void {
    document.body.appendChild(this.el.nativeElement);
  }

  ngOnDestroy(): void {
    this.el.nativeElement.remove();
  }

  @Input() papel: PapelAjuda = 'publico';
  @Output() fechar = new EventEmitter<void>();


  readonly secoes: SecaoAjuda[] = [
    {
      id: 'publico', icone: 'people', titulo: 'Para quem vai ao evento', sub: 'O público: você na mesa, no show, na palestra',
      itens: [
        { icone: 'qr-code', titulo: 'Entrar no evento', texto: 'Escaneie o QR code do telão ou do cartaz, ou digite o número do evento. Com conta, seu nome e sua idade já ficam salvos: nos próximos eventos só falta a mesa.' },
        { icone: 'musical-notes', titulo: 'Pedir música', texto: 'Peça a música que você quer ouvir e dê "hype" nos pedidos da galera. O artista vê a fila ao vivo e escolhe o que toca.' },
        { icone: 'chatbubble-ellipses', titulo: 'Recados', texto: 'Mande um salve pro artista ou pras outras mesas. Os recados podem aparecer no telão. Dá pra curtir e responder.' },
        { icone: 'camera', titulo: 'Fotos', texto: 'Suas fotos do evento viram stories e podem passar no telão e na capa do evento.' },
        { icone: 'gift', titulo: 'Presentes e reações', texto: 'Mande presentes e reações que aparecem no telão na hora. Na palestra tem chat e enquetes; no humor, risadas e temas pras piadas.' },
        { icone: 'restaurant', titulo: 'Mesas e garçom', texto: 'Veja quem está em cada mesa no mapa das mesas e chame o garçom direto pelo app (quando o bar usa).' },
        { icone: 'paper-plane', titulo: 'Mensagens', texto: 'Converse no privado com a galera do evento e com o estabelecimento parceiro (se ele aceitar mensagens).' },
        { icone: 'heart', titulo: 'Seguir', texto: 'Siga artistas e bares. Em "Seguindo" você recebe aviso quando eles marcam evento, quando é hoje e quando estão ao vivo.' },
        { icone: 'map', titulo: 'Mapa', texto: 'Veja os próximos eventos perto de você.' },
        { icone: 'ribbon', titulo: 'Perfil e selos', texto: 'Seu perfil guarda os eventos que você foi. Quanto mais você participa, maior o seu selo (bronze, prata, ouro…).' },
        { icone: 'flag', titulo: 'Segurança', texto: 'Denuncie qualquer coisa errada pela bandeirinha e bloqueie quem incomodar. Moderadores cuidam do evento ao vivo.' },
      ],
    },
    {
      id: 'artista', icone: 'mic', titulo: 'Para quem comanda o evento', sub: 'Artista, palestrante ou comediante',
      itens: [
        { icone: 'add-circle', titulo: 'Criar evento', texto: 'Escolha o tipo (show, palestra ou humor), nome, local, data e capa. O evento ganha um número e um QR code pra galera entrar.' },
        { icone: 'home', titulo: 'Painel do evento', texto: 'Na Home você vê os stories, os números ao vivo, as músicas e o feed do jeito que o público vê.' },
        { icone: 'musical-notes', titulo: 'Pedidos e recados', texto: 'Toque, pule ou recuse os pedidos de música. Nos recados você curte, responde e fixa as mensagens.' },
        { icone: 'tv', titulo: 'Telão', texto: 'Abra o telão numa TV ou projetor. Em "Personalizar o telão" você escolhe fundo, recados no canto, música tocando, fotos, presentes e QR code.' },
        { icone: 'options', titulo: 'Recursos do evento', texto: 'Ligue e desligue o que o público pode usar: pedidos, recados, fotos, mesas, chat, enquetes e mais.' },
        { icone: 'shield-checkmark', titulo: 'Moderação', texto: 'Escolha moderadores da galera pra apagar o que for errado e silenciar quem passar do ponto. Tudo fica registrado.' },
        { icone: 'storefront', titulo: 'Parceiros', texto: 'Adicione o bar ou a casa como parceiro: ele aparece no evento, ajuda a moderar e vê o relatório dele.' },
        { icone: 'images', titulo: 'Publicações e stories', texto: 'Poste fotos e stories no seu perfil. Quem te segue vê, e o feed do evento mostra pra quem está lá.' },
        { icone: 'stats-chart', titulo: 'Dashboard e relatório', texto: 'Acompanhe público, pico, interações e seguidores. No fim, o relatório do evento sai pronto pra compartilhar.' },
        { icone: 'flag', titulo: 'Finalizar', texto: 'Ao finalizar, pedidos, recados e fotos fecham. A galera ainda vê o feed. Dá pra reabrir depois.' },
      ],
    },
    {
      id: 'parceiro', icone: 'storefront', titulo: 'Para o estabelecimento parceiro', sub: 'Bar, casa de show, restaurante',
      itens: [
        { icone: 'home', titulo: 'Home do evento', texto: 'Quando um artista te adiciona como parceiro, o evento aparece pra você com stories, números (pessoas, mesas, chamados) e o feed.' },
        { icone: 'restaurant', titulo: 'Garçom e mesas', texto: 'Receba os chamados do garçom de cada mesa e veja o mapa das mesas ocupadas.' },
        { icone: 'chatbubble-ellipses', titulo: 'Recados', texto: 'Fale com a galera no mural, curta e responda os recados. Sua mensagem aparece com a tag "Parceiro".' },
        { icone: 'megaphone', titulo: 'Publicar e promoções', texto: 'Poste stories e promoções do seu estabelecimento pra quem está no evento.' },
        { icone: 'paper-plane', titulo: 'Conversas', texto: 'Converse com a equipe do evento e, se quiser, receba mensagens do público. Você liga e desliga isso.' },
        { icone: 'shield-checkmark', titulo: 'Moderação', texto: 'Você também modera: apaga recados, tira fotos do ar e silencia quem passar do ponto. O escudo no topo abre o registro.' },
        { icone: 'stats-chart', titulo: 'Relatório e dashboard', texto: 'Veja quantas pessoas foram aos eventos CONNECT no seu estabelecimento, visualizações, curtidas e seguidores.' },
      ],
    },
  ];

  /** Só a parte de quem está vendo (o público não vê o que o artista/parceiro faz). */
  get secao(): SecaoAjuda {
    return this.secoes.find(x => x.id === this.papel) || this.secoes[0];
  }
}
