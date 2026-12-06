import { cropToPixels } from './crop.ts';
import type { CropRect } from './crop.ts';
import { t } from '../lib/i18n/index.ts';
import { safeImage } from './explore.ts';

/** Maior lado da foto do grupo, em pixels. */
export const GROUP_PHOTO_SIDE = 256;
/** Limite que a API aceita para a imagem já decodificada (40 KB). */
export const GROUP_PHOTO_MAX_BYTES = 40 * 1024;

/** Tamanho final mantendo a proporção, sem ampliar. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 1, height: 1 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Bytes de uma imagem em data URL base64. */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const b64 = comma === -1 ? '' : dataUrl.slice(comma + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** Só mostra imagens que o próprio app gerou (data URL de imagem). */
export function safeGroupImage(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value) ? value : null;
}

/**
 * Foto que o grupo mostra: a dele (data URL) ou, no grupo de um evento sem foto própria, a capa do evento que o
 * servidor manda (endereço de imagem do AskouT ou https). Qualquer outra coisa não aparece.
 */
export function groupPhotoSrc(value: string | null | undefined): string | null {
  return safeGroupImage(value) ?? (typeof value === 'string' ? safeImage(value) : null);
}

export interface ResizeOptions {
  /** Maior lado final, em pixels. */
  side: number;
  /** Limite de bytes da imagem final. */
  maxBytes: number;
}

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

/** Android às vezes entrega `type` vazio ou genérico; nesse caso vale a extensão. */
export function looksLikeImage(file: { type: string; name: string }): boolean {
  if (file.type.startsWith('image/')) return true;
  return (file.type === '' || file.type === 'application/octet-stream') && IMAGE_EXTENSION.test(file.name);
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

/** Decodifica a foto; se createImageBitmap recusar (comum em fotos de celular), tenta pelo <img>. */
async function decodeImage(file: File): Promise<Decoded> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    /* tenta o <img> abaixo */
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    }
  } catch {
    /* cai no erro abaixo */
  }
  URL.revokeObjectURL(url);
  const heic = /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);
  throw new Error(heic
    ? t('Esse formato de foto (HEIC) não é aceito aqui. Escolha outra foto ou mude a câmera para "Mais compatível".')
    : t('Não foi possível ler essa imagem. Tente uma foto JPEG ou PNG.'));
}

/** Reduz a foto escolhida para caber no limite da API. Lança Error com texto claro se não der. */
export async function resizePhoto(file: File, options: ResizeOptions): Promise<string> {
  if (!looksLikeImage(file)) throw new Error(t('Escolha um arquivo de imagem'));
  const bitmap = await decodeImage(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, options.side);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('Seu navegador não conseguiu preparar a imagem'));
  ctx.drawImage(bitmap.source, 0, 0, width, height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4, 0.3]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.startsWith('data:image/jpeg') && dataUrlBytes(url) <= options.maxBytes) return url;
  }
  throw new Error(t('A imagem ficou grande demais mesmo reduzida. Escolha outra.'));
}

export const resizeGroupPhoto = (file: File) => resizePhoto(file, { side: GROUP_PHOTO_SIDE, maxBytes: GROUP_PHOTO_MAX_BYTES });

/** Foto de perfil: até 384 px e 56 KB (a API aceita até 60 KB). */
export const PROFILE_PHOTO_SIDE = 384;
export const PROFILE_PHOTO_MAX_BYTES = 56 * 1024;
export const resizeProfilePhoto = (file: File) => resizePhoto(file, { side: PROFILE_PHOTO_SIDE, maxBytes: PROFILE_PHOTO_MAX_BYTES });

/** Foto de post: até 720 px e 95 KB (a API aceita até 100 KB por foto). */
export const POST_PHOTO_SIDE = 720;
export const POST_PHOTO_MAX_BYTES = 95 * 1024;
export const resizePostPhoto = (file: File) => resizePhoto(file, { side: POST_PHOTO_SIDE, maxBytes: POST_PHOTO_MAX_BYTES });

