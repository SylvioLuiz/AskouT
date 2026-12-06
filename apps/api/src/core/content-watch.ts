import { foldText } from './content-filter.ts';
import { conflict, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';

/**
 * Filtro de palavras da gestão (Gestão > Filtro de palavras).
 *
 * Cada palavra tem o seu modo:
 *  - BLOCK: o texto não é publicado (a pessoa vê o aviso de termo não permitido);
 *  - ALERT: o texto é publicado normalmente.
 * Nos dois casos fica um alerta automático na gestão e sai um e-mail para o mesmo endereço das denúncias (MODERATION_EMAIL).
 *
 * Comparação sem acento, sem maiúscula e sem "leetspeak" (p0rr@ = porra). A palavra casa inteira ("bar" não pega
 * "barco"); terminada em `*` casa o começo da palavra ("estupr*" pega "estuprador"). Várias palavras ("vou te matar")
 * valem juntas, nessa ordem.
 *
 * A lista fica numa chave do AppSetting (JSON). Fica em memória por pouco tempo para não ler o banco a cada comentário;
 * a gestão que edita neste servidor vê a mudança na hora.
 */
export const ALERT_WORDS_SETTING_KEY = 'moderation.alert-words';
export const ALERT_WORDS_MAX = 500;
export const ALERT_WORD_MAX = 60;
const CACHE_MS = 60_000;

export const ALERT_WORD_MODES = ['BLOCK', 'ALERT'] as const;
export type AlertWordMode = (typeof ALERT_WORD_MODES)[number];

export interface AlertWord {
  id: string;
  /** Como a gestão escreveu (com acento, se tiver). */
  term: string;
  mode: AlertWordMode;
  createdAt: string;
}

export interface AlertWordInput {
  term?: unknown;
  mode?: unknown;
}

/** Onde o texto foi escrito. */
export const CONTENT_ALERT_KINDS = ['POST', 'POST_COMMENT', 'FEED_POST', 'FEED_COMMENT'] as const;
export type ContentAlertKind = (typeof CONTENT_ALERT_KINDS)[number];

export const CONTENT_ALERT_KIND_LABEL: Record<ContentAlertKind, string> = {
  POST: 'post',
  POST_COMMENT: 'comentário de post',
  FEED_POST: 'publicação do feed',
  FEED_COMMENT: 'comentário do feed',
};

export interface ContentAlertRecord {
  id: string;
  kind: ContentAlertKind;
  /** O conteúdo publicado (post, comentário...). Nulo quando foi bloqueado ou já foi apagado. */
  contentId: string | null;
  /** Post do comentário (POST_COMMENT, FEED_COMMENT) ou o próprio post. */
  postId: string | null;
  authorId: string;
  /** Retrato do texto no momento (continua legível se o conteúdo for apagado). */
  text: string;
  /** Palavras da gestão que apareceram, como foram cadastradas. */
  terms: string[];
  blocked: boolean;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
}

export interface ContentAlertView extends ContentAlertRecord {
  authorUsername: string | null;
  reviewedByUsername: string | null;
  /** O conteúdo ainda existe (não foi bloqueado nem apagado). */
  contentExists: boolean;
}

export interface ContentAlertRepository {
  create(alert: ContentAlertRecord): Promise<void>;
  /** Mais novos primeiro. `status`: OPEN (sem revisão), REVIEWED ou todos. */
  list(query: { status: 'OPEN' | 'REVIEWED' | 'ALL'; limit: number; offset: number }): Promise<{ items: ContentAlertView[]; total: number }>;
  find(id: string): Promise<ContentAlertRecord | undefined>;
  markReviewed(id: string, by: string | null, at: Date | null): Promise<void>;
  countOpen(): Promise<number>;
}

/** E-mail para a equipe (o envio real é o ResendEmailSender, para os endereços do MODERATION_EMAIL). */
export interface ContentAlertNotifier {
  notify(input: { alertId: string; what: string; author: string; text: string; terms: string[]; blocked: boolean }): Promise<void>;
}

/** Texto dobrado em palavras separadas por um espaço: "Você é um LIXO!!" → "voce e um lixo". */
function words(raw: string): string[] {
  return foldText(raw).split(/[^a-z0-9]+/).filter(Boolean);
}

interface Matcher {
  word: AlertWord;
  parts: string[];
  prefix: boolean;
}

function matcherOf(word: AlertWord): Matcher | undefined {
  const prefix = word.term.trim().endsWith('*');
  const parts = words(word.term.replace(/\*+\s*$/, ''));
  return parts.length === 0 ? undefined : { word, parts, prefix };
}

function hits(tokens: string[], m: Matcher): boolean {
  const n = m.parts.length;
  for (let i = 0; i + n <= tokens.length; i += 1) {
    let ok = true;
    for (let j = 0; j < n; j += 1) {
      const t = tokens[i + j]!;
      const p = m.parts[j]!;
      // Só a última palavra aceita o `*`.
      if (!(t === p || (m.prefix && j === n - 1 && t.startsWith(p)))) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** Palavras da lista que aparecem no texto. */
export function matchAlertWords(text: string, list: readonly AlertWord[]): AlertWord[] {
  const tokens = words(text);
  if (tokens.length === 0) return [];
  return list.filter((w) => {
    const m = matcherOf(w);
    return m !== undefined && hits(tokens, m);
  });
}

function isWord(v: unknown): v is AlertWord {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o['id'] === 'string' && typeof o['term'] === 'string' && (ALERT_WORD_MODES as readonly unknown[]).includes(o['mode']);
}

function parseInput(input: AlertWordInput): { term: string; mode: AlertWordMode } {
  const fields: Record<string, string> = {};
  const term = typeof input.term === 'string' ? input.term.trim().replace(/\s+/g, ' ') : '';
  if (term === '' || words(term.replace(/\*+$/, '')).length === 0) fields['term'] = 'Escreva a palavra ou expressão';
  else if (Array.from(term).length > ALERT_WORD_MAX) fields['term'] = `Use até ${ALERT_WORD_MAX} caracteres`;
  const mode = (ALERT_WORD_MODES as readonly unknown[]).includes(input.mode) ? (input.mode as AlertWordMode) : undefined;
  if (!mode) fields['mode'] = 'Escolha "Bloquear" ou "Só alertar"';
  if (!mode || Object.keys(fields).length > 0) throw validationError('Dados inválidos', fields);
  return { term, mode };
}

const keyOf = (term: string) => words(term).join(' ') + (term.trim().endsWith('*') ? '*' : '');

export const BLOCKED_CONTENT_MESSAGE = 'Este texto contém termos que não são permitidos no AskouT';

/** Resultado da conferência, para gravar o alerta depois que o conteúdo for salvo. */
export interface Screening {
  kind: ContentAlertKind;
  authorId: string;
  text: string;
  terms: string[];
}

/** Lista de palavras (gestão) e conferência dos textos publicados (posts, comentários, feed). */
export class ContentWatch {
  private readonly deps: CoreDeps;
  private cache: { at: number; items: AlertWord[] } | undefined;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  async list(): Promise<AlertWord[]> {
    const row = await this.deps.settings.get(ALERT_WORDS_SETTING_KEY);
    if (!row) return [];
    try {
      const parsed: unknown = JSON.parse(row.value);
      return Array.isArray(parsed) ? parsed.filter(isWord).map((w) => ({ id: w.id, term: w.term, mode: w.mode, createdAt: typeof w.createdAt === 'string' ? w.createdAt : '' })) : [];
    } catch {
      return [];
    }
  }

  private async cached(): Promise<AlertWord[]> {
    const now = Date.now();
    if (this.cache && now - this.cache.at < CACHE_MS) return this.cache.items;
    const items = await this.list();
    this.cache = { at: now, items };
    return items;
  }

  private async save(items: AlertWord[], adminId: string): Promise<AlertWord[]> {
    await this.deps.settings.set({ key: ALERT_WORDS_SETTING_KEY, value: JSON.stringify(items), updatedAt: this.deps.clock.now(), updatedBy: adminId });
    this.cache = undefined;
    return items;
  }

  private static assertUnique(items: readonly AlertWord[], term: string, exceptId?: string): void {
    const key = keyOf(term);
    if (items.some((w) => w.id !== exceptId && keyOf(w.term) === key)) throw conflict('Essa palavra já está na lista', { term: 'Essa palavra já está na lista' });
  }

  async create(input: AlertWordInput, adminId: string): Promise<{ word: AlertWord; items: AlertWord[] }> {
    const parsed = parseInput(input);
    const items = await this.list();
    if (items.length >= ALERT_WORDS_MAX) throw conflict(`Dá para cadastrar até ${ALERT_WORDS_MAX} palavras`);
    ContentWatch.assertUnique(items, parsed.term);
    const word: AlertWord = { id: this.deps.ids.next(), ...parsed, createdAt: this.deps.clock.now().toISOString() };
    return { word, items: await this.save([...items, word], adminId) };
  }

  async update(id: unknown, input: AlertWordInput, adminId: string): Promise<{ before: AlertWord; word: AlertWord; items: AlertWord[] }> {
    const parsed = parseInput(input);
    const items = await this.list();
    const before = items.find((w) => w.id === id);
    if (!before) throw notFound('Palavra não encontrada');
    ContentWatch.assertUnique(items, parsed.term, before.id);
    const word: AlertWord = { ...before, ...parsed };
    return { before, word, items: await this.save(items.map((w) => (w.id === before.id ? word : w)), adminId) };
  }

  async remove(id: unknown, adminId: string): Promise<{ word: AlertWord; items: AlertWord[] }> {
    const items = await this.list();
    const word = items.find((w) => w.id === id);
    if (!word) throw notFound('Palavra não encontrada');
    return { word, items: await this.save(items.filter((w) => w.id !== word.id), adminId) };
  }

  /**
   * Confere o texto antes de salvar. Com palavra de bloqueio: grava o alerta (bloqueado), avisa a equipe e lança o erro
   * de validação no `field`. Com palavra só de alerta: devolve a conferência, para `record` depois de salvar.
   */
  async screen(authorId: string, kind: ContentAlertKind, parts: (string | null | undefined)[], field: string): Promise<Screening | undefined> {
    const text = parts.filter((p): p is string => typeof p === 'string' && p.trim() !== '').join('\n');
    if (text === '') return undefined;
    const list = await this.cached();
    if (list.length === 0) return undefined;
    const found = matchAlertWords(text, list);
    if (found.length === 0) return undefined;
    const screening: Screening = { kind, authorId, text, terms: found.map((w) => w.term) };
    if (found.some((w) => w.mode === 'BLOCK')) {
      await this.save_alert(screening, { contentId: null, postId: null }, true);
      throw validationError(BLOCKED_CONTENT_MESSAGE, { [field]: BLOCKED_CONTENT_MESSAGE });
    }
    return screening;
  }

  /** Grava o alerta do conteúdo já publicado e avisa a equipe. Nunca derruba a publicação. */
  async record(screening: Screening | undefined, ids: { contentId: string; postId: string | null }): Promise<void> {
    if (!screening) return;
    await this.save_alert(screening, ids, false);
  }

  private async save_alert(s: Screening, ids: { contentId: string | null; postId: string | null }, blocked: boolean): Promise<void> {
    const alert: ContentAlertRecord = {
      id: this.deps.ids.next(), kind: s.kind, contentId: ids.contentId, postId: ids.postId, authorId: s.authorId, text: s.text.slice(0, 4000), terms: s.terms, blocked,
      createdAt: this.deps.clock.now(), reviewedAt: null, reviewedById: null,
    };
    try {
      await this.deps.contentAlerts.create(alert);
    } catch {
      return;
    }
    const notifier = this.deps.contentAlertNotifier;
    if (!notifier) return;
    const author = (await this.deps.users.findProfileById(s.authorId).catch(() => undefined))?.username ?? 'alguém';
    void notifier.notify({ alertId: alert.id, what: CONTENT_ALERT_KIND_LABEL[s.kind], author, text: alert.text, terms: s.terms, blocked }).catch(() => undefined);
  }

  // ---------- Aba "Alertas automáticos" (a conferência de ADMIN fica no AdminService) ----------

  alerts(query: { status?: unknown; limit?: unknown; offset?: unknown }): Promise<{ items: ContentAlertView[]; total: number; limit: number; offset: number }> {
    const status = query.status === 'reviewed' ? 'REVIEWED' : query.status === 'all' ? 'ALL' : 'OPEN';
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 30));
    const offset = Math.max(0, Number(query.offset) || 0);
    return this.deps.contentAlerts.list({ status, limit, offset }).then((r) => ({ ...r, limit, offset }));
  }

  async review(id: unknown, adminId: string, reviewed: boolean): Promise<ContentAlertRecord> {
    const alert = typeof id === 'string' && id.length <= 64 ? await this.deps.contentAlerts.find(id) : undefined;
    if (!alert) throw notFound('Alerta não encontrado');
    const at = reviewed ? this.deps.clock.now() : null;
    await this.deps.contentAlerts.markReviewed(alert.id, reviewed ? adminId : null, at);
    return { ...alert, reviewedAt: at, reviewedById: reviewed ? adminId : null };
  }
}

const shared = new WeakMap<object, ContentWatch>();

/** Uma instância por núcleo (mesma lista em memória para posts, feed e gestão). */
export function contentWatchFor(deps: CoreDeps): ContentWatch {
  let watch = shared.get(deps.contentAlerts);
  if (!watch) {
    watch = new ContentWatch(deps);
    shared.set(deps.contentAlerts, watch);
  }
  return watch;
}
