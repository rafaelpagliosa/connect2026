/**
 * Monta uma imagem no formato de story do Instagram (1080×1920) a partir de
 * um story do CONNECT, com a marca e o evento — pra pessoa postar no Instagram.
 *
 * No celular abre o "compartilhar" do sistema (Instagram, salvar imagem…);
 * onde não dá (PC, ou http sem cadeado), baixa o arquivo.
 * No APK (Android): salva no aparelho (Pictures/CONNECT) e abre o compartilhar.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface DadosStoryInstagram {
  imagem: string;
  texto?: string;
  modo?: string;          // show | palestra | humor
  eventoTitulo?: string;
  eventoCodigo?: string;
  artista?: string;       // quem se apresenta (nome do dono do evento)
  local?: string;         // onde é o evento
  autor?: string;
}

const W = 1080;
const H = 1920;

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, erro) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // o Storage libera (CORS); sem isso o canvas não exporta
    img.onload = () => ok(img);
    img.onerror = () => erro(new Error('Não deu pra carregar a imagem.'));
    img.src = src;
  });
}

function retanguloRedondo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Quebra o texto em até `maxLinhas` linhas que cabem em `largura`. */
function quebrar(ctx: CanvasRenderingContext2D, texto: string, largura: number, maxLinhas: number): string[] {
  const palavras = texto.split(/\s+/);
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    const teste = atual ? atual + ' ' + p : p;
    if (ctx.measureText(teste).width > largura && atual) {
      linhas.push(atual);
      atual = p;
      if (linhas.length === maxLinhas) break;
    } else {
      atual = teste;
    }
  }
  if (linhas.length < maxLinhas && atual) linhas.push(atual);
  return linhas;
}

/** Símbolo das correntes (o mesmo do ícone do app). */
function carregarSimbolo(): Promise<HTMLImageElement | null> {
  return carregarImagem(new URL('assets/brand/icon.svg', document.baseURI).href).catch(() => null);
}

/** Corta o texto com "…" até caber na largura. */
function caber(ctx: CanvasRenderingContext2D, texto: string, largura: number): string {
  if (ctx.measureText(texto).width <= largura) return texto;
  let t = texto;
  while (t.length > 2 && ctx.measureText(t + '…').width > largura) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/** Escreve centralizado com espaço entre as letras. */
function textoEspacado(ctx: CanvasRenderingContext2D, texto: string, xCentro: number, y: number, espaco: number): void {
  const letras = [...texto];
  const total = letras.reduce((t, l) => t + ctx.measureText(l).width, 0) + espaco * (letras.length - 1);
  let x = xCentro - total / 2;
  const alinhamento = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const l of letras) {
    ctx.fillText(l, x, y);
    x += ctx.measureText(l).width + espaco;
  }
  ctx.textAlign = alinhamento;
}

