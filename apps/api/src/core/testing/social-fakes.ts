import { SocialAuthError, SocialPublishError } from '../social-ports.ts';
import type { SocialCredentials, SocialNetwork, SocialNetworkClient, SocialPostRecord, SocialPostRepository, SocialPostStatus, SocialPublishInput, SocialPublishResult, SocialTokenSet } from '../social-ports.ts';

const clone = (p: SocialPostRecord): SocialPostRecord => ({ ...p, networks: [...p.networks], results: { ...p.results } });

export class InMemorySocialPostRepository implements SocialPostRepository {
  readonly rows = new Map<string, SocialPostRecord>();

  async create(post: SocialPostRecord): Promise<void> {
    this.rows.set(post.id, clone(post));
  }

  async update(post: SocialPostRecord): Promise<void> {
    if (this.rows.has(post.id)) this.rows.set(post.id, clone(post));
  }

  async get(id: string): Promise<SocialPostRecord | undefined> {
    const p = this.rows.get(id);
    return p ? clone(p) : undefined;
  }

  async list(limit: number) {
    return [...this.rows.values()]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map(({ image, ...rest }) => ({ ...rest, networks: [...rest.networks], results: { ...rest.results }, hasImage: image !== null }));
  }

  async between(from: Date, to: Date, limit: number) {
    const inside = (d: Date | null) => d !== null && d.getTime() >= from.getTime() && d.getTime() < to.getTime();
    return [...this.rows.values()]
      .filter((p) => inside(p.scheduledAt) || inside(p.publishedAt))
      .sort((a, b) => (a.publishedAt ?? a.scheduledAt)!.getTime() - (b.publishedAt ?? b.scheduledAt)!.getTime())
      .slice(0, limit)
      .map(({ image, ...rest }) => ({ ...rest, networks: [...rest.networks], results: { ...rest.results }, hasImage: image !== null }));
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id);
  }

  async image(id: string): Promise<Uint8Array | undefined> {
    return this.rows.get(id)?.image ?? undefined;
  }

  async claim(id: string, from: SocialPostStatus, at: Date): Promise<boolean> {
    const p = this.rows.get(id);
    if (!p || p.status !== from) return false;
    this.rows.set(id, { ...p, status: 'PUBLISHING', updatedAt: at });
    return true;
  }

  async due(now: Date, limit: number): Promise<string[]> {
    return [...this.rows.values()]
      .filter((p) => p.status === 'SCHEDULED' && p.scheduledAt !== null && p.scheduledAt.getTime() <= now.getTime())
      .sort((a, b) => a.scheduledAt!.getTime() - b.scheduledAt!.getTime())
      .slice(0, limit)
      .map((p) => p.id);
  }
}

/** Rede social de mentira: guarda o que publicou e deixa simular falha e acesso revogado. */
export class FakeSocialClient implements SocialNetworkClient {
  readonly network: SocialNetwork;
  readonly published: { credentials: SocialCredentials; input: SocialPublishInput }[] = [];
  /** Próximo publish: 'auth' (revogado), 'reject' (rede recusou) ou 'crash' (erro de rede). */
  failNext: 'auth' | 'reject' | 'crash' | undefined;
  tokenTtlMs = 60 * 86_400_000;
  refreshable = true;
  refreshCalls = 0;
  private counter = 0;
  private readonly now: () => Date;

  constructor(network: SocialNetwork, now: () => Date) {
    this.network = network;
    this.now = now;
  }

  authorizeUrl(state: string): string {
    return `https://${this.network.toLowerCase()}.example/oauth?state=${encodeURIComponent(state)}`;
  }

  async connect(code: string): Promise<SocialCredentials> {
    if (code === 'ruim') throw new Error('Código recusado pela rede');
    return {
      accessToken: `token-${code}`,
      expiresAt: new Date(this.now().getTime() + this.tokenTtlMs),
      refreshToken: null,
      refreshExpiresAt: null,
      account: { id: `${this.network}-1`, name: 'AskouT', handle: this.network === 'INSTAGRAM' ? '@askout' : null, profileUrl: null },
    };
  }

  async refresh(credentials: SocialCredentials): Promise<SocialTokenSet | undefined> {
    this.refreshCalls += 1;
    if (!this.refreshable) return undefined;
    return { accessToken: `${credentials.accessToken}+r`, expiresAt: new Date(this.now().getTime() + this.tokenTtlMs), refreshToken: null, refreshExpiresAt: null };
  }

  async publish(credentials: SocialCredentials, input: SocialPublishInput): Promise<SocialPublishResult> {
    const fail = this.failNext;
    this.failNext = undefined;
    if (fail === 'auth') throw new SocialAuthError('token revogado');
    if (fail === 'reject') throw new SocialPublishError('Imagem fora da proporção aceita');
    if (fail === 'crash') throw new Error('ECONNRESET');
    this.published.push({ credentials, input });
    this.counter += 1;
    return { externalId: `${this.network}-post-${this.counter}`, url: `https://${this.network.toLowerCase()}.example/p/${this.counter}` };
  }
}
