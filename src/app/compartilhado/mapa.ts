import * as L from 'leaflet';

/**
 * Peças comuns dos mapas (Leaflet + OpenStreetMap — grátis, sem chave).
 */

/** Centro do Brasil (quando ainda não tem ponto nenhum). */
export const CENTRO_BRASIL: L.LatLngTuple = [-15.78, -47.93];

/**
 * Fundo do mapa (OpenStreetMap, livre). No tema escuro o mapa ganha um filtro
 * que escurece (classe cf-mapa-escuro no container — ver theme/variables.scss).
 */
export function camadaMapa(mapa: L.Map): L.TileLayer {
  mapa.getContainer().classList.toggle('cf-mapa-escuro', document.body.classList.contains('dark'));
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  });
}

/** Pino no estilo do app (sem imagem: não depende de arquivos do Leaflet). */
export function pino(icone = '', destaque = false): L.DivIcon {
  return L.divIcon({
    className: 'cf-pino' + (destaque ? ' cf-pino--on' : ''),
    html: `<span class="cf-pino-gota">${icone ? `<ion-icon name="${icone}"></ion-icon>` : ''}</span>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
  });
}

/** Ícone de cada tipo de evento. */
export function iconeTipo(tipo: string): string {
  return tipo === 'palestra' ? 'mic' : tipo === 'humor' ? 'happy' : 'musical-notes';
}

export interface ResultadoEndereco {
  nome: string;
  lat: number;
  lng: number;
}

/**
 * Busca um endereço (OpenStreetMap/Nominatim). Só o texto digitado vai pro
 * serviço — nenhum dado da conta.
 */
export async function buscarEndereco(texto: string): Promise<ResultadoEndereco[]> {
  const q = texto.trim();
  if (q.length < 3) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=pt-BR&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Não deu pra buscar o endereço agora.');
  const lista = await r.json() as any[];
  return lista.map(x => ({ nome: x.display_name as string, lat: Number(x.lat), lng: Number(x.lon) }));
}

/** Posição atual do aparelho (precisa de https ou localhost). */
export function minhaPosicao(): Promise<{ lat: number; lng: number }> {
  return new Promise((ok, erro) => {
    if (!('geolocation' in navigator) || !window.isSecureContext) {
      erro(new Error('A localização do aparelho só funciona em https. Marque no mapa ou busque o endereço.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
      e => erro(new Error(e.code === 1 ? 'Você não liberou a localização. Marque no mapa ou busque o endereço.' : 'Não deu pra pegar sua localização.')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}
