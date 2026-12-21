import type { Clock, IdGenerator } from './ports.ts';

/**
 * Registro de logins: cada vez que alguém entra (senha, Google/Apple, SMS, duas etapas, cadastro confirmado ou nova
 * senha), uma linha com quando, como, onde (app ou gestão) e o aparelho. A gestão mostra o último login, quantos foram e
 * o aparelho em Pessoas. Diferente do registro de acesso (Marco Civil, em `judicial.ts`), que guarda o uso da aplicação
 * a cada 10 minutos e é apagado depois de 210 dias: aqui é um por login, e fica enquanto a conta existir.
 */

export type LoginSurface = 'APP' | 'ADMIN';
export type LoginMethod = 'PASSWORD' | 'GOOGLE' | 'APPLE' | 'SOCIAL' | 'SMS' | 'MFA' | 'SIGNUP' | 'PASSWORD_RESET';
export const LOGIN_METHODS: readonly LoginMethod[] = ['PASSWORD', 'GOOGLE', 'APPLE', 'SOCIAL', 'SMS', 'MFA', 'SIGNUP', 'PASSWORD_RESET'];

export interface LoginEventRecord {
  id: string;
  userId: string;
  at: Date;
  method: LoginMethod;
  surface: LoginSurface;
  ip: string | null;
  userAgent: string | null;
  /** Aparelho em texto ("App · Android 14 · SM-S918B", "Navegador · Chrome no Windows"), já tirado do user agent. */
  device: string;
}

export interface LoginSummary {
  count: number;
  lastAt: Date | null;
  lastDevice: string | null;
  lastMethod: LoginMethod | null;
  lastSurface: LoginSurface | null;
}

/** Um dia de uso do app nativo por sistema: cadastros confirmados e pessoas diferentes que entraram (dia de Brasília). */
export interface AppPlatformDay {
  day: string;
  iosSignups: number;
  androidSignups: number;
  iosUsers: number;
  androidUsers: number;
}

/** Sistema do app nativo pelo aparelho gravado no login ("App · iPhone (iOS 18.1)", "App · Android 14 · SM-S918B"). */
export function appPlatformOf(device: string): 'IOS' | 'ANDROID' | undefined {
  if (!device.startsWith('App ·')) return undefined;
  if (/\b(iPhone|iPad|iPod)\b/.test(device)) return 'IOS';
  if (/\bAndroid\b/.test(device)) return 'ANDROID';
  return undefined;
}

export interface LoginEventRepository {
  add(record: LoginEventRecord): Promise<void>;
  /** Resumo por pessoa (só as que têm login registrado aparecem no mapa). */
  summaries(userIds: string[]): Promise<Map<string, LoginSummary>>;
  /** Os últimos logins da pessoa, mais recentes primeiro. */
  recent(userId: string, limit: number): Promise<LoginEventRecord[]>;
  /** Logins no app nativo (iPhone e Android) de `since` até antes de `until`, somados por dia de Brasília. Dias sem nada ficam de fora. */
  appActivity(since: Date, until: Date): Promise<AppPlatformDay[]>;
}

/** Origens do app nativo (Capacitor): iPhone e Android. Ver apps/mobile/capacitor.config.ts. */
const APP_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'ionic://localhost']);

/** Aparelho legível a partir do user agent (e da origem, que diz se veio do app). Nunca lança erro. */
export function deviceFromUserAgent(userAgent: string | null | undefined, origin?: string | null): string {
  const ua = (userAgent ?? '').slice(0, 500);
  if (ua === '') return 'Desconhecido';
  const app = (origin !== undefined && origin !== null && APP_ORIGINS.has(origin)) || /; wv\)/.test(ua);
  const where = app ? 'App' : 'Navegador';
  const ios = /\b(iPhone|iPad|iPod)\b/.exec(ua);
  if (ios) {
    const v = /OS (\d+)[_.](\d+)/.exec(ua);
    return `${where} · ${ios[1]}${v ? ` (iOS ${v[1]}.${v[2]})` : ''}`;
  }
  const android = /Android\s*([\d.]+)?(?:;\s*([^;)]+?))?(?:\s+Build\/[^;)]*)?[;)]/.exec(ua);
  if (android) {
    const version = android[1] ? `Android ${android[1]}` : 'Android';
    const model = android[2]?.trim();
    // Chrome "reduzido" manda só "K" no lugar do modelo; "Linux" e "U" também não dizem nada.
    const useful = model && !/^(K|U|Linux|wv|Mobile)$/i.test(model) && !/^[a-z]{2}(-[a-z]{2})?$/i.test(model) ? model : undefined;
    return `${where} · ${version}${useful ? ` · ${useful}` : ''}`;
  }
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : undefined;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : undefined;
  if (!os && !browser) return ua.length > 60 ? `${ua.slice(0, 60)}…` : ua;
  return `${where} · ${browser ?? 'Navegador'}${os ? ` no ${os}` : ''}`;
}

/** Como a pessoa entrou, pela rota que devolveu a sessão (e o `provider` do Google/Apple). */
export function loginMethodOf(path: string, provider?: unknown): LoginMethod | undefined {
  const p = path.split('?')[0]!.replace(/\/+$/, '');
  if (/\/(auth|admin)\/login$/.test(p)) return 'PASSWORD';
  if (/\/(auth|admin)\/social$/.test(p) || /\/admin\/login\/social$/.test(p)) {
    const v = typeof provider === 'string' ? provider.toUpperCase() : '';
    return v === 'GOOGLE' ? 'GOOGLE' : v === 'APPLE' ? 'APPLE' : 'SOCIAL';
  }
  if (/\/(auth|admin)(\/login)?\/mfa(\/verify)?$/.test(p)) return 'MFA';
  if (/\/auth\/phone\/sms\/confirm$/.test(p)) return 'SMS';
  if (/\/auth\/signup\/confirm$/.test(p)) return 'SIGNUP';
  if (/\/auth\/password-reset\/confirm$/.test(p)) return 'PASSWORD_RESET';
  return undefined;
}

export class LoginLogService {
  private readonly deps: { logins?: LoginEventRepository; clock: Clock; ids: IdGenerator };

  constructor(deps: { logins?: LoginEventRepository; clock: Clock; ids: IdGenerator }) {
    this.deps = deps;
  }

  /** Guarda um login. Sem o repositório (testes antigos), não faz nada. */
  async record(input: { userId: string; method: LoginMethod; surface: LoginSurface; ip?: string | null; userAgent?: string | null; origin?: string | null }): Promise<void> {
    const repo = this.deps.logins;
    if (!repo) return;
    const userAgent = typeof input.userAgent === 'string' && input.userAgent !== '' ? input.userAgent.slice(0, 500) : null;
    await repo.add({
      id: this.deps.ids.next(),
      userId: input.userId,
      at: this.deps.clock.now(),
      method: input.method,
      surface: input.surface,
      ip: input.ip ? input.ip.slice(0, 64) : null,
      userAgent,
      device: deviceFromUserAgent(userAgent, input.origin ?? null).slice(0, 120),
    });
  }

  async summaries(userIds: string[]): Promise<Map<string, LoginSummary>> {
    if (!this.deps.logins || userIds.length === 0) return new Map();
    return this.deps.logins.summaries([...new Set(userIds)]);
  }

  async recent(userId: string, limit = 10): Promise<LoginEventRecord[]> {
    if (!this.deps.logins) return [];
    return this.deps.logins.recent(userId, limit);
  }
}
