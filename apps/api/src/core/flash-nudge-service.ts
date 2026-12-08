import { forbidden, validationError } from './errors.ts';
import { unseenBy } from './flash-service.ts';
import type { CoreDeps, FlashWeekHourCount } from './ports.ts';
import { RETENTION_TIME_ZONE, hourOf } from './retention.ts';
import type { Actor } from './types.ts';

/**
 * "Quem topa hoje?": nos dias e horários em que mais gente liga o NOW, quem não ligou ainda recebe um convite para ligar
 * (e vê quem dos amigos já está livre). Para não virar spam: no máximo 2 por semana, com pelo menos 44 h entre um e
 * outro, só para quem abriu o app no último mês, tem amigos e aparelho com push, e nunca para quem desligou o convite
 * (ou silenciou todas) em Notificações. A gestão pode desligar tudo de uma vez.
 */

export const NUDGE_TIME_ZONE = RETENTION_TIME_ZONE;
/** Quantos dias de NOW ligado entram na conta dos horários de pico. */
export const NUDGE_LOOKBACK_DAYS = 28;
/** Abaixo disso (pessoa + hora) os dados não dizem nada: valem os horários padrão. */
export const NUDGE_MIN_SAMPLE = 30;
/** Dias da semana com convite (o melhor horário de cada um). */
export const NUDGE_MAX_SLOTS = 3;
/** Faixa de horas em que o convite pode sair (nada de madrugada nem de manhã cedo). */
export const NUDGE_EARLIEST_HOUR = 12;
export const NUDGE_LATEST_HOUR = 22;
/** Sem dados suficientes: quinta e sexta às 19 h e sábado às 17 h. */
export const NUDGE_DEFAULT_SLOTS: readonly PeakSlot[] = [
  { weekday: 4, hour: 19 },
  { weekday: 5, hour: 19 },
  { weekday: 6, hour: 17 },
];
export const NUDGE_MAX_PER_WEEK = 2;
export const NUDGE_MIN_GAP_HOURS = 44;
/** Só quem abriu o app nesse tempo (quem sumiu de vez não recebe um push por semana do nada). */
export const NUDGE_ACTIVE_DAYS = 30;
/** Ligou o NOW em até tanto tempo depois do convite: conta como "funcionou" no painel. */
export const NUDGE_CONVERSION_HOURS = 3;
/** Gestão: desligado quando o valor é `off`. */
export const NUDGE_SETTING_KEY = 'flash.nudge';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Quantas pessoas a consulta traz de cada vez e quantos convites saem por rodada (a próxima continua). */
const PAGE = 200;
const MAX_PER_RUN = 300;
/** Pessoas conferidas ao mesmo tempo (amigos e NOW de cada uma). */
const PARALLEL = 10;
/** Os horários de pico mudam devagar: recalcula a cada 6 h. */
const PEAKS_TTL_MS = 6 * HOUR_MS;

export interface PeakSlot {
  /** 0 = domingo. */
  weekday: number;
  hour: number;
}

export interface PeakPlan {
  slots: PeakSlot[];
  /** true quando saiu dos dados; false quando valem os horários padrão (pouco NOW ainda). */
  fromData: boolean;
  sample: number;
}

/**
 * Escolhe os horários do convite: para cada dia da semana, a hora (entre 12 h e 22 h) com mais gente ligando o NOW;
 * depois, os dias com mais gente nessa hora. Com pouco dado, valem os horários padrão.
 */
export function pickPeakSlots(rows: readonly FlashWeekHourCount[]): PeakPlan {
  const sample = rows.reduce((a, r) => a + r.users, 0);
  if (sample < NUDGE_MIN_SAMPLE) return { slots: [...NUDGE_DEFAULT_SLOTS], fromData: false, sample };
  const best = new Map<number, { hour: number; users: number }>();
  for (const r of rows) {
    if (r.hour < NUDGE_EARLIEST_HOUR || r.hour > NUDGE_LATEST_HOUR || r.users <= 0) continue;
    const cur = best.get(r.weekday);
    // Empate: a hora mais cedo (dá tempo de combinar).
    if (!cur || r.users > cur.users || (r.users === cur.users && r.hour < cur.hour)) best.set(r.weekday, { hour: r.hour, users: r.users });
  }
  if (best.size === 0) return { slots: [...NUDGE_DEFAULT_SLOTS], fromData: false, sample };
  const slots = [...best.entries()]
    .sort((a, b) => b[1].users - a[1].users || b[0] - a[0])
    .slice(0, NUDGE_MAX_SLOTS)
    .map(([weekday, v]) => ({ weekday, hour: v.hour }))
    .sort((a, b) => a.weekday - b.weekday);
  return { slots, fromData: true, sample };
}

