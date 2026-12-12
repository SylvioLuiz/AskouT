import type { WebImageItem, WebImagePage, WebImageSource } from '../../core/ports.ts';

/** Servidor de fotos do Pexels: só daqui o servidor baixa (nada de endereço que vem de fora). */
const PHOTO_HOST = 'images.pexels.com';
const CACHE_MAX = 300;
/** A cota grátis é de 200 buscas por hora: a mesma busca dentro de 30 minutos não gasta outra. */
const CACHE_TTL_MS = 30 * 60_000;
/** Teto da foto baixada (a "large2x" do Pexels costuma ter 200–600 KB). */
const DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_MIME = /^image\/(jpeg|png|webp)$/;

export interface PexelsOptions {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

interface PexelsPhoto {
  id?: unknown;
  width?: unknown;
  height?: unknown;
  url?: unknown;
  alt?: unknown;
  photographer?: unknown;
  src?: Record<string, unknown>;
}

/**
 * Fotos livres do Pexels (licença permite usar e guardar sem pagar; o crédito ao fotógrafo é cortesia que o app mostra).
 * A chamada sai do servidor: a chave nunca vai para o navegador. Busca nunca lança: qualquer falha vira página vazia.
 */
export class PexelsImageSource implements WebImageSource {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; value: WebImagePage }>();

  constructor(options: PexelsOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? 'https://api.pexels.com/v1').replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? Date.now;
  }

  async search(q: string, query: { page: number; perPage: number; locale: string }): Promise<WebImagePage> {
    const params = new URLSearchParams({ query: q, page: String(query.page), per_page: String(query.perPage), locale: query.locale, orientation: 'landscape' });
    const key = params.toString();
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_TTL_MS) return hit.value;
    const empty: WebImagePage = { items: [], nextPage: null };
    try {
      const res = await this.fetchFn(`${this.baseUrl}/search?${key}`, { headers: { Authorization: this.apiKey }, signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) return empty;
      const body = (await res.json()) as { photos?: unknown; next_page?: unknown };
      const items = Array.isArray(body.photos) ? body.photos.flatMap((p) => PexelsImageSource.item(p)) : [];
      const value: WebImagePage = { items, nextPage: items.length > 0 && typeof body.next_page === 'string' && body.next_page !== '' ? query.page + 1 : null };
      if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, { at: this.now(), value });
      return value;
    } catch {
      return empty;
    }
  }

  async download(id: string): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (!/^\d{1,15}$/.test(id)) return undefined;
    try {
      const res = await this.fetchFn(`${this.baseUrl}/photos/${id}`, { headers: { Authorization: this.apiKey }, signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) return undefined;
      const photo = (await res.json()) as PexelsPhoto;
      const url = PexelsImageSource.photoUrl(photo.src?.['large2x']) ?? PexelsImageSource.photoUrl(photo.src?.['large']);
      if (!url) return undefined;
      const image = await this.fetchFn(url.toString(), { redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs * 2) });
      if (!image.ok) return undefined;
      const mime = (image.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!IMAGE_MIME.test(mime)) return undefined;
      const declared = Number(image.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > DOWNLOAD_MAX_BYTES) return undefined;
      const data = new Uint8Array(await image.arrayBuffer());
      if (data.byteLength === 0 || data.byteLength > DOWNLOAD_MAX_BYTES) return undefined;
      return { mime, data };
    } catch {
      return undefined;
    }
  }

  /** Só https em images.pexels.com, sem usuário, senha ou porta. */
  private static photoUrl(raw: unknown): URL | undefined {
    if (typeof raw !== 'string' || raw.length > 1000) return undefined;
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && url.hostname === PHOTO_HOST && url.port === '' && url.username === '' && url.password === '' ? url : undefined;
    } catch {
      return undefined;
    }
  }

  private static item(raw: unknown): WebImageItem[] {
    if (typeof raw !== 'object' || raw === null) return [];
    const p = raw as PexelsPhoto;
    const id = typeof p.id === 'number' && Number.isInteger(p.id) && p.id > 0 ? String(p.id) : typeof p.id === 'string' && /^\d{1,15}$/.test(p.id) ? p.id : undefined;
    const thumb = PexelsImageSource.photoUrl(p.src?.['medium']) ?? PexelsImageSource.photoUrl(p.src?.['small']);
    if (!id || !thumb) return [];
    let pageUrl = 'https://www.pexels.com';
    if (typeof p.url === 'string') {
      try {
        const page = new URL(p.url);
        if (page.protocol === 'https:' && (page.hostname === 'www.pexels.com' || page.hostname === 'pexels.com')) pageUrl = page.toString();
      } catch {
        // fica o endereço do site
      }
    }
    const width = Number(p.width);
    const height = Number(p.height);
    return [
      {
        id,
        thumb: thumb.toString(),
        width: Number.isFinite(width) && width > 0 ? width : 400,
        height: Number.isFinite(height) && height > 0 ? height : 300,
        alt: typeof p.alt === 'string' ? p.alt.slice(0, 200) : '',
        author: typeof p.photographer === 'string' ? p.photographer.slice(0, 80) : '',
        pageUrl,
      },
    ];
  }
}
