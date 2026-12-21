import { createPrivateKey, sign } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { addDays, daysBetween } from '../../core/store-analytics.ts';
import type {
  AppleDownloads, AppleListing, GoogleInstalls, GoogleInstallsDay, GoogleVitals, StoreAnalyticsSource, StorePiece, StoreReview, StoreSnapshot,
} from '../../core/store-analytics.ts';
import type { GoogleAccessTokens } from '../google/service-account.ts';

/**
 * Busca os números das lojas para a página "Lojas" da gestão:
 * - App Store, nota e versão: busca pública da Apple (iTunes Lookup), sem chave.
 * - App Store, avaliações e downloads: API do App Store Connect com a chave de API (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8);
 *   os downloads vêm do relatório de vendas diário e precisam também do número de fornecedor (ASC_VENDOR_NUMBER).
 * - Google Play, avaliações: Android Publisher (`reviews.list`, só as dos últimos 7 dias, limite do Google).
 * - Google Play, instalações e nota: relatórios mensais em CSV no bucket do Play Console (GOOGLE_PLAY_REPORTS_BUCKET).
 * - Google Play, falhas e ANR: Play Developer Reporting API.
 * O Google usa a mesma conta de serviço do FCM e da conferência de compras (GOOGLE_SERVICE_ACCOUNT_JSON), que precisa estar
 * convidada no Play Console. Cada bloco falha sozinho: um erro numa loja não derruba o resto.
 * O que NÃO foi testado: as chamadas reais às lojas (feito pela documentação, testado com respostas simuladas).
 */