export async function gerarStoryInstagram(d: DadosStoryInstagram): Promise<Blob> {
  // fontes da marca prontas antes de desenhar
  try {
    await Promise.all([
      (document as any).fonts?.load('120px Anton'),
      (document as any).fonts?.load('800 40px Inter'),
      (document as any).fonts?.load('600 40px Inter'),
    ]);
  } catch { }

  const [img, simbolo] = await Promise.all([carregarImagem(d.imagem), carregarSimbolo()]);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const CIANO = '#22C3EE';
  const temEvento = !!d.eventoCodigo;

  // 1) fundo: a própria foto desfocada e bem escura + véu pra leitura
  const escalaFundo = Math.max(W / img.width, H / img.height);
  ctx.filter = 'blur(60px) brightness(.38) saturate(1.3)';
  ctx.drawImage(img, (W - img.width * escalaFundo) / 2, (H - img.height * escalaFundo) / 2, img.width * escalaFundo, img.height * escalaFundo);
  ctx.filter = 'none';
  const veu = ctx.createLinearGradient(0, 0, 0, H);
  veu.addColorStop(0, 'rgba(0,0,0,.55)');
  veu.addColorStop(.35, 'rgba(0,0,0,.1)');
  veu.addColorStop(.7, 'rgba(0,0,0,.15)');
  veu.addColorStop(1, 'rgba(0,0,0,.7)');
  ctx.fillStyle = veu;
  ctx.fillRect(0, 0, W, H);

  // 2) topo: símbolo + CONNECT
  ctx.textBaseline = 'middle';
  ctx.font = '72px Anton, Impact, sans-serif';
  const wMarca = ctx.measureText('CONNECT').width;
  const tamSimb = simbolo ? 84 : 0;
  const folga = simbolo ? 20 : 0;
  const xMarca = (W - (tamSimb + folga + wMarca)) / 2;
  if (simbolo) ctx.drawImage(simbolo, xMarca, 150 - tamSimb / 2, tamSimb, tamSimb);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.fillText('CONNECT', xMarca + tamSimb + folga, 154);

  // 3) chamada: "EU TÔ CURTINDO" + nome do evento
  ctx.textAlign = 'center';
  ctx.fillStyle = CIANO;
  ctx.font = '800 38px Inter, system-ui, sans-serif';
  textoEspacado(ctx, temEvento ? 'EU TÔ CURTINDO' : 'EU TÔ NO CONNECT', W / 2, 290, 6);

  let yTitulo = 304;
  const titulo = (d.eventoTitulo || (temEvento ? '' : d.autor) || '').trim().toUpperCase();
  if (titulo) {
    ctx.fillStyle = '#fff';
    ctx.font = '92px Anton, Impact, sans-serif';
    const linhas = quebrar(ctx, titulo, 940, 2);
    if (linhas.join(' ').length < titulo.length) linhas[linhas.length - 1] += ' …';
    for (const l of linhas) {
      yTitulo += 100;
      ctx.fillText(caber(ctx, l, 940), W / 2, yTitulo);
    }
  }

  // com quem e onde: "com DJ Fulano" + 📍 local
  if (temEvento && d.artista?.trim()) {
    yTitulo += 82;
    ctx.font = '600 42px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.fillText(caber(ctx, `com ${d.artista.trim()}`, 920), W / 2, yTitulo);
  }
  if (temEvento && d.local?.trim()) {
    yTitulo += d.artista?.trim() ? 56 : 70;
    ctx.font = '500 36px Inter, system-ui, sans-serif';
    const textoLocal = caber(ctx, d.local.trim(), 860);
    const wl = ctx.measureText(textoLocal).width;
    const xPin = W / 2 - (wl + 40) / 2;
    // alfinete de mapa desenhado (emoji muda de celular pra celular)
    ctx.save();
    ctx.fillStyle = CIANO;
    ctx.beginPath();
    ctx.arc(xPin + 12, yTitulo - 6, 12, Math.PI, 0);
    ctx.lineTo(xPin + 12, yTitulo + 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0b0b0f';
    ctx.beginPath();
    ctx.arc(xPin + 12, yTitulo - 6, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.textAlign = 'left';
    ctx.fillText(textoLocal, xPin + 40, yTitulo);
    ctx.textAlign = 'center';
  }

  // 4) a foto num cartão, com a marca d'água do CONNECT
  const topoFoto = yTitulo + 90;
  const areaW = 920;
  const areaH = 1500 - topoFoto;
  const esc = Math.min(areaW / img.width, areaH / img.height);
  const fw = img.width * esc;
  const fh = img.height * esc;
  const fx = (W - fw) / 2;
  const fy = topoFoto + (areaH - fh) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)';
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 24;
  retanguloRedondo(ctx, fx, fy, fw, fh, 40);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();

  ctx.save();
  retanguloRedondo(ctx, fx, fy, fw, fh, 40);
  ctx.clip();
  ctx.drawImage(img, fx, fy, fw, fh);

  // marca d'água em diagonal, sutil, cobrindo a foto toda
  ctx.save();
  ctx.translate(fx + fw / 2, fy + fh / 2);
  ctx.rotate(-Math.PI / 7);
  ctx.font = '54px Anton, Impact, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,.1)';
  ctx.textAlign = 'center';
  const passoX = 400;
  const passoY = 170;
  const raio = Math.hypot(fw, fh) / 2 + passoX;
  for (let y = -raio, linha = 0; y < raio; y += passoY, linha++) {
    for (let x = -raio + (linha % 2) * (passoX / 2); x < raio; x += passoX) ctx.fillText('CONNECT', x, y);
  }
  ctx.restore();

  // selo no canto da foto: símbolo + CONNECT · #número
  const rodapeFoto = ctx.createLinearGradient(0, fy + fh - 200, 0, fy + fh);
  rodapeFoto.addColorStop(0, 'rgba(0,0,0,0)');
  rodapeFoto.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = rodapeFoto;
  ctx.fillRect(fx, fy + fh - 200, fw, 200);
  ctx.font = '40px Anton, Impact, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  const marcaFoto = temEvento ? `CONNECT · #${d.eventoCodigo}` : 'CONNECT';
  const xm = fx + fw - 34;
  const ym = fy + fh - 46;
  ctx.fillText(marcaFoto, xm, ym);
  if (simbolo) {
    ctx.globalAlpha = .9;
    ctx.drawImage(simbolo, xm - ctx.measureText(marcaFoto).width - 62, ym - 26, 50, 50);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // 5) legenda do story (se tiver), uma linha embaixo da foto
  ctx.textAlign = 'center';
  if (d.texto?.trim()) {
    ctx.font = '600 42px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText(caber(ctx, `“${d.texto.trim()}”`, 920), W / 2, 1560);
  }

  // 6) número do evento em destaque, pra quem viu conseguir entrar
  if (temEvento) {
    const codigo = String(d.eventoCodigo);
    ctx.font = '700 34px Inter, system-ui, sans-serif';
    const rotulo = 'EVENTO Nº';
    const wRot = ctx.measureText(rotulo).width;
    ctx.font = '76px Anton, Impact, sans-serif';
    const wNum = ctx.measureText(codigo).width;
    const wp = wRot + wNum + 24 + 100;
    const px = (W - wp) / 2;
    const py = 1620;
    retanguloRedondo(ctx, px, py, wp, 116, 58);
    ctx.fillStyle = CIANO;
    ctx.fill();
    ctx.fillStyle = '#04121a';
    ctx.textAlign = 'left';
    ctx.font = '700 34px Inter, system-ui, sans-serif';
    ctx.fillText(rotulo, px + 50, py + 60);
    ctx.font = '76px Anton, Impact, sans-serif';
    ctx.fillText(codigo, px + 50 + wRot + 24, py + 62);
    ctx.textAlign = 'center';
    ctx.font = '600 32px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillText('by CONNECT', W / 2, py + 180);
  } else {
    ctx.font = '600 34px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillText('Sua plateia no centro do evento', W / 2, 1700);
  }

  return new Promise((ok, erro) => {
    try {
      c.toBlob(b => (b ? ok(b) : erro(new Error('Não deu pra gerar a imagem.'))), 'image/jpeg', 0.92);
    } catch {
      erro(new Error('Essa imagem não pode ser exportada (origem bloqueada).'));
    }
  });
}

/**
 * Compartilha (celular: abre Instagram/salvar) ou baixa (PC).
 * Devolve 'compartilhado' | 'baixado' | 'cancelado'.
 */
export async function salvarOuCompartilhar(blob: Blob, nomeArquivo: string): Promise<'compartilhado' | 'baixado' | 'cancelado'> {
  if (Capacitor.isNativePlatform()) return salvarNoAparelho(blob, nomeArquivo);
  const arquivo = new File([blob], nomeArquivo, { type: blob.type });
  const nav = navigator as any;
  // só no celular (tela de toque): no PC o "compartilhar" abre a janela do sistema; lá é melhor baixar
  const celular = window.matchMedia?.('(pointer: coarse)').matches;
  if (celular && nav.canShare?.({ files: [arquivo] })) {
    try {
      await nav.share({ files: [arquivo], title: 'Meu story no CONNECT' });
      return 'compartilhado';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelado';
      // outro erro: cai no download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'baixado';
}

/** Blob → base64 (sem o "data:...;base64,"), que é o que o Filesystem grava. */
function paraBase64(blob: Blob): Promise<string> {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onerror = () => erro(new Error('Não deu pra preparar a imagem.'));
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.readAsDataURL(blob);
  });
}

/**
 * APK: o WebView do Android não baixa arquivo pelo <a download>.
 * Salva a imagem no aparelho (Pictures/CONNECT; se não der, Documentos/CONNECT)
 * e abre o compartilhar do sistema, pra já mandar pro Instagram.
 */
async function salvarNoAparelho(blob: Blob, nomeArquivo: string): Promise<'compartilhado' | 'baixado' | 'cancelado'> {
  const data = await paraBase64(blob);
  const nome = nomeArquivo.replace(/\.jpg$/i, '') + '-' + Date.now() + '.jpg';

  let uri = '';
  for (const destino of [
    { directory: Directory.ExternalStorage, path: `Pictures/CONNECT/${nome}` },
    { directory: Directory.Documents, path: `CONNECT/${nome}` },
    { directory: Directory.Cache, path: nome },
  ]) {
    try {
      uri = (await Filesystem.writeFile({ ...destino, data, recursive: true })).uri;
      break;
    } catch { /* tenta o próximo lugar */ }
  }
  if (!uri) throw new Error('Não deu pra salvar a imagem no celular.');

  try {
    await Share.share({ title: 'Meu story no CONNECT', files: [uri], dialogTitle: 'Postar no Instagram' });
  } catch {
    // fechou o compartilhar: tudo bem, a imagem já ficou salva
  }
  return 'baixado';
}
