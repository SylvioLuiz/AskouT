import { recordAudit } from './audit.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import { SOCIAL_NETWORKS, SocialAuthError, SocialPublishError } from './social-ports.ts';
import type { SocialCredentials, SocialNetwork, SocialNetworkClient, SocialPostNetworkResult, SocialPostRecord, SocialPostRepository, SocialPostStatus } from './social-ports.ts';
import type { Actor } from './types.ts';

/**
 * Redes sociais do AskouT na gestão: conectar o Instagram e o LinkedIn da marca (OAuth) e publicar as novidades
 * nas duas de uma vez, na hora ou agendado. Os tokens ficam cifrados nas configurações (`social.<REDE>`).
 */

const DAY = 86_400_000;
export const SOCIAL_TEXT_MAX = 2200; // limite da legenda do Instagram (o do LinkedIn é 3000)
export const SOCIAL_ALT_MAX = 1000;
/** Imagem: JPEG de até 1 MB (a gestão reduz antes de mandar). */
export const SOCIAL_IMAGE_MAX_BYTES = 1024 * 1024;
/** Renova o acesso quando faltar menos que isto para vencer. */
export const REFRESH_BEFORE_MS = 10 * DAY;
/** Avisa na gestão quando faltar menos que isto e a rede não deixar renovar sozinho. */
export const WARN_BEFORE_MS = 7 * DAY;
const STATE_TTL_MS = 15 * 60_000;
const LIST_LIMIT = 50;
const CALENDAR_LIMIT = 500;

export const NETWORK_NAME: Record<SocialNetwork, string> = { INSTAGRAM: 'Instagram', LINKEDIN: 'LinkedIn' };

export type SocialAccountStatus = 'NOT_CONFIGURED' | 'DISCONNECTED' | 'CONNECTED' | 'EXPIRED';

export interface SocialAccountView {
  network: SocialNetwork;
  status: SocialAccountStatus;
  name: string | null;
  handle: string | null;
  profileUrl: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
  /** Aviso para a gestão (acesso vencendo, rede pediu nova conexão). */
  warning: string | null;
}

export interface SocialPostView {
  id: string;
  text: string;
  link: string | null;
  altText: string | null;
  hasImage: boolean;
  /** Caminho público da imagem na API (`/social/images/<id>.jpg`). */
  imagePath: string | null;
  networks: SocialNetwork[];
  status: SocialPostStatus;
  scheduledAt: string | null;
  results: Partial<Record<SocialNetwork, SocialPostNetworkResult>>;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

interface StoredConnection {
  accessToken: string;
  expiresAt: string | null;
  refreshToken: string | null;
  refreshExpiresAt: string | null;
  account: SocialCredentials['account'];
  connectedAt: string;
  connectedBy: string | null;
  /** A rede recusou o acesso: precisa conectar de novo. */
  revoked: boolean;
  lastError: string | null;
}

export interface SocialDeps {
  clients: SocialNetworkClient[];
  posts: SocialPostRepository;
  /** Endereço público da API (o Instagram busca a imagem por ele), sem barra no fim. */
  publicApiBase: string;
}

const settingKey = (n: SocialNetwork) => `social.${n}`;

function parseNetwork(value: unknown): SocialNetwork {
  const v = typeof value === 'string' ? value.toUpperCase() : '';
  if (v === 'INSTAGRAM' || v === 'LINKEDIN') return v;
  throw notFound('Rede social desconhecida');
}

/** Remove o prefixo `data:image/jpeg;base64,` e devolve os bytes. Só JPEG (o Instagram não aceita outro). */
export function jpegFromDataUrl(value: string): Uint8Array {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!m) throw validationError('Imagem inválida', { image: 'Envie a imagem em JPEG' });
  const bytes = Buffer.from(m[1]!, 'base64');
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw validationError('Imagem inválida', { image: 'Envie a imagem em JPEG' });
  if (bytes.length > SOCIAL_IMAGE_MAX_BYTES) throw validationError('Imagem grande demais', { image: 'Até 1 MB' });
  return new Uint8Array(bytes);
}

