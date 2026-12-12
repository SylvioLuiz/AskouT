import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import sharp from 'sharp';
import { safeLookup } from '../calendar/http-calendar-fetcher.ts';

/**
 * Imagem da prévia do link (og:image) no WhatsApp, Instagram, Telegram etc.: 1200×630 em JPEG, que é o formato
 * e o tamanho que esses apps mostram grande (imagem em pé ou quadrada vira só uma miniatura pequena ao lado do texto,
 * e WebP nem sempre aparece). A capa entra inteira no meio, sem cortar o cartaz, sobre ela mesma desfocada
 * preenchendo as laterais, com a marca do AskouT no canto. Sem capa (ou se ela não abrir), sai um cartão da marca.
 */
export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const BRAND = '#3A36F5';

/** Ícone do AskouT (o mesmo do favicon), em SVG: o sharp desenha sem precisar de fonte instalada. */
function logoSvg(size: number): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${BRAND}"/><rect x="14" y="30" width="8" height="20" rx="4" fill="#fff"/><rect x="28" y="18" width="8" height="32" rx="4" fill="#fff"/><rect x="42" y="24" width="8" height="26" rx="4" fill="#fff" opacity=".7"/></svg>`,
  );
}

function roundedMask(width: number, height: number, radius: number): Buffer {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`);
}

/** Cartão da marca, para evento ou local sem capa. */
export async function brandShareImage(): Promise<Buffer> {
  const bg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHARE_WIDTH}" height="${SHARE_HEIGHT}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1B1C26"/><stop offset="1" stop-color="${BRAND}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  const size = 260;
  return sharp(bg)
    .composite([{ input: logoSvg(size), left: Math.round((SHARE_WIDTH - size) / 2), top: Math.round((SHARE_HEIGHT - size) / 2) }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** Monta a imagem 1200×630 a partir da capa (qualquer formato que o sharp abra). Lança erro se a capa não for imagem. */
export async function composeShareImage(cover: Buffer): Promise<Buffer> {
  const source = sharp(cover, { failOn: 'error', limitInputPixels: 50_000_000 }).rotate();
  const meta = await source.metadata();
  if (!meta.width || !meta.height) throw new Error('not-an-image');
  const flat = await source.flatten({ background: '#1B1C26' }).toBuffer();

  // Fundo: a própria capa cobrindo tudo, desfocada e escurecida.
  const background = await sharp(flat)
    .resize(SHARE_WIDTH, SHARE_HEIGHT, { fit: 'cover' })
    .blur(28)
    .modulate({ brightness: 0.55, saturation: 1.15 })
    .toBuffer();

  // Frente: a capa inteira, o mais alta possível, com cantos arredondados. Se já for larga como a prévia, ocupa tudo.
  const ratio = meta.width / meta.height;
  const wide = ratio >= 1.6;
  const pad = wide ? 0 : 36;
  const boxW = SHARE_WIDTH - pad * 2;
  const boxH = SHARE_HEIGHT - pad * 2;
  const front = await sharp(flat).resize(boxW, boxH, { fit: wide ? 'cover' : 'inside' }).toBuffer({ resolveWithObject: true });
  const fw = front.info.width;
  const fh = front.info.height;
  const rounded = wide ? front.data : await sharp(front.data).composite([{ input: roundedMask(fw, fh, 22), blend: 'dest-in' }]).png().toBuffer();

  const logo = 72;
  const margin = 24;
  return sharp(background)
    .composite([
      { input: rounded, left: Math.round((SHARE_WIDTH - fw) / 2), top: Math.round((SHARE_HEIGHT - fh) / 2) },
      { input: logoSvg(logo), left: SHARE_WIDTH - logo - margin, top: SHARE_HEIGHT - logo - margin },
    ])
    .jpeg({ quality: 80, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toBuffer();
}

/**
 * Baixa a capa. Caminho relativo (/posts/images/..., /places/photo?..., /venues/<id>/cover...) é da própria API:
 * pede para ela mesma pela porta local. Endereço https de fora (capa por link, Instagram, Google) só se for público:
 * mesma proteção da agenda por link (nada de rede interna, nem por redirecionamento).
 */
export async function fetchCover(path: string, localPort: number): Promise<Buffer | undefined> {
  try {
    if (path.startsWith('/') && !path.startsWith('//')) return await get(new URL(path, `http://127.0.0.1:${localPort}`), 0, true);
    return await get(new URL(path), 0, false);
  } catch {
    return undefined;
  }
}

function get(url: URL, hop: number, local: boolean): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    if (local ? url.protocol !== 'http:' || url.hostname !== '127.0.0.1' : url.protocol !== 'https:' || isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0) {
      resolve(undefined);
      return;
    }
    const options = { timeout: TIMEOUT_MS, headers: { accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8', 'user-agent': 'AskouT-Previa/1.0 (+https://askout.com.br)' } };
    const onResponse = (res: http.IncomingMessage) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && typeof res.headers.location === 'string' && hop < MAX_REDIRECTS) {
        res.resume();
        let next: URL;
        try {
          next = new URL(res.headers.location, url);
        } catch {
          resolve(undefined);
          return;
        }
        // Redirecionamento da própria API para fora (ex.: foto do Google) segue as regras de endereço externo.
        get(next, hop + 1, local && next.hostname === '127.0.0.1').then(resolve, () => resolve(undefined));
        return;
      }
      if (status !== 200 || !String(res.headers['content-type'] ?? '').startsWith('image/')) {
        res.resume();
        resolve(undefined);
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          req.destroy();
          resolve(undefined);
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', () => resolve(undefined));
    };
    const req = local ? http.get(url, options, onResponse) : https.get(url, { ...options, lookup: safeLookup }, onResponse);
    req.on('timeout', () => {
      req.destroy();
      resolve(undefined);
    });
    req.on('error', () => resolve(undefined));
  });
}

/** Guarda as últimas imagens prontas por um tempo: o robô de cada app pede a mesma imagem várias vezes seguidas. */
export class ShareImageCache {
  private readonly entries = new Map<string, { at: number; data: Buffer }>();
  private readonly max: number;
  private readonly ttlMs: number;

  constructor(max = 60, ttlMs = 60 * 60 * 1000) {
    this.max = max;
    this.ttlMs = ttlMs;
  }

  get(key: string, now = Date.now()): Buffer | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (now - hit.at > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.data;
  }

  set(key: string, data: Buffer, now = Date.now()): void {
    this.entries.delete(key);
    this.entries.set(key, { at: now, data });
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value as string);
  }
}
