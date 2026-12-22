import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { test } from 'node:test';
import { pickEventWeather, worstCondition } from './weather.ts';
import type { WeatherForecast, WeatherSource } from './weather.ts';
import { CachedWeatherSource, DailyStoredWeatherSource, FallbackWeatherSource, InMemoryWeatherForecastStore, MetNorwaySource, OpenMeteoSource, WeatherKitSource, localMidnight, metSymbolCondition, parseMetNorway, parseOpenMeteo, parseWeatherKit, weatherKitCondition, weatherKitToken, wmoCondition } from '../infra/weather/weather-sources.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const D = 24 * H;
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;

/** Previsão falsa de `days` dias, começando na meia-noite (UTC-3) do dia de `now`, com horas nas primeiras `hours` horas. */
function fakeForecast(now: Date, days = 10, hours = 240): WeatherForecast {
  const midnight = Math.floor((now.getTime() - 3 * H) / D) * D + 3 * H;
  return {
    provider: 'OPEN_METEO',
    days: Array.from({ length: days }, (_, i) => ({ start: new Date(midnight + i * D), end: new Date(midnight + (i + 1) * D), condition: i % 2 === 0 ? 'RAIN' : 'CLEAR', tempMax: 28.4 + i, tempMin: 18.6, precipChance: 0.7 })),
    hours: Array.from({ length: hours }, (_, i) => ({ start: new Date(Math.floor(now.getTime() / H) * H + i * H), condition: i % 5 === 0 ? 'THUNDERSTORM' : 'CLOUDY', temp: 20 + (i % 6), precipChance: (i % 10) / 10, daylight: true })),
  };
}

class FakeWeather implements WeatherSource {
  calls: { lat: number; lng: number }[] = [];
  value: WeatherForecast | undefined;
  constructor(value: WeatherForecast | undefined) {
    this.value = value;
  }
  async forecast(point: { lat: number; lng: number }) {
    this.calls.push(point);
    return this.value;
  }
}

test('pior condição vence no resumo', () => {
  assert.equal(worstCondition(['CLEAR', 'RAIN', 'CLOUDY']), 'RAIN');
  assert.equal(worstCondition(['THUNDERSTORM', 'HEAVY_RAIN']), 'THUNDERSTORM');
  assert.equal(worstCondition([]), 'CLEAR');
});

test('pickEventWeather: o dia do evento, as horas do começo e nada além do alcance', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const f = fakeForecast(now, 10, 48);
  const tomorrow = new Date('2026-12-22T22:30:00Z'); // 19h30 em Brasília
  const got = pickEventWeather(f, tomorrow, new Date('2026-12-23T03:00:00Z'))!;
  assert.equal(got.date, '2026-12-22T03:00:00.000Z');
  assert.deepEqual(got.day, { condition: 'CLEAR', tempMax: 29, tempMin: 19, precipChance: 70 });
  assert.ok(got.during);
  assert.equal(got.during.hours[0]!.at, '2026-12-22T22:00:00.000Z', 'a hora que contém o começo entra');
  assert.equal(got.during.hours.length, 5, '22h até antes das 03h (fim do evento)');
  // Depois das 48 h da previsão hora a hora: só o dia.
  assert.equal(pickEventWeather(f, new Date(now.getTime() + 5 * D), null)!.during, null);
  // Depois dos 10 dias: nada.
  assert.equal(pickEventWeather(f, new Date(now.getTime() + 11 * D), null), undefined);
});

test('conversão de condições das duas fontes', () => {
  assert.equal(weatherKitCondition('MostlyClear'), 'CLEAR');
  assert.equal(weatherKitCondition('ScatteredThunderstorms'), 'THUNDERSTORM');
  assert.equal(weatherKitCondition('HeavyRain'), 'HEAVY_RAIN');
  assert.equal(weatherKitCondition('Novidade'), 'CLOUDY');
  assert.equal(wmoCondition(0), 'CLEAR');
  assert.equal(wmoCondition(2), 'PARTLY_CLOUDY');
  assert.equal(wmoCondition(53), 'DRIZZLE');
  assert.equal(wmoCondition(82), 'HEAVY_RAIN');
  assert.equal(wmoCondition(95), 'THUNDERSTORM');
});