export interface StoreFetchResponse {
  status: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export type StoreFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<StoreFetchResponse>;

export interface AppStoreConnectKey {
  keyId: string;
  issuerId: string;
  privateKey: string;
  vendorNumber?: string;
  appId?: string;
}

export interface StoreAnalyticsOptions {
  apple: { bundleId: string; country?: string; asc?: AppStoreConnectKey };
  google: { packageName: string; tokens?: Pick<GoogleAccessTokens, 'get'>; reportsBucket?: string };
  fetch?: StoreFetch;
  nowMs?: () => number;
  /** Quanto tempo o resultado fica guardado (padrão 30 min): as lojas atualizam uma vez por dia. */
  cacheMs?: number;
}

const ASC = 'https://api.appstoreconnect.apple.com';
const SCOPE_PUBLISHER = 'https://www.googleapis.com/auth/androidpublisher';
const SCOPE_REPORTING = 'https://www.googleapis.com/auth/playdeveloperreporting';
const SCOPE_STORAGE = 'https://www.googleapis.com/auth/devstorage.read_only';
/** Limites de "mau comportamento" do Google Play (falhas e ANR percebidos pela pessoa). */
export const GOOGLE_CRASH_LIMIT = 0.0109;
export const GOOGLE_ANR_LIMIT = 0.0047;

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64url');
const fail = (e: unknown): { state: 'error'; error: string } => ({ state: 'error', error: e instanceof Error ? e.message : 'Erro ao falar com a loja' });
const ok = <T>(data: T): { state: 'ok'; data: T } => ({ state: 'ok', data });

/** Token da API do App Store Connect (JWT ES256, vale 20 minutos no máximo). */
export function appStoreConnectToken(key: AppStoreConnectKey, nowSeconds: number): string {
  const header = { alg: 'ES256', kid: key.keyId, typ: 'JWT' };
  const payload = { iss: key.issuerId, iat: nowSeconds, exp: nowSeconds + 19 * 60, aud: 'appstoreconnect-v1' };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const pem = key.privateKey.includes('\\n') ? key.privateKey.replace(/\\n/g, '\n') : key.privateKey;
  const signature = sign('sha256', Buffer.from(unsigned), { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${b64url(signature)}`;
}

/** Texto de um relatório: tira o gzip (Apple) e lê UTF-16 com BOM (CSV do Google Play) ou UTF-8. */
export function decodeReport(bytes: Uint8Array): string {
  let b = Buffer.from(bytes);
  if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le');
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8');
  return b.toString('utf8');
}

/** Tabela separada por tab (Apple) ou vírgula com aspas (Google). Devolve linhas como objetos pelo cabeçalho. */
export function parseTable(text: string, sep: '\t' | ','): Record<string, string>[] {
  const rows: string[][] = [];
  if (sep === '\t') {
    for (const line of text.split(/\r?\n/)) if (line.trim() !== '') rows.push(line.split('\t'));
  } else {
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!;
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        if (row.some((x) => x.trim() !== '')) rows.push(row);
        row = [];
        cell = '';
      } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x.trim() !== '')) rows.push(row);
  }
  const [head, ...body] = rows;
  if (!head) return [];
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Tipos de produto do relatório de vendas da Apple: 1x = primeiro download, 3x = baixou de novo, 7x = atualização. */
export function appleUnitKind(productType: string): 'download' | 'redownload' | 'update' | undefined {
  const t = productType.trim().toUpperCase();
  if (/^(1|1F|1T|1E|1EP|1EU|F1)$/.test(t)) return 'download';
  if (/^(3|3F|3T|F3)$/.test(t)) return 'redownload';
  if (/^(7|7F|7T|F7)$/.test(t)) return 'update';
  return undefined;
}

/** Soma um relatório diário de vendas (SALES SUMMARY) da Apple. */
export function sumAppleSales(rows: Record<string, string>[]): { downloads: number; redownloads: number; updates: number; byCountry: Map<string, number> } {
  const out = { downloads: 0, redownloads: 0, updates: 0, byCountry: new Map<string, number>() };
  for (const r of rows) {
    const kind = appleUnitKind(r['Product Type Identifier'] ?? '');
    const units = num(r['Units']) ?? 0;
    if (!kind || units === 0) continue;
    if (kind === 'download') {
      out.downloads += units;
      const c = (r['Country Code'] ?? '').toUpperCase() || '??';
      out.byCountry.set(c, (out.byCountry.get(c) ?? 0) + units);
    } else if (kind === 'redownload') out.redownloads += units;
    else out.updates += units;
  }
  return out;
}

/** Lê os CSVs mensais do Play Console (instalações e notas) e monta os dias pedidos. */
export function googleInstallDays(installRows: Record<string, string>[], ratingRows: Record<string, string>[], days: string[]): GoogleInstalls {
  const inst = new Map(installRows.map((r) => [r['Date'] ?? '', r]));
  const rate = new Map(ratingRows.map((r) => [r['Date'] ?? '', r]));
  const daily: GoogleInstallsDay[] = days.map((day) => {
    const i = inst.get(day);
    const r = rate.get(day);
    return {
      day,
      installs: i ? num(i['Daily User Installs']) ?? num(i['Daily Device Installs']) : null,
      uninstalls: i ? num(i['Daily User Uninstalls']) ?? num(i['Daily Device Uninstalls']) : null,
      updates: i ? num(i['Update events']) ?? num(i['Daily Device Upgrades']) : null,
      activeDevices: i ? num(i['Active Device Installs']) : null,
      rating: r ? num(r['Total Average Rating']) : null,
    };
  });
  const lastWith = <K extends keyof GoogleInstallsDay>(k: K) => [...daily].reverse().find((d) => d[k] !== null)?.[k] ?? null;
  // A nota total também pode estar em dias depois do período (o mês corrente): vale a mais recente do relatório.
  const latestRating = [...ratingRows].sort((a, b) => (a['Date'] ?? '').localeCompare(b['Date'] ?? '')).reverse().map((r) => num(r['Total Average Rating'])).find((v) => v !== null && v > 0) ?? null;
  return { daily, rating: (lastWith('rating') as number | null) ?? latestRating, activeDevices: lastWith('activeDevices') as number | null };
}

interface ReportingDate { year?: number | string; month?: number | string; day?: number | string }
const reportingDay = (d: ReportingDate | undefined): string | undefined => {
  if (!d?.year || !d.month || !d.day) return undefined;
  return `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};
const toReportingDate = (day: string) => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)), day: Number(day.slice(8, 10)), timeZone: { id: 'America/Los_Angeles' } });

/** Valor de uma métrica numa linha da Play Developer Reporting API (`decimalValue: {value}`). */
function metricValue(row: unknown, metric: string): number | null {
  const metrics = (row as { metrics?: { metric?: string; decimalValue?: { value?: string } | string }[] }).metrics ?? [];
  const m = metrics.find((x) => x.metric === metric);
  if (!m) return null;
  const raw = typeof m.decimalValue === 'string' ? m.decimalValue : m.decimalValue?.value;
  return num(raw);
}

