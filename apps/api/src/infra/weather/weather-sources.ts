import { createPrivateKey, sign } from 'node:crypto';
import { worstCondition } from '../../core/weather.ts';
import type { WeatherCondition, WeatherDay, WeatherForecast, WeatherHour, WeatherSource } from '../../core/weather.ts';

const H = 3_600_000;
const b64url = (buf: Buffer | string): string => Buffer.from(buf).toString('base64url');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Aceita a chave colada com `\n` literais (variável de ambiente de uma linha só). */
function normalizePem(raw: string): string {
  return raw.replace(/\\n/g, '\n').trim();
}

/** Confere se o texto é uma chave privada EC P-256 legível (a chave `.p8` da Apple). */
export function weatherKitKeyIsValid(privateKey: string): boolean {
  try {
    const key = createPrivateKey(normalizePem(privateKey));
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Apple WeatherKit (REST)

export interface WeatherKitConfig {
  /** Id da chave `.p8` com o serviço WeatherKit ligado (10 caracteres). */
  keyId: string;
  teamId: string;
  /** Identificador registrado para o WeatherKit (Services ID, por exemplo `br.com.askout.weather`). */
  serviceId: string;
  /** Conteúdo do arquivo `.p8` (PEM PKCS#8). */
  privateKey: string;
}

/** Token do WeatherKit (JWT ES256). O cabeçalho leva `id` = "TEAM.SERVICE", que a Apple exige. */
export function weatherKitToken(config: WeatherKitConfig, nowSeconds: number, ttlSeconds = 3600): string {
  const header = { alg: 'ES256', kid: config.keyId, id: `${config.teamId}.${config.serviceId}` };
  const payload = { iss: config.teamId, iat: nowSeconds, exp: nowSeconds + ttlSeconds, sub: config.serviceId };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = sign('sha256', Buffer.from(unsigned), { key: createPrivateKey(normalizePem(config.privateKey)), dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${b64url(signature)}`;
}

/** Códigos de condição do WeatherKit (`conditionCode`) para as nossas condições. Desconhecido vira nublado. */
export function weatherKitCondition(code: unknown): WeatherCondition {
  switch (code) {
    case 'Clear':
    case 'MostlyClear':
    case 'Hot':
    case 'Frigid':
      return 'CLEAR';
    case 'PartlyCloudy':
      return 'PARTLY_CLOUDY';
    case 'MostlyCloudy':
    case 'Cloudy':
      return 'CLOUDY';
    case 'Foggy':
    case 'Haze':
    case 'Smoky':
    case 'BlowingDust':
      return 'FOG';
    case 'Breezy':
    case 'Windy':
      return 'WINDY';
    case 'Drizzle':
    case 'FreezingDrizzle':
    case 'SunShowers':
      return 'DRIZZLE';
    case 'Rain':
    case 'FreezingRain':
    case 'Sleet':
    case 'WintryMix':
    case 'Hail':
      return 'RAIN';
    case 'HeavyRain':
    case 'TropicalStorm':
    case 'Hurricane':
      return 'HEAVY_RAIN';
    case 'IsolatedThunderstorms':
    case 'ScatteredThunderstorms':
    case 'StrongStorms':
    case 'Thunderstorms':
      return 'THUNDERSTORM';
    case 'Flurries':
    case 'SunFlurries':
    case 'Snow':
    case 'HeavySnow':
    case 'BlowingSnow':
    case 'Blizzard':
      return 'SNOW';
    default:
      return 'CLOUDY';
  }
}

export interface WeatherKitOptions {
  config: WeatherKitConfig;
  /** Fuso para montar os dias (meia-noite local). Padrão: horário de Brasília. */
  timeZone?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

/**
 * Previsão pela API REST do WeatherKit (Apple). Funciona igual para iPhone, Android e web porque a chamada sai do
 * servidor. Alcance: 10 dias por dia e 240 horas hora a hora. Exige o crédito "Apple Weather" com link na tela.
 */
export class WeatherKitSource implements WeatherSource {
  private readonly config: WeatherKitConfig;
  private readonly timeZone: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private token: { value: string; until: number } | undefined;

  constructor(options: WeatherKitOptions) {
    this.config = options.config;
    this.timeZone = options.timeZone ?? 'America/Sao_Paulo';
    this.baseUrl = (options.baseUrl ?? 'https://weatherkit.apple.com/api/v1').replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.warn(line));
  }

  private bearer(): string {
    const now = this.now();
    if (this.token && this.token.until > now) return this.token.value;
    const value = weatherKitToken(this.config, Math.floor(now / 1000));
    this.token = { value, until: now + 50 * 60_000 };
    return value;
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    const now = this.now();
    const hourlyStart = new Date(Math.floor(now / H) * H);
    const params = new URLSearchParams({
      dataSets: 'forecastDaily,forecastHourly',
      timezone: this.timeZone,
      countryCode: 'BR',
      hourlyStart: hourlyStart.toISOString(),
      hourlyEnd: new Date(hourlyStart.getTime() + 240 * H).toISOString(),
    });
    const url = `${this.baseUrl}/weather/pt-BR/${point.lat.toFixed(4)}/${point.lng.toFixed(4)}?${params.toString()}`;
    try {
      const res = await this.fetchFn(url, { headers: { Authorization: `Bearer ${this.bearer()}` }, signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) {
        this.log(`[weather] WeatherKit respondeu ${res.status}`);
        return undefined;
      }
      return parseWeatherKit(await res.json());
    } catch (e) {
      this.log(`[weather] WeatherKit falhou: ${(e as Error).message}`);
      return undefined;
    }
  }
}

export function parseWeatherKit(body: unknown): WeatherForecast | undefined {
  const root = body as { forecastDaily?: { days?: unknown[] }; forecastHourly?: { hours?: unknown[] } } | null;
  const days: WeatherDay[] = [];
  for (const raw of root?.forecastDaily?.days ?? []) {
    const d = raw as Record<string, unknown>;
    const start = Date.parse(String(d.forecastStart));
    const end = Date.parse(String(d.forecastEnd));
    const tempMax = num(d.temperatureMax);
    const tempMin = num(d.temperatureMin);
    if (!Number.isFinite(start) || !Number.isFinite(end) || tempMax === undefined || tempMin === undefined) continue;
    days.push({ start: new Date(start), end: new Date(end), condition: weatherKitCondition(d.conditionCode), tempMax, tempMin, precipChance: num(d.precipitationChance) ?? 0 });
  }
  const hours: WeatherHour[] = [];
  for (const raw of root?.forecastHourly?.hours ?? []) {
    const h = raw as Record<string, unknown>;
    const start = Date.parse(String(h.forecastStart));
    const temp = num(h.temperature);
    if (!Number.isFinite(start) || temp === undefined) continue;
    hours.push({ start: new Date(start), condition: weatherKitCondition(h.conditionCode), temp, precipChance: num(h.precipitationChance) ?? 0, daylight: h.daylight !== false });
  }
  return days.length > 0 ? { provider: 'WEATHERKIT', days, hours } : undefined;
}

// ---------------------------------------------------------------- Open-Meteo (só com o plano pago, ou ligado à mão)

/** Códigos WMO do Open-Meteo (`weather_code`) para as nossas condições. */
export function wmoCondition(code: unknown): WeatherCondition {
  const c = typeof code === 'number' ? code : -1;
  if (c === 0 || c === 1) return 'CLEAR';
  if (c === 2) return 'PARTLY_CLOUDY';
  if (c === 3) return 'CLOUDY';
  if (c === 45 || c === 48) return 'FOG';
  if (c >= 51 && c <= 57) return 'DRIZZLE';
  if (c === 61 || c === 63 || c === 66 || c === 80 || c === 81) return 'RAIN';
  if (c === 65 || c === 67 || c === 82) return 'HEAVY_RAIN';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'SNOW';
  if (c >= 95 && c <= 99) return 'THUNDERSTORM';
  return 'CLOUDY';
}

export interface OpenMeteoOptions {
  baseUrl?: string;
  /** Chave do plano pago (uso comercial). Com ela, o endereço passa a ser o `customer-api`. */
  apiKey?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/**
 * Previsão pelo Open-Meteo: sem cadastro, 16 dias. O uso gratuito é só não comercial (até 10 mil pedidos por dia);
 * em produção, usar o WeatherKit ou o plano pago (`OPEN_METEO_API_KEY`). Licença CC BY 4.0: crédito com link na tela.
 */
export class OpenMeteoSource implements WeatherSource {
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly log: (line: string) => void;

  constructor(options: OpenMeteoOptions = {}) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? (options.apiKey ? 'https://customer-api.open-meteo.com/v1' : 'https://api.open-meteo.com/v1')).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.log = options.log ?? ((line) => console.warn(line));
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    const params = new URLSearchParams({
      latitude: point.lat.toFixed(4),
      longitude: point.lng.toFixed(4),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      hourly: 'weather_code,temperature_2m,precipitation_probability,is_day',
      timezone: 'auto',
      timeformat: 'unixtime',
      forecast_days: '16',
    });
    if (this.apiKey) params.set('apikey', this.apiKey);
    try {
      const res = await this.fetchFn(`${this.baseUrl}/forecast?${params.toString()}`, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) {
        this.log(`[weather] Open-Meteo respondeu ${res.status}`);
        return undefined;
      }
      return parseOpenMeteo(await res.json());
    } catch (e) {
      this.log(`[weather] Open-Meteo falhou: ${(e as Error).message}`);
      return undefined;
    }
  }
}

export function parseOpenMeteo(body: unknown): WeatherForecast | undefined {
  const root = body as { daily?: Record<string, unknown[]>; hourly?: Record<string, unknown[]> } | null;
  const days: WeatherDay[] = [];
  const dTime = root?.daily?.['time'] ?? [];
  dTime.forEach((t, i) => {
    const start = num(t);
    const tempMax = num(root?.daily?.['temperature_2m_max']?.[i]);
    const tempMin = num(root?.daily?.['temperature_2m_min']?.[i]);
    if (start === undefined || tempMax === undefined || tempMin === undefined) return;
    // Com `timeformat=unixtime`, cada dia vem como a meia-noite local em segundos.
    const next = num(dTime[i + 1]);
    days.push({ start: new Date(start * 1000), end: new Date(next !== undefined ? next * 1000 : start * 1000 + 24 * H), condition: wmoCondition(root?.daily?.['weather_code']?.[i]), tempMax, tempMin, precipChance: (num(root?.daily?.['precipitation_probability_max']?.[i]) ?? 0) / 100 });
  });
  const hours: WeatherHour[] = [];
  (root?.hourly?.['time'] ?? []).forEach((t, i) => {
    const start = num(t);
    const temp = num(root?.hourly?.['temperature_2m']?.[i]);
    if (start === undefined || temp === undefined) return;
    hours.push({ start: new Date(start * 1000), condition: wmoCondition(root?.hourly?.['weather_code']?.[i]), temp, precipChance: (num(root?.hourly?.['precipitation_probability']?.[i]) ?? 0) / 100, daylight: root?.hourly?.['is_day']?.[i] !== 0 });
  });
  return days.length > 0 ? { provider: 'OPEN_METEO', days, hours } : undefined;
}

// ---------------------------------------------------------------- MET Norway (reserva gratuita, uso comercial permitido)

/** Meia-noite local (em UTC) do dia em que cai `ms`, no fuso dado. */
export function localMidnight(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts['year']), Number(parts['month']) - 1, Number(parts['day']), Number(parts['hour']), Number(parts['minute']), Number(parts['second']));
  const offset = asUtc - Math.floor(ms / 1000) * 1000;
  return Date.UTC(Number(parts['year']), Number(parts['month']) - 1, Number(parts['day'])) - offset;
}

/** Símbolos do MET Norway (`clearsky_day`, `lightrainshowersandthunder_night`…) para as nossas condições. */
export function metSymbolCondition(symbol: unknown): WeatherCondition {
  const s = typeof symbol === 'string' ? symbol.replace(/_(day|night|polartwilight)$/, '') : '';
  if (s.includes('thunder')) return 'THUNDERSTORM';
  if (s.includes('snow')) return 'SNOW';
  if (s.startsWith('heavyrain') || s.startsWith('heavysleet')) return 'HEAVY_RAIN';
  if (s.startsWith('lightrain') || s.startsWith('lightsleet')) return 'DRIZZLE';
  if (s.includes('rain') || s.includes('sleet')) return 'RAIN';
  if (s === 'fog') return 'FOG';
  if (s === 'clearsky' || s === 'fair') return 'CLEAR';
  if (s === 'partlycloudy') return 'PARTLY_CLOUDY';
  return 'CLOUDY';
}

interface MetPeriod {
  summary?: { symbol_code?: unknown };
  details?: { probability_of_precipitation?: unknown; air_temperature_max?: unknown; air_temperature_min?: unknown };
}

interface MetStep {
  time?: unknown;
  data?: { instant?: { details?: { air_temperature?: unknown } }; next_1_hours?: MetPeriod; next_6_hours?: MetPeriod; next_12_hours?: MetPeriod };
}

/**
 * Lê o `complete.json` do Locationforecast 2.0. Hora a hora só nos primeiros dias (o resto vem de 6 em 6 horas); os dias
 * são montados juntando os passos de cada dia no fuso dado. Fora da Escandinávia não há chance de chuva: fica `null`.
 */
export function parseMetNorway(body: unknown, timeZone = 'America/Sao_Paulo'): WeatherForecast | undefined {
  const steps = ((body as { properties?: { timeseries?: unknown[] } } | null)?.properties?.timeseries ?? []) as MetStep[];
  const hours: WeatherHour[] = [];
  const byDay = new Map<number, { conditions: WeatherCondition[]; temps: number[]; chances: number[] }>();
  for (const step of steps) {
    const at = Date.parse(String(step.time));
    const temp = num(step.data?.instant?.details?.air_temperature);
    if (!Number.isFinite(at) || temp === undefined) continue;
    const period = step.data?.next_1_hours ?? step.data?.next_6_hours ?? step.data?.next_12_hours;
    const symbol = period?.summary?.symbol_code;
    const chance = num(period?.details?.probability_of_precipitation);
    if (step.data?.next_1_hours) {
      hours.push({ start: new Date(at), condition: metSymbolCondition(symbol), temp, precipChance: chance === undefined ? null : chance / 100, daylight: !(typeof symbol === 'string' && symbol.endsWith('_night')) });
    }
    const midnight = localMidnight(at, timeZone);
    const day = byDay.get(midnight) ?? { conditions: [], temps: [], chances: [] };
    day.temps.push(temp);
    const six = step.data?.next_6_hours?.details;
    for (const v of [num(six?.air_temperature_max), num(six?.air_temperature_min)]) if (v !== undefined) day.temps.push(v);
    if (chance !== undefined) day.chances.push(chance);
    // Condição do dia: só o que acontece das 6h às 22h conta (madrugada não estraga o dia).
    const localHour = Math.floor((at - midnight) / H);
    if (symbol !== undefined && localHour >= 6 && localHour < 22) day.conditions.push(metSymbolCondition(symbol));
    byDay.set(midnight, day);
  }
  const days: WeatherDay[] = [];
  for (const [start, d] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
    // Último dia com um passo só (a previsão acaba no começo dele): incompleto demais para resumir.
    if (d.temps.length < 2 || d.conditions.length === 0) continue;
    days.push({ start: new Date(start), end: new Date(localMidnight(start + 30 * H, timeZone)), condition: dayCondition(d.conditions), tempMax: Math.max(...d.temps), tempMin: Math.min(...d.temps), precipChance: d.chances.length > 0 ? Math.max(...d.chances) / 100 : null });
  }
  return days.length > 0 ? { provider: 'MET_NORWAY', days, hours } : undefined;
}

/** A condição mais comum do dia; mas se chuva ou tempestade aparece em pelo menos 1/4 do dia, ela vence. */
function dayCondition(conditions: WeatherCondition[]): WeatherCondition {
  const wet = conditions.filter((c) => c === 'DRIZZLE' || c === 'RAIN' || c === 'HEAVY_RAIN' || c === 'THUNDERSTORM' || c === 'SNOW');
  if (wet.length * 4 >= conditions.length && wet.length > 0) return worstCondition(wet);
  const counts = new Map<WeatherCondition, number>();
  for (const c of conditions) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

export interface MetNorwayOptions {
  /** Identificação exigida pelos termos: nome do app e um contato (site ou e-mail). */
  userAgent: string;
  timeZone?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

/**
 * Previsão pelo MET Norway (Instituto Meteorológico da Noruega), Locationforecast 2.0: grátis, sem cadastro, mundo
 * inteiro, até 10 dias, e o uso comercial é permitido (CC BY 4.0 / NLOD). Exige crédito "MET Norway" com link para a
 * licença, User-Agent que identifique o app, posição com até 4 casas e respeitar o `Expires` (não pedir de novo antes).
 */
export class MetNorwaySource implements WeatherSource {
  private readonly userAgent: string;
  private readonly timeZone: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly cache = new Map<string, { body: unknown; expires: number; lastModified: string | null }>();

  constructor(options: MetNorwayOptions) {
    this.userAgent = options.userAgent;
    this.timeZone = options.timeZone ?? 'America/Sao_Paulo';
    this.baseUrl = (options.baseUrl ?? 'https://api.met.no/weatherapi/locationforecast/2.0').replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((line) => console.warn(line));
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    const trunc = (v: number) => (Math.trunc(v * 10_000) / 10_000).toString();
    const key = `${trunc(point.lat)},${trunc(point.lng)}`;
    const kept = this.cache.get(key);
    if (kept && kept.expires > this.now()) return parseMetNorway(kept.body, this.timeZone);
    try {
      const headers: Record<string, string> = { 'User-Agent': this.userAgent, Accept: 'application/json' };
      if (kept?.lastModified) headers['If-Modified-Since'] = kept.lastModified;
      const res = await this.fetchFn(`${this.baseUrl}/complete?lat=${trunc(point.lat)}&lon=${trunc(point.lng)}`, { headers, signal: AbortSignal.timeout(this.timeoutMs) });
      const expiresAt = Date.parse(res.headers.get('expires') ?? '');
      const expires = Number.isFinite(expiresAt) ? expiresAt : this.now() + 30 * 60_000;
      if (res.status === 304 && kept) {
        kept.expires = expires;
        return parseMetNorway(kept.body, this.timeZone);
      }
      if (!res.ok) {
        this.log(`[weather] MET Norway respondeu ${res.status}`);
        return undefined;
      }
      const body: unknown = await res.json();
      this.cache.delete(key);
      if (this.cache.size >= 1000) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, { body, expires, lastModified: res.headers.get('last-modified') });
      return parseMetNorway(body, this.timeZone);
    } catch (e) {
      this.log(`[weather] MET Norway falhou: ${(e as Error).message}`);
      return undefined;
    }
  }
}

// ---------------------------------------------------------------- Reserva e memória

/** Tenta as fontes em ordem: se uma falhar (sem chave, fora do ar, sem resposta), vale a próxima. */
export class FallbackWeatherSource implements WeatherSource {
  private readonly sources: WeatherSource[];

  constructor(...sources: WeatherSource[]) {
    this.sources = sources;
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    for (const source of this.sources) {
      const found = await source.forecast(point).catch(() => undefined);
      if (found) return found;
    }
    return undefined;
  }
}

// ---------------------------------------------------------------- Uma busca por dia (guardada no banco)

/** Previsão guardada de um lugar: `day` é o dia (AAAA-MM-DD, no fuso do app) em que foi buscada. */
export interface StoredForecast {
  key: string;
  day: string;
  provider: string;
  payload: string;
  fetchedAt: Date;
}

/** Onde a previsão do dia fica guardada (Postgres em produção), para valer para todos e sobreviver a um deploy. */
export interface WeatherForecastStore {
  get(key: string): Promise<StoredForecast | undefined>;
  put(record: StoredForecast): Promise<void>;
}

export class InMemoryWeatherForecastStore implements WeatherForecastStore {
  readonly rows = new Map<string, StoredForecast>();
  async get(key: string): Promise<StoredForecast | undefined> {
    return this.rows.get(key);
  }
  async put(record: StoredForecast): Promise<void> {
    this.rows.set(record.key, { ...record });
  }
}

/** Dia AAAA-MM-DD de `ms` no fuso dado. */
export function dayIn(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

function serialize(f: WeatherForecast): string {
  return JSON.stringify({ days: f.days.map((d) => ({ ...d, start: d.start.getTime(), end: d.end.getTime() })), hours: f.hours.map((h) => ({ ...h, start: h.start.getTime() })) });
}

function deserialize(provider: string, payload: string): WeatherForecast | undefined {
  try {
    const raw = JSON.parse(payload) as { days: (Omit<WeatherDay, 'start' | 'end'> & { start: number; end: number })[]; hours: (Omit<WeatherHour, 'start'> & { start: number })[] };
    return {
      provider: provider as WeatherForecast['provider'],
      days: raw.days.map((d) => ({ ...d, start: new Date(d.start), end: new Date(d.end) })),
      hours: raw.hours.map((h) => ({ ...h, start: new Date(h.start) })),
    };
  } catch {
    return undefined;
  }
}

export interface DailyWeatherOptions {
  timeZone?: string;
  now?: () => number;
}

/**
 * Busca a previsão de cada lugar (posição arredondada a ~1 km) no máximo uma vez por dia e guarda no banco: quem abrir
 * o mesmo evento (ou outro evento, ou a votação, no mesmo lugar) no mesmo dia usa a guardada, sem gastar a API.
 * Só busca de novo no dia seguinte, ou se a busca anterior falhou (falha não é guardada).
 */
export class DailyStoredWeatherSource implements WeatherSource {
  private readonly inner: WeatherSource;
  private readonly store: WeatherForecastStore;
  private readonly timeZone: string;
  private readonly now: () => number;

  constructor(inner: WeatherSource, store: WeatherForecastStore, options: DailyWeatherOptions = {}) {
    this.inner = inner;
    this.store = store;
    this.timeZone = options.timeZone ?? 'America/Sao_Paulo';
    this.now = options.now ?? Date.now;
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    const rounded = { lat: Math.round(point.lat * 100) / 100, lng: Math.round(point.lng * 100) / 100 };
    const key = `${rounded.lat},${rounded.lng}`;
    const today = dayIn(this.now(), this.timeZone);
    const kept = await this.store.get(key).catch(() => undefined);
    if (kept && kept.day === today) {
      const parsed = deserialize(kept.provider, kept.payload);
      if (parsed) return parsed;
    }
    const fresh = await this.inner.forecast(rounded).catch(() => undefined);
    if (!fresh) return undefined;
    await this.store.put({ key, day: today, provider: fresh.provider, payload: serialize(fresh), fetchedAt: new Date(this.now()) }).catch(() => undefined);
    return fresh;
  }
}

export interface CachedWeatherOptions {
  ttlMs?: number;
  max?: number;
  now?: () => number;
}

/**
 * Guarda a previsão de cada lugar (arredondado a ~1 km) por 30 minutos: todo mundo que abre eventos no mesmo bar ou
 * bairro usa um pedido só, o que mantém o WeatherKit dentro da cota grátis. Pedidos iguais ao mesmo tempo viram um.
 */
export class CachedWeatherSource implements WeatherSource {
  private readonly inner: WeatherSource;
  private readonly ttlMs: number;
  private readonly max: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; value: WeatherForecast | undefined }>();
  private readonly inflight = new Map<string, Promise<WeatherForecast | undefined>>();

  constructor(inner: WeatherSource, options: CachedWeatherOptions = {}) {
    this.inner = inner;
    this.ttlMs = options.ttlMs ?? 30 * 60_000;
    this.max = options.max ?? 1000;
    this.now = options.now ?? Date.now;
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    const rounded = { lat: Math.round(point.lat * 100) / 100, lng: Math.round(point.lng * 100) / 100 };
    const key = `${rounded.lat},${rounded.lng}`;
    const hit = this.cache.get(key);
    // Falha fica guardada só 2 minutos, para tentar de novo logo.
    if (hit && this.now() - hit.at < (hit.value ? this.ttlMs : 2 * 60_000)) return hit.value;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const request = this.inner
      .forecast(rounded)
      .catch(() => undefined)
      .then((value) => {
        this.cache.delete(key);
        if (this.cache.size >= this.max) this.cache.delete(this.cache.keys().next().value as string);
        this.cache.set(key, { at: this.now(), value });
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, request);
    return request;
  }
}