test('leitura das respostas do WeatherKit e do Open-Meteo', () => {
  const wk = parseWeatherKit({
    forecastDaily: { days: [{ forecastStart: '2026-12-22T03:00:00Z', forecastEnd: '2026-12-23T03:00:00Z', conditionCode: 'Rain', temperatureMax: 30.2, temperatureMin: 20.1, precipitationChance: 0.8 }, { forecastStart: 'x' }] },
    forecastHourly: { hours: [{ forecastStart: '2026-12-22T22:00:00Z', conditionCode: 'Clear', temperature: 24, precipitationChance: 0.1, daylight: false }] },
  })!;
  assert.equal(wk.provider, 'WEATHERKIT');
  assert.equal(wk.days.length, 1);
  assert.deepEqual([wk.days[0]!.condition, wk.days[0]!.precipChance], ['RAIN', 0.8]);
  assert.deepEqual([wk.hours[0]!.condition, wk.hours[0]!.daylight], ['CLEAR', false]);
  assert.equal(parseWeatherKit({}), undefined);

  const om = parseOpenMeteo({
    daily: { time: [1797908400, 1797994800], weather_code: [61, 0], temperature_2m_max: [30, 31], temperature_2m_min: [20, 21], precipitation_probability_max: [80, 5] },
    hourly: { time: [1797976800], weather_code: [3], temperature_2m: [25], precipitation_probability: [40], is_day: [0] },
  })!;
  assert.equal(om.provider, 'OPEN_METEO');
  assert.equal(om.days[0]!.start.toISOString(), '2026-12-22T03:00:00.000Z');
  assert.equal(om.days[0]!.end.toISOString(), '2026-12-23T03:00:00.000Z');
  assert.equal(om.days[1]!.end.getTime() - om.days[1]!.start.getTime(), D, 'último dia: 24 h');
  assert.deepEqual([om.days[0]!.condition, om.days[0]!.precipChance], ['RAIN', 0.8]);
  assert.deepEqual([om.hours[0]!.condition, om.hours[0]!.precipChance, om.hours[0]!.daylight], ['CLOUDY', 0.4, false]);
});

test('token do WeatherKit: ES256 com id "TEAM.SERVICE" no cabeçalho', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const token = weatherKitToken({ keyId: 'ABC123DEFG', teamId: 'TEAM123456', serviceId: 'br.com.askout.weather', privateKey: pem }, 1000);
  const [h, p, s] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h!, 'base64url').toString()), { alg: 'ES256', kid: 'ABC123DEFG', id: 'TEAM123456.br.com.askout.weather' });
  assert.deepEqual(JSON.parse(Buffer.from(p!, 'base64url').toString()), { iss: 'TEAM123456', iat: 1000, exp: 4600, sub: 'br.com.askout.weather' });
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s!, 'base64url')));
});