/** Texto do convite: com amigo no NOW agora, o nome dele puxa mais do que qualquer frase. */
export function nudgeText(firstFriend: string | null, activeFriends: number): { title: string; body: string } {
  const title = 'Quem topa hoje?';
  if (activeFriends <= 0 || firstFriend === null) return { title, body: 'Dia de rolê! Liga o NOW e vê quem dos seus amigos está livre agora.' };
  if (activeFriends === 1) return { title, body: `${firstFriend} já está no NOW. Liga o seu e bora sair?` };
  const others = activeFriends - 1;
  return { title, body: `${firstFriend} e mais ${others} ${others === 1 ? 'amigo estão' : 'amigos estão'} no NOW agora. Liga o seu e bora?` };
}

const weekdayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: NUDGE_TIME_ZONE, weekday: 'short' });
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function weekdayOf(date: Date): number {
  return WEEKDAYS.indexOf(weekdayFormatter.format(date));
}

/** Meia-noite de hoje no fuso do convite (o Brasil não tem horário de verão: -03:00). */
function startOfDay(now: Date): Date {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: NUDGE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(`${day}T00:00:00-03:00`);
}

export interface NudgeOverview {
  enabled: boolean;
  slots: PeakSlot[];
  fromData: boolean;
  sample: number;
  /** Convites dos últimos 7 e 28 dias e quantos ligaram o NOW em até 3 h depois. */
  last7: { sent: number; turnedOn: number };
  last28: { sent: number; turnedOn: number };
  rules: { maxPerWeek: number; minGapHours: number; activeDays: number; conversionHours: number };
}

type Deps = Pick<CoreDeps, 'flashNudges' | 'flash' | 'follows' | 'users' | 'notifier' | 'clock' | 'settings'>;

export class FlashNudgeService {
  private readonly deps: Deps;
  private plan: { at: number; plan: PeakPlan } | null = null;
  /** Quem foi conferido e não tinha como receber (sem amigos, NOW ligado) neste horário: não confere de novo a cada rodada. */
  private skipped = { slot: '', ids: new Set<string>() };
  private running = false;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  async enabled(): Promise<boolean> {
    return (await this.deps.settings.get(NUDGE_SETTING_KEY))?.value !== 'off';
  }

  /** Horários de pico (guardados por 6 h). */
  async peaks(now: Date): Promise<PeakPlan> {
    const repo = this.deps.flashNudges;
    if (!repo) return { slots: [...NUDGE_DEFAULT_SLOTS], fromData: false, sample: 0 };
    if (this.plan && now.getTime() - this.plan.at < PEAKS_TTL_MS) return this.plan.plan;
    const rows = await repo.onsByWeekHour(new Date(now.getTime() - NUDGE_LOOKBACK_DAYS * DAY_MS), NUDGE_TIME_ZONE);
    const plan = pickPeakSlots(rows);
    this.plan = { at: now.getTime(), plan };
    return plan;
  }

