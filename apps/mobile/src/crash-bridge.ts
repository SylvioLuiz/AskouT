/**
 * Relatório de falhas (Sentry): o app fechou sozinho, travou ou uma tela deu erro. O plugin `@sentry/capacitor` liga
 * o SDK nativo do Android e do iPhone junto com o do WebView; a falha nativa é enviada na próxima abertura do app.
 *
 * Privacidade: vai só o id interno da conta (nunca nome, e-mail ou @usuário). O console fica de fora, os endereços
 * perdem o @usuário e tudo depois do `?` (a busca do Explorar leva a posição da pessoa ali), e os toques perdem os
 * atributos do botão (o aria-label costuma ter o nome de alguém).
 */
export interface CrashBridge {
  capture(error: unknown, context?: Record<string, string>): void;
  setUser(id: string | undefined): void;
}

export interface CrumbLike {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

export interface EventLike {
  request?: { url?: string; query_string?: unknown; headers?: Record<string, string>; cookies?: unknown };
}

export interface CrashSdk {
  init(options: Record<string, unknown>): void;
  captureException(error: unknown, hint?: { extra?: Record<string, string> }): unknown;
  setUser(user: { id: string } | null): void;
}

/** Sem rede ou pedido cancelado: acontece o tempo todo no celular e não é falha do app. */
export const IGNORED_ERRORS = ['Failed to fetch', 'Load failed', 'NetworkError', 'The network connection was lost', 'AbortError', 'ResizeObserver loop'];

export function cleanUrl(url: string): string {
  return url.replace(/[?#].*$/, '').replace(/\/(u|convite|profiles)\/(?!me(?:\/|$))[^/]+/, '/$1/_');
}

export function cleanCrumb<T extends CrumbLike>(crumb: T): T | null {
  if (crumb.category === 'console') return null;
  if (crumb.category?.startsWith('ui.') && crumb.message) return { ...crumb, message: crumb.message.replace(/\[[\w-]+="[^"]*"\]/g, '') };
  if (!crumb.data) return crumb;
  const data = { ...crumb.data };
  for (const key of ['url', 'from', 'to']) {
    const value = data[key];
    if (typeof value === 'string') data[key] = cleanUrl(value);
  }
  return { ...crumb, data };
}

export function cleanEvent<T extends EventLike>(event: T): T {
  if (!event.request) return event;
  return { ...event, request: event.request.url ? { url: cleanUrl(event.request.url) } : {} };
}

/** Sem DSN (build local, ou projeto do Sentry ainda não criado) o relatório fica desligado e a ponte não existe. */
export function createCrashBridge(deps: { sdk: CrashSdk; dsn: string; environment: string }): CrashBridge | undefined {
  if (!deps.dsn) return undefined;
  deps.sdk.init({
    dsn: deps.dsn,
    environment: deps.environment || 'production',
    sendDefaultPii: false,
    // Só falhas: sem medição de desempenho.
    tracesSampleRate: 0,
    ignoreErrors: IGNORED_ERRORS,
    beforeBreadcrumb: cleanCrumb,
    beforeSend: cleanEvent,
  });
  return {
    capture: (error, context) => void deps.sdk.captureException(error, context ? { extra: context['tela'] ? { ...context, tela: cleanUrl(context['tela']) } : context } : undefined),
    setUser: (id) => deps.sdk.setUser(id ? { id } : null),
  };
}
