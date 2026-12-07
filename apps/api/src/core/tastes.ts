import { conflict, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import { isEventKindKey, loadEventTypes } from './event-types.ts';
import type { EventKind } from './types.ts';

/**
 * Gostos de rolê cadastrados pela gestão ("Bares", "Baladas"...). A pessoa escolhe no cadastro e nas configurações, e o
 * app usa as palavras para ligar cada local ao gosto (pelo tipo do local) e os tipos de evento para ligar cada evento.
 * O catálogo fica numa chave do AppSetting (JSON), lido a cada pedido: o que a gestão muda vale na hora. Sem nada
 * gravado, vale `DEFAULT_TASTES` (os gostos que o app já tinha), e a primeira edição grava a lista inteira.
 *
 * Palavras: sem acento nem maiúscula (o app ignora os dois). "bar" casa só a palavra inteira; terminada em `*`
 * ("restaura*") casa qualquer palavra que comece assim ("restaurante"). Várias palavras ("casa noturna") valem juntas.
 */
export const TASTES_SETTING_KEY = 'taste.catalog';
export const TASTES_MAX = 30;
export const TASTE_LABEL_MAX = 40;
export const TASTE_HINT_MAX = 90;
export const TASTE_KEYWORDS_MAX = 40;
export const TASTE_KEYWORD_MAX = 40;

/** Ícones que a gestão pode escolher. Os desenhos ficam nos apps (`apps/web/src/lib/taste-icons.ts`). */
export const TASTE_ICONS = ['beer', 'drink', 'moon', 'mic', 'music', 'food', 'coffee', 'film', 'dice', 'gamepad', 'tree', 'ball', 'heart', 'star', 'book', 'palette', 'camera', 'users', 'paw'] as const;
export type TasteIcon = (typeof TASTE_ICONS)[number];

export type TasteOption = {
  id: string;
  icon: TasteIcon;
  label: string;
  hint: string;
  /** Palavras que casam com o tipo do local (texto livre do dono ou tipo do Google/OpenStreetMap). */
  keywords: string[];
  /** Tipos de evento que já são deste gosto, seja qual for o local. */
  kinds: EventKind[];
};

export interface TasteInput {
  icon?: unknown;
  label?: unknown;
  hint?: unknown;
  keywords?: unknown;
  kinds?: unknown;
}

/** Os gostos de origem (os nove que o app já tinha e RPG e jogos de mesa). Os ids ficam: as contas existentes guardam estes ids. */
export const DEFAULT_TASTES: readonly TasteOption[] = [
  { id: 'BAR', icon: 'beer', label: 'Bares', hint: 'Boteco, pub, música ao vivo, happy hour', keywords: ['bar', 'pub', 'boteco', 'botequim', 'choperia', 'cervejaria', 'biergarten', 'casa de show', 'casa de shows', 'samba'], kinds: [] },
  { id: 'NIGHT', icon: 'moon', label: 'Baladas', hint: 'Balada, festa, pista, noite', keywords: ['night*', 'balada*', 'boate*', 'danceteria', 'club', 'festa*', 'casa noturna'], kinds: ['NIGHT'] },
  { id: 'SHOW', icon: 'mic', label: 'Shows', hint: 'Música ao vivo, samba, pagode, sertanejo, rock', keywords: ['casa de show', 'casa de shows', 'show', 'shows', 'concert*', 'live music', 'music venue', 'musica ao vivo', 'samba', 'pagode', 'forro', 'sertanej*', 'rock', 'jazz'], kinds: ['SHOW'] },
  { id: 'FOOD', icon: 'food', label: 'Restaurantes', hint: 'Jantar, pizza, hambúrguer, japonês, rodízio', keywords: ['restaura*', 'pizza*', 'hamburg*', 'burger*', 'churrasc*', 'steak*', 'sushi*', 'japon*', 'lanchonete*', 'bistro*', 'cantina*', 'rodizio*', 'gastrono*', 'comida*', 'food'], kinds: ['GASTRONOMY'] },
  { id: 'CAFE', icon: 'coffee', label: 'Cafés e docerias', hint: 'Café, padaria, brunch, sorvete', keywords: ['cafe', 'cafes', 'cafeteria*', 'coffee*', 'padaria*', 'bakery*', 'confeitaria*', 'doceria*', 'sorvet*', 'ice cream', 'brunch*', 'tea house'], kinds: [] },
  { id: 'CULTURE', icon: 'film', label: 'Cinema e cultura', hint: 'Cinema, teatro, museu, exposição, stand-up', keywords: ['cinema*', 'movie*', 'teatro*', 'theater', 'theatre', 'museu*', 'museum*', 'galeria*', 'gallery', 'arts centre', 'centro cultural', 'exposi*', 'stand up', 'standup', 'comedia*', 'performing arts'], kinds: ['CINEMA', 'THEATER', 'EXHIBITION'] },
  { id: 'GAMES', icon: 'gamepad', label: 'Karaokê e jogos', hint: 'Karaokê, sinuca, boliche, fliperama, escape room', keywords: ['karaok*', 'sinuca*', 'bilhar*', 'snooker*', 'boliche*', 'bowling*', 'fliperama*', 'arcade*', 'escape*', 'jogos', 'game', 'games', 'amusement center'], kinds: [] },
  { id: 'RPG', icon: 'dice', label: 'RPG e jogos de mesa', hint: 'Campanha de RPG, board games, card games, mesa de D&D', keywords: ['rpg*', 'dungeons*', 'tabuleiro*', 'board game*', 'boardgame*', 'jogos de mesa', 'card game*', 'taverna*', 'ludica*', 'geek', 'nerd'], kinds: [] },
  { id: 'OUTDOOR', icon: 'tree', label: 'Ao ar livre', hint: 'Parque, praia, trilha, feira, piquenique', keywords: ['park', 'parque*', 'praia*', 'beach*', 'praca*', 'jardim*', 'garden*', 'trilha*', 'hiking', 'mirante*', 'viewpoint', 'camping*', 'feira*'], kinds: ['OUTDOOR'] },
  { id: 'SPORT', icon: 'ball', label: 'Esportes', hint: 'Jogo no estádio, futebol, beach tennis, corrida', keywords: ['stadium*', 'estadio*', 'arena*', 'ginasio*', 'esporte*', 'sport', 'sports', 'futebol*', 'soccer*', 'quadra*', 'beach tennis', 'tenis*', 'padel*', 'golf*', 'surf*', 'skate*', 'corrida*'], kinds: ['SPORT'] },
];

/** Gêneros musicais da segunda etapa do cadastro: só os mais procurados. Os ids ficam gravados nas contas. */
export const MUSIC_GENRES: readonly { id: string; label: string }[] = [
  { id: 'SERTANEJO', label: 'Sertanejo' },
  { id: 'FUNK', label: 'Funk' },
  { id: 'PAGODE', label: 'Pagode e samba' },
  { id: 'ROCK', label: 'Rock' },
  { id: 'POP', label: 'Pop' },
  { id: 'ELETRONICA', label: 'Eletrônica' },
  { id: 'RAP', label: 'Rap e hip hop' },
  { id: 'FORRO', label: 'Forró' },
  { id: 'MPB', label: 'MPB' },
];

/** Mantém só gêneros conhecidos, sem repetir, na ordem da lista. */
export function parseMusicGenres(value: unknown): string[] {
  if (!Array.isArray(value)) throw validationError('Envie a lista de gêneros', { musicGenres: 'Envie a lista de gêneros' });
  return MUSIC_GENRES.map((g) => g.id).filter((id) => value.includes(id));
}

/** Tipos com menos locais cadastrados que isto não aparecem na escolha do cadastro. */
export const TASTE_MIN_VENUES = 10;

function matcher(keywords: readonly string[]): RegExp {
  const parts = keywords.flatMap((raw) => {
    const stem = raw.trim().endsWith('*');
    const word = normalizeText(raw.replace(/\*+$/, ''));
    if (word === '') return [];
    const body = word.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(' ');
    return [`(?<![a-z0-9])${body}${stem ? '' : '(?![a-z0-9])'}`];
  });
  return parts.length === 0 ? /$^/ : new RegExp(parts.join('|'));
}

/** O texto digitado é uma das palavras do gosto ("balada" em "balada*", "bar" em "bar"); a partir de 3 letras vale o começo da palavra. */
function tasteMatchesText(taste: TasteOption, text: string): boolean {
  return taste.keywords.some((raw) => {
    const stem = raw.trim().endsWith('*');
    const word = normalizeText(raw.replace(/\*+$/, ''));
    return word !== '' && (word === text || (text.length >= 3 && word.startsWith(text)) || (stem && text.startsWith(word)));
  });
}

/**
 * Tipos de local (como estão cadastrados) que a busca por texto também deve trazer: os que têm a palavra digitada e os
 * dos gostos que usam essa palavra ("balada" traz Balada, night_club, Boate... pelo gosto Baladas). Texto curto não vale.
 */
export function categoriesForText(catalog: readonly TasteOption[], rows: readonly { category: string | null }[], rawText: string): string[] {
  const text = normalizeText(rawText);
  if (text.length < 3) return [];
  const own = new RegExp(`(?<![a-z0-9])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  const byTaste = catalog.filter((taste) => tasteMatchesText(taste, text)).map((taste) => matcher(taste.keywords));
  const out: string[] = [];
  for (const { category } of rows) {
    if (category === null || out.includes(category)) continue;
    const norm = normalizeText(category);
    if (own.test(norm) || byTaste.some((re) => re.test(norm))) out.push(category);
  }
  return out;
}

/** Gostos de um tipo de local (mesma regra do app: palavras do catálogo contra o tipo, sem acento). */
export function tasteIdsOfCategory(catalog: readonly TasteOption[], category: string | null | undefined): string[] {
  const text = normalizeText(category ?? '');
  if (text === '') return [];
  return catalog.filter((taste) => matcher(taste.keywords).test(text)).map((taste) => taste.id);
}

/** Gostos de um evento: os do tipo do evento e os do local. Sem nenhum, vale Bares (o padrão dos eventos de casa), como no app. */
export function tasteIdsOfEvent(catalog: readonly TasteOption[], event: { kind: EventKind }, category: string | null | undefined): string[] {
  const byKind = catalog.filter((taste) => taste.kinds.includes(event.kind)).map((taste) => taste.id);
  const all = [...new Set([...byKind, ...tasteIdsOfCategory(catalog, category)])];
  return all.length === 0 && catalog.some((taste) => taste.id === 'BAR') ? ['BAR'] : all;
}

function isTaste(v: unknown): v is TasteOption {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o['id'] === 'string' && typeof o['label'] === 'string' && typeof o['hint'] === 'string' && Array.isArray(o['keywords']) && Array.isArray(o['kinds']);
}

const clone = (t: TasteOption): TasteOption => ({ id: t.id, icon: t.icon, label: t.label, hint: t.hint, keywords: [...t.keywords], kinds: [...t.kinds] });

/** Lê o catálogo. Nada gravado ou linha estragada vira os gostos de origem (nunca deixa o cadastro sem gostos). */
export async function loadTastes(deps: Pick<CoreDeps, 'settings'>): Promise<TasteOption[]> {
  const row = await deps.settings.get(TASTES_SETTING_KEY);
  if (row) {
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        const items = parsed.filter(isTaste).map((o) => ({
          id: o.id,
          icon: (TASTE_ICONS as readonly unknown[]).includes(o.icon) ? (o.icon as TasteIcon) : 'star',
          label: o.label,
          hint: o.hint,
          keywords: o.keywords.filter((k): k is string => typeof k === 'string'),
          kinds: o.kinds.filter((k): k is EventKind => isEventKindKey(k)),
        }));
        if (items.length > 0) return items;
      }
    } catch {
      // cai nos gostos de origem
    }
  }
  return DEFAULT_TASTES.map(clone);
}

/** Mantém só gostos do catálogo, sem repetir, na ordem do catálogo. Lança erro de validação se não vier uma lista. */
export function parseTastes(value: unknown, catalog: readonly Pick<TasteOption, 'id'>[]): string[] {
  if (!Array.isArray(value)) throw validationError('Envie a lista de gostos', { tastes: 'Envie a lista de gostos' });
  return catalog.map((t) => t.id).filter((id) => value.includes(id));
}

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/[_\-\s]+/g, ' ').trim();
}

/** Palavras aceitas: separadas por vírgula ou linha, sem acento, sem repetir. */
function parseKeywords(raw: unknown, fields: Record<string, string>): string[] {
  const list = typeof raw === 'string' ? raw.split(/[\n,;]+/) : Array.isArray(raw) ? raw : undefined;
  if (!list) {
    fields['keywords'] = 'Informe ao menos uma palavra do tipo do local';
    return [];
  }
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const stem = item.trim().endsWith('*');
    const word = normalizeText(item.replace(/\*+$/, ''));
    if (word === '') continue;
    if (Array.from(word).length > TASTE_KEYWORD_MAX) {
      fields['keywords'] = `Cada palavra pode ter até ${TASTE_KEYWORD_MAX} caracteres`;
      return [];
    }
    const keyword = stem ? `${word}*` : word;
    if (!out.includes(keyword)) out.push(keyword);
  }
  if (out.length === 0) fields['keywords'] = 'Informe ao menos uma palavra do tipo do local';
  else if (out.length > TASTE_KEYWORDS_MAX) fields['keywords'] = `Use até ${TASTE_KEYWORDS_MAX} palavras`;
  return out;
}

function parseInput(input: TasteInput): Omit<TasteOption, 'id'> {
  const fields: Record<string, string> = {};
  const icon = typeof input.icon === 'string' && (TASTE_ICONS as readonly string[]).includes(input.icon) ? (input.icon as TasteIcon) : undefined;
  if (!icon) fields['icon'] = 'Escolha um ícone da lista';
  const label = typeof input.label === 'string' ? input.label.trim().replace(/\s+/g, ' ') : '';
  if (label === '') fields['label'] = 'Dê um nome (ex.: Bares)';
  else if (Array.from(label).length > TASTE_LABEL_MAX) fields['label'] = `Use até ${TASTE_LABEL_MAX} caracteres`;
  const hint = typeof input.hint === 'string' ? input.hint.trim().replace(/\s+/g, ' ') : '';
  if (hint === '') fields['hint'] = 'Descreva em poucas palavras (ex.: Boteco, pub, happy hour)';
  else if (Array.from(hint).length > TASTE_HINT_MAX) fields['hint'] = `Use até ${TASTE_HINT_MAX} caracteres`;
  const keywords = parseKeywords(input.keywords, fields);
  let kinds: EventKind[] = [];
  if (input.kinds !== undefined && input.kinds !== null) {
    if (!Array.isArray(input.kinds) || input.kinds.some((k) => !isEventKindKey(k))) fields['kinds'] = 'Tipo de evento inválido';
    else kinds = [...new Set(input.kinds as string[])];
  }
  if (!icon || Object.keys(fields).length > 0) throw validationError('Dados inválidos', fields);
  return { icon, label, hint, keywords, kinds };
}

/** Catálogo editado pela gestão. A conferência de papel ADMIN e a auditoria ficam no AdminService. */
export class TastesCatalog {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  list(): Promise<TasteOption[]> {
    return loadTastes(this.deps);
  }

  /** O catálogo com quantos locais cadastrados casam com cada gosto (o cadastro esconde os de menos de `TASTE_MIN_VENUES`). */
  async listWithCounts(): Promise<(TasteOption & { venueCount: number })[]> {
    const [items, rows] = await Promise.all([this.list(), this.deps.places.countVenuesByCategory()]);
    return items.map((taste) => {
      const re = matcher(taste.keywords);
      const venueCount = rows.reduce((sum, row) => (re.test(normalizeText(row.category ?? '')) ? sum + row.count : sum), 0);
      return { ...taste, venueCount };
    });
  }

  private async save(items: TasteOption[], adminId: string): Promise<TasteOption[]> {
    await this.deps.settings.set({ key: TASTES_SETTING_KEY, value: JSON.stringify(items), updatedAt: this.deps.clock.now(), updatedBy: adminId });
    return items;
  }

  /** Tipos de evento do gosto: só os do catálogo, na ordem do catálogo. */
  private async withKnownKinds(parsed: Omit<TasteOption, 'id'>): Promise<Omit<TasteOption, 'id'>> {
    if (parsed.kinds.length === 0) return parsed;
    const order = (await loadEventTypes(this.deps)).map((t) => t.id);
    if (parsed.kinds.some((k) => !order.includes(k))) throw validationError('Dados inválidos', { kinds: 'Tipo de evento inválido' });
    return { ...parsed, kinds: order.filter((k) => parsed.kinds.includes(k)) };
  }

  private static assertUnique(items: readonly TasteOption[], label: string, exceptId?: string): void {
    const key = label.toLocaleLowerCase('pt-BR');
    if (items.some((o) => o.id !== exceptId && o.label.toLocaleLowerCase('pt-BR') === key)) throw conflict('Já existe um gosto com esse nome', { label: 'Já existe um gosto com esse nome' });
  }

  async create(input: TasteInput, adminId: string): Promise<{ taste: TasteOption; items: TasteOption[] }> {
    const parsed = await this.withKnownKinds(parseInput(input));
    const items = await this.list();
    if (items.length >= TASTES_MAX) throw conflict(`Dá para cadastrar até ${TASTES_MAX} gostos`);
    TastesCatalog.assertUnique(items, parsed.label);
    const taste: TasteOption = { id: this.deps.ids.next(), ...parsed };
    return { taste, items: await this.save([...items, taste], adminId) };
  }

  async update(id: unknown, input: TasteInput, adminId: string): Promise<{ before: TasteOption; taste: TasteOption; items: TasteOption[] }> {
    const parsed = await this.withKnownKinds(parseInput(input));
    const items = await this.list();
    const before = items.find((o) => o.id === id);
    if (!before) throw notFound('Gosto não encontrado');
    TastesCatalog.assertUnique(items, parsed.label, before.id);
    const taste: TasteOption = { id: before.id, ...parsed };
    return { before, taste, items: await this.save(items.map((o) => (o.id === before.id ? taste : o)), adminId) };
  }

  async remove(id: unknown, adminId: string): Promise<{ taste: TasteOption; items: TasteOption[] }> {
    const items = await this.list();
    const taste = items.find((o) => o.id === id);
    if (!taste) throw notFound('Gosto não encontrado');
    if (items.length === 1) throw conflict('Mantenha ao menos um gosto cadastrado');
    return { taste, items: await this.save(items.filter((o) => o.id !== taste.id), adminId) };
  }

  /** Sobe (`up`) ou desce (`down`) uma posição: é a ordem das telas do app. */
  async move(id: unknown, direction: unknown, adminId: string): Promise<{ taste: TasteOption; items: TasteOption[] }> {
    if (direction !== 'up' && direction !== 'down') throw validationError('Dados inválidos', { direction: 'Use up ou down' });
    const items = await this.list();
    const index = items.findIndex((o) => o.id === id);
    const taste = items[index];
    if (!taste) throw notFound('Gosto não encontrado');
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= items.length) return { taste, items };
    const next = [...items];
    next[index] = next[target] as TasteOption;
    next[target] = taste;
    return { taste, items: await this.save(next, adminId) };
  }
}