/** Texto final do post: o texto e, se houver, o link no fim (o Instagram mostra o link como texto). */
export function composeText(text: string, link: string | null): string {
  if (!link || text.includes(link)) return text;
  return `${text}\n\n${link}`;
}

export class SocialService {
  private readonly deps: CoreDeps;
  private readonly social: SocialDeps | undefined;

  constructor(deps: CoreDeps) {
    this.deps = deps;
    this.social = deps.social;
  }

  private requireAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  private client(network: SocialNetwork): SocialNetworkClient | undefined {
    return this.social?.clients.find((c) => c.network === network);
  }

  private async load(network: SocialNetwork): Promise<StoredConnection | undefined> {
    const row = await this.deps.settings.get(settingKey(network));
    if (!row || row.value === '') return undefined;
    const plain = this.deps.secretBox.open(row.value);
    if (!plain) return undefined;
    try {
      return JSON.parse(plain) as StoredConnection;
    } catch {
      return undefined;
    }
  }

  private async save(network: SocialNetwork, conn: StoredConnection | undefined, by: string | null): Promise<void> {
    const value = conn ? this.deps.secretBox.seal(JSON.stringify(conn)) : '';
    await this.deps.settings.set({ key: settingKey(network), value, updatedAt: this.deps.clock.now(), updatedBy: by });
  }

  private credentials(conn: StoredConnection): SocialCredentials {
    return {
      accessToken: conn.accessToken,
      expiresAt: conn.expiresAt ? new Date(conn.expiresAt) : null,
      refreshToken: conn.refreshToken,
      refreshExpiresAt: conn.refreshExpiresAt ? new Date(conn.refreshExpiresAt) : null,
      account: conn.account,
    };
  }

  private view(network: SocialNetwork, conn: StoredConnection | undefined): SocialAccountView {
    const base = { network, name: null, handle: null, profileUrl: null, connectedAt: null, expiresAt: null, warning: null };
    if (!this.client(network) || !this.social) return { ...base, status: 'NOT_CONFIGURED' };
    if (!conn) return { ...base, status: 'DISCONNECTED' };
    const now = this.deps.clock.now().getTime();
    const exp = conn.expiresAt ? new Date(conn.expiresAt).getTime() : null;
    const canRefresh = network === 'INSTAGRAM' || (conn.refreshToken !== null && (!conn.refreshExpiresAt || new Date(conn.refreshExpiresAt).getTime() > now));
    const expired = conn.revoked || (exp !== null && exp <= now);
    let warning: string | null = null;
    if (conn.revoked) warning = conn.lastError ?? `O ${NETWORK_NAME[network]} pediu para conectar a conta de novo.`;
    else if (expired) warning = 'O acesso venceu. Conecte de novo.';
    else if (exp !== null && exp - now < WARN_BEFORE_MS && !canRefresh) warning = `O acesso vence em ${Math.max(1, Math.ceil((exp - now) / DAY))} dia(s). Conecte de novo para não parar.`;
    return {
      network,
      status: expired ? 'EXPIRED' : 'CONNECTED',
      name: conn.account.name,
      handle: conn.account.handle,
      profileUrl: conn.account.profileUrl,
      connectedAt: conn.connectedAt,
      expiresAt: conn.expiresAt,
      warning,
    };
  }

  /** As duas redes: configurada no servidor? conectada? vencendo? */
  async accounts(actor: Actor): Promise<{ accounts: SocialAccountView[]; available: boolean }> {
    this.requireAdmin(actor);
    const accounts: SocialAccountView[] = [];
    for (const n of SOCIAL_NETWORKS) accounts.push(this.view(n, await this.load(n)));
    return { accounts, available: this.social !== undefined };
  }

