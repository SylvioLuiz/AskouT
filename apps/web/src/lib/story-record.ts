/**
 * Gravar vídeo na câmera dos flashes, como no Instagram: segurar o botão grava, soltar para.
 * Funções puras (formato e limite) para testar fora do navegador.
 */

/** Um flash gravado tem no máximo 60 s (o botão para sozinho). */
export const RECORD_MAX_MS = 60_000;

/** Segurar o botão por mais que isto começa a gravar; um toque rápido tira foto. */
export const RECORD_HOLD_MS = 300;

/** MP4 primeiro (iPhone e Android recentes gravam direto), depois WebM. */
const PREFERRED = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function pickRecordMime(isSupported: (mime: string) => boolean): string | undefined {
  return PREFERRED.find((mime) => {
    try {
      return isSupported(mime);
    } catch {
      return false;
    }
  });
}

/** Tipo sem os codecs ("video/webm;codecs=vp9" → "video/webm") e a extensão do arquivo. */
export function recordFileType(mime: string): { type: string; ext: string } {
  const type = (mime.split(';')[0] ?? '').trim().toLowerCase() || 'video/webm';
  return { type, ext: type === 'video/mp4' ? 'mp4' : type === 'video/quicktime' ? 'mov' : 'webm' };
}