test('fontes reais: endereço do pedido, falha vira undefined, reserva e memória por lugar', async () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const urls: string[] = [];
  const auths: string[] = [];
  const ok = (body: unknown) => async (url: string | URL | Request, init?: RequestInit) => {
    urls.push(String(url));
    auths.push(String((init?.headers as Record<string, string> | undefined)?.['Authorization'] ?? ''));
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const fail = async () => new Response('no', { status: 401 });
  const quiet = () => {};
  const apple = new WeatherKitSource({ config: { keyId: 'ABC123DEFG', teamId: 'TEAM123456', serviceId: 's', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }, fetchFn: ok({ forecastDaily: { days: [{ forecastStart: '2026-12-22T03:00:00Z', forecastEnd: '2026-12-23T03:00:00Z', conditionCode: 'Clear', temperatureMax: 30, temperatureMin: 20, precipitationChance: 0 }] } }) as typeof fetch, now: () => Date.parse('2026-12-21T12:34:00Z'), log: quiet });
  assert.equal((await apple.forecast({ lat: -23.5505, lng: -46.6333 }))!.provider, 'WEATHERKIT');
  assert.match(urls[0]!, /^https:\/\/weatherkit\.apple\.com\/api\/v1\/weather\/pt-BR\/-23\.5505\/-46\.6333\?/);
  assert.match(urls[0]!, /dataSets=forecastDaily%2CforecastHourly/);
  assert.match(urls[0]!, /hourlyStart=2026-12-21T12%3A00%3A00\.000Z/);
  assert.match(auths[0]!, /^Bearer ey/);

  const meteo = new OpenMeteoSource({ fetchFn: ok({ daily: { time: [1797908400], weather_code: [0], temperature_2m_max: [30], temperature_2m_min: [20], precipitation_probability_max: [0] } }) as typeof fetch, log: quiet });
  assert.equal((await meteo.forecast({ lat: -23.55, lng: -46.63 }))!.provider, 'OPEN_METEO');
  assert.match(urls[1]!, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.match(urls[1]!, /forecast_days=16/);

  const broken = new WeatherKitSource({ config: { keyId: 'ABC123DEFG', teamId: 'TEAM123456', serviceId: 's', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }, fetchFn: fail as typeof fetch, log: quiet });
  assert.equal(await broken.forecast({ lat: 0, lng: 0 }), undefined);
  assert.equal((await new FallbackWeatherSource(broken, meteo).forecast({ lat: 0, lng: 0 }))!.provider, 'OPEN_METEO', 'Apple fora do ar: usa o Open-Meteo');

  let t = 0;
  const inner = new FakeWeather(fakeForecast(new Date()));
  const cached = new CachedWeatherSource(inner, { now: () => t });
  await Promise.all([cached.forecast({ lat: -23.55012, lng: -46.63321 }), cached.forecast({ lat: -23.5512, lng: -46.6301 })]);
  assert.equal(inner.calls.length, 1, 'mesmo lugar (~1 km) ao mesmo tempo: um pedido só');
  assert.deepEqual(inner.calls[0], { lat: -23.55, lng: -46.63 }, 'a fonte recebe a posição arredondada');
  t = 29 * 60_000;
  await cached.forecast({ lat: -23.55, lng: -46.63 });
  assert.equal(inner.calls.length, 1);
  t = 31 * 60_000;
  await cached.forecast({ lat: -23.55, lng: -46.63 });
  assert.equal(inner.calls.length, 2, 'depois de 30 min pede de novo');
});

test('quadro do tempo no evento: só no alcance da previsão, com lugar e evento de pé', async () => {
  const off = makeWorld();
  const offUser = (await off.signUpMany('ana'))['ana']!;
  await off.places.createVenue({ id: 'v0', name: 'Bar', address: null, category: 'bar', lat: -23.55, lng: -46.63, isSample: false });
  const at = (ms: number) => new Date(off.clock.now().getTime() + ms);
  await off.places.createEvent({ id: 'e0', venueId: 'v0', title: 'Show', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: at(D), endsAt: at(D + 3 * H), isSample: false });
  assert.deepEqual(await off.core.weather.forEvent(offUser, 'e0'), { available: false, reason: 'DISABLED' });

  const source = new FakeWeather(undefined);
  const w = makeWorld({ weather: source });
  source.value = fakeForecast(w.clock.now());
  const u = await w.signUpMany('ana', 'bia');
  const ana = u['ana']!, bia = u['bia']!;
  const now = w.clock.now().getTime();
  const when = (ms: number) => new Date(now + ms);
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: 'Rua A, 1', category: 'bar', lat: -23.55, lng: -46.63, isSample: false });
  const placeEvent = (id: string, start: number, end: number) => w.places.createEvent({ id, venueId: 'v1', title: 'Show', description: null, kind: 'SHOW', isFree: false, imageUrl: null, tags: [], startsAt: when(start), endsAt: when(end), isSample: false });
  await placeEvent('soon', D, D + 3 * H);
  await placeEvent('far', 20 * D, 20 * D + 3 * H);
  await placeEvent('past', -5 * H, -2 * H);
  await placeEvent('live', -1 * H, 2 * H);

  const soon = await w.core.weather.forEvent(ana, 'soon');
  assert.equal(soon.available, true);
  if (soon.available) {
    assert.equal(soon.attribution.name, 'Open-Meteo.com');
    assert.ok(soon.during);
    assert.equal(soon.during.hours.length, 4, 'as 3 horas do evento mais a hora que contém o começo, no máximo 4');
  }
  assert.deepEqual(source.calls[0], { lat: -23.55, lng: -46.63 });
  assert.deepEqual(await w.core.weather.forEvent(ana, 'far'), { available: false, reason: 'TOO_FAR' });
  assert.deepEqual(await w.core.weather.forEvent(ana, 'past'), { available: false, reason: 'ENDED' });
  const live = await w.core.weather.forEvent(ana, 'live');
  assert.ok(live.available && live.during, 'evento acontecendo: previsão de agora em diante');
  await rejectsWith(w.core.weather.forEvent(ana, '00000000-0000-4000-8000-000000000000'), 'NOT_FOUND');

  // Evento criado por uma pessoa, sem local cadastrado: acha a posição pelo endereço (busca gratuita), uma vez só.
  w.placeSource.searchable = [{ externalId: 'osm:1', source: 'OSM', name: 'Parque Ibirapuera', category: 'park', lat: -23.587, lng: -46.657 }];
  const ev = await w.core.posts.create(ana, { images: [JPEG], caption: 'Piquenique', placeName: 'Parque Ibirapuera', event: { title: 'Piquenique', startsAt: when(2 * D).toISOString() } });
  const picnic = await w.core.weather.forEvent(ana, ev.id);
  assert.equal(picnic.available, true);
  assert.deepEqual(source.calls.at(-1), { lat: -23.587, lng: -46.657 });
  const searches = w.placeSource.searchCalls;
  await w.core.weather.forEvent(ana, ev.id);
  assert.equal(w.placeSource.searchCalls, searches, 'endereço guardado: não busca de novo');
  const nowhere = await w.core.posts.create(ana, { images: [JPEG], caption: 'Surpresa', placeName: 'Lugar secreto', event: { title: 'Surpresa', startsAt: when(2 * D).toISOString() } });
  assert.deepEqual(await w.core.weather.forEvent(ana, nowhere.id), { available: false, reason: 'NO_LOCATION' });

  // Quem não pode ver o evento não vê a previsão (mesma regra da página).
  await w.core.blocks.block(bia, ana);
  await rejectsWith(w.core.weather.forEvent(bia, ev.id), 'NOT_FOUND');

  // Previsão fora do ar.
  source.value = undefined;
  assert.deepEqual(await w.core.weather.forEvent(ana, 'soon'), { available: false, reason: 'UNAVAILABLE' });
});