/** Linhas diárias de uma consulta de métricas (crash ou ANR) da Play Developer Reporting API. */
export function reportingRows(body: unknown, metric: string): Map<string, number | null> {
  const rows = (body as { rows?: unknown[] }).rows ?? [];
  const out = new Map<string, number | null>();
  for (const r of rows) {
    const day = reportingDay((r as { startTime?: ReportingDate }).startTime);
    if (day) out.set(day, metricValue(r, metric));
  }
  return out;
}

/** Avaliação do App Store Connect (`customerReviews`). */
export function appleReviewOf(item: unknown): StoreReview | undefined {
  const o = item as { id?: string; attributes?: Record<string, unknown>; relationships?: { response?: { data?: unknown } } };
  const a = o.attributes ?? {};
  const rating = Number(a['rating']);
  if (!o.id || !(rating >= 1 && rating <= 5)) return undefined;
  return {
    id: `apple:${o.id}`,
    store: 'APPLE',
    rating,
    title: typeof a['title'] === 'string' && a['title'] !== '' ? a['title'] : null,
    text: typeof a['body'] === 'string' ? a['body'] : '',
    author: typeof a['reviewerNickname'] === 'string' ? a['reviewerNickname'] : null,
    at: typeof a['createdDate'] === 'string' ? new Date(a['createdDate']).toISOString() : new Date(0).toISOString(),
    version: null,
    where: typeof a['territory'] === 'string' ? a['territory'] : null,
    replied: Boolean(o.relationships?.response?.data),
  };
}

/** Avaliação do Google Play (`reviews.list`). */
export function googleReviewOf(item: unknown): StoreReview | undefined {
  const o = item as { reviewId?: string; authorName?: string; comments?: { userComment?: Record<string, unknown>; developerComment?: unknown }[] };
  const user = o.comments?.find((c) => c.userComment)?.userComment;
  if (!o.reviewId || !user) return undefined;
  const rating = Number(user['starRating']);
  if (!(rating >= 1 && rating <= 5)) return undefined;
  const seconds = Number((user['lastModified'] as { seconds?: string } | undefined)?.seconds ?? 0);
  const meta = user['deviceMetadata'] as { productName?: string } | undefined;
  const device = typeof user['device'] === 'string' ? user['device'] : undefined;
  return {
    id: `google:${o.reviewId}`,
    store: 'GOOGLE',
    rating,
    title: null,
    text: typeof user['text'] === 'string' ? user['text'].replace(/^\t+/, '').trim() : '',
    author: typeof o.authorName === 'string' && o.authorName !== '' ? o.authorName : null,
    at: new Date(seconds * 1000).toISOString(),
    version: typeof user['appVersionName'] === 'string' ? user['appVersionName'] : null,
    where: meta?.productName ?? device ?? null,
    replied: Boolean(o.comments?.some((c) => c.developerComment)),
  };
}

