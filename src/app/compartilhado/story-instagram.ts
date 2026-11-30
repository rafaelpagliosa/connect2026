/**
 * Monta uma imagem no formato de story do Instagram (1080×1920) a partir de
 * um story do CONNECT, com a marca e o evento — pra pessoa postar no Instagram.
 *
 * No celular abre o "compartilhar" do sistema (Instagram, salvar imagem…);
 * onde não dá (PC, ou http sem cadeado), baixa o arquivo.
 */

const SUFIXO: Record<string, string> = { show: 'FEST', palestra: 'TALK', humor: 'LOL' };

export interface DadosStoryInstagram {
  imagem: string;
  texto?: string;
  modo?: string;          // show | palestra | humor
  eventoTitulo?: string;
  eventoCodigo?: string;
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

export async function gerarStoryInstagram(d: DadosStoryInstagram): Promise<Blob> {
  // fontes da marca prontas antes de desenhar
  try {
    await Promise.all([
      (document as any).fonts?.load('120px Anton'),
      (document as any).fonts?.load('800 40px "Plus Jakarta Sans"'),
    ]);
  } catch { }

  const img = await carregarImagem(d.imagem);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // 1) fundo: a própria foto desfocada e escurecida
  const escalaFundo = Math.max(W / img.width, H / img.height);
  ctx.filter = 'blur(48px) brightness(.5) saturate(1.2)';
  ctx.drawImage(img, (W - img.width * escalaFundo) / 2, (H - img.height * escalaFundo) / 2, img.width * escalaFundo, img.height * escalaFundo);
  ctx.filter = 'none';

  // 2) foto inteira, num cartão com borda arredondada
  const areaW = 920;
  const areaH = 1180;
  const esc = Math.min(areaW / img.width, areaH / img.height);
  const fw = img.width * esc;
  const fh = img.height * esc;
  const fx = (W - fw) / 2;
  const fy = 330 + (areaH - fh) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  retanguloRedondo(ctx, fx, fy, fw, fh, 36);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
  ctx.save();
  retanguloRedondo(ctx, fx, fy, fw, fh, 36);
  ctx.clip();
  ctx.drawImage(img, fx, fy, fw, fh);
  ctx.restore();

  // 3) marca no topo: CONNECT + sufixo vazado (FEST/TALK/LOL)
  ctx.textBaseline = 'alphabetic';
  ctx.font = '120px Anton, Impact, sans-serif';
  const marca = 'CONNECT';
  const sufixo = SUFIXO[d.modo || ''] || '';
  const wMarca = ctx.measureText(marca).width;
  ctx.font = '84px Anton, Impact, sans-serif';
  const wSufixo = sufixo ? ctx.measureText(sufixo).width + 14 : 0;
  const x0 = (W - wMarca - wSufixo) / 2;
  ctx.font = '120px Anton, Impact, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(marca, x0, 230);
  if (sufixo) {
    ctx.font = '84px Anton, Impact, sans-serif';
    ctx.lineWidth = 3;
    const grad = ctx.createLinearGradient(x0 + wMarca, 0, x0 + wMarca + wSufixo, 0);
    grad.addColorStop(0, '#00c6ff');
    grad.addColorStop(1, '#7cff5b');
    ctx.strokeStyle = grad;
    ctx.strokeText(sufixo, x0 + wMarca + 14, 230);
  }

  // 4) texto do story (se tiver), embaixo da foto
  let yTexto = fy + fh + 70;
  if (d.texto?.trim()) {
    ctx.font = '700 46px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    for (const linha of quebrar(ctx, d.texto.trim(), 900, 2)) {
      ctx.fillText(linha, W / 2, yTexto);
      yTexto += 58;
    }
    ctx.textAlign = 'start';
  }

  // 5) selo do evento embaixo (#10 · Noite Eletrônica)
  const selo = d.eventoCodigo
    ? `#${d.eventoCodigo}${d.eventoTitulo ? ' · ' + d.eventoTitulo : ''}`
    : (d.autor ? `${d.autor} no CONNECT` : 'Bora interagir no CONNECT');
  ctx.font = '800 44px "Plus Jakarta Sans", system-ui, sans-serif';
  let textoSelo = selo;
  while (ctx.measureText(textoSelo).width > 860 && textoSelo.length > 4) textoSelo = textoSelo.slice(0, -2);
  if (textoSelo !== selo) textoSelo = textoSelo.trimEnd() + '…';
  const ws = ctx.measureText(textoSelo).width + 90;
  const sx = (W - ws) / 2;
  const sy = H - 250;
  const gradSelo = ctx.createLinearGradient(sx, 0, sx + ws, 0);
  gradSelo.addColorStop(0, '#00c6ff');
  gradSelo.addColorStop(1, '#7cff5b');
  retanguloRedondo(ctx, sx, sy, ws, 96, 48);
  ctx.fillStyle = gradSelo;
  ctx.fill();
  ctx.fillStyle = '#05060a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(textoSelo, W / 2, sy + 50);
  ctx.font = '600 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  ctx.fillText(d.eventoCodigo ? 'Entra pelo app CONNECT com esse número' : 'Sua plateia no centro do evento', W / 2, sy + 150);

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
