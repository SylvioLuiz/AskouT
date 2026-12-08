import { createHash } from 'node:crypto';
import { forbidden, validationError } from './errors.ts';
import type { AdminPushPlatform, AdminPushRecord, CoreDeps } from './ports.ts';
import type { Actor } from './types.ts';

/**
 * "Quem topa hoje?": notificação que chama todo mundo para ligar o NOW, sozinha, nos dias e horas que a gestão marca
 * (de preferência os de pico, que o painel mostra). Cada envio vira uma notificação da gestão (mesmo relatório de entrega
 * e de quem tocou) e o painel daqui soma quem ligou o NOW nas horas seguintes.
 */

export const NOW_NUDGE_SETTING_KEY = 'now-nudge';
export const NOW_NUDGE_RUNS_KEY = 'now-nudge-runs';
export const NOW_NUDGE_URL = '/now';
export const NOW_NUDGE_DEFAULT_TITLE = 'Quem topa hoje?';
export const NOW_NUDGE_DEFAULT_BODY = 'Ligue o NOW e veja quais amigos estão livres para sair.';
/** Depois do envio, quem ligou o NOW dentro deste tempo conta como "ligou depois". */
export const NOW_NUDGE_CONVERSION_HOURS = 3;
/** Semanas de dados para achar os picos. */
export const NOW_NUDGE_PEAK_WEEKS = 4;
/** Só sai nos primeiros minutos da hora marcada: se o servidor ficou fora a hora toda, aquele envio é pulado. */
export const NOW_NUDGE_SEND_WINDOW_MINUTES = 30;
/** A sugestão só olha horas em que faz sentido chamar para sair hoje. */
export const NOW_NUDGE_SUGGEST_HOURS = { from: 10, to: 21 } as const;
export const NOW_NUDGE_SUGGEST_COUNT = 3;
const TITLE_MAX = 80;
const BODY_MAX = 240;
const SLOTS_MAX = 21;
const RUNS_KEPT = 60;
const RUNS_SHOWN = 14;
const ACTIVITY_ROWS_MAX = 150_000;
const TURNED_ON_ROWS_MAX = 50_000;
/**
 * Para não virar spam: cada pessoa recebe no máximo 2 por semana, com pelo menos 44 h entre um e outro, e só quem abriu o
 * app nos últimos 30 dias, tem pelo menos um amigo e não ligou o NOW no dia. Quem desligou o "Quem topa hoje?" (ou
 * silenciou todas) em Notificações nunca recebe.
 */
export const NOW_NUDGE_MAX_PER_WEEK = 2;
export const NOW_NUDGE_MIN_GAP_HOURS = 44;
export const NOW_NUDGE_ACTIVE_DAYS = 30;
const AUDIENCE_PAGE = 1000;
const AUDIENCE_MAX = 200_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Horário de Brasília, sem horário de verão desde 2019 (o mesmo do painel de retenção). */
const BRT_OFFSET_MS = -3 * HOUR_MS;

/** Dia da semana (0 = domingo) e hora cheia, no horário de Brasília. */
export interface NowNudgeSlot {
  day: number;
  hour: number;
}

export interface NowNudgeConfig {
  enabled: boolean;
  title: string;
  body: string;
  slots: NowNudgeSlot[];
  platforms: AdminPushPlatform[];
}

export interface NowNudgeRunView {
  /** Notificação da gestão criada para este envio (dá para abrir o relatório em Notificações). */
  pushId: string;
  /** Dia e hora marcados, no horário de Brasília ("2026-12-11 18"). */
  slot: string;
  at: string;
  status: AdminPushRecord['status'] | 'MISSING';
  delivered: number;
  /** Pessoas com pelo menos um aparelho que recebeu. */
  reached: number;
  opened: number;
  /** Das pessoas que receberam, quantas ligaram o NOW nas horas seguintes ao envio. */
  turnedOn: number;
  /** A janela de "ligou depois" ainda está aberta: o número ainda pode subir. */
  counting: boolean;
}

