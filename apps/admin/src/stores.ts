import type { StorePiece, StoreReport, StoreReview } from './types.ts';

/** Contas da página Lojas (sem React, para dar para testar). */

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral';

export const dataOf = <T>(p: StorePiece<T>): T | undefined => (p.state === 'ok' ? p.data : undefined);

/** Soma ignorando dias sem relatório; `null` se nenhum dia tem número. */
export function sumOf(values: (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v !== null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
}

/** Nota da loja: boa a partir de 4,3; atenção de 3,8 a 4,3; ruim abaixo. Poucas avaliações: sem leitura. */
export function ratingTone(rating: number | null, count?: number | null): Tone {
  if (rating === null || rating === 0 || (count !== undefined && count !== null && count < 5)) return 'neutral';
  return rating >= 4.3 ? 'ok' : rating >= 3.8 ? 'warn' : 'bad';
}

/** Falhas ou ANR do Android contra o limite do Google: acima é ruim, acima de 70% do limite é atenção. */
export function vitalsTone(rate: number | null, limit: number): Tone {
  if (rate === null) return 'neutral';
  return rate > limit ? 'bad' : rate > limit * 0.7 ? 'warn' : 'ok';
}

/** Quantas avaliações de cada nota (índice 0 = 1 estrela). */
export function starCounts(reviews: StoreReview[]): number[] {
  const out = [0, 0, 0, 0, 0];
  for (const r of reviews) if (r.rating >= 1 && r.rating <= 5) out[r.rating - 1]! += 1;
  return out;
}

export function averageRating(reviews: StoreReview[]): number | null {
  return reviews.length ? reviews.reduce((a, r) => a + r.rating, 0) / reviews.length : null;
}

export type ReviewFilter = { store: 'ALL' | 'APPLE' | 'GOOGLE'; stars: 'ALL' | 'LOW' | 'HIGH'; unanswered: boolean };

/** Avaliações das duas lojas juntas, mais novas primeiro, com o filtro escolhido. */
export function mergeReviews(r: StoreReport, f: ReviewFilter): StoreReview[] {
  const all = [...(dataOf(r.apple.reviews) ?? []), ...(dataOf(r.google.reviews) ?? [])];
  return all
    .filter((x) => f.store === 'ALL' || x.store === f.store)
    .filter((x) => f.stars === 'ALL' || (f.stars === 'LOW' ? x.rating <= 3 : x.rating >= 4))
    .filter((x) => !f.unanswered || !x.replied)
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** Os blocos que faltam ligar ou que deram erro, com o que fazer. */
export function setupItems(r: StoreReport): { label: string; tone: 'off' | 'error'; text: string }[] {
  const pieces: [string, StorePiece<unknown>][] = [
    ['App Store: nota e versão', r.apple.listing],
    ['App Store: avaliações', r.apple.reviews],
    ['App Store: downloads', r.apple.downloads],
    ['Google Play: avaliações', r.google.reviews],
    ['Google Play: instalações e nota', r.google.installs],
    ['Google Play: falhas e travamentos', r.google.vitals],
    ['Cadastros pelo app', r.app],
  ];
  return pieces.flatMap(([label, p]): { label: string; tone: 'off' | 'error'; text: string }[] => (p.state === 'off' ? [{ label, tone: 'off' as const, text: p.need }] : p.state === 'error' ? [{ label, tone: 'error' as const, text: p.error }] : []));
}

const COUNTRY: Record<string, string> = { BR: 'Brasil', US: 'Estados Unidos', PT: 'Portugal', AR: 'Argentina', CA: 'Canadá', GB: 'Reino Unido', ES: 'Espanha', FR: 'França', DE: 'Alemanha', IT: 'Itália', MX: 'México', CL: 'Chile', CO: 'Colômbia', UY: 'Uruguai', PY: 'Paraguai', JP: 'Japão', IE: 'Irlanda', NL: 'Holanda', BRA: 'Brasil', USA: 'Estados Unidos', PRT: 'Portugal' };
export const countryName = (code: string | null): string => (code ? COUNTRY[code.toUpperCase()] ?? code.toUpperCase() : '—');

export const formatInt = (v: number | null): string => (v === null ? '—' : Math.round(v).toLocaleString('pt-BR'));
export const formatRating = (v: number | null): string => (v === null || v === 0 ? '—' : v.toFixed(1).replace('.', ','));
export const formatRate = (v: number | null): string => (v === null ? '—' : `${(v * 100).toFixed(2).replace('.', ',')}%`);
