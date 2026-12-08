import { t } from '../lib/i18n/index.ts';
/** Mensagem de voz: os limites são os mesmos da API (1 a 90 s, até 600 KB). */
export const VOICE_MAX_MS = 90_000;
export const VOICE_MIN_MS = 1_000;
export const VOICE_MAX_BYTES = 600 * 1024;
/** ~32 kbps: 90 s ficam perto de 360 KB, bem abaixo do limite. */
export const VOICE_BITS_PER_SECOND = 32_000;

const PREFERRED = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

/** O primeiro formato de gravação que este navegador sabe fazer (Chrome: webm, Safari: mp4, Firefox: ogg). */
export function pickVoiceMime(isSupported: (mime: string) => boolean): string | undefined {
  return PREFERRED.find((mime) => isSupported(mime));
}

/** "0:07", "1:30". */
export function formatVoiceTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export type VoiceProblem = 'unsupported' | 'denied' | 'no-device' | 'failed';

export function voiceProblemMessage(problem: VoiceProblem): string {
  switch (problem) {
    case 'unsupported':
      return t('Este navegador não consegue gravar áudio. Abra o AskouT em https no Chrome, Safari ou Firefox atualizados.');
    case 'denied':
      return t('O microfone está bloqueado. Libere nas configurações do navegador ou do celular para gravar.');
    case 'no-device':
      return t('Não encontramos um microfone neste aparelho.');
    default:
      return t('Não foi possível gravar o áudio. Tente de novo.');
  }
}

/** Traduz o erro do getUserMedia. */
export function voiceProblemFrom(error: unknown): VoiceProblem {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String((error as { name: unknown }).name) : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-device';
  return 'failed';
}

// ---------- Onda sonora ----------

/** Barras da onda (as mesmas 48 que a API guarda). */
export const VOICE_WAVE_BARS = 48;
/** Áudio antigo, sem onda guardada: barras baixas e iguais até o arquivo ser baixado. */
export const VOICE_WAVE_FLAT = 18;

interface PcmChannels {
  numberOfChannels: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Onda sonora do áudio decodificado: `bars` números de 0 a 100, um por trecho igual do áudio.
 * Cada barra é o volume médio (RMS) do trecho, relativo ao trecho mais alto, com uma curva que realça a fala baixa.
 * Silêncio fica baixinho, então dá para ver onde a pessoa está falando. Áudio todo mudo: `undefined`.
 */
export function waveFromPcm(pcm: PcmChannels, bars = VOICE_WAVE_BARS): number[] | undefined {
  const frames = pcm.length;
  const channels = Math.max(1, pcm.numberOfChannels);
  if (frames < bars) return undefined;
  const data: Float32Array[] = [];
  for (let c = 0; c < channels; c++) data.push(pcm.getChannelData(c));
  // Não precisa ler cada amostra: ~2.000 por barra bastam para o volume do trecho.
  const per = frames / bars;
  const step = Math.max(1, Math.floor(per / 2000));
  const rms: number[] = [];
  for (let b = 0; b < bars; b++) {
    const from = Math.floor(b * per);
    const to = Math.min(frames, Math.floor((b + 1) * per));
    let sum = 0;
    let n = 0;
    for (let i = from; i < to; i += step) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += data[c]![i] ?? 0;
      v /= channels;
      sum += v * v;
      n++;
    }
    rms.push(n > 0 ? Math.sqrt(sum / n) : 0);
  }
  const loudest = Math.max(...rms);
  if (!(loudest > 0.003)) return undefined;
  return rms.map((v) => Math.round(Math.pow(v / loudest, 0.7) * 100));
}

/** A onda que a API mandou, se estiver no formato certo. */
export function validWave(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 256) return undefined;
  return value.every((v) => typeof v === 'number' && Number.isFinite(v)) ? (value as number[]) : undefined;
}

/** Altura (em %) de cada barra no balão: nunca some de todo (silêncio vira um tracinho). */
export function waveHeights(wave: readonly number[] | undefined, bars = VOICE_WAVE_BARS): number[] {
  if (!wave || wave.length === 0) return new Array<number>(bars).fill(VOICE_WAVE_FLAT);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const v = wave[Math.min(wave.length - 1, Math.floor((i * wave.length) / bars))] ?? 0;
    out.push(Math.max(12, Math.min(100, Math.round(v))));
  }
  return out;
}

/** Onde o toque caiu na onda, em ms (de 0 à duração). */
export function seekPosition(clientX: number, left: number, width: number, totalMs: number): number {
  if (!(width > 0) || !(totalMs > 0)) return 0;
  return Math.round(Math.max(0, Math.min(1, (clientX - left) / width)) * totalMs);
}