export interface NowNudgePeaks {
  weeks: number;
  /** [dia da semana][hora]: pessoas usando o app (pessoa, dia e hora contam uma vez). */
  activity: number[][];
  /** [dia da semana][hora]: vezes que alguém ligou o NOW. */
  nowOn: number[][];
  /** Os horários de pico sugeridos (um por dia, nos dias mais fortes). */
  suggested: NowNudgeSlot[];
  /** false: sem dados ainda, a sugestão é um palpite (fim de tarde de quinta e sexta, tarde de sábado). */
  fromData: boolean;
  /** O teto de linhas cortou os dados mais antigos. */
  truncated: boolean;
}

export interface NowNudgeView {
  config: NowNudgeConfig;
  /** Próximo envio (ISO), ou null se desligado ou sem horários. */
  next: string | null;
  peaks: NowNudgePeaks;
  runs: NowNudgeRunView[];
}

interface RunRecord {
  slot: string;
  pushId: string;
  at: string;
}

type Deps = Pick<CoreDeps, 'adminPushes' | 'settings' | 'dwell' | 'flash' | 'clock' | 'nowNudgeAudience'>;

const DEFAULT_CONFIG: NowNudgeConfig = { enabled: false, title: NOW_NUDGE_DEFAULT_TITLE, body: NOW_NUDGE_DEFAULT_BODY, slots: [], platforms: ['IOS', 'ANDROID'] };
const GUESS_SLOTS: NowNudgeSlot[] = [
  { day: 4, hour: 18 },
  { day: 5, hour: 18 },
  { day: 6, hour: 15 },
];

/** Dia (contado desde 1970, no horário de Brasília), dia da semana e hora de um instante. */
export function brtParts(date: Date): { dayNumber: number; day: number; hour: number; minute: number; label: string } {
  const local = new Date(date.getTime() + BRT_OFFSET_MS);
  return {
    dayNumber: Math.floor(local.getTime() / DAY_MS),
    day: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    label: `${local.toISOString().slice(0, 10)} ${String(local.getUTCHours()).padStart(2, '0')}`,
  };
}

