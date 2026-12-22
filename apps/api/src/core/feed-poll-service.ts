import { recordAudit } from './audit.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { FeedPollOption, FeedPollRecord, FeedPollRepository, FeedPollSuggestionOutcome } from './feed-poll-ports.ts';
import type { FollowService } from './follow-service.ts';
import { brtParts } from './now-nudge-service.ts';
import type { CoreDeps } from './ports.ts';
import type { Actor, PublicProfile } from './types.ts';

/** Quantas enquetes saem por dia. O feed espalha elas entre os outros posts. */
export const FEED_POLLS_PER_DAY = 3;
export const FEED_POLL_LIMITS = { questionMin: 5, questionMax: 90, optionMax: 30, optionsMin: 2, optionsMax: 5 } as const;
/** Quantas pessoas a enquete sugere por vez. */
export const FEED_POLL_PEOPLE_MAX = 10;
/** Com menos votos que isto, o app não mostra porcentagem (com 1 ou 2 votos daria para adivinhar quem votou). */
export const FEED_POLL_MIN_VOTES_SHOWN = 5;
/** A região do voto some depois disto. */
export const FEED_POLL_REGION_DAYS = 7;
/** Amizade formada em até este tanto de dias depois da sugestão conta como surgida da enquete. */
export const FEED_POLL_FRIENDSHIP_DAYS = 14;
const VOTERS_SCAN = 60;
const LIST_MAX = 200;
const FRIENDSHIPS_SHOWN = 30;
const DAY_MS = 86_400_000;

export interface FeedPollView {
  id: string;
  question: string;
  options: { id: string; label: string; percent: number | null }[];
  /** A opção em que a pessoa votou, ou null. */
  mine: string | null;
  /** Votou com localização (ou tem região salva): entra nas sugestões. */
  located: boolean;
  /** Quem votou igual e é de região próxima. Só sugestão de amizade. */
  people: PublicProfile[];
}

export interface AdminFeedPollRow {
  id: string;
  question: string;
  status: 'TODAY' | 'QUEUED' | 'PAST';
  /** Dia em que saiu ou, na fila, o dia previsto. */
  day: string;
  options: { id: string; label: string; votes: number }[];
  votes: number;
  /** Quantas vezes alguém seguiu uma pessoa sugerida nesta enquete. */
  follows: number;
  friendships: number;
}

export interface AdminFeedPolls {
  today: string;
  polls: AdminFeedPollRow[];
  friendships: { total: number; last7Days: number; recent: { pollId: string; question: string; at: string; people: [string, string] }[] };
}

/** "AAAA-MM-DD" no horário de Brasília. */
export function pollDay(now: Date): string {
  return brtParts(now).label.slice(0, 10);
}

