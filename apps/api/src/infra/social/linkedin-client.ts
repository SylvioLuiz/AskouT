import { SocialAuthError, SocialPublishError } from '../../core/social-ports.ts';
import type { SocialCredentials, SocialNetworkClient, SocialPublishInput, SocialPublishResult, SocialTokenSet } from '../../core/social-ports.ts';

/**
 * LinkedIn pela Posts API (api.linkedin.com/rest, versionada por mês).
 *  - `organization` (padrão): publica como a Página do AskouT. Exige o produto "Community Management API" no app
 *    (aprovado pelo LinkedIn) e que quem conecta seja administrador da Página.
 *  - `person`: publica no perfil de quem conecta. Usa "Share on LinkedIn" + "Sign In with LinkedIn (OpenID)", sem aprovação.
 */
export type LinkedInPostAs = 'organization' | 'person';

export const LINKEDIN_SCOPES: Record<LinkedInPostAs, string[]> = {
  organization: ['r_organization_admin', 'w_organization_social'],
  person: ['openid', 'profile', 'w_member_social'],
};

const AUTHORIZE = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN = 'https://www.linkedin.com/oauth/v2/accessToken';
const REST = 'https://api.linkedin.com/rest';

export interface LinkedInOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  postAs: LinkedInPostAs;
  /** Versão mensal da API (AAAAMM). O LinkedIn mantém cada versão por cerca de um ano. */
  apiVersion: string;
  /** Página certa quando quem conecta administra mais de uma (id numérico). */
  organizationId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type Json = Record<string, unknown>;

const RESERVED = /[\\|{}@[\]()<>#*_~]/g;

/**
 * O texto do post segue o "little text format" do LinkedIn: caracteres reservados precisam de barra,
 * senão o post é recusado ou sai cortado. #hashtag vira o modelo de hashtag para continuar clicável.
 */
export function linkedInCommentary(text: string): string {
  const escape = (s: string) => s.replace(RESERVED, (c) => `\\${c}`);
  let out = '';
  let last = 0;
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    out += escape(text.slice(last, m.index));
    out += `{hashtag|\\#|${escape(m[1]!)}}`;
    last = m.index! + m[0].length;
  }
  return out + escape(text.slice(last));
}

export class LinkedInClient implements SocialNetworkClient {
  readonly network = 'LINKEDIN' as const;
  private readonly o: Required<Omit<LinkedInOptions, 'organizationId'>> & { organizationId: string | undefined };

  constructor(options: LinkedInOptions) {
    this.o = { fetchImpl: fetch, timeoutMs: 15_000, ...options, organizationId: options.organizationId };
  }

  authorizeUrl(state: string): string {
    const q = new URLSearchParams({ response_type: 'code', client_id: this.o.clientId, redirect_uri: this.o.redirectUri, state, scope: LINKEDIN_SCOPES[this.o.postAs].join(' ') });
    return `${AUTHORIZE}?${q.toString()}`;
  }