/** Id fixo por dia e hora: duas instâncias da API não conseguem criar o mesmo envio duas vezes (o banco recusa o segundo). */
export function runPushId(slot: string): string {
  const h = createHash('sha256').update(`now-nudge:${slot}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const grid = (): number[][] => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
const slotKey = (s: NowNudgeSlot) => s.day * 24 + s.hour;
const sortSlots = (slots: NowNudgeSlot[]) => [...slots].sort((a, b) => slotKey(a) - slotKey(b));

/** Lê o que está gravado, aceitando só o que faz sentido (um valor estragado volta ao padrão, sem derrubar nada). */
export function parseConfig(raw: string | undefined): NowNudgeConfig {
  if (!raw) return { ...DEFAULT_CONFIG, slots: [], platforms: [...DEFAULT_CONFIG.platforms] };
  try {
    const v = JSON.parse(raw) as Partial<NowNudgeConfig>;
    const slots = Array.isArray(v.slots) ? v.slots.filter((s): s is NowNudgeSlot => !!s && Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && Number.isInteger(s.hour) && s.hour >= 0 && s.hour <= 23) : [];
    const platforms = Array.isArray(v.platforms) ? (['IOS', 'ANDROID'] as const).filter((p) => v.platforms!.includes(p)) : [];
    return {
      enabled: v.enabled === true,
      title: typeof v.title === 'string' && v.title.trim() ? v.title : NOW_NUDGE_DEFAULT_TITLE,
      body: typeof v.body === 'string' && v.body.trim() ? v.body : NOW_NUDGE_DEFAULT_BODY,
      slots: sortSlots(slots),
      platforms: platforms.length > 0 ? [...platforms] : [...DEFAULT_CONFIG.platforms],
    };
  } catch {
    return { ...DEFAULT_CONFIG, slots: [], platforms: [...DEFAULT_CONFIG.platforms] };
  }
}

/** Próximo dia e hora marcados a partir de `now` (a hora atual conta se ainda está na janela de envio e não saiu). */
export function nextSend(slots: NowNudgeSlot[], now: Date, alreadySent: (slot: string) => boolean): Date | null {
  if (slots.length === 0) return null;
  const wanted = new Set(slots.map(slotKey));
  const startOfHour = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  for (let i = 0; i <= 7 * 24; i += 1) {
    const at = new Date(startOfHour.getTime() + i * HOUR_MS);
    const p = brtParts(at);
    if (!wanted.has(p.day * 24 + p.hour)) continue;
    if (i === 0 && (brtParts(now).minute >= NOW_NUDGE_SEND_WINDOW_MINUTES || alreadySent(p.label))) continue;
    return i === 0 ? now : at;
  }
  return null;
}

/** Um horário por dia (o mais forte do dia, entre 10h e 21h), nos dias mais fortes. */
export function suggestSlots(activity: number[][], nowOn: number[][]): { slots: NowNudgeSlot[]; fromData: boolean } {
  const maxA = Math.max(0, ...activity.flat());
  const maxN = Math.max(0, ...nowOn.flat());
  if (maxA === 0 && maxN === 0) return { slots: GUESS_SLOTS.map((s) => ({ ...s })), fromData: false };
  // Uso do app e NOW ligado pesam igual, cada um em relação ao próprio máximo.
  const score = (d: number, h: number) => (maxA > 0 ? activity[d]![h]! / maxA : 0) + (maxN > 0 ? nowOn[d]![h]! / maxN : 0);
  const best: { day: number; hour: number; score: number }[] = [];
  for (let d = 0; d < 7; d += 1) {
    let top: { day: number; hour: number; score: number } | undefined;
    for (let h = NOW_NUDGE_SUGGEST_HOURS.from; h <= NOW_NUDGE_SUGGEST_HOURS.to; h += 1) {
      const s = score(d, h);
      if (s > 0 && (!top || s > top.score)) top = { day: d, hour: h, score: s };
    }
    if (top) best.push(top);
  }
  const slots = best.sort((a, b) => b.score - a.score || a.day - b.day).slice(0, NOW_NUDGE_SUGGEST_COUNT).map(({ day, hour }) => ({ day, hour }));
  return { slots: sortSlots(slots), fromData: slots.length > 0 };
}

export class NowNudgeService {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  async config(): Promise<NowNudgeConfig> {
    return parseConfig((await this.deps.settings.get(NOW_NUDGE_SETTING_KEY))?.value);
  }

  private async runs(): Promise<RunRecord[]> {
    const raw = (await this.deps.settings.get(NOW_NUDGE_RUNS_KEY))?.value;
    if (!raw) return [];
    try {
      const v = JSON.parse(raw) as unknown;
      return Array.isArray(v) ? v.filter((r): r is RunRecord => !!r && typeof r.slot === 'string' && typeof r.pushId === 'string' && typeof r.at === 'string') : [];
    } catch {
      return [];
    }
  }

  async view(actor: Actor): Promise<NowNudgeView> {
    this.assertAdmin(actor);
    const [config, runs, peaks] = await Promise.all([this.config(), this.runs(), this.peaks()]);
    const sent = new Set(runs.map((r) => r.slot));
    const now = this.deps.clock.now();
    const next = config.enabled ? nextSend(config.slots, now, (s) => sent.has(s)) : null;
    return { config, next: next?.toISOString() ?? null, peaks, runs: await this.runViews(runs.slice(0, RUNS_SHOWN)) };
  }

  async save(actor: Actor, input: { enabled?: unknown; title?: unknown; body?: unknown; slots?: unknown; platforms?: unknown }): Promise<NowNudgeView> {
    this.assertAdmin(actor);
    const problems: Record<string, string> = {};
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    if (title === '' || title.length > TITLE_MAX) problems.title = `Informe o título (até ${TITLE_MAX} caracteres)`;
    if (body === '' || body.length > BODY_MAX) problems.body = `Informe o texto (até ${BODY_MAX} caracteres)`;
    const slots: NowNudgeSlot[] = [];
    if (!Array.isArray(input.slots)) problems.slots = 'Escolha os horários';
    else {
      const seen = new Set<number>();
      for (const raw of input.slots as unknown[]) {
        const s = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
        if (!Number.isInteger(s.day) || (s.day as number) < 0 || (s.day as number) > 6 || !Number.isInteger(s.hour) || (s.hour as number) < 0 || (s.hour as number) > 23) {
          problems.slots = 'Horário inválido';
          break;
        }
        const slot = { day: s.day as number, hour: s.hour as number };
        if (seen.has(slotKey(slot))) continue;
        seen.add(slotKey(slot));
        slots.push(slot);
      }
      if (!problems.slots && slots.length > SLOTS_MAX) problems.slots = `Escolha até ${SLOTS_MAX} horários`;
    }
    const enabled = input.enabled === true;
    if (enabled && !problems.slots && slots.length === 0) problems.slots = 'Escolha pelo menos um horário para ligar';
    const platforms = Array.isArray(input.platforms) ? (['IOS', 'ANDROID'] as const).filter((p) => (input.platforms as unknown[]).includes(p)) : [];
    if (platforms.length === 0) problems.platforms = 'Escolha iPhone, Android ou os dois';
    if (Object.keys(problems).length > 0) throw validationError('Confira os campos', problems);
    const config: NowNudgeConfig = { enabled, title, body, slots: sortSlots(slots), platforms: [...platforms] };
    await this.deps.settings.set({ key: NOW_NUDGE_SETTING_KEY, value: JSON.stringify(config), updatedAt: this.deps.clock.now(), updatedBy: actor.userId });
    return this.view(actor);
  }

  /**
   * Chamado a cada minuto. Na hora marcada (nos primeiros minutos dela) cria a notificação da gestão para todo mundo com
   * o app, que o agendador de notificações manda em seguida. Devolve se criou.
   */
  async runDue(): Promise<boolean> {
    const repo = this.deps.adminPushes;
    if (!repo) return false;
    const config = await this.config();
    if (!config.enabled || config.slots.length === 0) return false;
    const now = this.deps.clock.now();
    const p = brtParts(now);
    if (p.minute >= NOW_NUDGE_SEND_WINDOW_MINUTES) return false;
    if (!config.slots.some((s) => s.day === p.day && s.hour === p.hour)) return false;
    const runs = await this.runs();
    if (runs.some((r) => r.slot === p.label)) return false;
    const id = runPushId(p.label);
    if (await repo.find(id)) return false;
    // Com os limites por pessoa, a lista é congelada agora (quem pode receber neste horário); sem eles, vai para todo mundo.
    const userIds = this.deps.nowNudgeAudience ? await this.eligible(now) : null;
    const record: AdminPushRecord = {
      id, title: config.title, body: config.body, url: NOW_NUDGE_URL, audience: userIds ? 'USERS' : 'ALL', userIds: userIds ?? [], areaLabel: null, platforms: config.platforms,
      sendAt: now, status: 'SCHEDULED', createdById: null, createdAt: now, sentAt: null, total: 0, delivered: 0, failed: 0, opened: 0,
    };
    try {
      await repo.create(record);
    } catch {
      // Outra instância criou primeiro (mesmo id).
      return false;
    }
    if (userIds && userIds.length > 0) await this.deps.nowNudgeAudience!.record(userIds, now);
    const next = [{ slot: p.label, pushId: id, at: now.toISOString() }, ...runs].slice(0, RUNS_KEPT);
    await this.deps.settings.set({ key: NOW_NUDGE_RUNS_KEY, value: JSON.stringify(next), updatedAt: now, updatedBy: null });
    return true;
  }

  /** Quem pode receber agora, dentro dos limites por pessoa. */
  private async eligible(now: Date): Promise<string[]> {
    const audience = this.deps.nowNudgeAudience!;
    const local = new Date(now.getTime() + BRT_OFFSET_MS);
    const query = {
      activeSince: new Date(now.getTime() - NOW_NUDGE_ACTIVE_DAYS * DAY_MS),
      bornBefore: new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate())),
      nudgedSince: new Date(now.getTime() - NOW_NUDGE_MIN_GAP_HOURS * HOUR_MS),
      weekSince: new Date(now.getTime() - 7 * DAY_MS),
      maxPerWeek: NOW_NUDGE_MAX_PER_WEEK,
      // Meia-noite de hoje no horário de Brasília.
      onSince: new Date(Math.floor(local.getTime() / DAY_MS) * DAY_MS - BRT_OFFSET_MS),
    };
    const out: string[] = [];
    let after: string | null = null;
    while (out.length < AUDIENCE_MAX) {
      const page = await audience.listCandidates(query, after, AUDIENCE_PAGE);
      out.push(...page);
      if (page.length < AUDIENCE_PAGE) break;
      after = page[page.length - 1]!;
    }
    return out;
  }

  private async runViews(runs: RunRecord[]): Promise<NowNudgeRunView[]> {
    const repo = this.deps.adminPushes;
    const listTurnedOn = this.deps.flash.listTurnedOn?.bind(this.deps.flash);
    const now = this.deps.clock.now();
    const out: NowNudgeRunView[] = [];
    for (const run of runs) {
      const push = repo ? await repo.find(run.pushId) : undefined;
      if (!push) {
        out.push({ pushId: run.pushId, slot: run.slot, at: run.at, status: 'MISSING', delivered: 0, reached: 0, opened: 0, turnedOn: 0, counting: false });
        continue;
      }
      const deliveries = await repo!.listDeliveries(push.id);
      const reached = new Set(deliveries.filter((d) => d.result === 'SENT').map((d) => d.userId));
      const from = push.sentAt ?? push.sendAt;
      const until = new Date(from.getTime() + NOW_NUDGE_CONVERSION_HOURS * HOUR_MS);
      let turnedOn = 0;
      if (listTurnedOn && reached.size > 0 && from <= now) {
        const who = new Set((await listTurnedOn(from, until, TURNED_ON_ROWS_MAX)).map((r) => r.userId).filter((u) => reached.has(u)));
        turnedOn = who.size;
      }
      out.push({ pushId: push.id, slot: run.slot, at: (push.sentAt ?? push.sendAt).toISOString(), status: push.status, delivered: push.delivered, reached: reached.size, opened: push.opened, turnedOn, counting: until > now });
    }
    return out;
  }

  private async peaks(): Promise<NowNudgePeaks> {
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - NOW_NUDGE_PEAK_WEEKS * 7 * DAY_MS);
    const activity = grid();
    const nowOn = grid();
    const [rows, ons] = await Promise.all([
      this.deps.dwell.listAllSince(since, ACTIVITY_ROWS_MAX + 1),
      this.deps.flash.listTurnedOn ? this.deps.flash.listTurnedOn(since, new Date(now.getTime() + 60_000), TURNED_ON_ROWS_MAX + 1) : Promise.resolve([]),
    ]);
    const truncated = rows.length > ACTIVITY_ROWS_MAX || ons.length > TURNED_ON_ROWS_MAX;
    const seen = new Set<string>();
    for (const r of rows.slice(0, ACTIVITY_ROWS_MAX)) {
      const p = brtParts(r.createdAt);
      const key = `${r.userId}|${p.dayNumber}|${p.hour}`;
      if (seen.has(key)) continue;
      seen.add(key);
      activity[p.day]![p.hour]! += 1;
    }
    for (const r of ons.slice(0, TURNED_ON_ROWS_MAX)) {
      const p = brtParts(r.at);
      nowOn[p.day]![p.hour]! += 1;
    }
    const { slots, fromData } = suggestSlots(activity, nowOn);
    return { weeks: NOW_NUDGE_PEAK_WEEKS, activity, nowOn, suggested: slots, fromData, truncated };
  }
}
