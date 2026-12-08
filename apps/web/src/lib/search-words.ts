import type { RangeId } from './explore.ts';

/**
 * Palavras da busca que viram filtro: "samba hoje" busca "samba" com o filtro Hoje, que aparece como etiqueta e dá
 * para tirar. Só palavras inteiras; o resto continua sendo o texto da busca.
 */
export interface SearchFilters {
  range?: RangeId;
  free?: true;
  near?: true;
}

export interface ParsedSearch {
  text: string;
  filters: SearchFilters;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Mais longas primeiro: "hoje a noite" antes de "hoje", "fim de semana" antes de qualquer outra.
const PHRASES: readonly { words: string; set: SearchFilters }[] = [
  { words: 'hoje a noite', set: { range: 'tonight' } },
  { words: 'hj a noite', set: { range: 'tonight' } },
  { words: 'fim de semana', set: { range: 'weekend' } },
  { words: 'final de semana', set: { range: 'weekend' } },
  { words: 'perto de mim', set: { near: true } },
  { words: 'aqui perto', set: { near: true } },
  { words: 'de graca', set: { free: true } },
  { words: 'a noite', set: { range: 'tonight' } },
  { words: 'de noite', set: { range: 'tonight' } },
  { words: 'hoje', set: { range: 'today' } },
  { words: 'hj', set: { range: 'today' } },
  { words: 'amanha', set: { range: 'tomorrow' } },
  { words: 'sexta', set: { range: 'friday' } },
  { words: 'sabado', set: { range: 'saturday' } },
  { words: 'domingo', set: { range: 'sunday' } },
  { words: 'fds', set: { range: 'weekend' } },
  { words: 'gratis', set: { free: true } },
  { words: 'gratuito', set: { free: true } },
  { words: 'perto', set: { near: true } },
];

/**
 * Tira da busca as palavras que viram filtro. `complete` false (a pessoa ainda digita): a última palavra só conta se
 * já tiver espaço depois dela, para "hoj" não sumir no meio de "hojeiro".
 */
export function parseSearch(raw: string, complete = true): ParsedSearch {
  if (raw.trim().startsWith('#')) return { text: raw, filters: {} };
  // Palavras com a posição de cada uma no texto original, para tirar só as que viraram filtro.
  const tokens = [...raw.matchAll(/\S+/g)].map((m) => ({ word: fold(m[0]).replace(/[^a-z0-9]/g, ''), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const lastOpen = !complete && !/\s$/.test(raw) ? tokens.length - 1 : -1;
  const used = new Set<number>();
  const filters: SearchFilters = {};
  for (let i = 0; i < tokens.length; i += 1) {
    if (used.has(i)) continue;
    for (const phrase of PHRASES) {
      const parts = phrase.words.split(' ');
      const end = i + parts.length - 1;
      if (end >= tokens.length || end === lastOpen) continue;
      if (!parts.every((p, k) => tokens[i + k]!.word === p)) continue;
      // Filtro já escolhido por uma palavra antes: a segunda fica como texto.
      if (phrase.set.range && filters.range) continue;
      Object.assign(filters, phrase.set);
      for (let k = i; k <= end; k += 1) used.add(k);
      break;
    }
  }
  if (used.size === 0) return { text: raw, filters: {} };
  // Tirou tudo: "hoje" sozinho é só o filtro, sem texto.
  const keptTokens = tokens.filter((_, i) => !used.has(i));
  // "festa no fim de semana": o "no" que ligava ao filtro sai junto.
  while (keptTokens.length > 0 && STOP.has(keptTokens[keptTokens.length - 1]!.word) && tokens.indexOf(keptTokens[keptTokens.length - 1]!) !== lastOpen) keptTokens.pop();
  while (keptTokens.length > 0 && STOP.has(keptTokens[0]!.word)) keptTokens.shift();
  const kept = keptTokens.map((tk) => raw.slice(tk.start, tk.end));
  const text = kept.join(' ') + (lastOpen === -1 && /\s$/.test(raw) && kept.length > 0 ? ' ' : '');
  return { text, filters };
}

/** A parte digitada dentro de um nome, para pôr em negrito na sugestão (sem acento e sem maiúscula). */
export function highlight(name: string, typed: string): { before: string; match: string; after: string } | null {
  const needle = fold(typed.trim());
  if (needle === '') return null;
  const at = fold(name).indexOf(needle);
  if (at < 0) return null;
  return { before: name.slice(0, at), match: name.slice(at, at + needle.length), after: name.slice(at + needle.length) };
}

/** Texto bate com o nome palavra a palavra (busca no mapa: os pins mudam enquanto digita). */
export function matchesWords(text: string, ...fields: (string | null | undefined)[]): boolean {
  const words = fold(text).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w));
  if (words.length === 0) return true;
  const hay = fields.map((f) => fold(f ?? ''));
  return words.every((w) => hay.some((h) => h.includes(w)));
}

const STOP = new Set(['de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'pra', 'para', 'com', 'por', 'ao']);