/** Passo do Locationforecast 2.0 (`complete.json`), no formato documentado em api.met.no/doc/ForecastJSON. */
function metStep(time: string, temp: number, symbol: string, opts: { hourly?: boolean; chance?: number; max?: number; min?: number } = {}) {
  const period = { summary: { symbol_code: symbol }, details: { precipitation_amount: 0, ...(opts.chance === undefined ? {} : { probability_of_precipitation: opts.chance }) } };
  return {
    time,
    data: {
      instant: { details: { air_temperature: temp } },
      ...(opts.hourly ? { next_1_hours: period } : {}),
      next_6_hours: { ...period, details: { ...period.details, ...(opts.max === undefined ? {} : { air_temperature_max: opts.max, air_temperature_min: opts.min }) } },
    },
  };
}

test('MET Norway: símbolos, dias no fuso de Brasília, horas e sem chance de chuva fora da Escandinávia', () => {
  assert.equal(metSymbolCondition('clearsky_day'), 'CLEAR');
  assert.equal(metSymbolCondition('fair_night'), 'CLEAR');
  assert.equal(metSymbolCondition('partlycloudy_day'), 'PARTLY_CLOUDY');
  assert.equal(metSymbolCondition('lightrainshowers_day'), 'DRIZZLE');
  assert.equal(metSymbolCondition('rain'), 'RAIN');
  assert.equal(metSymbolCondition('heavyrainshowers_night'), 'HEAVY_RAIN');
  assert.equal(metSymbolCondition('lightrainshowersandthunder_day'), 'THUNDERSTORM');
  assert.equal(metSymbolCondition('fog'), 'FOG');
  assert.equal(metSymbolCondition('cloudy'), 'CLOUDY');
  assert.equal(localMidnight(Date.parse('2026-12-22T02:00:00Z'), 'America/Sao_Paulo'), Date.parse('2026-12-21T03:00:00Z'), '23h de Brasília ainda é dia 21');

  const body = {
    properties: {
      timeseries: [
        metStep('2026-12-21T21:00:00Z', 27, 'partlycloudy_day', { hourly: true, chance: 30 }),
        metStep('2026-12-21T22:00:00Z', 25, 'rainshowers_night', { hourly: true }),
        metStep('2026-12-22T12:00:00Z', 22, 'cloudy', { max: 30, min: 21 }), // 09h local, passo de 6 h
        metStep('2026-12-22T18:00:00Z', 29, 'cloudy'),
        metStep('2026-12-23T00:00:00Z', 24, 'clearsky_night'),
        metStep('2026-12-23T06:00:00Z', 20, 'clearsky_night'), // 03h do dia 23: dia incompleto, sai
      ],
    },
  };
  const f = parseMetNorway(body)!;
  assert.equal(f.provider, 'MET_NORWAY');
  assert.deepEqual(f.days.map((d) => d.start.toISOString()), ['2026-12-21T03:00:00.000Z', '2026-12-22T03:00:00.000Z']);
  assert.equal(f.days[0]!.end.toISOString(), '2026-12-22T03:00:00.000Z');
  assert.equal(f.days[0]!.condition, 'RAIN', 'chuva em metade do dia vence');
  assert.equal(f.days[0]!.precipChance, 0.3);
  assert.deepEqual([f.days[1]!.condition, f.days[1]!.tempMax, f.days[1]!.tempMin, f.days[1]!.precipChance], ['CLOUDY', 30, 21, null]);
  assert.equal(f.hours.length, 2, 'só os passos de 1 hora viram horas');
  assert.deepEqual([f.hours[1]!.condition, f.hours[1]!.precipChance, f.hours[1]!.daylight], ['RAIN', null, false]);

  // Sem chance de chuva informada, o quadro mostra `null` (o app só esconde a linha).
  const picked = pickEventWeather(f, new Date('2026-12-22T15:00:00Z'), null)!;
  assert.equal(picked.day.precipChance, null);
  assert.equal(picked.during, null);
});

