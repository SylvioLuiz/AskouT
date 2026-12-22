import { SocialAuthError, SocialPublishError } from '../../core/social-ports.ts';
import type { SocialCredentials, SocialNetworkClient, SocialPublishInput, SocialPublishResult, SocialTokenSet } from '../../core/social-ports.ts';

/**
 * Instagram da marca, de dois jeitos (conta profissional, Empresa ou Criador, sem precisar de Página do Facebook):
 *  - "Instagram API with Instagram Login" (graph.instagram.com): apps antigos da Meta. Escopos: ler o perfil e publicar.
 *    O acesso dura 60 dias e é renovado sozinho pelo job (ig_refresh_token).
 *  - "Instagram API with Unified Login" (graph.facebook.com), quando há `configId`: apps novos da Meta só têm este.
 *    O login abre o diálogo do Facebook Login para Empresas com a configuração (que já diz as permissões) e devolve
 *    um token de usuário do sistema que não vence. A conta vem de /me/assigned_instagram_accounts.
 */
export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];

const AUTHORIZE = 'https://www.instagram.com/oauth/authorize';
const TOKEN = 'https://api.instagram.com/oauth/access_token';
const GRAPH = 'https://graph.instagram.com';
const FB_DIALOG = 'https://www.facebook.com/dialog/oauth';
const FB_GRAPH = 'https://graph.facebook.com';

export interface InstagramOptions {
  appId: string;
  appSecret: string;
  redirectUri: string;
  /** Id da configuração do login unificado (apps novos da Meta). Sem ele, usa o login do Instagram. */
  configId?: string;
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
  private readonly o: Required<Omit<InstagramOptions, 'configId'>> & { configId: string };
  private readonly graph: string;

  constructor(options: InstagramOptions) {
    this.o = { fetchImpl: fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs: 15_000, ...options, configId: options.configId?.trim() ?? '' };
    this.graph = this.unified ? FB_GRAPH : GRAPH;
  }

  private get unified(): boolean {
    return this.o.configId !== '';
  }

  authorizeUrl(state: string): string {
    if (this.unified) {
      const q = new URLSearchParams({ client_id: this.o.appId, config_id: this.o.configId, override_default_response_type: 'true', response_type: 'code', redirect_uri: this.o.redirectUri, state });
      return `${FB_DIALOG}?${q.toString()}`;
    }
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
    if (this.unified) return this.connectUnified(code.replace(/#_$/, ''));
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

  /** Login unificado: troca o código pelo token (de usuário do sistema, sem vencimento) e acha a conta do Instagram. */
  private async connectUnified(code: string): Promise<SocialCredentials> {
    const t = await this.call('GET', `${FB_GRAPH}/oauth/access_token`, { client_id: this.o.appId, client_secret: this.o.appSecret, redirect_uri: this.o.redirectUri, code });
    const accessToken = typeof t['access_token'] === 'string' ? t['access_token'] : '';
    if (!accessToken) throw new Error('A Meta não devolveu o acesso.');
    const expiresIn = typeof t['expires_in'] === 'number' && t['expires_in'] > 0 ? t['expires_in'] : null;
    let acct: Json | undefined;
    try {
      const r = await this.call('GET', `${FB_GRAPH}/me/assigned_instagram_accounts`, { fields: 'id,username,name', access_token: accessToken });
      acct = Array.isArray(r['data']) ? (r['data'][0] as Json | undefined) : undefined;
    } catch (e) {
      if (e instanceof SocialAuthError) throw e;
    }
    if (!acct) {
      // Plano B: conta do Instagram ligada a uma Página que a pessoa deu acesso.
      const r = await this.call('GET', `${FB_GRAPH}/me/accounts`, { fields: 'instagram_business_account{id,username,name}', access_token: accessToken });
      const pages = Array.isArray(r['data']) ? (r['data'] as Json[]) : [];
      acct = pages.map((p) => p['instagram_business_account'] as Json | undefined).find((a) => a && a['id']);
    }
    const id = acct ? String(acct['id'] ?? '') : '';
    if (!id) throw new Error('Nenhuma conta do Instagram veio no login. Conecte de novo e marque a conta do AskouT na tela da Meta.');
    const username = typeof acct?.['username'] === 'string' ? acct['username'] : null;
    const name = typeof acct?.['name'] === 'string' && acct['name'] ? acct['name'] : (username ?? 'Instagram');
    return {
      accessToken,
      expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
      refreshToken: null,
      refreshExpiresAt: null,
      account: { id, name, handle: username ? `@${username}` : null, profileUrl: username ? `https://www.instagram.com/${username}/` : null },
    };
  }

  async refresh(credentials: SocialCredentials): Promise<SocialTokenSet | undefined> {
    // Token do login unificado não renova por chamada: quando vence (se a configuração tiver vencimento), conecta de novo.
    if (this.unified) return undefined;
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
    const container = await this.call('POST', `${this.graph}/${user}/media`, params);
    const creationId = String(container['id'] ?? '');
    if (!creationId) throw new SocialPublishError('Instagram: não criou o post.');
    // Imagem costuma ficar pronta na hora; espera até ~30 s antes de desistir.
    for (let i = 0; i < 10; i += 1) {
      const s = await this.call('GET', `${this.graph}/${creationId}`, { fields: 'status_code,status', access_token: token });
      const code = s['status_code'];
      if (code === 'FINISHED') break;
      if (code === 'ERROR' || code === 'EXPIRED') throw new SocialPublishError(`Instagram: a imagem foi recusada (${typeof s['status'] === 'string' ? s['status'] : code}). Use JPEG entre 4:5 e 1,91:1.`);
      await this.o.sleep(3000);
    }
    const published = await this.call('POST', `${this.graph}/${user}/media_publish`, { creation_id: creationId, access_token: token });
    const mediaId = String(published['id'] ?? '');
    let url: string | null = null;
    try {
      const m = await this.call('GET', `${this.graph}/${mediaId}`, { fields: 'permalink', access_token: token });
      url = typeof m['permalink'] === 'string' ? m['permalink'] : null;
    } catch {
      // o post já saiu; o endereço é só para abrir da gestão
    }
    return { externalId: mediaId, url };
  }
}
