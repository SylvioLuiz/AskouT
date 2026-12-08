import type { ReportInboxRepository, ReportReplyRecord, ReportSnapshot, ReportSubjectKind, ReportType } from '../report-inbox.ts';
import type { PostReportReason, ReportResolution } from '../types.ts';
import type { InMemoryConversationRepository, InMemoryEventRoomRepository, InMemoryFeedRepository, InMemoryPlaceRepository, InMemoryPostRepository, InMemoryUserRepository, InMemoryVenueStoryRepository } from './in-memory.ts';

type Base = { id: string; reporterId: string; reason: PostReportReason; createdAt: Date; resolvedAt?: Date | null; resolution?: ReportResolution | null };

/** Lê as denúncias direto dos outros repositórios em memória, como o Prisma lê das tabelas. */
export class InMemoryReportInboxRepository implements ReportInboxRepository {
  readonly replies = new Map<string, ReportReplyRecord>();
  private readonly parts: {
    users: InMemoryUserRepository;
    posts: InMemoryPostRepository;
    conversations: InMemoryConversationRepository;
    eventRoom: InMemoryEventRoomRepository;
    venueStories: InMemoryVenueStoryRepository;
    feed: InMemoryFeedRepository;
    places: InMemoryPlaceRepository;
  };

  constructor(parts: InMemoryReportInboxRepository['parts']) {
    this.parts = parts;
  }

  private username(userId: string | null | undefined): string | null {
    return userId ? (this.parts.users.profiles.get(userId)?.username ?? null) : null;
  }

  private all(): ReportSnapshot[] {
    const { users, posts, conversations, eventRoom, venueStories, feed, places } = this.parts;
    const snap = (type: ReportType, r: Base, kind: ReportSubjectKind, name: string | null | undefined): ReportSnapshot => ({
      type, id: r.id, reporterId: r.reporterId, reason: r.reason, subjectKind: kind, subjectName: name ?? null, createdAt: r.createdAt, resolvedAt: r.resolvedAt ?? null, resolution: r.resolution ?? null,
    });
    const out: ReportSnapshot[] = [];
    for (const r of posts.reports.values()) {
      const post = posts.posts.get(r.postId);
      out.push(post?.eventTitle ? snap('POST', r, 'EVENT', post.eventTitle) : snap('POST', r, 'POST', this.username(post?.authorId)));
    }
    for (const r of eventRoom.storyReports.values()) out.push(snap('EVENT_STORY', r, 'EVENT_STORY', this.username(eventRoom.stories.get(r.storyId)?.userId)));
    for (const r of venueStories.reports.values()) {
      const story = venueStories.stories.get(r.storyId);
      out.push(snap('VENUE_STORY', r, 'VENUE_STORY', story ? places.venues.get(story.venueId)?.name : null));
    }
    for (const r of conversations.reports.values()) {
      if (r.messageId) out.push(snap('CONVERSATION', r, 'MESSAGE', this.username(r.reportedUserId)));
      else out.push(r.reportedUserId ? snap('CONVERSATION', r, 'CONVERSATION', this.username(r.reportedUserId)) : snap('CONVERSATION', r, 'GROUP', conversations.conversations.get(r.conversationId)?.name));
    }
    for (const [key, r] of users.reports) {
      if (key.endsWith(':BLOCK')) continue;
      out.push(snap('USER', r, r.kind === 'COMMENT' ? 'COMMENT' : 'PROFILE', this.username(r.reportedUserId)));
    }
    for (const r of feed.reports.values()) out.push(snap('FEED', r, r.kind === 'COMMENT' ? 'FEED_COMMENT' : 'FEED_POST', this.username(r.reportedUserId)));
    return out;
  }

  async findReport(type: ReportType, id: string): Promise<ReportSnapshot | undefined> {
    return this.all().find((r) => r.type === type && r.id === id);
  }

  async saveReply(reply: ReportReplyRecord): Promise<void> {
    const key = `${reply.reportType}:${reply.reportId}`;
    const previous = this.replies.get(key);
    this.replies.set(key, { ...reply, id: previous?.id ?? reply.id });
  }

  async listMade(reporterId: string, limit: number): Promise<ReportSnapshot[]> {
    return this.all()
      .filter((r) => r.reporterId === reporterId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  async listReplies(reporterId: string, limit: number): Promise<ReportReplyRecord[]> {
    return [...this.replies.values()]
      .filter((r) => r.reporterId === reporterId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async markSeen(reporterId: string, ids: string[] | undefined, at: Date): Promise<void> {
    for (const [key, r] of this.replies) if (r.reporterId === reporterId && r.seenAt === null && (!ids || ids.includes(r.id))) this.replies.set(key, { ...r, seenAt: at });
  }
}
