/**
 * Redimensiona com qualidade: reduz pela metade em etapas (com suavização alta)
 * até chegar no tamanho final. Um drawImage direto de 4000px pra 320px serrilha
 * e borra — principalmente logos e textos.
 */
export function reduzirComQualidade(
  img: CanvasImageSource & { width: number; height: number },
  sx: number, sy: number, sw: number, sh: number,
  w: number, h: number,
): HTMLCanvasElement {
  let fonte: CanvasImageSource = img;
  let fx = sx, fy = sy, fw = sw, fh = sh;
  while (fw / 2 >= w && fh / 2 >= h) {
    const c = document.createElement('canvas');
    c.width = Math.round(fw / 2);
    c.height = Math.round(fh / 2);
    const cx = c.getContext('2d')!;
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(fonte, fx, fy, fw, fh, 0, 0, c.width, c.height);
    fonte = c; fx = 0; fy = 0; fw = c.width; fh = c.height;
  }
  const final = document.createElement('canvas');
  final.width = Math.max(1, Math.round(w));
  final.height = Math.max(1, Math.round(h));
  const ctx = final.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(fonte, fx, fy, fw, fh, 0, 0, final.width, final.height);
  return final;
}

/**
 * Reduz uma imagem escolhida pelo usuário e devolve como data URL (JPEG).
 * - quadrado: recorta o centro (avatares)
 * - senão: mantém a proporção, lado maior = maxLado (publicações)
 * Nunca aumenta a imagem (aumentar só borra).
 */
export function reduzirImagem(arquivo: File, maxLado = 800, quadrado = false, qualidade = 0.88): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = reject;
    leitor.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let canvas: HTMLCanvasElement;
        if (quadrado) {
          const corte = Math.min(img.width, img.height);
          const lado = Math.min(maxLado, corte);
          canvas = reduzirComQualidade(img, (img.width - corte) / 2, (img.height - corte) / 2, corte, corte, lado, lado);
        } else {
          const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
          canvas = reduzirComQualidade(img, 0, 0, img.width, img.height, img.width * escala, img.height * escala);
        }
        resolve(canvas.toDataURL('image/jpeg', qualidade));
      };
      img.src = leitor.result as string;
    };
    leitor.readAsDataURL(arquivo);
  });
}
