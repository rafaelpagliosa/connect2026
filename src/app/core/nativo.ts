import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';

/**
 * No APK (Android), o <input type="file"> de imagem não abre a câmera direito
 * dentro do WebView. Aqui a gente intercepta o clique em QUALQUER input de imagem
 * do app e usa a câmera/galeria nativa (plugin @capacitor/camera); a foto volta
 * pro mesmo input como se tivesse sido escolhida normalmente — as telas não mudam.
 *
 *  - input com capture  → abre direto a câmera
 *  - input sem capture  → pergunta: tirar foto ou escolher da galeria
 */
export function ligarCameraNativa(): void {
  if (!Capacitor.isNativePlatform()) return;

  document.addEventListener('click', async ev => {
    const input = ev.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'file' || !/image/.test(input.accept || '')) return;
    ev.preventDefault();
    ev.stopPropagation();

    try {
      const foto = await Camera.getPhoto({
        resultType: CameraResultType.DataUrl,
        source: input.hasAttribute('capture') ? CameraSource.Camera : CameraSource.Prompt,
        quality: 85,
        width: 1600,
        correctOrientation: true,
        promptLabelHeader: 'Foto',
        promptLabelPhoto: 'Escolher da galeria',
        promptLabelPicture: 'Tirar foto',
        promptLabelCancel: 'Cancelar',
      });
      if (!foto.dataUrl) return;
      const blob = await (await fetch(foto.dataUrl)).blob();
      const arquivo = new File([blob], `foto.${foto.format || 'jpg'}`, { type: blob.type || 'image/jpeg' });
      const dt = new DataTransfer();
      dt.items.add(arquivo);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch {
      // cancelou ou negou a permissão: não faz nada
    }
  }, true);
}
