import { intlLocale, t } from './i18n/index.ts';

/** Condições que o servidor devolve (já traduzidas do WeatherKit ou do Open-Meteo). */
export type WeatherCondition = 'CLEAR' | 'PARTLY_CLOUDY' | 'CLOUDY' | 'FOG' | 'DRIZZLE' | 'RAIN' | 'HEAVY_RAIN' | 'THUNDERSTORM' | 'SNOW' | 'WINDY';

export interface WeatherSummary {
  condition: WeatherCondition;
  tempMax: number;
  tempMin: number;
  /** De 0 a 100; `null` quando a fonte não informa (MET Norway fora da Escandinávia). */
  precipChance: number | null;
}

export interface WeatherHourView {
  at: string;
  condition: WeatherCondition;
  temp: number;
  precipChance: number | null;
  daylight: boolean;
}

/** Resposta de `GET /events/:id/weather`. Sem previsão (longe demais, sem lugar…), `available` é falso e o quadro some. */
export type EventWeather =
  | { available: false; reason: string }
  | {
      available: true;
      date: string;
      day: WeatherSummary;
      during: (WeatherSummary & { hours: WeatherHourView[] }) | null;
      attribution: { provider: 'WEATHERKIT' | 'OPEN_METEO' | 'MET_NORWAY'; name: string; url: string };
    };

export function conditionLabel(condition: WeatherCondition): string {
  switch (condition) {
    case 'CLEAR':
      return t('Céu limpo');
    case 'PARTLY_CLOUDY':
      return t('Parcialmente nublado');
    case 'CLOUDY':
      return t('Nublado');
    case 'FOG':
      return t('Neblina');
    case 'DRIZZLE':
      return t('Garoa');
    case 'RAIN':
      return t('Chuva');
    case 'HEAVY_RAIN':
      return t('Chuva forte');
    case 'THUNDERSTORM':
      return t('Tempestade');
    case 'SNOW':
      return t('Neve');
    case 'WINDY':
      return t('Ventania');
  }
}

/** Chance de chuva só aparece a partir de 20% (abaixo disso, é ruído). */
export function rainLabel(precipChance: number | null): string | null {
  return precipChance !== null && precipChance >= 20 ? t('{n}% de chance de chuva', { n: precipChance }) : null;
}

/** "Hoje", "Amanhã" ou "sáb., 27 de dez." para o dia da previsão (no fuso do aparelho). */
export function forecastDayLabel(dateIso: string, now: Date = new Date()): string {
  const day = new Date(dateIso);
  // O dia começa à meia-noite do local do evento; o meio do dia evita erro de fuso de uma ou duas horas.
  const noon = new Date(day.getTime() + 12 * 3_600_000);
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (key(noon) === key(now)) return t('Hoje');
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (key(noon) === key(tomorrow)) return t('Amanhã');
  return new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: 'numeric', month: 'short' }).format(noon);
}

export function hourLabel(iso: string): string {
  return new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** Faixa de temperatura: "24°" quando é uma só, "18° – 27°" quando varia. */
export function tempRange(min: number, max: number): string {
  return min === max ? `${max}°` : `${min}° – ${max}°`;
}

/** Previsão de uma opção da votação: `TIME` no horário votado/preferido, `DAY` só o resumo do dia. */
export type PollOptionWeather = WeatherSummary & { scope: 'TIME' | 'DAY' };

/** Resposta de `GET /date-polls/:id/weather`: só enquanto a votação está aberta e o evento tem lugar. */
export type PollWeather =
  | { available: false; reason: string }
  | { available: true; days: Record<string, PollOptionWeather>; times: Record<string, PollOptionWeather>; attribution: { provider: string; name: string; url: string } };

/** "Chuva, 19° – 29° · 70% de chance de chuva" para o detalhe de uma opção. */
export function weatherLine(w: WeatherSummary): string {
  const rain = rainLabel(w.precipChance);
  return `${conditionLabel(w.condition)}, ${tempRange(w.tempMin, w.tempMax)}${rain ? ` · ${rain}` : ''}`;
}