  private async token(params: Record<string, string>): Promise<SocialTokenSet> {
    const res = await this.o.fetchImpl(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, client_id: this.o.clientId, client_secret: this.o.clientSecret }), signal: AbortSignal.timeout(this.o.timeoutMs) });
    const body = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok || typeof body['access_token'] !== 'string') {
      const msg = typeof body['error_description'] === 'string' ? body['error_description'] : `HTTP ${res.status}`;
      if (body['error'] === 'invalid_grant') throw new SocialAuthError(`LinkedIn: ${msg}`);
      throw new Error(`LinkedIn: ${msg}`);
    }
    const now = Date.now();
    const secs = (k: string) => (typeof body[k] === 'number' ? new Date(now + (body[k] as number) * 1000) : null);
    return { accessToken: body['access_token'], expiresAt: secs('expires_in'), refreshToken: typeof body['refresh_token'] === 'string' ? body['refresh_token'] : null, refreshExpiresAt: secs('refresh_token_expires_in') };
  }

  private headers(token: string, extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${token}`, 'LinkedIn-Version': this.o.apiVersion, 'X-Restli-Protocol-Version': '2.0.0', ...extra };
  }

  private async api(method: 'GET' | 'POST', url: string, token: string, body?: unknown): Promise<{ json: Json; headers: Headers }> {
    const init: RequestInit = { method, headers: this.headers(token, body === undefined ? {} : { 'Content-Type': 'application/json' }), signal: AbortSignal.timeout(this.o.timeoutMs) };
    if (body !== undefined) init.body = JSON.stringify(body);
    const res = await this.o.fetchImpl(url, init);
    const text = await res.text();
    let json: Json = {};
    try {
      json = text ? (JSON.parse(text) as Json) : {};
    } catch {
      json = {};
    }
    if (!res.ok) {
      const msg = typeof json['message'] === 'string' ? json['message'] : `HTTP ${res.status}`;
      if (res.status === 401) throw new SocialAuthError(`LinkedIn: ${msg}`);
      if (res.status === 426) throw new SocialPublishError(`LinkedIn: a versão ${this.o.apiVersion} da API não vale mais. Atualize LINKEDIN_API_VERSION.`);
      throw new SocialPublishError(`LinkedIn: ${msg}`);
    }
    return { json, headers: res.headers };
  }

  async connect(code: string): Promise<SocialCredentials> {
    const tokens = await this.token({ grant_type: 'authorization_code', code, redirect_uri: this.o.redirectUri });
    if (this.o.postAs === 'person') {
      const res = await this.o.fetchImpl('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tokens.accessToken}` }, signal: AbortSignal.timeout(this.o.timeoutMs) });
      const me = (await res.json().catch(() => ({}))) as Json;
      if (!res.ok || typeof me['sub'] !== 'string') throw new Error('LinkedIn: não deu para ler o perfil.');
      return { ...tokens, account: { id: `urn:li:person:${me['sub']}`, name: typeof me['name'] === 'string' ? me['name'] : 'LinkedIn', handle: null, profileUrl: null } };
    }
    const acls = await this.api('GET', `${REST}/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED`, tokens.accessToken);
    const orgs = (Array.isArray(acls.json['elements']) ? acls.json['elements'] : [])
      .map((e) => (e as Json)['organization'])
      .filter((u): u is string => typeof u === 'string' && u.startsWith('urn:li:organization:'));
    const wanted = this.o.organizationId ? `urn:li:organization:${this.o.organizationId}` : undefined;
    const urn = wanted ? orgs.find((u) => u === wanted) : orgs[0];
    if (!urn) throw new Error(wanted ? 'Essa conta do LinkedIn não é administradora da Página do AskouT.' : 'Essa conta do LinkedIn não administra nenhuma Página. Entre com uma conta que seja administradora da Página do AskouT.');
    const id = urn.split(':').pop()!;
    let name = 'Página no LinkedIn';
    let vanity: string | null = null;
    try {
      const org = await this.api('GET', `${REST}/organizations/${id}`, tokens.accessToken);
      if (typeof org.json['localizedName'] === 'string') name = org.json['localizedName'];
      if (typeof org.json['vanityName'] === 'string') vanity = org.json['vanityName'];
    } catch {
      // nome é só para mostrar na gestão
    }
    return { ...tokens, account: { id: urn, name, handle: vanity, profileUrl: vanity ? `https://www.linkedin.com/company/${vanity}/` : `https://www.linkedin.com/company/${id}/` } };
  }

  /** Só apps aprovados recebem refresh token (Community Management API). Sem ele, é conectar de novo a cada 60 dias. */
  async refresh(credentials: SocialCredentials): Promise<SocialTokenSet | undefined> {
    if (!credentials.refreshToken) return undefined;
    return this.token({ grant_type: 'refresh_token', refresh_token: credentials.refreshToken });
  }

  async publish(credentials: SocialCredentials, input: SocialPublishInput): Promise<SocialPublishResult> {
    const token = credentials.accessToken;
    const author = credentials.account.id;
    let media: { id: string; altText?: string } | undefined;
    if (input.image) {
      const init = await this.api('POST', `${REST}/images?action=initializeUpload`, token, { initializeUploadRequest: { owner: author } });
      const value = (init.json['value'] ?? {}) as Json;
      const uploadUrl = typeof value['uploadUrl'] === 'string' ? value['uploadUrl'] : '';
      const image = typeof value['image'] === 'string' ? value['image'] : '';
      if (!uploadUrl || !image) throw new SocialPublishError('LinkedIn: não deu para enviar a imagem.');
      const up = await this.o.fetchImpl(uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: input.image.bytes, signal: AbortSignal.timeout(this.o.timeoutMs * 2) });
      if (up.status === 401) throw new SocialAuthError('LinkedIn: acesso recusado ao enviar a imagem.');
      if (!up.ok) throw new SocialPublishError(`LinkedIn: o envio da imagem falhou (HTTP ${up.status}).`);
      media = { id: image, ...(input.image.altText ? { altText: input.image.altText.slice(0, 4086) } : {}) };
    }
    const post = await this.api('POST', `${REST}/posts`, token, {
      author,
      commentary: linkedInCommentary(input.text),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(media ? { content: { media } } : {}),
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    });
    const id = post.headers.get('x-restli-id') ?? (typeof post.json['id'] === 'string' ? post.json['id'] : '');
    return { externalId: id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
  }
}
