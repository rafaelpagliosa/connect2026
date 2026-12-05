import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, from, map, of, switchMap, timeout } from 'rxjs';

/** Faixa encontrada na busca (já normalizada, venha de onde vier). */
export interface FaixaBusca {
  id: string;
  title: string;
  artist: string;
  album?: string;
  capa?: string;      // capa pequena
  previa?: string;    // trecho de 30 s (mp3)
  duracao?: number;   // segundos
}

/** Letra da música (LRCLIB). */
export interface Letra {
  texto: string;
  /** Letra sincronizada: cada linha com o segundo em que entra. */
  linhas?: { t: number; texto: string }[];
  fonte: string;
}

/**
 * Busca de músicas e letras, sem custo e sem chave:
 *  - Deezer: catálogo enorme (com música brasileira), capa e prévia de 30 s.
 *    O navegador não deixa chamar a Deezer direto (CORS), então vai por JSONP,
 *    que a própria Deezer oferece (output=jsonp).
 *  - MusicBrainz: reserva, se a Deezer não responder.
 *  - LRCLIB: letras (abertas e gratuitas), às vezes sincronizadas.
 */
@Injectable({
  providedIn: 'root'
})
export class ServicoMusicService {
  private musicBrainz = 'https://musicbrainz.org/ws/2';
  private seq = 0;

  constructor(private http: HttpClient) { }

  /** Busca faixas: Deezer primeiro; se falhar, MusicBrainz. */
  buscarMusicas(query: string): Observable<FaixaBusca[]> {
    const q = query.trim();
    return from(this.deezer(q)).pipe(
      timeout(6000),
      switchMap(lista => lista.length ? of(lista) : this.buscarMusicBrainz(q)),
      catchError(() => this.buscarMusicBrainz(q)),
    );
  }

  /** JSONP da Deezer (script com callback). */
  private deezer(q: string): Promise<FaixaBusca[]> {
    return new Promise((ok, erro) => {
      const nome = `cfDeezer${Date.now()}${++this.seq}`;
      const script = document.createElement('script');
      const limpar = () => { delete (window as any)[nome]; script.remove(); };
      (window as any)[nome] = (resp: any) => {
        limpar();
        if (!resp || resp.error) { erro(resp?.error); return; }
        const vistas = new Set<string>();
        const lista: FaixaBusca[] = [];
        for (const d of resp.data || []) {
          const title = d.title_short || d.title;
          const artist = d.artist?.name || '';
          const chave = (title + '|' + artist).toLowerCase();
          if (!title || vistas.has(chave)) continue; // sem repetir versões iguais
          vistas.add(chave);
          lista.push({
            id: 'dz' + d.id, title, artist, album: d.album?.title,
            capa: d.album?.cover_small || d.album?.cover, previa: d.preview || undefined, duracao: d.duration,
          });
        }
        ok(lista);
      };
      script.onerror = () => { limpar(); erro(new Error('Deezer fora do ar')); };
      script.src = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=30&output=jsonp&callback=${nome}`;
      document.head.appendChild(script);
      setTimeout(() => { if ((window as any)[nome]) { limpar(); erro(new Error('Deezer demorou')); } }, 6000);
    });
  }

  private buscarMusicBrainz(q: string): Observable<FaixaBusca[]> {
    const params = new HttpParams().set('query', q).set('fmt', 'json');
    return this.http.get<any>(`${this.musicBrainz}/recording`, { params }).pipe(
      timeout(7000),
      map(r => {
        const vistas = new Set<string>();
        return (r.recordings || []).map((x: any) => ({
          id: 'mb' + x.id, title: x.title, artist: x['artist-credit']?.[0]?.artist?.name || 'Artista desconhecido',
          duracao: x.length ? Math.round(x.length / 1000) : undefined,
        })).filter((f: FaixaBusca) => {
          const k = (f.title + '|' + f.artist).toLowerCase();
          if (vistas.has(k)) return false;
          vistas.add(k);
          return true;
        });
      }),
    );
  }

  /** Busca artistas (MusicBrainz). */
  buscarArtistas(query: string): Observable<any> {
    const params = new HttpParams().set('query', query).set('fmt', 'json');
    return this.http.get<any>(`${this.musicBrainz}/artist`, { params });
  }

  // ---------------------------------------------------------------- letras
  private letras = new Map<string, Letra | null>();

  /** Letra da música na LRCLIB (null = não achou). */
  async letra(musica: string, artista: string): Promise<Letra | null> {
    const chave = (musica + '|' + artista).toLowerCase();
    if (this.letras.has(chave)) return this.letras.get(chave)!;
    const p = new URLSearchParams({ track_name: musica });
    if (artista && !/desconhecido/i.test(artista)) p.set('artist_name', artista);
    let lista: any[] = [];
    try {
      const r = await fetch(`https://lrclib.net/api/search?${p}`);
      lista = r.ok ? await r.json() : [];
      // não achou com o artista? tenta só pelo nome
      if (!lista.length && p.has('artist_name')) {
        const r2 = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(musica + ' ' + artista)}`);
        lista = r2.ok ? await r2.json() : [];
      }
    } catch {
      return null; // sem internet / fora do ar: não guarda, tenta de novo depois
    }
    const melhor = lista.find(x => x.syncedLyrics) || lista.find(x => x.plainLyrics);
    const res: Letra | null = melhor ? {
      texto: melhor.plainLyrics || this.semTempo(melhor.syncedLyrics),
      linhas: melhor.syncedLyrics ? this.lerLrc(melhor.syncedLyrics) : undefined,
      fonte: 'LRCLIB',
    } : null;
    this.letras.set(chave, res);
    return res;
  }

  /** "[01:23.45] verso" → { t: 83.45, texto: 'verso' } */
  private lerLrc(lrc: string): { t: number; texto: string }[] {
    const out: { t: number; texto: string }[] = [];
    for (const l of lrc.split('\n')) {
      const m = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s?(.*)$/);
      if (m) out.push({ t: +m[1] * 60 + +m[2], texto: m[3] });
    }
    return out;
  }

  private semTempo(lrc: string): string {
    return (lrc || '').split('\n').map(l => l.replace(/^\[[^\]]*\]\s?/, '')).join('\n');
  }
}
