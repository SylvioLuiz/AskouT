import type { CoreDeps } from './ports.ts';
import type { EventPageService } from './event-page-service.ts';

/** Condições do tempo, já traduzidas de cada fonte (WeatherKit, Open-Meteo) para um conjunto pequeno que o app desenha. */
export type WeatherCondition = 'CLEAR' | 'PARTLY_CLOUDY' | 'CLOUDY' | 'FOG' | 'DRIZZLE' | 'RAIN' | 'HEAVY_RAIN' | 'THUNDERSTORM' | 'SNOW' | 'WINDY';

export const WEATHER_CONDITIONS: readonly WeatherCondition[] = ['CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'FOG', 'DRIZZLE', 'RAIN', 'HEAVY_RAIN', 'THUNDERSTORM', 'SNOW', 'WINDY'];

/** Um dia da previsão: começa em `start` (meia-noite local, em UTC) e vai até `end`. Temperaturas em °C; chance de 0 a 1. */
export interface WeatherDay {
  start: Date;
  end: Date;
  condition: WeatherCondition;
  tempMax: number;
  tempMin: number;
  /** `null` quando a fonte não dá a chance de chuva (MET Norway fora da Escandinávia). */
  precipChance: number | null;
}

/** Uma hora da previsão, começando em `start`. */
export interface WeatherHour {
  start: Date;
  condition: WeatherCondition;
  temp: number;
  precipChance: number | null;
  daylight: boolean;
}

/** Quem forneceu a previsão. As duas fontes pedem crédito visível com link. */
export type WeatherProvider = 'WEATHERKIT' | 'OPEN_METEO' | 'MET_NORWAY';

export interface WeatherForecast {
  provider: WeatherProvider;
  days: WeatherDay[];
  hours: WeatherHour[];
}

/**
 * Fonte da previsão do tempo para um ponto. Devolve todos os dias e horas que tem (até onde a previsão alcança).
 * Nunca lança: qualquer falha vira `undefined` e o app esconde o quadro.
 */
export interface WeatherSource {
  forecast(point: { lat: number; lng: number }): Promise<WeatherForecast | undefined>;
}

export const WEATHER_ATTRIBUTION: Record<WeatherProvider, { name: string; url: string }> = {
  WEATHERKIT: { name: ' Weather', url: 'https://developer.apple.com/weatherkit/data-source-attribution/' },
  OPEN_METEO: { name: 'Open-Meteo.com', url: 'https://open-meteo.com/' },
  /** CC BY 4.0: crédito ao MET Norway com link para a licença. */
  MET_NORWAY: { name: 'MET Norway (CC BY 4.0)', url: 'https://api.met.no/doc/License' },
};

export type WeatherUnavailableReason = 'DISABLED' | 'NO_DATE' | 'NO_LOCATION' | 'ENDED' | 'CANCELLED' | 'TOO_FAR' | 'UNAVAILABLE';

export interface WeatherSummary {
  condition: WeatherCondition;
  /** °C, arredondado. */
  tempMax: number;
  tempMin: number;
  /** Chance de chuva de 0 a 100; `null` quando a fonte não informa. */
  precipChance: number | null;
}

export interface EventWeatherHourView {
  at: string;
  condition: WeatherCondition;
  temp: number;
  precipChance: number | null;
  daylight: boolean;
}

export type EventWeatherView =
  | { available: false; reason: WeatherUnavailableReason }
  | {
      available: true;
      /** Início do dia previsto (meia-noite no local do evento, em UTC). */
      date: string;
      day: WeatherSummary;
      /** No horário do evento (até 4 horas a partir do início), quando a previsão hora a hora já chega lá. */
      during: (WeatherSummary & { hours: EventWeatherHourView[] }) | null;
      attribution: { provider: WeatherProvider; name: string; url: string };
    };

const H = 3_600_000;
/** Quantas horas do evento entram no resumo "no horário": o começo é o que mais importa para quem vai sair de casa. */
export const WEATHER_EVENT_HOURS = 4;
/** Endereços já convertidos em posição (para eventos sem local cadastrado). */
const GEOCODE_CACHE_MAX = 500;

/** Gravidade de cada condição: no resumo de várias horas vale a pior (chuva forte ganha de nublado). */
const SEVERITY: Record<WeatherCondition, number> = { CLEAR: 0, PARTLY_CLOUDY: 1, CLOUDY: 2, WINDY: 3, FOG: 4, DRIZZLE: 5, RAIN: 6, SNOW: 7, HEAVY_RAIN: 8, THUNDERSTORM: 9 };

export function worstCondition(conditions: readonly WeatherCondition[]): WeatherCondition {
  return conditions.reduce<WeatherCondition>((worst, c) => (SEVERITY[c] > SEVERITY[worst] ? c : worst), conditions[0] ?? 'CLEAR');
}

const pct = (chance: number | null): number | null => (chance === null ? null : Math.round(Math.min(Math.max(chance, 0), 1) * 100));
/** A maior chance entre as horas que informam; `null` se nenhuma informa. */
const maxPct = (chances: (number | null)[]): number | null => chances.reduce<number | null>((m, c) => (c === null ? m : Math.max(m ?? 0, c)), null);

/**
 * Escolhe o pedaço da previsão que vale para o evento. `at` é o momento de referência (começo do evento, ou agora se
 * ele já começou). Sem o dia na previsão (longe demais), devolve `undefined`.
 */
export function pickEventWeather(forecast: WeatherForecast, at: Date, until: Date | null): Omit<Extract<EventWeatherView, { available: true }>, 'attribution' | 'available'> | undefined {
  const t = at.getTime();
  const day = forecast.days.find((d) => d.start.getTime() <= t && t < d.end.getTime());
  if (!day) return undefined;
  const windowEnd = Math.min(t + WEATHER_EVENT_HOURS * H, until ? Math.max(until.getTime(), t + H) : Infinity);
  // A hora que contém o começo entra também (começo às 19h30 pega a previsão das 19h).
  const hours = forecast.hours.filter((h) => h.start.getTime() + H > t && h.start.getTime() < windowEnd).sort((a, b) => a.start.getTime() - b.start.getTime());
  const covered = hours.length > 0 && hours[0]!.start.getTime() <= t;
  const during = covered
    ? {
        condition: worstCondition(hours.map((h) => h.condition)),
        tempMax: Math.round(Math.max(...hours.map((h) => h.temp))),
        tempMin: Math.round(Math.min(...hours.map((h) => h.temp))),
        precipChance: maxPct(hours.map((h) => pct(h.precipChance))),
        hours: hours.map((h) => ({ at: h.start.toISOString(), condition: h.condition, temp: Math.round(h.temp), precipChance: pct(h.precipChance), daylight: h.daylight })),
      }
    : null;
  return {
    date: day.start.toISOString(),
    day: { condition: day.condition, tempMax: Math.round(day.tempMax), tempMin: Math.round(day.tempMin), precipChance: pct(day.precipChance) },
    during,
  };
}

/** Previsão do tempo na página do evento: para o dia e o lugar do evento, só quando a previsão já alcança a data. */
export class WeatherService {
  private readonly deps: CoreDeps;
  private readonly events: EventPageService;
  private readonly geocoded = new Map<string, { lat: number; lng: number } | null>();

  constructor(deps: CoreDeps, events: EventPageService) {
    this.deps = deps;
    this.events = events;
  }

  get enabled(): boolean {
    return this.deps.weather !== undefined;
  }

  async forEvent(viewerId: string, rawId: unknown): Promise<EventWeatherView> {
    // Confere antes se a pessoa pode ver o evento (lança "não encontrado" como a página).
    const e = await this.events.basics(viewerId, rawId);
    const source = this.deps.weather;
    if (!source) return { available: false, reason: 'DISABLED' };
    if (e.cancelled) return { available: false, reason: 'CANCELLED' };
    if (!e.startsAt || (e.postponed && !e.postponedFrom)) return { available: false, reason: 'NO_DATE' };
    const now = this.deps.clock.now();
    const startsAt = new Date(e.session?.startsAt ?? e.startsAt);
    const endsRaw = e.session?.endsAt ?? e.endsAt;
    const endsAt = endsRaw ? new Date(endsRaw) : null;
    if ((endsAt ?? new Date(startsAt.getTime() + 6 * H)).getTime() <= now.getTime()) return { available: false, reason: 'ENDED' };
    const point = e.venue.lat !== null && e.venue.lng !== null ? { lat: e.venue.lat, lng: e.venue.lng } : await this.geocode(e.venue.address || e.venue.name);
    if (!point) return { available: false, reason: 'NO_LOCATION' };
    const forecast = await source.forecast(point).catch(() => undefined);
    if (!forecast) return { available: false, reason: 'UNAVAILABLE' };
    const at = startsAt.getTime() < now.getTime() ? now : startsAt;
    const picked = pickEventWeather(forecast, at, endsAt);
    if (!picked) return { available: false, reason: 'TOO_FAR' };
    return { available: true, ...picked, attribution: { provider: forecast.provider, ...WEATHER_ATTRIBUTION[forecast.provider] } };
  }

  /** Evento sem local cadastrado: acha a posição pelo endereço digitado, só nas fontes gratuitas (OpenStreetMap). */
  private async geocode(text: string | null): Promise<{ lat: number; lng: number } | null> {
    const key = (text ?? '').trim().toLowerCase().slice(0, 200);
    if (key.length < 3) return null;
    if (this.geocoded.has(key)) return this.geocoded.get(key) ?? null;
    const search = this.deps.placeSource.search?.bind(this.deps.placeSource);
    if (!search) return null;
    const found = await search(key, undefined, 1).catch(() => ({ available: false, places: [] }));
    if (!found.available) return null; // falha da busca: tenta de novo na próxima vez
    const first = found.places[0];
    const point = first ? { lat: first.lat, lng: first.lng } : null;
    if (this.geocoded.size >= GEOCODE_CACHE_MAX) this.geocoded.delete(this.geocoded.keys().next().value as string);
    this.geocoded.set(key, point);
    return point;
  }
}
