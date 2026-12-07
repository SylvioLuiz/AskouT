import { forbidden, validationError } from './errors.ts';
import { AUTO_PUSH_STATUSES } from './ports.ts';
import type { AutoPushDelivery, AutoPushFilter, AutoPushStatus, CoreDeps } from './ports.ts';
import type { Actor } from './types.ts';

/** Quanto tempo o registro das notificações automáticas fica guardado. */
export const AUTO_PUSH_RETENTION_DAYS = 90;
const PAGE_DEFAULT = 50;
const PAGE_MAX = 200;

export interface AutoPushView {
  id: string;
  user: { id: string; username: string; displayName: string } | null;
  type: string;
  title: string;
  body: string;
  url: string;
  status: AutoPushStatus;
  deliveries: AutoPushDelivery[];
  createdAt: string;
}

export interface AutoPushPage {
  items: AutoPushView[];
  limit: number;
  offset: number;
  hasMore: boolean;
  total: number;
}

export interface AutoPushQuery {
  limit?: unknown;
  offset?: unknown;
  q?: unknown;
  userId?: unknown;
  type?: unknown;
  status?: unknown;
  from?: unknown;
  to?: unknown;
}

type Deps = Pick<CoreDeps, 'autoPushes' | 'users' | 'clock'>;

/**
 * Notificações automáticas: o que o próprio sistema mandou (mensagem, convite, lembrete, curtida…), para quem, a
 * situação do envio e em quais aparelhos chegou. Só leitura, para a gestão. A notificação da gestão tem o relatório dela.
 */
export class AutoPushService {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async list(actor: Actor, query: AutoPushQuery): Promise<AutoPushPage> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    const num = (v: unknown, fallback: number) => (typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback);
    const limit = Math.min(Math.max(num(query.limit, PAGE_DEFAULT), 1), PAGE_MAX);
    const offset = num(query.offset, 0);
    const repo = this.deps.autoPushes;
    if (!repo) return { items: [], limit, offset, hasMore: false, total: 0 };
    const filter = await this.filterOf(query);
    if (filter === undefined) return { items: [], limit, offset, hasMore: false, total: 0 };
    const [rows, total] = await Promise.all([repo.list(filter, offset, limit + 1), repo.count(filter)]);
    const page = rows.slice(0, limit);
    const ids = [...new Set(page.map((r) => r.userId))];
    const profiles = ids.length > 0 ? await this.deps.users.findProfilesByIds(ids) : [];
    const people = new Map(profiles.map((p) => [p.userId, { id: p.userId, username: p.username, displayName: p.displayName }]));
    return {
      items: page.map((r) => ({ id: r.id, user: people.get(r.userId) ?? null, type: r.type, title: r.title, body: r.body, url: r.url, status: r.status, deliveries: r.deliveries, createdAt: r.createdAt.toISOString() })),
      limit,
      offset,
      hasMore: rows.length > limit,
      total,
    };
  }

  /** Apaga o que passou do prazo de guarda. Chamado pela limpeza periódica. */
  async purgeOld(): Promise<number> {
    const repo = this.deps.autoPushes;
    if (!repo) return 0;
    return repo.purgeBefore(new Date(this.deps.clock.now().getTime() - AUTO_PUSH_RETENTION_DAYS * 86_400_000));
  }

  /** `undefined`: o filtro não acha ninguém (ex.: @ que não existe). */
  private async filterOf(query: AutoPushQuery): Promise<AutoPushFilter | undefined> {
    const filter: AutoPushFilter = {};
    const str = (v: unknown, max: number, field: string): string | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      if (typeof v !== 'string' || v.length > max) throw validationError('Filtro inválido', { [field]: 'Valor inválido' });
      return v.trim() || undefined;
    };
    const day = (v: unknown, field: string, end: boolean): Date | undefined => {
      const s = str(v, 10, field);
      if (s === undefined) return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw validationError('Filtro inválido', { [field]: 'Use AAAA-MM-DD' });
      const d = new Date(`${s}T00:00:00-03:00`);
      if (Number.isNaN(d.getTime())) throw validationError('Filtro inválido', { [field]: 'Data inválida' });
      return end ? new Date(d.getTime() + 86_400_000) : d;
    };
    const userId = str(query.userId, 64, 'userId');
    if (userId) filter.userId = userId;
    const type = str(query.type, 40, 'type');
    if (type) filter.type = type;
    const status = str(query.status, 20, 'status');
    if (status) {
      if (!(AUTO_PUSH_STATUSES as readonly string[]).includes(status)) throw validationError('Filtro inválido', { status: 'Valor inválido' });
      filter.status = status as AutoPushStatus;
    }
    const from = day(query.from, 'from', false);
    const to = day(query.to, 'to', true);
    if (from) filter.from = from;
    if (to) filter.to = to;
    const q = str(query.q, 100, 'q');
    if (q?.startsWith('@')) {
      // "@fulano": as notificações dessa pessoa.
      const profile = await this.deps.users.findProfileByUsername(q.slice(1).toLowerCase());
      if (!profile) return undefined;
      if (filter.userId && filter.userId !== profile.userId) return undefined;
      filter.userId = profile.userId;
    } else if (q) {
      filter.text = q;
    }
    return filter;
  }
}
