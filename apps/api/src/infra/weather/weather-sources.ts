import { createPrivateKey, sign } from 'node:crypto';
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

// ---------------------------------------------------------------- Open-Meteo (reserva gratuita)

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

// ---------------------------------------------------------------- Reserva e memória

/** Tenta a primeira fonte; se ela falhar, a segunda. */
export class FallbackWeatherSource implements WeatherSource {
  private readonly primary: WeatherSource;
  private readonly secondary: WeatherSource;

  constructor(primary: WeatherSource, secondary: WeatherSource) {
    this.primary = primary;
    this.secondary = secondary;
  }

  async forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined> {
    return (await this.primary.forecast(point).catch(() => undefined)) ?? this.secondary.forecast(point);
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