/** Cópia de trabalho para recortar: até 1600 px, sem limite de bytes (só fica na memória do aparelho). */
export const POST_SOURCE_SIDE = 1600;

function paint(source: CanvasImageSource, region: { sx: number; sy: number; sw: number; sh: number }, out: { width: number; height: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = out.width;
  canvas.height = out.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('Seu navegador não conseguiu preparar a imagem'));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, region.sx, region.sy, region.sw, region.sh, 0, 0, out.width, out.height);
  return canvas;
}

function jpegWithin(canvas: HTMLCanvasElement, maxBytes: number): string {
  for (const quality of [0.85, 0.7, 0.55, 0.4, 0.3]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.startsWith('data:image/jpeg') && dataUrlBytes(url) <= maxBytes) return url;
  }
  throw new Error(t('A imagem ficou grande demais mesmo reduzida. Escolha outra.'));
}

export async function readPostSource(file: File): Promise<string> {
  if (!looksLikeImage(file)) throw new Error(t('Escolha um arquivo de imagem'));
  const bitmap = await decodeImage(file);
  const size = fitWithin(bitmap.width, bitmap.height, POST_SOURCE_SIDE);
  const canvas = paint(bitmap.source,{ sx: 0, sy: 0, sw: bitmap.width, sh: bitmap.height }, size);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.92);
}

/** Recorta `source` (qualquer URL que um <img> abra) e reduz para o lado e os bytes pedidos. */
async function cropWithin(source: string, rect: CropRect, options: ResizeOptions): Promise<string> {
  const img = new Image();
  img.src = source;
  try {
    await img.decode();
  } catch {
    throw new Error(t('Não foi possível abrir a foto para recortar.'));
  }
  const region = cropToPixels(rect, img.naturalWidth, img.naturalHeight);
  const size = fitWithin(region.sw, region.sh, options.side);
  return jpegWithin(paint(img, region, size), options.maxBytes);
}

/** Recorta a cópia de trabalho e reduz para o limite do post (720 px, 95 KB). */
export const cropPostPhoto = (source: string, rect: CropRect) => cropWithin(source, rect, { side: POST_PHOTO_SIDE, maxBytes: POST_PHOTO_MAX_BYTES });

/**
 * Foto de perfil já enquadrada no círculo: recorta o quadrado escolhido e reduz para 384 px / 56 KB.
 * `source` é qualquer URL que um <img> abra (blob: do arquivo escolhido, data: ...).
 */
export async function cropProfilePhoto(source: string, rect: CropRect): Promise<string> {
  const img = new Image();
  img.src = source;
  try {
    await img.decode();
  } catch {
    throw new Error(t('Não foi possível ler essa imagem. Tente uma foto JPEG ou PNG.'));
  }
  const region = cropToPixels(rect, img.naturalWidth, img.naturalHeight);
  const side = Math.max(1, Math.min(PROFILE_PHOTO_SIDE, region.sw, region.sh));
  return jpegWithin(paint(img, region, { width: side, height: side }), PROFILE_PHOTO_MAX_BYTES);
}

// Capa de evento (enviada do aparelho pelo dono do local)
export const EVENT_COVER_SIDE = 1280;
export const EVENT_COVER_MAX_BYTES = 240 * 1024;
export const resizeEventCover = (file: File) => resizePhoto(file, { side: EVENT_COVER_SIDE, maxBytes: EVENT_COVER_MAX_BYTES });
/** Capa de evento já enquadrada (zoom e arraste na tela de ajuste). */
export const cropEventCover = (source: string, rect: CropRect) => cropWithin(source, rect, { side: EVENT_COVER_SIDE, maxBytes: EVENT_COVER_MAX_BYTES });

// Logo do estabelecimento: quadrada, até 384 px e 120 KB (a API aceita até 128 KB)
export const VENUE_LOGO_SIDE = 384;
export const VENUE_LOGO_MAX_BYTES = 120 * 1024;
export const resizeVenueLogo = (file: File) => resizePhoto(file, { side: VENUE_LOGO_SIDE, maxBytes: VENUE_LOGO_MAX_BYTES });