  /** Manda os convites do horário de pico atual. Fora do pico, não consulta nada além dos horários. Devolve quantos saíram. */
  async sendDue(): Promise<number> {
    const repo = this.deps.flashNudges;
    if (!repo || this.running) return 0;
    this.running = true;
    try {
      const now = this.deps.clock.now();
      const weekday = weekdayOf(now);
      const hour = hourOf(now, NUDGE_TIME_ZONE);
      const plan = await this.peaks(now);
      if (!plan.slots.some((s) => s.weekday === weekday && s.hour === hour)) return 0;
      if (!(await this.enabled())) return 0;
      const slotKey = `${startOfDay(now).toISOString()}|${hour}`;
      if (this.skipped.slot !== slotKey) this.skipped = { slot: slotKey, ids: new Set() };

      const query = {
        activeSince: new Date(now.getTime() - NUDGE_ACTIVE_DAYS * DAY_MS),
        bornBefore: new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate())),
        nudgedSince: new Date(now.getTime() - NUDGE_MIN_GAP_HOURS * HOUR_MS),
        weekSince: new Date(now.getTime() - 7 * DAY_MS),
        maxPerWeek: NUDGE_MAX_PER_WEEK,
        onSince: startOfDay(now),
      };
      let sent = 0;
      let after: string | null = null;
      while (sent < MAX_PER_RUN) {
        const ids = await repo.listCandidates(query, after, PAGE);
        if (ids.length === 0) break;
        after = ids[ids.length - 1]!;
        const todo = ids.filter((id) => !this.skipped.ids.has(id));
        for (let i = 0; i < todo.length && sent < MAX_PER_RUN; i += PARALLEL) {
          const results = await Promise.all(todo.slice(i, i + PARALLEL).map((id) => this.nudge(id, now).catch(() => false)));
          sent += results.filter(Boolean).length;
        }
        if (ids.length < PAGE) break;
      }
      return sent;
    } finally {
      this.running = false;
    }
  }

  /** Confere e manda para uma pessoa. */
  private async nudge(userId: string, now: Date): Promise<boolean> {
    const { follows, flash, users, notifier, flashNudges } = this.deps;
    const friends = (await follows.listFriendIds(userId)).filter((id) => id !== userId);
    if (friends.length === 0) {
      this.skipped.ids.add(userId);
      return false;
    }
    const sessions = await flash.listActiveSessions([userId, ...friends], now);
    if (sessions.some((s) => s.userId === userId)) {
      this.skipped.ids.add(userId);
      return false;
    }
    let active = sessions.map((s) => s.userId);
    if (active.length > 0) {
      // Quem escondeu o NOW dela (ou de quem ela escondeu) não aparece no convite.
      const hidden = new Set(unseenBy(userId, await flash.listHidden(userId)));
      active = active.filter((id) => !hidden.has(id));
    }
    const first = active.length > 0 ? ((await users.findProfilesByIds([active[0]!]))[0]?.username ?? null) : null;
    const text = nudgeText(first, first === null ? 0 : active.length);
    // Grava antes de avisar: com duas instâncias ao mesmo tempo, o pior caso é não avisar, nunca avisar em dobro.
    await flashNudges!.record(userId, now);
    await notifier.notify({ userId, type: 'FLASH_INVITE', title: text.title, body: text.body, url: '/now?abrir=ligar', dedupeKey: 'flash-nudge' });
    return true;
  }

  async overview(actor: Actor): Promise<NudgeOverview> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    const now = this.deps.clock.now();
    const repo = this.deps.flashNudges;
    const within = NUDGE_CONVERSION_HOURS * HOUR_MS;
    const empty = { sent: 0, turnedOn: 0 };
    const [plan, enabled, last7, last28] = await Promise.all([
      this.peaks(now),
      this.enabled(),
      repo ? repo.stats(new Date(now.getTime() - 7 * DAY_MS), within) : empty,
      repo ? repo.stats(new Date(now.getTime() - 28 * DAY_MS), within) : empty,
    ]);
    return {
      enabled: enabled && repo !== undefined,
      slots: plan.slots,
      fromData: plan.fromData,
      sample: plan.sample,
      last7,
      last28,
      rules: { maxPerWeek: NUDGE_MAX_PER_WEEK, minGapHours: NUDGE_MIN_GAP_HOURS, activeDays: NUDGE_ACTIVE_DAYS, conversionHours: NUDGE_CONVERSION_HOURS },
    };
  }

  /** Liga ou desliga o convite para todo mundo. */
  async setEnabled(actor: Actor, input: { enabled?: unknown }): Promise<NudgeOverview> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    if (typeof input.enabled !== 'boolean') throw validationError('Dados inválidos', { enabled: 'Use true ou false' });
    await this.deps.settings.set({ key: NUDGE_SETTING_KEY, value: input.enabled ? 'on' : 'off', updatedAt: this.deps.clock.now(), updatedBy: actor.userId });
    return this.overview(actor);
  }
}