/** Dia seguinte (ou `n` dias depois) de um "AAAA-MM-DD". */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Quadrado de cerca de 11 km da região do voto. */
export function regionCell(lat: number, lng: number): { latCell: number; lngCell: number } {
  return { latCell: Math.round(lat * 10), lngCell: Math.round(lng * 10) };
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * O que surgiu das sugestões: quem seguiu e que amizades (os dois se seguem) se formaram até 14 dias depois. Se o mesmo
 * par apareceu em mais de uma enquete, o crédito é da última mostrada antes de acontecer. Cada amizade conta uma vez.
 */
export function creditOutcomes(rows: readonly FeedPollSuggestionOutcome[]): { follows: { pollId: string }[]; friendships: { pollId: string; a: string; b: string; at: Date }[] } {
  const limit = FEED_POLL_FRIENDSHIP_DAYS * DAY_MS;
  const inWindow = (shown: Date, at: Date) => at.getTime() >= shown.getTime() && at.getTime() - shown.getTime() <= limit;
  const follows = new Map<string, { pollId: string }>();
  const friendships = new Map<string, { pollId: string; a: string; b: string; at: Date }>();
  for (const r of [...rows].sort((x, y) => y.shownAt.getTime() - x.shownAt.getTime())) {
    const directed = `${r.userId}>${r.suggestedId}`;
    if (!follows.has(directed) && inWindow(r.shownAt, r.followedAt)) follows.set(directed, { pollId: r.pollId });
    if (!r.accepted || !r.followedBackAt) continue;
    const at = r.followedAt > r.followedBackAt ? r.followedAt : r.followedBackAt;
    const key = pairKey(r.userId, r.suggestedId);
    if (!friendships.has(key) && inWindow(r.shownAt, at)) friendships.set(key, { pollId: r.pollId, a: r.userId, b: r.suggestedId, at });
  }
  return { follows: [...follows.values()], friendships: [...friendships.values()].sort((x, y) => y.at.getTime() - x.at.getTime()) };
}

export class FeedPollService {
  private readonly deps: CoreDeps;
  private readonly follows: FollowService;

  constructor(deps: CoreDeps, follows: FollowService) {
    this.deps = deps;
    this.follows = follows;
  }

  private get repo(): FeedPollRepository | undefined {
    return this.deps.feedPolls;
  }

  private need(): FeedPollRepository {
    if (!this.repo) throw notFound('Enquetes indisponíveis');
    return this.repo;
  }

  /**
   * As enquetes de hoje, até FEED_POLLS_PER_DAY. A primeira pessoa do dia a abrir o app publica as próximas da fila: dia
   * sem ninguém não gasta enquete. Se a fila acaba no meio do dia, sai o que houver.
   */
  async today(viewerId: string): Promise<FeedPollView[]> {
    if (!this.repo) return [];
    const day = pollDay(this.deps.clock.now());
    const polls = await this.repo.listByDay(day);
    for (let slot = 0; slot < FEED_POLLS_PER_DAY; slot += 1) {
      if (polls.some((p) => p.slot === slot)) continue;
      const poll = await this.repo.publishNext(day, slot);
      if (!poll) break;
      polls.push(poll);
    }
    const shown = polls.sort((a, b) => a.slot - b.slot).slice(0, FEED_POLLS_PER_DAY);
    return Promise.all(shown.map((p) => this.view(viewerId, p)));
  }

  /**
   * Vota (ou troca o voto) na enquete de hoje. A posição é opcional e vira só um quadrado de cerca de 11 km; sem ela, vale a
   * região salva no perfil. Sem nenhuma das duas o voto conta, mas não há sugestão de amizade.
   */
  async vote(viewerId: string, pollId: string, input: { option?: unknown; lat?: unknown; lng?: unknown }): Promise<FeedPollView> {
    const repo = this.need();
    const now = this.deps.clock.now();
    const poll = await repo.find(pollId);
    if (!poll || poll.day === null) throw notFound('Enquete não encontrada');
    if (poll.day !== pollDay(now)) throw conflict('Esta enquete já encerrou');
    const option = poll.options.find((o) => o.id === input.option);
    if (!option) throw validationError('Escolha uma opção', { option: 'Escolha uma das opções' });
    const { lat, lng } = input;
    let at: { lat: number; lng: number } | undefined;
    if (lat !== undefined || lng !== undefined) {
      if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw validationError('Posição inválida', { lat: 'Coordenadas fora do intervalo' });
      at = { lat, lng };
    } else at = await this.deps.regions.find(viewerId);
    const cell = at ? regionCell(at.lat, at.lng) : { latCell: null, lngCell: null };
    await repo.vote({ pollId, userId: viewerId, option: option.id, ...cell, votedAt: now });
    await repo.forgetRegions(new Date(now.getTime() - FEED_POLL_REGION_DAYS * DAY_MS));
    return this.view(viewerId, poll);
  }

  private async view(viewerId: string, poll: FeedPollRecord): Promise<FeedPollView> {
    const repo = this.need();
    const mine = await repo.findVote(poll.id, viewerId);
    const counts = mine ? await repo.counts([poll.id]) : [];
    const total = counts.reduce((n, c) => n + c.count, 0);
    const percent = (id: string) => (total >= FEED_POLL_MIN_VOTES_SHOWN ? Math.round(((counts.find((c) => c.option === id)?.count ?? 0) / total) * 100) : null);
    const located = mine !== undefined && mine.latCell !== null && mine.lngCell !== null;
    let people: PublicProfile[] = [];
    if (mine && mine.latCell !== null && mine.lngCell !== null) {
      const ids = await repo.sameVoters({ pollId: poll.id, userId: viewerId, option: mine.option, latCell: mine.latCell, lngCell: mine.lngCell }, VOTERS_SCAN);
      people = await this.follows.suggestAmong(viewerId, ids, FEED_POLL_PEOPLE_MAX);
      if (people.length > 0) await repo.recordShown(poll.id, viewerId, people.map((p) => p.userId), this.deps.clock.now());
    }
    return { id: poll.id, question: poll.question, options: poll.options.map((o) => ({ ...o, percent: percent(o.id) })), mine: mine?.option ?? null, located, people };
  }

  // ---------- Gestão ----------

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  /** Ver a gestão não publica nada: só quem abre o app publica a do dia. */
  async adminList(actor: Actor): Promise<AdminFeedPolls> {
    this.assertAdmin(actor);
    const repo = this.need();
    const now = this.deps.clock.now();
    const today = pollDay(now);
    const rows = await repo.list(LIST_MAX);
    const counts = await repo.counts(rows.map((r) => r.id));
    const credit = creditOutcomes(await repo.outcomes());
    const queue = rows.filter((r) => r.day === null).sort((a, b) => a.position - b.position);
    // As vagas de hoje que ainda estão livres são as primeiras da fila.
    const filled = Math.min(FEED_POLLS_PER_DAY, rows.filter((r) => r.day === today).length);
    const queuedDay = (i: number) => addDays(today, Math.floor((filled + i) / FEED_POLLS_PER_DAY));
    const row = (r: FeedPollRecord, status: AdminFeedPollRow['status'], day: string): AdminFeedPollRow => {
      const options = r.options.map((o) => ({ ...o, votes: counts.find((c) => c.pollId === r.id && c.option === o.id)?.count ?? 0 }));
      return {
        id: r.id, question: r.question, status, day, options,
        votes: options.reduce((n, o) => n + o.votes, 0),
        follows: credit.follows.filter((f) => f.pollId === r.id).length,
        friendships: credit.friendships.filter((f) => f.pollId === r.id).length,
      };
    };
    const shown = credit.friendships.slice(0, FRIENDSHIPS_SHOWN);
    const names = new Map((await this.deps.users.findProfilesByIds([...new Set(shown.flatMap((f) => [f.a, f.b]))])).map((p) => [p.userId, p.username]));
    const questions = new Map(rows.map((r) => [r.id, r.question]));
    const since = now.getTime() - 7 * DAY_MS;
    return {
      today,
      polls: [
        ...rows.filter((r) => r.day === today).sort((a, b) => a.slot - b.slot).map((r) => row(r, 'TODAY', today)),
        ...queue.map((r, i) => row(r, 'QUEUED', queuedDay(i))),
        ...rows.filter((r) => r.day !== null && r.day !== today).sort((a, b) => (a.day! < b.day! ? 1 : a.day! > b.day! ? -1 : a.slot - b.slot)).map((r) => row(r, 'PAST', r.day!)),
      ],
      friendships: {
        total: credit.friendships.length,
        last7Days: credit.friendships.filter((f) => f.at.getTime() >= since).length,
        recent: shown.map((f) => ({ pollId: f.pollId, question: questions.get(f.pollId) ?? '', at: f.at.toISOString(), people: [names.get(f.a) ?? 'conta removida', names.get(f.b) ?? 'conta removida'] })),
      },
    };
  }

  private parse(input: { question?: unknown; options?: unknown }): { question: string; options: FeedPollOption[] } {
    const L = FEED_POLL_LIMITS;
    const problems: Record<string, string> = {};
    const question = typeof input.question === 'string' ? input.question.trim().replace(/\s+/g, ' ') : '';
    if (question.length < L.questionMin || question.length > L.questionMax) problems.question = `Escreva a pergunta (de ${L.questionMin} a ${L.questionMax} caracteres)`;
    const labels = Array.isArray(input.options) ? input.options.map((o) => (typeof o === 'string' ? o.trim().replace(/\s+/g, ' ') : '')).filter((o) => o !== '') : [];
    if (labels.length < L.optionsMin || labels.length > L.optionsMax) problems.options = `Use de ${L.optionsMin} a ${L.optionsMax} opções`;
    else if (labels.some((l) => l.length > L.optionMax)) problems.options = `Cada opção pode ter até ${L.optionMax} caracteres`;
    else if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) problems.options = 'Há opções repetidas';
    if (Object.keys(problems).length > 0) throw validationError(Object.values(problems)[0]!, problems);
    return { question, options: labels.map((label, i) => ({ id: String(i + 1), label })) };
  }

  /** Entra no fim da fila. */
  async create(actor: Actor, input: { question?: unknown; options?: unknown }): Promise<AdminFeedPolls> {
    this.assertAdmin(actor);
    const repo = this.need();
    const { question, options } = this.parse(input);
    const last = (await repo.list(LIST_MAX)).reduce((max, r) => Math.max(max, r.position), 0);
    const poll: FeedPollRecord = { id: this.deps.ids.next(), question, options, day: null, slot: 0, position: last + 1, createdById: actor.userId, createdAt: this.deps.clock.now() };
    await repo.create(poll);
    await this.audit(actor, 'FEED_POLL_CREATED', poll);
    return this.adminList(actor);
  }

  async update(actor: Actor, id: string, input: { question?: unknown; options?: unknown }): Promise<AdminFeedPolls> {
    this.assertAdmin(actor);
    const poll = await this.queued(id);
    const next = this.parse(input);
    if (!(await this.need().updateQueued(id, next))) throw conflict('Esta enquete já foi publicada e não muda mais');
    await this.audit(actor, 'FEED_POLL_UPDATED', { ...poll, question: next.question });
    return this.adminList(actor);
  }

  /** Troca de lugar com a de cima (`up`) ou a de baixo (`down`) na fila. */
  async move(actor: Actor, id: string, direction: unknown): Promise<AdminFeedPolls> {
    this.assertAdmin(actor);
    if (direction !== 'up' && direction !== 'down') throw validationError('Direção inválida', { direction: 'Use up ou down' });
    const repo = this.need();
    await this.queued(id);
    const queue = (await repo.list(LIST_MAX)).filter((r) => r.day === null).sort((a, b) => a.position - b.position);
    const i = queue.findIndex((r) => r.id === id);
    const other = queue[direction === 'up' ? i - 1 : i + 1];
    const self = queue[i];
    if (self && other) {
      await repo.updateQueued(self.id, { position: other.position });
      await repo.updateQueued(other.id, { position: self.position });
    }
    return this.adminList(actor);
  }

  async remove(actor: Actor, id: string): Promise<AdminFeedPolls> {
    this.assertAdmin(actor);
    const poll = await this.queued(id);
    if (!(await this.need().deleteQueued(id))) throw conflict('Esta enquete já foi publicada e não dá para apagar');
    await this.audit(actor, 'FEED_POLL_REMOVED', poll);
    return this.adminList(actor);
  }

  private async queued(id: string): Promise<FeedPollRecord> {
    const poll = await this.need().find(id);
    if (!poll) throw notFound('Enquete não encontrada');
    if (poll.day !== null) throw conflict('Esta enquete já foi publicada e não muda mais');
    return poll;
  }

  private audit(actor: Actor, action: 'FEED_POLL_CREATED' | 'FEED_POLL_UPDATED' | 'FEED_POLL_REMOVED', poll: FeedPollRecord): Promise<void> {
    return recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action, targetType: 'FEED_POLL', targetId: poll.id, targetLabel: poll.question });
  }
}
