import { fold } from './explore-match.ts';

/**
 * O mesmo evento repetido em vários dias (a roda de samba de toda sexta, a peça em cartaz por três fins de semana) é
 * cadastrado como vários eventos. Nas listas da Home e do Explorar ele vira um item só: a próxima data, com as outras em `otherDates`.
 */

/** Outra data do mesmo evento. O título vem junto porque pode mudar um pouco ("Samba (terça)", "Samba (quarta)"). */
export interface EventDateRef {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

const WEEKDAY = '(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)s?(?:[\\s-]*feiras?)?';
const WEEKDAY_SHORT = '(?:seg|ter|qua|qui|sex|sab|dom)';
const MONTH = '(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)';
const DATE = `(?:\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?|\\d{1,2}\\s*(?:de\\s+)?${MONTH}(?:\\s*(?:de\\s+)?\\d{4})?)`;
const TIME = '(?:(?:as\\s+)?\\d{1,2}(?:h(?:\\d{2})?|:\\d{2}))';
const WHEN = `(?:${WEEKDAY}|${DATE}|${TIME})`;
const WHEN_IN_BRACKETS = `(?:dia\\s+)?(?:${WEEKDAY}|${DATE}|${TIME}|${WEEKDAY_SHORT})`;
const SEPARATOR = '[-–—|:,·•]';

/** "(sexta)", "[12/12]", "(sex e sáb, 20h)". */
const BRACKETS = new RegExp(`[([]\\s*${WHEN_IN_BRACKETS}(?:\\s*(?:,|/|-|\\be\\b|\\ba\\b)?\\s*${WHEN_IN_BRACKETS})*\\s*[)\\]]`, 'g');
/** "Sexta: ...", "12/12 - ...". */
const HEAD = new RegExp(`^${WHEN}\\s*${SEPARATOR}\\s*`);
/** "... - sexta", "... | 20h", "... nesta sexta", "... dia 12/12", "... 12 de dezembro". Dia da semana solto ("Samba de Sexta") faz parte do nome. */
const TAIL = new RegExp(`(?:\\s*${SEPARATOR}\\s*${WHEN}|\\s+(?:na|no|nesta|neste|dia|toda|todo)\\s+${WHEN}|\\s+${DATE})\\s*$`);

/** Título sem o que só diz quando é (dia da semana, data, hora), sem acento, maiúscula nem pontuação. */
export function seriesTitle(title: string): string {
  const plain = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const full = fold(title);
  let text = full.replace(BRACKETS, ' ').trim();
  for (let before = ''; before !== text; ) {
    before = text;
    text = text.replace(HEAD, '').replace(TAIL, '').trim();
  }
  // O título era só a data ("Sexta-feira - 12/12"): vale inteiro.
  return plain(text) || plain(full);
}

/**
 * Chave do evento que se repete: mesmo nome no mesmo lugar (e, em evento de pessoa, da mesma pessoa). Sem lugar ou sem
 * nome não dá para afirmar que é o mesmo: `null`, e o evento nunca é juntado a outro.
 */
export function seriesKey(e: { title: string; venueId: string | null; placeName?: string | null; authorId?: string | null }): string | null {
  const place = e.venueId ? `v:${e.venueId}` : e.placeName && fold(e.placeName) ? `p:${fold(e.placeName)}` : null;
  const title = seriesTitle(e.title);
  return place && title ? JSON.stringify([e.authorId ?? '', place, title]) : null;
}

interface SeriesItem {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  venue: { id: string; name: string };
  author?: { userId: string };
  cancelled?: boolean;
  postponed?: boolean;
  sponsored?: boolean;
  publishedAt?: string;
  otherDates?: EventDateRef[];
}

const byStart = (a: { startsAt: string; id: string }, b: { startsAt: string; id: string }): number => (a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : a.id < b.id ? -1 : 1);

/**
 * Junta as datas do mesmo evento num item só, no lugar da primeira que aparece na lista. Fica a próxima data que vai
 * acontecer (cancelada ou sem nova data só se não houver outra) e a publicação mais recente entre elas. Se uma das datas
 * é anúncio pago, é ela que fica: o anúncio leva ao evento que foi impulsionado.
 */
export function groupSeries<T extends SeriesItem>(items: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = seriesKey({ title: item.title, venueId: item.venue.id || null, placeName: item.venue.name, authorId: item.author?.userId ?? null }) ?? `id:${item.id}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0]!;
    const sorted = [...group].sort(byStart);
    const on = sorted.filter((i) => !i.cancelled && !i.postponed);
    const next = on.find((i) => i.sponsored) ?? on[0] ?? sorted[0]!;
    const others = on.filter((i) => i !== next);
    const published = group.flatMap((i) => (i.publishedAt ? [i.publishedAt] : [])).sort().at(-1);
    return {
      ...next,
      ...(published ? { publishedAt: published } : {}),
      ...(others.length > 0 ? { otherDates: others.map(({ id, title, startsAt, endsAt }) => ({ id, title, startsAt, endsAt })) } : {}),
    };
  });
}

/** Quando começa a primeira data do item, contando as outras datas (a que aparece pode não ser a primeira, se for anúncio). */
export function firstStart(item: { startsAt: string; otherDates?: EventDateRef[] }): string {
  return (item.otherDates ?? []).reduce((min, d) => (d.startsAt < min ? d.startsAt : min), item.startsAt);
}
