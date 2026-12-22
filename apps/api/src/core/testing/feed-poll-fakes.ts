import type { FeedPollOption, FeedPollRecord, FeedPollRepository, FeedPollSuggestionOutcome, FeedPollVoteRecord } from '../feed-poll-ports.ts';
import type { FollowRepository } from '../ports.ts';

export class InMemoryFeedPollRepository implements FeedPollRepository {
  readonly polls = new Map<string, FeedPollRecord>();
  readonly votes = new Map<string, FeedPollVoteRecord>();
  readonly shown = new Map<string, { pollId: string; userId: string; suggestedId: string; shownAt: Date }>();
  private readonly follows: FollowRepository;

  constructor(follows: FollowRepository) {
    this.follows = follows;
  }

  async find(id: string): Promise<FeedPollRecord | undefined> {
    const p = this.polls.get(id);
    return p ? { ...p } : undefined;
  }

  async listByDay(day: string): Promise<FeedPollRecord[]> {
    return [...this.polls.values()].filter((p) => p.day === day).sort((a, b) => a.slot - b.slot).map((p) => ({ ...p }));
  }

  private queue(): FeedPollRecord[] {
    return [...this.polls.values()].filter((p) => p.day === null).sort((a, b) => a.position - b.position);
  }

  async publishNext(day: string, slot: number): Promise<FeedPollRecord | undefined> {
    const already = (await this.listByDay(day)).find((p) => p.slot === slot);
    const next = this.queue()[0];
    if (already || !next) return already;
    this.polls.set(next.id, { ...next, day, slot });
    return this.find(next.id);
  }

  async list(limit: number): Promise<FeedPollRecord[]> {
    const published = [...this.polls.values()].filter((p) => p.day !== null).sort((a, b) => (a.day! < b.day! ? 1 : a.day! > b.day! ? -1 : a.slot - b.slot));
    return [...this.queue().slice(0, limit), ...published.slice(0, limit)].map((p) => ({ ...p }));
  }

  async create(poll: FeedPollRecord): Promise<void> {
    this.polls.set(poll.id, { ...poll });
  }

  async updateQueued(id: string, patch: { question?: string; options?: FeedPollOption[]; position?: number }): Promise<boolean> {
    const p = this.polls.get(id);
    if (!p || p.day !== null) return false;
    this.polls.set(id, { ...p, ...patch });
    return true;
  }

  async deleteQueued(id: string): Promise<boolean> {
    return this.polls.get(id)?.day === null && this.polls.delete(id);
  }

  async vote(vote: FeedPollVoteRecord): Promise<void> {
    this.votes.set(`${vote.pollId}|${vote.userId}`, { ...vote });
  }

  async findVote(pollId: string, userId: string): Promise<FeedPollVoteRecord | undefined> {
    return this.votes.get(`${pollId}|${userId}`);
  }

  async counts(pollIds: readonly string[]): Promise<{ pollId: string; option: string; count: number }[]> {
    const out = new Map<string, { pollId: string; option: string; count: number }>();
    for (const v of this.votes.values()) {
      if (!pollIds.includes(v.pollId)) continue;
      const key = `${v.pollId}|${v.option}`;
      out.set(key, { pollId: v.pollId, option: v.option, count: (out.get(key)?.count ?? 0) + 1 });
    }
    return [...out.values()];
  }

  async sameVoters(q: { pollId: string; userId: string; option: string; latCell: number; lngCell: number }, limit: number): Promise<string[]> {
    return [...this.votes.values()]
      .filter((v) => v.pollId === q.pollId && v.option === q.option && v.userId !== q.userId && v.latCell !== null && v.lngCell !== null && Math.abs(v.latCell - q.latCell) <= 1 && Math.abs(v.lngCell - q.lngCell) <= 1)
      .sort((a, b) => b.votedAt.getTime() - a.votedAt.getTime() || (a.userId < b.userId ? -1 : 1))
      .slice(0, limit)
      .map((v) => v.userId);
  }

  async forgetRegions(before: Date): Promise<number> {
    let n = 0;
    for (const [key, v] of this.votes) {
      if (v.votedAt >= before || v.latCell === null) continue;
      this.votes.set(key, { ...v, latCell: null, lngCell: null });
      n += 1;
    }
    return n;
  }

  async recordShown(pollId: string, userId: string, suggestedIds: readonly string[], at: Date): Promise<void> {
    for (const suggestedId of suggestedIds) {
      const key = `${pollId}|${userId}|${suggestedId}`;
      if (!this.shown.has(key)) this.shown.set(key, { pollId, userId, suggestedId, shownAt: at });
    }
  }

  async outcomes(): Promise<FeedPollSuggestionOutcome[]> {
    const out: FeedPollSuggestionOutcome[] = [];
    for (const s of this.shown.values()) {
      const f = await this.follows.get(s.userId, s.suggestedId);
      if (!f) continue;
      const b = await this.follows.get(s.suggestedId, s.userId);
      out.push({ ...s, followedAt: f.createdAt, accepted: f.status === 'ACCEPTED', followedBackAt: b?.status === 'ACCEPTED' ? b.createdAt : null });
    }
    return out;
  }
}
