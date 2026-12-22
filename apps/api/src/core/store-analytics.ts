import { forbidden } from './errors.ts';
import type { Clock } from './ports.ts';
import type { Actor } from './types.ts';
import type { AppPlatformDay, LoginEventRepository } from './login-log.ts';

/**
 * Análise das lojas (Gestão › Relatórios › Lojas): notas, avaliações, downloads e estabilidade do app na App Store e no
 * Google Play, mais os cadastros feitos pelo app. Cada bloco vem de uma fonte diferente e liga sozinho quando a credencial
 * dela existe no servidor; sem a credencial o bloco volta `off` com o que falta configurar, e a página mostra isso.
 */

/** Um bloco de dados de loja: pronto, desligado (falta credencial) ou com erro ao buscar. */
export type StorePiece<T> = { state: 'ok'; data: T } | { state: 'off'; need: string } | { state: 'error'; error: string };

export type StoreName = 'APPLE' | 'GOOGLE';

export interface StoreReview {
  id: string;
  store: StoreName;
  /** 1 a 5 estrelas. */
  rating: number;
  title: string | null;
  text: string;
  author: string | null;
  /** ISO 8601. */
  at: string;
  version: string | null;
  /** País (App Store, código de 3 letras) ou aparelho (Google Play). */
  where: string | null;
  replied: boolean;
}

export interface AppleListing {
  rating: number | null;
  ratingCount: number;
  ratingCurrentVersion: number | null;
  ratingCountCurrentVersion: number | null;
  version: string | null;
  versionDate: string | null;
  url: string | null;
}

/** Dia no formato AAAA-MM-DD. */
export interface AppleDownloadsDay {
  day: string;
  /** Primeiro download (app novo no aparelho). `null` = relatório do dia ainda não saiu. */
  downloads: number | null;
  redownloads: number | null;
  updates: number | null;
}

export interface AppleDownloads {
  daily: AppleDownloadsDay[];
  byCountry: { country: string; downloads: number }[];
}

export interface GoogleInstallsDay {
  day: string;
  installs: number | null;
  uninstalls: number | null;
  updates: number | null;
  /** Aparelhos com o app instalado no fim do dia. */
  activeDevices: number | null;
  /** Nota média de todas as avaliações até o dia. */
  rating: number | null;
}

export interface GoogleInstalls {
  daily: GoogleInstallsDay[];
  /** Nota média de todas as avaliações (a mais recente do relatório). */
  rating: number | null;
  activeDevices: number | null;
}

export interface GoogleVitalsDay {
  day: string;
  crashRate: number | null;
  anrRate: number | null;
}

export interface GoogleVitals {
  daily: GoogleVitalsDay[];
  /** Média do período, como o Play Console mostra (falhas que a pessoa viu). */
  crashRate: number | null;
  anrRate: number | null;
  /** Acima disso o Google pode esconder o app nas buscas ("mau comportamento"). */
  crashLimit: number;
  anrLimit: number;
}

/** O que vem das lojas (infra). */
export interface StoreSnapshot {
  apple: {
    listing: StorePiece<AppleListing>;
    reviews: StorePiece<StoreReview[]>;
    downloads: StorePiece<AppleDownloads>;
  };
  google: {
    reviews: StorePiece<StoreReview[]>;
    installs: StorePiece<GoogleInstalls>;
    vitals: StorePiece<GoogleVitals>;
  };
}

export interface StoreAnalyticsSource {
  /** Dados das lojas de `from` a `to` (dias AAAA-MM-DD, inclusive). Nunca lança: erro vira `state: 'error'`. */
  snapshot(range: { from: string; to: string }): Promise<StoreSnapshot>;
}

export interface StoreReport extends StoreSnapshot {
  days: number;
  from: string;
  to: string;
  generatedAt: string;
  /** Cadastros e pessoas que entraram pelo app, por dia e sistema (dados do próprio AskouT). */
  app: StorePiece<AppPlatformDay[]>;
}

export const STORE_PERIODS = [7, 30, 90] as const;

const DAY_MS = 86_400_000;

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export function spDay(date: Date): string {
  return new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Todos os dias de `from` a `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export function parseStoreDays(raw: unknown): number {
  const n = Number(raw ?? 30);
  return (STORE_PERIODS as readonly number[]).includes(n) ? n : 30;
}

const OFF_SOURCE: StoreSnapshot = {
  apple: {
    listing: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
    reviews: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
    downloads: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
  },
  google: {
    reviews: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
    installs: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
    vitals: { state: 'off', need: 'Servidor sem a busca das lojas ligada.' },
  },
};

export class StoreAnalyticsService {
  private readonly deps: { clock: Clock; storeAnalytics?: StoreAnalyticsSource; logins?: LoginEventRepository };

  constructor(deps: { clock: Clock; storeAnalytics?: StoreAnalyticsSource; logins?: LoginEventRepository }) {
    this.deps = deps;
  }

  async report(actor: Actor, query: { days?: unknown }): Promise<StoreReport> {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    const days = parseStoreDays(query.days);
    const now = this.deps.clock.now();
    // Os relatórios das lojas saem com 1 a 2 dias de atraso: o período termina ontem.
    const to = addDays(spDay(now), -1);
    const from = addDays(to, -(days - 1));
    const [snapshot, app] = await Promise.all([this.deps.storeAnalytics?.snapshot({ from, to }) ?? Promise.resolve(OFF_SOURCE), this.appActivity(from, to)]);
    return { ...snapshot, app, days, from, to, generatedAt: now.toISOString() };
  }

  private async appActivity(from: string, to: string): Promise<StorePiece<AppPlatformDay[]>> {
    const logins = this.deps.logins;
    if (!logins) return { state: 'off', need: 'Registro de logins desligado no servidor.' };
    try {
      const rows = await logins.appActivity(new Date(`${from}T03:00:00Z`), new Date(`${addDays(to, 1)}T03:00:00Z`));
      const byDay = new Map(rows.map((r) => [r.day, r]));
      return { state: 'ok', data: daysBetween(from, to).map((day) => byDay.get(day) ?? { day, iosSignups: 0, androidSignups: 0, iosUsers: 0, androidUsers: 0 }) };
    } catch {
      return { state: 'error', error: 'Não deu para ler os cadastros do app.' };
    }
  }
}