  /** Começa a conexão: devolve o endereço da tela de autorização da rede. `returnTo` é a gestão (já conferida pela camada HTTP). */
  async connectStart(actor: Actor, networkValue: unknown, returnTo: string): Promise<{ url: string }> {
    this.requireAdmin(actor);
    const network = parseNetwork(networkValue);
    const client = this.client(network);
    if (!client) throw conflict(`O ${NETWORK_NAME[network]} ainda não foi configurado no servidor`);
    const exp = this.deps.clock.now().getTime() + STATE_TTL_MS;
    const state = this.deps.secretBox.seal(JSON.stringify({ k: 'social', u: actor.userId, n: network, r: returnTo, exp }));
    return { url: client.authorizeUrl(state) };
  }

  /** Retorno da rede (quem chega é o navegador, sem a sessão da gestão: o `state` assinado diz quem pediu). */
  async connectFinish(networkValue: unknown, query: { code: unknown; state: unknown; error: unknown }): Promise<{ ok: boolean; message: string | null; returnTo: string | null }> {
    const network = parseNetwork(networkValue);
    const raw = typeof query.state === 'string' && query.state.length < 2000 ? this.deps.secretBox.open(query.state) : undefined;
    let state: { k?: unknown; u?: unknown; n?: unknown; r?: unknown; exp?: unknown } = {};
    try {
      state = raw ? (JSON.parse(raw) as typeof state) : {};
    } catch {
      state = {};
    }
    const returnTo = typeof state.r === 'string' ? state.r : null;
    if (state.k !== 'social' || state.n !== network || typeof state.u !== 'string' || typeof state.exp !== 'number' || state.exp < this.deps.clock.now().getTime()) {
      return { ok: false, message: 'O pedido de conexão venceu. Tente de novo.', returnTo };
    }
    const admin = await this.deps.users.findById(state.u);
    if (!admin || admin.role !== 'ADMIN') return { ok: false, message: 'Acesso restrito a administradores', returnTo };
    if (query.error !== undefined && query.error !== null && query.error !== '') return { ok: false, message: 'A conexão foi cancelada.', returnTo };
    const client = this.client(network);
    if (!client || typeof query.code !== 'string' || query.code === '') return { ok: false, message: 'Resposta inválida da rede social.', returnTo };
    let creds: SocialCredentials;
    try {
      creds = await client.connect(query.code);
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message.slice(0, 300) : 'Não deu para conectar.', returnTo };
    }
    const now = this.deps.clock.now();
    await this.save(
      network,
      {
        accessToken: creds.accessToken,
        expiresAt: creds.expiresAt?.toISOString() ?? null,
        refreshToken: creds.refreshToken,
        refreshExpiresAt: creds.refreshExpiresAt?.toISOString() ?? null,
        account: creds.account,
        connectedAt: now.toISOString(),
        connectedBy: state.u,
        revoked: false,
        lastError: null,
      },
      state.u,
    );
    await recordAudit(this.deps, { actorId: state.u, actorKind: 'ADMIN', action: 'SOCIAL_CONNECTED', targetType: 'SETTING', targetId: settingKey(network), targetLabel: `${NETWORK_NAME[network]}: ${creds.account.handle ?? creds.account.name}` });
    return { ok: true, message: null, returnTo };
  }

  async disconnect(actor: Actor, networkValue: unknown): Promise<{ accounts: SocialAccountView[]; available: boolean }> {
    this.requireAdmin(actor);
    const network = parseNetwork(networkValue);
    const conn = await this.load(network);
    if (conn) {
      await this.save(network, undefined, actor.userId);
      await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'SOCIAL_DISCONNECTED', targetType: 'SETTING', targetId: settingKey(network), targetLabel: `${NETWORK_NAME[network]}: ${conn.account.handle ?? conn.account.name}` });
    }
    return this.accounts(actor);
  }

  /** Renova os acessos perto de vencer (o job roda uma vez por dia). Devolve quantos renovou. */
  async refreshTokens(): Promise<number> {
    let done = 0;
    for (const network of SOCIAL_NETWORKS) {
      const client = this.client(network);
      const conn = await this.load(network);
      if (!client || !conn || conn.revoked) continue;
      const now = this.deps.clock.now().getTime();
      const exp = conn.expiresAt ? new Date(conn.expiresAt).getTime() : null;
      if (exp === null || exp - now > REFRESH_BEFORE_MS || exp <= now) continue;
      try {
        const next = await client.refresh(this.credentials(conn));
        if (!next) continue;
        await this.save(network, { ...conn, accessToken: next.accessToken, expiresAt: next.expiresAt?.toISOString() ?? null, refreshToken: next.refreshToken ?? conn.refreshToken, refreshExpiresAt: next.refreshExpiresAt?.toISOString() ?? conn.refreshExpiresAt, lastError: null }, null);
        done += 1;
      } catch (error) {
        if (error instanceof SocialAuthError) await this.save(network, { ...conn, revoked: true, lastError: error.message.slice(0, 300) }, null);
      }
    }
    return done;
  }

  // ---------- posts ----------

  private posts(): SocialPostRepository {
    if (!this.social) throw conflict('Publicação nas redes sociais indisponível neste servidor');
    return this.social.posts;
  }

  private toView(p: Omit<SocialPostRecord, 'image'> & { hasImage: boolean }): SocialPostView {
    return {
      id: p.id,
      text: p.text,
      link: p.link,
      altText: p.altText,
      hasImage: p.hasImage,
      imagePath: p.hasImage ? `/social/images/${p.id}.jpg` : null,
      networks: p.networks,
      status: p.status,
      scheduledAt: p.scheduledAt?.toISOString() ?? null,
      results: p.results,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      publishedAt: p.publishedAt?.toISOString() ?? null,
    };
  }

  private viewOf(p: SocialPostRecord): SocialPostView {
    const { image, ...rest } = p;
    return this.toView({ ...rest, hasImage: image !== null });
  }

  /**
   * Sem `range`: os mais recentes. Com `range` ({from, to} em ISO): a agenda, com os posts marcados ou publicados
   * nesse intervalo (até 62 dias, para caber um mês com as semanas das pontas).
   */
  async listPosts(actor: Actor, range?: { from: unknown; to: unknown }): Promise<{ posts: SocialPostView[] }> {
    this.requireAdmin(actor);
    if (range && (range.from !== undefined || range.to !== undefined)) {
      const from = typeof range.from === 'string' ? new Date(range.from) : null;
      const to = typeof range.to === 'string' ? new Date(range.to) : null;
      if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) throw validationError('Período inválido', { from: 'Use datas ISO, com from antes de to' });
      if (to.getTime() - from.getTime() > 62 * DAY) throw validationError('Período longo demais', { to: 'Até 62 dias por vez' });
      const rows = await this.posts().between(from, to, CALENDAR_LIMIT);
      return { posts: rows.map((r) => this.toView(r)) };
    }
    const rows = await this.posts().list(LIST_LIMIT);
    return { posts: rows.map((r) => this.toView(r)) };
  }

  /**
   * Cria ou edita um post. `action`: DRAFT (guarda), SCHEDULE (com `scheduledAt`) ou PUBLISH (sai agora).
   * Rascunho pode levar `scheduledAt` como data planejada na agenda: não sai sozinho, só o agendado sai.
   * `image`: data URL JPEG nova, `null` para tirar, ausente para manter.
   */
  async savePost(actor: Actor, idValue: string | null, body: Record<string, unknown>): Promise<SocialPostView> {
    this.requireAdmin(actor);
    const repo = this.posts();
    const now = this.deps.clock.now();
    const existing = idValue ? await repo.get(idValue) : undefined;
    if (idValue && !existing) throw notFound('Post não encontrado');
    if (existing && existing.status !== 'DRAFT' && existing.status !== 'SCHEDULED') throw conflict('Este post já foi publicado; crie outro.');

    const errors: Record<string, string> = {};
    const text = typeof body['text'] === 'string' ? body['text'].trim() : '';
    if (text === '') errors['text'] = 'Escreva o texto do post';
    else if (text.length > SOCIAL_TEXT_MAX) errors['text'] = `Até ${SOCIAL_TEXT_MAX} caracteres`;

    let link: string | null = null;
    if (typeof body['link'] === 'string' && body['link'].trim() !== '') {
      const l = body['link'].trim();
      try {
        const u = new URL(l);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocolo');
        link = u.toString();
      } catch {
        errors['link'] = 'Use um endereço que comece com https://';
      }
    }
    const altText = typeof body['altText'] === 'string' && body['altText'].trim() !== '' ? body['altText'].trim().slice(0, SOCIAL_ALT_MAX) : null;

    const networks = Array.isArray(body['networks']) ? [...new Set(body['networks'].filter((n): n is SocialNetwork => n === 'INSTAGRAM' || n === 'LINKEDIN'))] : [];
    if (networks.length === 0) errors['networks'] = 'Escolha ao menos uma rede';

    let image: Uint8Array | null = existing?.image ?? null;
    if (body['image'] === null) image = null;
    else if (typeof body['image'] === 'string') {
      try {
        image = jpegFromDataUrl(body['image']);
      } catch (e) {
        errors['image'] = (e as { details?: Record<string, string> }).details?.['image'] ?? 'Imagem inválida';
      }
    }
    if (networks.includes('INSTAGRAM') && image === null && !errors['image']) errors['image'] = 'O Instagram só publica com imagem';

    const action = body['action'] === 'PUBLISH' || body['action'] === 'SCHEDULE' ? body['action'] : 'DRAFT';
    let scheduledAt: Date | null = null;
    if (action === 'SCHEDULE') {
      const d = typeof body['scheduledAt'] === 'string' ? new Date(body['scheduledAt']) : null;
      if (!d || Number.isNaN(d.getTime())) errors['scheduledAt'] = 'Escolha dia e hora';
      else if (d.getTime() <= now.getTime() + 60_000) errors['scheduledAt'] = 'Escolha um horário no futuro';
      else if (d.getTime() > now.getTime() + 90 * DAY) errors['scheduledAt'] = 'Até 90 dias para a frente';
      else scheduledAt = d;
    } else if (action === 'DRAFT' && typeof body['scheduledAt'] === 'string' && body['scheduledAt'] !== '') {
      const d = new Date(body['scheduledAt']);
      if (Number.isNaN(d.getTime())) errors['scheduledAt'] = 'Data inválida';
      else scheduledAt = d;
    }
    if (action !== 'DRAFT') {
      for (const n of networks) {
        const v = this.view(n, await this.load(n));
        if (v.status !== 'CONNECTED') errors['networks'] = `Conecte o ${NETWORK_NAME[n]} antes de ${action === 'PUBLISH' ? 'publicar' : 'agendar'}`;
      }
    }
    if (Object.keys(errors).length > 0) throw validationError('Confira o post', errors);

    const record: SocialPostRecord = {
      id: existing?.id ?? this.deps.ids.next(),
      text,
      link,
      altText,
      image,
      networks,
      status: action === 'SCHEDULE' ? 'SCHEDULED' : 'DRAFT',
      scheduledAt,
      results: {},
      createdById: existing?.createdById ?? actor.userId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      publishedAt: null,
    };
    if (existing) await repo.update(record);
    else await repo.create(record);
    if (action === 'PUBLISH') return this.publish(actor, record.id);
    return this.viewOf(record);
  }

  async deletePost(actor: Actor, id: string): Promise<void> {
    this.requireAdmin(actor);
    const repo = this.posts();
    const post = await repo.get(id);
    if (!post) throw notFound('Post não encontrado');
    if (post.status === 'PUBLISHING') throw conflict('O post está saindo agora; espere terminar.');
    // Apagar aqui não apaga nas redes: só tira da lista da gestão.
    await repo.delete(id);
  }

  /** Publica agora (rascunho, agendado ou de novo nas redes que falharam). */
  async publish(actor: Actor, id: string): Promise<SocialPostView> {
    this.requireAdmin(actor);
    const repo = this.posts();
    const post = await repo.get(id);
    if (!post) throw notFound('Post não encontrado');
    if (post.status === 'PUBLISHED') throw conflict('Este post já foi publicado.');
    // Saindo há mais de 10 minutos: o servidor caiu no meio; deixa tentar de novo.
    if (post.status === 'PUBLISHING' && this.deps.clock.now().getTime() - post.updatedAt.getTime() < 10 * 60_000) throw conflict('O post já está saindo.');
    const out = await this.run(post);
    if (!out) throw conflict('O post já está saindo.');
    if (out.status === 'PUBLISHED' || out.status === 'PARTIAL') {
      await recordAudit(this.deps, { actorId: actor.userId, actorKind: 'ADMIN', action: 'SOCIAL_POST_PUBLISHED', targetType: 'SETTING', targetId: `social-post:${post.id}`, targetLabel: post.text.slice(0, 80), note: out.networks.map((n) => `${NETWORK_NAME[n]}: ${out.results[n]?.status === 'PUBLISHED' ? 'publicado' : 'falhou'}`).join(' · ') });
    }
    return out;
  }

  /** Agendados que chegaram na hora (o job chama a cada minuto). */
  async publishDue(): Promise<number> {
    if (!this.social) return 0;
    const ids = await this.social.posts.due(this.deps.clock.now(), 10);
    let n = 0;
    for (const id of ids) {
      const post = await this.social.posts.get(id);
      if (post && (await this.run(post))) n += 1;
    }
    return n;
  }

  /** Publica em cada rede que ainda não saiu. Devolve undefined se outra execução pegou antes. */
  private async run(post: SocialPostRecord): Promise<SocialPostView | undefined> {
    const repo = this.posts();
    const now = this.deps.clock.now();
    if (!(await repo.claim(post.id, post.status, now))) return undefined;
    const results = { ...post.results };
    const text = composeText(post.text, post.link);
    const image = post.image ? { url: `${this.social!.publicApiBase}/social/images/${post.id}.jpg`, bytes: post.image, altText: post.altText } : null;
    for (const network of post.networks) {
      if (results[network]?.status === 'PUBLISHED') continue;
      const at = this.deps.clock.now().toISOString();
      const fail = (error: string): SocialPostNetworkResult => ({ status: 'FAILED', externalId: null, url: null, error, at });
      const client = this.client(network);
      const conn = await this.load(network);
      if (!client) {
        results[network] = fail(`O ${NETWORK_NAME[network]} não está configurado no servidor.`);
        continue;
      }
      if (!conn || conn.revoked) {
        results[network] = fail(`Conecte o ${NETWORK_NAME[network]} na gestão.`);
        continue;
      }
      if (network === 'INSTAGRAM' && !image) {
        results[network] = fail('O Instagram só publica com imagem.');
        continue;
      }
      try {
        const r = await client.publish(this.credentials(conn), { text, image });
        results[network] = { status: 'PUBLISHED', externalId: r.externalId, url: r.url, error: null, at };
      } catch (error) {
        if (error instanceof SocialAuthError) {
          await this.save(network, { ...conn, revoked: true, lastError: error.message.slice(0, 300) }, null);
          results[network] = fail(`O ${NETWORK_NAME[network]} pediu para conectar a conta de novo.`);
        } else if (error instanceof SocialPublishError) {
          results[network] = fail(error.message.slice(0, 300));
        } else {
          results[network] = fail(`Falha ao falar com o ${NETWORK_NAME[network]}. Tente de novo.`);
        }
      }
    }
    const ok = post.networks.filter((n) => results[n]?.status === 'PUBLISHED').length;
    const status: SocialPostStatus = ok === post.networks.length ? 'PUBLISHED' : ok > 0 ? 'PARTIAL' : 'FAILED';
    const done: SocialPostRecord = { ...post, results, status, updatedAt: this.deps.clock.now(), publishedAt: ok > 0 ? (post.publishedAt ?? this.deps.clock.now()) : post.publishedAt };
    await repo.update(done);
    return this.viewOf(done);
  }

  /** Imagem pública do post (o Instagram busca por este endereço na hora de publicar). */
  async image(id: string): Promise<Uint8Array | undefined> {
    if (!this.social || !/^[A-Za-z0-9-]{1,64}$/.test(id)) return undefined;
    return this.social.posts.image(id);
  }
}