test('MET Norway: identifica o app, 4 casas, respeita o Expires e usa If-Modified-Since', async () => {
  let t = Date.parse('2026-12-21T12:00:00Z');
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const body = { properties: { timeseries: [metStep('2026-12-21T15:00:00Z', 27, 'clearsky_day', { hourly: true }), metStep('2026-12-21T18:00:00Z', 28, 'fair_day', { hourly: true })] } };
  let status = 200;
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: { ...(init?.headers as Record<string, string>) } });
    const headers = { expires: new Date(t + 30 * 60_000).toUTCString(), 'last-modified': 'Mon, 21 Dec 2026 11:00:00 GMT' };
    return status === 304 ? new Response(null, { status: 304, headers }) : new Response(JSON.stringify(body), { status, headers });
  }) as typeof fetch;
  const met = new MetNorwaySource({ userAgent: 'AskouT/1.0 https://askout.com.br', fetchFn, now: () => t, log: () => {} });
  assert.equal((await met.forecast({ lat: -23.550519, lng: -46.633309 }))!.provider, 'MET_NORWAY');
  assert.equal(calls[0]!.url, 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=-23.5505&lon=-46.6333');
  assert.equal(calls[0]!.headers['User-Agent'], 'AskouT/1.0 https://askout.com.br');
  t += 10 * 60_000;
  await met.forecast({ lat: -23.550519, lng: -46.633309 });
  assert.equal(calls.length, 1, 'antes do Expires não pede de novo');
  t += 30 * 60_000;
  status = 304;
  assert.ok(await met.forecast({ lat: -23.550519, lng: -46.633309 }), '304: usa o que já tinha');
  assert.equal(calls[1]!.headers['If-Modified-Since'], 'Mon, 21 Dec 2026 11:00:00 GMT');
  status = 500;
  assert.equal(await met.forecast({ lat: 10, lng: 10 }), undefined, 'falha vira undefined');
});

test('reserva: sem a Apple (fora do ar), cai na próxima fonte que responder', async () => {
  const down = new FakeWeather(undefined);
  const alsoDown: WeatherSource = { forecast: async () => { throw new Error('rede'); } };
  const met = new FakeWeather({ ...fakeForecast(new Date()), provider: 'MET_NORWAY' });
  const chain = new FallbackWeatherSource(down, alsoDown, met);
  assert.equal((await chain.forecast({ lat: 0, lng: 0 }))!.provider, 'MET_NORWAY');
  assert.equal(down.calls.length, 1);
});

