/**
 * Reduz uma imagem escolhida pelo usuário e devolve como data URL (JPEG).
 * - quadrado: recorta o centro (avatares)
 * - senão: mantém a proporção, lado maior = maxLado (publicações)
 * No backend real isso vira upload pro storage (S3 etc.) e volta uma URL.
 */
export function reduzirImagem(arquivo: File, maxLado = 800, quadrado = false, qualidade = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = reject;
    leitor.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d')!;
        if (quadrado) {
          const corte = Math.min(img.width, img.height);
          canvas.width = canvas.height = maxLado;
          ctx.drawImage(img, (img.width - corte) / 2, (img.height - corte) / 2, corte, corte, 0, 0, maxLado, maxLado);
        } else {
          const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
          canvas.width = Math.round(img.width * escala);
          canvas.height = Math.round(img.height * escala);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
        resolve(canvas.toDataURL('image/jpeg', qualidade));
      };
      img.src = leitor.result as string;
    };
    leitor.readAsDataURL(arquivo);
  });
}