/** Meses (AAAAMM) que cobrem os dias pedidos. */
export function monthsOf(days: string[]): string[] {
  return [...new Set(days.map((d) => d.slice(0, 7).replace('-', '')))];
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  }));
  return out;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class StoreAnalyticsFetcher implements StoreAnalyticsSource {
  private readonly options: StoreAnalyticsOptions;
  private readonly fetcher: StoreFetch;
  private readonly nowMs: () => number;
  private readonly cacheMs: number;
  private readonly cache = new Map<string, { at: number; value: Promise<StoreSnapshot> }>();
  /** Relatório diário da Apple já baixado (não muda depois de sair). */
  private readonly appleDays = new Map<string, { downloads: number; redownloads: number; updates: number; byCountry: Map<string, number> }>();
  private ascToken: { token: string; until: number } | undefined;
  private appleAppId: string | undefined;
  private appleSalesVersion = '1_3';

  constructor(options: StoreAnalyticsOptions) {
    this.options = options;
    this.fetcher = options.fetch ?? ((url, init) => fetch(url, init));
    this.nowMs = options.nowMs ?? Date.now;
    this.cacheMs = options.cacheMs ?? 30 * 60_000;
    this.appleAppId = options.apple.asc?.appId;
  }

  snapshot(range: { from: string; to: string }): Promise<StoreSnapshot> {
    const key = `${range.from}:${range.to}`;
    const hit = this.cache.get(key);
    if (hit && this.nowMs() - hit.at < this.cacheMs) return hit.value;
    const value = this.load(range);
    this.cache.set(key, { at: this.nowMs(), value });
    if (this.cache.size > 10) this.cache.delete(this.cache.keys().next().value!);
    return value;
  }

  private async load(range: { from: string; to: string }): Promise<StoreSnapshot> {
    const days = daysBetween(range.from, range.to);
    const listing = await this.appleListing().catch(fail);
    const [appleReviews, appleDownloads, googleReviews, googleInstalls, googleVitals] = await Promise.all([
      this.appleReviews().catch(fail),
      this.appleDownloads(days).catch(fail),
      this.googleReviews().catch(fail),
      this.googleInstalls(days).catch(fail),
      this.googleVitals(range).catch(fail),
    ]);
    return {
      apple: { listing, reviews: appleReviews, downloads: appleDownloads },
      google: { reviews: googleReviews, installs: googleInstalls, vitals: googleVitals },
    };
  }

  // ---- Apple ----

  private async request(url: string, headers: Record<string, string>, init: { method?: string; body?: string } = {}): Promise<StoreFetchResponse> {
    const res = await this.fetcher(url, { method: init.method ?? 'GET', headers, ...(init.body === undefined ? {} : { body: init.body }) });
    return res;
  }

  private async json(url: string, headers: Record<string, string>, init: { method?: string; body?: string } = {}): Promise<unknown> {
    const res = await this.request(url, headers, init);
    const text = await res.text();
    if (res.status !== 200) throw new HttpError(res.status, explain(res.status, text));
    return JSON.parse(text) as unknown;
  }

  private async appleListing(): Promise<StorePiece<AppleListing>> {
    const { bundleId, country = 'br' } = this.options.apple;
    const body = (await this.json(`https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundleId)}&country=${country}`, {})) as { results?: Record<string, unknown>[] };
    const r = body.results?.[0];
    if (!r) return { state: 'off', need: `O app (${bundleId}) ainda não aparece na App Store do Brasil.` };
    if (!this.appleAppId && typeof r['trackId'] === 'number') this.appleAppId = String(r['trackId']);
    const n = (k: string) => (typeof r[k] === 'number' ? (r[k] as number) : null);
    return ok({
      rating: n('averageUserRating'),
      ratingCount: n('userRatingCount') ?? 0,
      ratingCurrentVersion: n('averageUserRatingForCurrentVersion'),
      ratingCountCurrentVersion: n('userRatingCountForCurrentVersion'),
      version: typeof r['version'] === 'string' ? r['version'] : null,
      versionDate: typeof r['currentVersionReleaseDate'] === 'string' ? r['currentVersionReleaseDate'] : null,
      url: typeof r['trackViewUrl'] === 'string' ? r['trackViewUrl'] : null,
    });
  }

  private ascHeaders(): Record<string, string> {
    const key = this.options.apple.asc!;
    const now = this.nowMs();
    if (!this.ascToken || this.ascToken.until < now) {
      this.ascToken = { token: appStoreConnectToken(key, Math.floor(now / 1000)), until: now + 15 * 60_000 };
    }
    return { authorization: `Bearer ${this.ascToken.token}` };
  }

  private async ascAppId(): Promise<string> {
    if (this.appleAppId) return this.appleAppId;
    const body = (await this.json(`${ASC}/v1/apps?filter[bundleId]=${encodeURIComponent(this.options.apple.bundleId)}&fields[apps]=bundleId&limit=1`, this.ascHeaders())) as { data?: { id?: string }[] };
    const id = body.data?.[0]?.id;
    if (!id) throw new Error(`App ${this.options.apple.bundleId} não encontrado no App Store Connect.`);
    this.appleAppId = id;
    return id;
  }

  private async appleReviews(): Promise<StorePiece<StoreReview[]>> {
    if (!this.options.apple.asc) return { state: 'off', need: 'Chave de API do App Store Connect no servidor (ASC_KEY_ID, ASC_ISSUER_ID e ASC_KEY_P8).' };
    const appId = await this.ascAppId();
    const body = (await this.json(`${ASC}/v1/apps/${appId}/customerReviews?sort=-createdDate&limit=100&include=response`, this.ascHeaders())) as { data?: unknown[] };
    return ok((body.data ?? []).map(appleReviewOf).filter((r): r is StoreReview => r !== undefined));
  }

  private async appleSalesDay(day: string): Promise<{ downloads: number; redownloads: number; updates: number; byCountry: Map<string, number> } | null> {
    const cached = this.appleDays.get(day);
    if (cached) return cached;
    const vendor = this.options.apple.asc!.vendorNumber!;
    const url = (v: string) => `${ASC}/v1/salesReports?filter[frequency]=DAILY&filter[reportDate]=${day}&filter[reportSubType]=SUMMARY&filter[reportType]=SALES&filter[vendorNumber]=${encodeURIComponent(vendor)}&filter[version]=${v}`;
    let res = await this.request(url(this.appleSalesVersion), { ...this.ascHeaders(), accept: 'application/a-gzip' });
    if (res.status === 400 && this.appleSalesVersion !== '1_0') {
      // Versão do relatório recusada: volta para a primeira, que a Apple ainda aceita.
      this.appleSalesVersion = '1_0';
      res = await this.request(url('1_0'), { ...this.ascHeaders(), accept: 'application/a-gzip' });
    }
    if (res.status === 404) {
      // Sem venda no dia, ou o relatório ainda não saiu. Dias antigos sem relatório contam como zero.
      const old = day < addDays(new Date(this.nowMs()).toISOString().slice(0, 10), -3);
      if (!old) return null;
      const zero = { downloads: 0, redownloads: 0, updates: 0, byCountry: new Map<string, number>() };
      this.appleDays.set(day, zero);
      return zero;
    }
    if (res.status !== 200) throw new HttpError(res.status, explain(res.status, await res.text()));
    const sum = sumAppleSales(parseTable(decodeReport(new Uint8Array(await res.arrayBuffer())), '\t'));
    this.appleDays.set(day, sum);
    if (this.appleDays.size > 400) this.appleDays.delete(this.appleDays.keys().next().value!);
    return sum;
  }

  private async appleDownloads(days: string[]): Promise<StorePiece<AppleDownloads>> {
    const asc = this.options.apple.asc;
    if (!asc) return { state: 'off', need: 'Chave de API do App Store Connect no servidor (ASC_KEY_ID, ASC_ISSUER_ID e ASC_KEY_P8) e o número de fornecedor (ASC_VENDOR_NUMBER).' };
    if (!asc.vendorNumber) return { state: 'off', need: 'Número de fornecedor da Apple no servidor (ASC_VENDOR_NUMBER, em App Store Connect › Pagamentos e relatórios financeiros).' };
    const results = await mapLimit(days, 6, (d) => this.appleSalesDay(d));
    const byCountry = new Map<string, number>();
    for (const r of results) for (const [c, n] of r?.byCountry ?? []) byCountry.set(c, (byCountry.get(c) ?? 0) + n);
    return ok({
      daily: days.map((day, i) => ({ day, downloads: results[i]?.downloads ?? null, redownloads: results[i]?.redownloads ?? null, updates: results[i]?.updates ?? null })),
      byCountry: [...byCountry].map(([country, downloads]) => ({ country, downloads })).sort((a, b) => b.downloads - a.downloads),
    });
  }

  // ---- Google ----

  private async googleHeaders(scope: string): Promise<Record<string, string>> {
    return { authorization: `Bearer ${await this.options.google.tokens!.get(scope)}` };
  }

  private async googleReviews(): Promise<StorePiece<StoreReview[]>> {
    if (!this.options.google.tokens) return { state: 'off', need: 'Conta de serviço do Google no servidor (GOOGLE_SERVICE_ACCOUNT_JSON), convidada no Play Console.' };
    const pkg = encodeURIComponent(this.options.google.packageName);
    const headers = await this.googleHeaders(SCOPE_PUBLISHER);
    const out: StoreReview[] = [];
    let token: string | undefined;
    for (let page = 0; page < 5; page++) {
      const body = (await this.json(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/reviews?maxResults=100${token ? `&token=${encodeURIComponent(token)}` : ''}`, headers)) as { reviews?: unknown[]; tokenPagination?: { nextPageToken?: string } };
      for (const r of body.reviews ?? []) {
        const review = googleReviewOf(r);
        if (review) out.push(review);
      }
      token = body.tokenPagination?.nextPageToken;
      if (!token) break;
    }
    return ok(out);
  }

  private async storageObject(bucket: string, name: string, headers: Record<string, string>): Promise<Record<string, string>[]> {
    const res = await this.request(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}?alt=media`, headers);
    if (res.status === 404) return [];
    if (res.status !== 200) throw new HttpError(res.status, explain(res.status, await res.text()));
    return parseTable(decodeReport(new Uint8Array(await res.arrayBuffer())), ',');
  }

  private async googleInstalls(days: string[]): Promise<StorePiece<GoogleInstalls>> {
    const { tokens, reportsBucket, packageName } = this.options.google;
    if (!tokens) return { state: 'off', need: 'Conta de serviço do Google no servidor (GOOGLE_SERVICE_ACCOUNT_JSON), convidada no Play Console.' };
    if (!reportsBucket) return { state: 'off', need: 'Bucket dos relatórios do Play Console no servidor (GOOGLE_PLAY_REPORTS_BUCKET, em Play Console › Baixar relatórios › Estatísticas › Copiar URI do Cloud Storage).' };
    const headers = await this.googleHeaders(SCOPE_STORAGE);
    const months = monthsOf(days);
    const [installs, ratings] = await Promise.all([
      Promise.all(months.map((m) => this.storageObject(reportsBucket, `stats/installs/installs_${packageName}_${m}_overview.csv`, headers))),
      Promise.all(months.map((m) => this.storageObject(reportsBucket, `stats/ratings/ratings_${packageName}_${m}_overview.csv`, headers))),
    ]);
    return ok(googleInstallDays(installs.flat(), ratings.flat(), days));
  }

  private async googleVitals(range: { from: string; to: string }): Promise<StorePiece<GoogleVitals>> {
    if (!this.options.google.tokens) return { state: 'off', need: 'Conta de serviço do Google no servidor (GOOGLE_SERVICE_ACCOUNT_JSON), convidada no Play Console.' };
    const pkg = encodeURIComponent(this.options.google.packageName);
    const headers = { ...(await this.googleHeaders(SCOPE_REPORTING)), 'content-type': 'application/json' };
    const base = `https://playdeveloperreporting.googleapis.com/v1beta1/apps/${pkg}`;
    const query = async (set: string, metric: string): Promise<Map<string, number | null>> => {
      // O Google só aceita datas até a última que ele já fechou (freshness).
      const meta = (await this.json(`${base}/${set}`, headers)) as { freshnessInfo?: { freshnesses?: { aggregationPeriod?: string; latestEndTime?: ReportingDate }[] } };
      const latest = reportingDay(meta.freshnessInfo?.freshnesses?.find((f) => f.aggregationPeriod === 'DAILY')?.latestEndTime);
      // latestEndTime é exclusivo: o último dia com dado é o anterior.
      const end = latest && latest <= range.to ? latest : addDays(range.to, 1);
      if (end <= range.from) return new Map();
      const body = { timelineSpec: { aggregationPeriod: 'DAILY', startTime: toReportingDate(range.from), endTime: toReportingDate(end) }, metrics: [metric], pageSize: 1000 };
      return reportingRows(await this.json(`${base}/${set}:query`, headers, { method: 'POST', body: JSON.stringify(body) }), metric);
    };
    const [crash, anr] = await Promise.all([query('crashRateMetricSet', 'userPerceivedCrashRate'), query('anrRateMetricSet', 'userPerceivedAnrRate')]);
    const daily = daysBetween(range.from, range.to).map((day) => ({ day, crashRate: crash.get(day) ?? null, anrRate: anr.get(day) ?? null }));
    const avg = (vs: (number | null)[]) => {
      const xs = vs.filter((v): v is number => v !== null);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    return ok({ daily, crashRate: avg(daily.map((d) => d.crashRate)), anrRate: avg(daily.map((d) => d.anrRate)), crashLimit: GOOGLE_CRASH_LIMIT, anrLimit: GOOGLE_ANR_LIMIT });
  }
}

/** Mensagem curta para a gestão a partir da resposta de erro da loja. */
function explain(status: number, text: string): string {
  let detail = '';
  try {
    const body = JSON.parse(text) as { error?: { message?: string }; errors?: { detail?: string; title?: string }[] };
    detail = body.error?.message ?? body.errors?.[0]?.detail ?? body.errors?.[0]?.title ?? '';
  } catch {
    detail = '';
  }
  if (status === 401 || status === 403) return `A loja recusou o acesso (${status}). Confira as permissões da chave ou da conta de serviço.${detail ? ` ${detail.slice(0, 200)}` : ''}`;
  return `A loja respondeu ${status}.${detail ? ` ${detail.slice(0, 200)}` : ''}`;
}
