import type { ContentAlertNotifier, ContentAlertRecord, ContentAlertRepository, ContentAlertView } from '../content-watch.ts';
import type { InMemoryFeedRepository, InMemoryPostRepository, InMemoryUserRepository } from './in-memory.ts';

export class InMemoryContentAlertRepository implements ContentAlertRepository {
  readonly alerts = new Map<string, ContentAlertRecord>();
  private readonly parts: { users: InMemoryUserRepository; posts: InMemoryPostRepository; feed: InMemoryFeedRepository };

  constructor(parts: InMemoryContentAlertRepository['parts']) {
    this.parts = parts;
  }

  async create(alert: ContentAlertRecord): Promise<void> {
    this.alerts.set(alert.id, { ...alert, terms: [...alert.terms] });
  }

  private exists(a: ContentAlertRecord): boolean {
    if (a.contentId === null) return false;
    const { posts, feed } = this.parts;
    switch (a.kind) {
      case 'POST': return posts.posts.has(a.contentId);
      case 'POST_COMMENT': return posts.comments.has(a.contentId);
      case 'FEED_POST': return feed.posts.has(a.contentId);
      case 'FEED_COMMENT': return feed.comments.has(a.contentId);
    }
  }

  async list(query: { status: 'OPEN' | 'REVIEWED' | 'ALL'; limit: number; offset: number }): Promise<{ items: ContentAlertView[]; total: number }> {
    const name = (id: string | null) => (id ? (this.parts.users.profiles.get(id)?.username ?? null) : null);
    const all = [...this.alerts.values()]
      .filter((a) => query.status === 'ALL' || (query.status === 'OPEN' ? a.reviewedAt === null : a.reviewedAt !== null))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
    return {
      total: all.length,
      items: all.slice(query.offset, query.offset + query.limit).map((a) => ({ ...a, authorUsername: name(a.authorId), reviewedByUsername: name(a.reviewedById), contentExists: this.exists(a) })),
    };
  }

  async find(id: string): Promise<ContentAlertRecord | undefined> {
    const a = this.alerts.get(id);
    return a ? { ...a } : undefined;
  }

  async markReviewed(id: string, by: string | null, at: Date | null): Promise<void> {
    const a = this.alerts.get(id);
    if (a) this.alerts.set(id, { ...a, reviewedAt: at, reviewedById: by });
  }

  async countOpen(): Promise<number> {
    return [...this.alerts.values()].filter((a) => a.reviewedAt === null).length;
  }
}

export class FakeContentAlertNotifier implements ContentAlertNotifier {
  readonly sent: Parameters<ContentAlertNotifier['notify']>[0][] = [];

  async notify(input: Parameters<ContentAlertNotifier['notify']>[0]): Promise<void> {
    this.sent.push({ ...input, terms: [...input.terms] });
  }
}
