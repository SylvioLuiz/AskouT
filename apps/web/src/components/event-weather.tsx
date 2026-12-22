import type { ReactNode } from 'react';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { t } from '../lib/i18n/index.ts';
import { conditionLabel, forecastDayLabel, hourLabel, rainLabel, tempRange } from '../lib/weather.ts';
import type { EventWeather, WeatherCondition } from '../lib/weather.ts';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.06 9.5 4.25 4.25 0 0 0 7 18z';
const CLOUD_HIGH = 'M7 15h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.06 6.5 4.25 4.25 0 0 0 7 15z';

/** Ícone da condição; de noite, lua no lugar do sol. */
export function WeatherIcon({ condition, night = false }: { condition: WeatherCondition; night?: boolean }) {
  switch (condition) {
    case 'CLEAR':
      return night ? (
        <Svg><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></Svg>
      ) : (
        <Svg>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
        </Svg>
      );
    case 'PARTLY_CLOUDY':
      return (
        <Svg>
          {night ? <path d="M13.5 6.2A4.5 4.5 0 0 1 8 2.8a4.5 4.5 0 1 0 5.5 3.4z" /> : <path d="M8 2.5v1.5M3.3 4.3l1 1M2 9h1.5M10.9 6.1A3.5 3.5 0 0 0 4.8 10.6" />}
          <path d="M9 20h8.5a3.5 3.5 0 0 0 .5-6.96 4.8 4.8 0 0 0-9.2-1.04A4 4 0 0 0 9 20z" />
        </Svg>
      );
    case 'CLOUDY':
      return <Svg><path d={CLOUD} /></Svg>;
    case 'FOG':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M4 18.5h16M6 21.5h12" />
        </Svg>
      );
    case 'DRIZZLE':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M9 18.5v1M13 18.5v1M17 18.5v1" />
        </Svg>
      );
    case 'RAIN':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3" />
        </Svg>
      );
    case 'HEAVY_RAIN':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M7.5 17.5l-1.5 4M11 17.5l-1.5 4M14.5 17.5l-1.5 4M18 17.5l-1.5 4" />
        </Svg>
      );
    case 'THUNDERSTORM':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M12.5 15.5l-2.5 3.5h3l-2 3.5" />
        </Svg>
      );
    case 'SNOW':
      return (
        <Svg>
          <path d={CLOUD_HIGH} />
          <path d="M9 18.5h.01M13 18.5h.01M17 18.5h.01M11 21h.01M15 21h.01" strokeWidth="2.6" />
        </Svg>
      );
    case 'WINDY':
      return (
        <Svg>
          <path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7" />
        </Svg>
      );
  }
}

/**
 * Quadro "Previsão do tempo" da página do evento: o dia do evento e, quando a previsão hora a hora já chega lá, as
 * horas do começo. Só aparece quando há previsão (até uns 10 dias antes); fora disso, ou se falhar, não mostra nada.
 */
export function EventWeatherCard({ eventId }: { eventId: string }) {
  const loaded = useAsync<EventWeather | null>(() => api.eventWeather(eventId).catch(() => null), [eventId]);
  const w = loaded.data;
  return w && w.available ? <EventWeatherView weather={w} /> : null;
}

/** O quadro em si, a partir da previsão já carregada. */
export function EventWeatherView({ weather: w }: { weather: Extract<EventWeather, { available: true }> }) {
  const main = w.during ?? w.day;
  const night = w.during ? !(w.during.hours[0]?.daylight ?? true) : false;
  const rain = rainLabel(main.precipChance);
  return (
    <div className="evinfo__block evinfo__row evweather">
      <span className={`evinfo__icon evweather__icon evweather__icon--${main.condition.toLowerCase().replace('_', '-')}`} aria-hidden="true">
        <WeatherIcon condition={main.condition} night={night} />
      </span>
      <div className="evinfo__main">
        <h2 className="evinfo__title">{t('Previsão do tempo')}</h2>
        <p className="evinfo__strong">
          {conditionLabel(main.condition)}, {tempRange(main.tempMin, main.tempMax)}
        </p>
        <p className="evinfo__sub">
          {w.during ? t('No horário do evento') : forecastDayLabel(w.date)}
          {rain ? ` · ${rain}` : ''}
        </p>
        {w.during ? (
          <>
            {w.during.hours.length > 1 ? (
              <ol className="evweather__hours" aria-label={t('Hora a hora')}>
                {w.during.hours.map((h) => (
                  <li key={h.at} className="evweather__hour">
                    <span className="evweather__time">{hourLabel(h.at)}</span>
                    <WeatherIcon condition={h.condition} night={!h.daylight} />
                    <span className="evweather__temp">{h.temp}°</span>
                    {h.precipChance !== null && h.precipChance >= 20 ? <span className="evweather__rain">{h.precipChance}%</span> : null}
                  </li>
                ))}
              </ol>
            ) : null}
            <p className="evinfo__sub evweather__day">
              {t('No dia ({day}): {condition}, {range}', { day: forecastDayLabel(w.date).toLowerCase(), condition: conditionLabel(w.day.condition).toLowerCase(), range: tempRange(w.day.tempMin, w.day.tempMax) })}
            </p>
          </>
        ) : null}
        <a className="evweather__credit" href={w.attribution.url} target="_blank" rel="noopener noreferrer">
          {t('Dados: {source}', { source: w.attribution.name })}
        </a>
      </div>
    </div>
  );
}
