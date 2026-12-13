import { EVENT_COVER_MAX_BYTES } from '../../core/venue-service.ts';

/** CDNs que assinam o link da imagem com validade (Instagram/Facebook): depois de alguns dias a capa some. */
const EPHEMERAL_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024;

export function isEphemeralImage(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && EPHEMERAL_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

/** Baixa a imagem do link com validade e devolve como data URL de até 250 KB (reduz com o sharp se for maior). Falha → undefined (fica o link). */
export async function mirrorCover(url: string, fetcher: typeof fetch = fetch): Promise<string | undefined> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return undefined;
  const mime = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!ALLOWED_MIME.has(mime)) return undefined;
  let bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > DOWNLOAD_MAX_BYTES) return undefined;
  let outMime = mime;
  if (bytes.length > EVENT_COVER_MAX_BYTES) {
    const sharp = (await import('sharp')).default;
    for (const [width, quality] of [[1080, 80], [900, 72], [720, 65], [560, 55]] as const) {
      const out = await sharp(bytes).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality, mozjpeg: true }).toBuffer();
      if (out.length <= EVENT_COVER_MAX_BYTES) {
        bytes = new Uint8Array(out);
        outMime = 'image/jpeg';
        break;
      }
    }
    if (bytes.length > EVENT_COVER_MAX_BYTES) return undefined;
  }
  return `data:${outMime};base64,${Buffer.from(bytes).toString('base64')}`;
}
