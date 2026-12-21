import { SocialAuthError, SocialPublishError } from '../../core/social-ports.ts';
import type { SocialCredentials, SocialNetworkClient, SocialPublishInput, SocialPublishResult, SocialTokenSet } from '../../core/social-ports.ts';

/**
 * Instagram pela "Instagram API with Instagram Login" (graph.instagram.com): conta profissional (Empresa ou Criador),
 * sem precisar de Página do Facebook. Escopos: ler o perfil e publicar.
 * O acesso dura 60 dias e é renovado sozinho pelo job diário (ig_refresh_token).
 */
export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];

const AUTHORIZE = 'https://www.instagram.com/oauth/authorize';
const TOKEN = 'https://api.instagram.com/oauth/access_token';
const GRAPH = 'https://graph.instagram.com';

export interface InstagramOptions {
  appId: string;
  appSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

type Json = Record<string, unknown>;

/** Erro da Graph: código 190 (token inválido/vencido) e o subcódigo 460/463/467 querem dizer "conectar de novo". */
function graphError(body: Json, status: number): Error {
  const e = (body['error'] ?? {}) as Json;
  const message = typeof e['error_user_msg'] === 'string' ? e['error_user_msg'] : typeof e['message'] === 'string' ? e['message'] : `HTTP ${status}`;
  if (e['code'] === 190 || (e['type'] === 'OAuthException' && (status === 401 || e['code'] === 102))) return new SocialAuthError(`Instagram: ${message}`);
  return new SocialPublishError(`Instagram: ${message}`);
}

export class InstagramClient implements SocialNetworkClient {
  readonly network = 'INSTAGRAM' as const;
  private readonly o: Required<InstagramOptions>;

  constructor(options: InstagramOptions) {
    this.o = { fetchImpl: fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs: 15_000, ...options };
  }

  authorizeUrl(state: string): string {
    const q = new URLSearchParams({ enable_fb_login: '0', force_reauth: 'true', client_id: this.o.appId, redirect_uri: this.o.redirectUri, response_type: 'code', scope: INSTAGRAM_SCOPES.join(','), state });
    return `${AUTHORIZE}?${q.toString()}`;
  }

  private async call(method: 'GET' | 'POST', url: string, params: Record<string, string>): Promise<Json> {
    const q = new URLSearchParams(params);
    const init: RequestInit = { method, signal: AbortSignal.timeout(this.o.timeoutMs) };
    let target = url;
    if (method === 'GET') target = `${url}?${q.toString()}`;
    else init.body = q;
    const res = await this.o.fetchImpl(target, init);
    const body = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok || body['error']) throw graphError(body, res.status);
    return body;
  }

  async connect(code: string): Promise<SocialCredentials> {
    // O Instagram devolve o código com "#_" no fim às vezes; o próprio guia manda tirar.
    const clean = code.replace(/#_$/, '');
    const short = await this.call('POST', TOKEN, { client_id: this.o.appId, client_secret: this.o.appSecret, grant_type: 'authorization_code', redirect_uri: this.o.redirectUri, code: clean });
    const first = (Array.isArray(short['data']) ? (short['data'][0] as Json) : short) ?? {};
    const shortToken = typeof first['access_token'] === 'string' ? first['access_token'] : '';
    if (!shortToken) throw new Error('O Instagram não devolveu o acesso.');
    const long = await this.call('GET', `${GRAPH}/access_token`, { grant_type: 'ig_exchange_token', client_secret: this.o.appSecret, access_token: shortToken });
    const accessToken = String(long['access_token'] ?? '');
    if (!accessToken) throw new Error('O Instagram não devolveu o acesso de longa duração.');
    const me = await this.call('GET', `${GRAPH}/me`, { fields: 'user_id,username,name,account_type', access_token: accessToken });
    const accountType = typeof me['account_type'] === 'string' ? me['account_type'] : '';
    if (accountType === 'PERSONAL') throw new Error('Essa conta do Instagram é pessoal. Mude para conta profissional (Empresa ou Criador) no app do Instagram e conecte de novo.');
    const username = typeof me['username'] === 'string' ? me['username'] : null;
    const id = String(me['user_id'] ?? me['id'] ?? first['user_id'] ?? '');
    return {
      accessToken,
      expiresAt: typeof long['expires_in'] === 'number' ? new Date(Date.now() + long['expires_in'] * 1000) : null,
      refreshToken: null,
      refreshExpiresAt: null,
      account: { id, name: typeof me['name'] === 'string' && me['name'] ? me['name'] : (username ?? 'Instagram'), handle: username ? `@${username}` : null, profileUrl: username ? `https://www.instagram.com/${username}/` : null },
    };
  }

  async refresh(credentials: SocialCredentials): Promise<SocialTokenSet | undefined> {
    const r = await this.call('GET', `${GRAPH}/refresh_access_token`, { grant_type: 'ig_refresh_token', access_token: credentials.accessToken });
    const accessToken = typeof r['access_token'] === 'string' ? r['access_token'] : '';
    if (!accessToken) return undefined;
    return { accessToken, expiresAt: typeof r['expires_in'] === 'number' ? new Date(Date.now() + r['expires_in'] * 1000) : null, refreshToken: null, refreshExpiresAt: null };
  }

  /** Cria o contêiner com a imagem (o Instagram baixa pelo endereço público), espera ficar pronto e publica. */
  async publish(credentials: SocialCredentials, input: SocialPublishInput): Promise<SocialPublishResult> {
    if (!input.image) throw new SocialPublishError('O Instagram só publica com imagem.');
    const token = credentials.accessToken;
    const user = credentials.account.id || 'me';
    const params: Record<string, string> = { image_url: input.image.url, caption: input.text, access_token: token };
    if (input.image.altText) params['alt_text'] = input.image.altText;
    const container = await this.call('POST', `${GRAPH}/${user}/media`, params);
    const creationId = String(container['id'] ?? '');
    if (!creationId) throw new SocialPublishError('Instagram: não criou o post.');
    // Imagem costuma ficar pronta na hora; espera até ~30 s antes de desistir.
    for (let i = 0; i < 10; i += 1) {
      const s = await this.call('GET', `${GRAPH}/${creationId}`, { fields: 'status_code,status', access_token: token });
      const code = s['status_code'];
      if (code === 'FINISHED') break;
      if (code === 'ERROR' || code === 'EXPIRED') throw new SocialPublishError(`Instagram: a imagem foi recusada (${typeof s['status'] === 'string' ? s['status'] : code}). Use JPEG entre 4:5 e 1,91:1.`);
      await this.o.sleep(3000);
    }
    const published = await this.call('POST', `${GRAPH}/${user}/media_publish`, { creation_id: creationId, access_token: token });
    const mediaId = String(published['id'] ?? '');
    let url: string | null = null;
    try {
      const m = await this.call('GET', `${GRAPH}/${mediaId}`, { fields: 'permalink', access_token: token });
      url = typeof m['permalink'] === 'string' ? m['permalink'] : null;
    } catch {
      // o post já saiu; o endereço é só para abrir da gestão
    }
    return { externalId: mediaId, url };
  }
}
