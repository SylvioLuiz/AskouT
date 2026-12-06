import type { AccessLogRecord, JudicialDataset, JudicialMessage, JudicialRepository, LegalHoldRecord, PreservedRecord } from '../judicial.ts';
import type { InMemoryConversationRepository, InMemoryUserRepository } from './in-memory.ts';

/** Retenção legal e registros de acesso em memória (testes). */
export class InMemoryJudicialRepository implements JudicialRepository {
  readonly holds = new Map<string, LegalHoldRecord>();
  readonly logs: AccessLogRecord[] = [];
  readonly preserved: PreservedRecord[] = [];
  private readonly users: InMemoryUserRepository;
  private readonly conversations: InMemoryConversationRepository;

  constructor(users: InMemoryUserRepository, conversations: InMemoryConversationRepository) {
    this.users = users;
    this.conversations = conversations;
  }

  async getHold(userId: string): Promise<LegalHoldRecord | undefined> {
    return this.holds.get(userId);
  }

  async setHold(userId: string, hold: LegalHoldRecord | null): Promise<void> {
    if (hold) this.holds.set(userId, hold);
    else this.holds.delete(userId);
  }

  async heldAmong(userIds: string[]): Promise<string[]> {
    return userIds.filter((id) => this.holds.has(id));
  }

  async heldParticipants(conversationId: string): Promise<string[]> {
    return this.heldAmong([...(this.conversations.participants.get(conversationId)?.keys() ?? [])]);
  }

  async addAccessLog(record: AccessLogRecord): Promise<void> {
    this.logs.push(record);
  }

  async accessLogSummary(userId: string): Promise<{ count: number; oldest: Date | null; newest: Date | null }> {
    const mine = this.logs.filter((l) => l.userId === userId).map((l) => l.at.getTime());
    return { count: mine.length, oldest: mine.length ? new Date(Math.min(...mine)) : null, newest: mine.length ? new Date(Math.max(...mine)) : null };
  }

  async purgeAccessLogs(before: Date): Promise<number> {
    const keep = this.logs.filter((l) => l.at >= before || this.holds.has(l.userId));
    const removed = this.logs.length - keep.length;
    this.logs.splice(0, this.logs.length, ...keep);
    return removed;
  }

  private name(id: string): string | null {
    return this.users.profiles.get(id)?.username ?? null;
  }

  private toMessage(m: { id: string; createdAt: Date; senderId: string; kind: string; body: string; deletedAt?: Date | null }): JudicialMessage {
    return { id: m.id, at: m.createdAt.toISOString(), senderId: m.senderId, senderUsername: this.name(m.senderId), kind: m.kind, body: m.deletedAt ? null : m.body, deleted: !!m.deletedAt, deletedAt: m.deletedAt ? m.deletedAt.toISOString() : null, attachment: null };
  }

  async collect(userId: string, from: Date, to: Date): Promise<JudicialDataset> {
    const user = this.users.users.get(userId);
    const profile = this.users.profiles.get(userId);
    const inRange = (d: Date) => d >= from && d <= to;
    const conversations = [...this.conversations.participants.entries()]
      .filter(([, parts]) => parts.has(userId))
      .map(([id, parts]) => {
        const c = this.conversations.conversations.get(id)!;
        return {
          id, type: c.type, name: c.name ?? null, createdAt: c.createdAt.toISOString(),
          participants: [...parts.keys()].map((p) => ({ id: p, username: this.name(p) })),
          messages: this.conversations.messages.filter((m) => m.conversationId === id && inRange(m.createdAt)).map((m) => this.toMessage(m)),
        };
      });
    return {
      profile: user
        ? {
            id: user.id, email: user.email, username: profile?.username ?? null, displayName: profile?.displayName ?? null, bio: profile?.bio ?? null,
            phone: null, phoneVerifiedAt: null, birthDate: user.birthDate ?? null, status: user.status, role: user.role, createdAt: user.createdAt.toISOString(),
            termsAcceptedAt: null, termsVersion: null, loginProviders: [],
          }
        : null,
      conversations,
      content: [],
      accessLogs: this.logs.filter((l) => l.userId === userId && inRange(l.at)).map((l) => ({ at: l.at.toISOString(), ip: l.ip, port: l.port, userAgent: l.userAgent, surface: l.surface })),
    };
  }

  async preserve(record: PreservedRecord): Promise<void> {
    this.preserved.push(record);
  }

  async listPreserved(userId: string): Promise<PreservedRecord[]> {
    return this.preserved.filter((p) => p.userId === userId);
  }

  async listPreservedAccounts(): Promise<{ userId: string; label: string | null; createdAt: Date }[]> {
    return this.preserved.filter((p) => p.kind === 'ACCOUNT_DELETED').map((p) => ({ userId: p.userId, label: (p.data as { label?: string | null }).label ?? null, createdAt: p.createdAt }));
  }

  async messagesToHeld(userId: string): Promise<{ heldUserId: string; conversationId: string; messages: JudicialMessage[] }[]> {
    const out: { heldUserId: string; conversationId: string; messages: JudicialMessage[] }[] = [];
    for (const [conversationId, parts] of this.conversations.participants) {
      if (!parts.has(userId)) continue;
      for (const other of parts.keys()) {
        if (other === userId || !this.holds.has(other)) continue;
        out.push({ heldUserId: other, conversationId, messages: this.conversations.messages.filter((m) => m.conversationId === conversationId && m.senderId === userId).map((m) => this.toMessage(m)) });
      }
    }
    return out;
  }
}