test('votação de data: previsão de cada dia e horário no lugar do evento, só enquanto está aberta', async () => {
  const source = new FakeWeather(undefined);
  const w = makeWorld({ weather: source });
  source.value = fakeForecast(w.clock.now(), 10, 48); // hoje: 2026-10-13, 9h em Brasília
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  await w.core.follows.follow(bia, ana);
  await w.core.follows.follow(ana, bia);
  w.placeSource.searchable = [{ externalId: 'osm:2', source: 'OSM', name: 'Parque Villa-Lobos', category: 'park', lat: -23.547, lng: -46.722 }];
  const post = await w.core.posts.create(ana, { images: [JPEG], caption: 'Bora', placeName: 'Parque Villa-Lobos', event: { title: 'Piquenique', dateByPoll: true } });
  const withBia = await w.core.conversations.open(ana, bia);
  await w.core.conversations.send(ana, withBia.id, { eventId: post.id });

  // O evento ainda sem data não mostra o quadro (a previsão fica na votação).
  assert.deepEqual(await w.core.weather.forEvent(ana, post.id), { available: false, reason: 'NO_DATE' });

  const poll = await w.core.scheduling.create(ana, undefined, { title: 'Piquenique', rangeStart: '2026-10-14', rangeEnd: '2026-10-30', eventPostId: post.id });
  const view = await w.core.weather.forPoll(bia, poll.id);
  assert.equal(view.available, true);
  if (view.available) {
    assert.deepEqual(source.calls.at(-1), { lat: -23.547, lng: -46.722 }, 'no lugar do evento');
    assert.deepEqual(Object.keys(view.days), ['2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22'], 'só os dias que a previsão alcança (10 dias a partir de hoje)');
    assert.equal(view.days['2026-10-14']!.scope, 'TIME', 'amanhã às 19h: dentro da previsão hora a hora');
    assert.equal(view.days['2026-10-20']!.scope, 'DAY', 'mais longe: só o resumo do dia');
    assert.deepEqual(view.times, {});
  }
  await rejectsWith(w.core.weather.forPoll(caio, poll.id), 'NOT_FOUND', 'quem não participa não vê');

  // Votação de horários de um dia só: previsão de cada horário.
  const post2 = await w.core.posts.create(ana, { images: [JPEG], caption: 'Bora', placeName: 'Parque Villa-Lobos', event: { title: 'Pizza', dateByPoll: true } });
  await w.core.conversations.send(ana, withBia.id, { eventId: post2.id });
  const poll2 = await w.core.scheduling.create(ana, undefined, { title: 'Pizza', rangeStart: '2026-10-14', rangeEnd: '2026-10-14', mode: 'BEST_TIME', candidateTimes: ['19:00', '21:00'], durationMinutes: 120, eventPostId: post2.id });
  const v2 = await w.core.weather.forPoll(ana, poll2.id);
  assert.ok(v2.available);
  if (v2.available) {
    assert.deepEqual(Object.keys(v2.times).sort(), ['19:00', '21:00']);
    assert.equal(v2.times['19:00']!.scope, 'TIME');
    assert.ok(v2.days['2026-10-14']);
  }

  // Fechou (cancelada ou decidida): a previsão sai da votação.
  await w.core.scheduling.cancel(ana, poll.id);
  assert.deepEqual(await w.core.weather.forPoll(ana, poll.id), { available: false, reason: 'CLOSED' });
});

test('uma busca por dia em cada lugar: guardada (vale para todos e depois de reiniciar), de novo só no dia seguinte', async () => {
  let t = Date.parse('2026-12-21T12:00:00Z'); // 9h em Brasília
  const inner = new FakeWeather(fakeForecast(new Date(t)));
  const store = new InMemoryWeatherForecastStore();
  const daily = () => new DailyStoredWeatherSource(inner, store, { now: () => t });
  const first = await daily().forecast({ lat: -23.55012, lng: -46.63321 });
  assert.equal(inner.calls.length, 1);
  assert.equal(store.rows.get('-23.55,-46.63')!.day, '2026-12-21');

  // Outra instância (outro servidor, ou depois de um deploy) no mesmo dia: usa a guardada, igualzinha.
  t += 14 * H; // 23h em Brasília
  const again = await daily().forecast({ lat: -23.5512, lng: -46.6301 });
  assert.equal(inner.calls.length, 1, 'mesmo dia: não busca de novo');
  assert.deepEqual(again, first);

  // Meia-noite em Brasília: busca de novo.
  t += 2 * H;
  await daily().forecast({ lat: -23.55, lng: -46.63 });
  assert.equal(inner.calls.length, 2);
  assert.equal(store.rows.get('-23.55,-46.63')!.day, '2026-12-22');

  // Falha não fica guardada: a próxima abertura tenta de novo.
  inner.value = undefined;
  assert.equal(await daily().forecast({ lat: 10, lng: 10 }), undefined);
  assert.equal(store.rows.has('10,10'), false);
  await daily().forecast({ lat: 10, lng: 10 });
  assert.equal(inner.calls.length, 4);
});
