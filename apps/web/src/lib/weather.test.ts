import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { setLocaleForTests } from './i18n/index.ts';
import { conditionLabel, forecastDayLabel, rainLabel, tempRange } from './weather.ts';

describe('previsão do tempo no evento', () => {
  afterEach(() => setLocaleForTests('pt-BR'));
  it('nome do dia: hoje, amanhã ou a data', () => {
    const now = new Date('2026-12-21T15:00:00-03:00');
    assert.equal(forecastDayLabel('2026-12-21T03:00:00Z', now), 'Hoje');
    assert.equal(forecastDayLabel('2026-12-22T03:00:00Z', now), 'Amanhã');
    assert.match(forecastDayLabel('2026-12-26T03:00:00Z', now), /26/);
  });
  it('chuva só aparece a partir de 20%; faixa de temperatura', () => {
    assert.equal(rainLabel(10), null);
    assert.equal(rainLabel(null), null, 'fonte sem chance de chuva');
    assert.equal(rainLabel(40), '40% de chance de chuva');
    assert.equal(tempRange(24, 24), '24°');
    assert.equal(tempRange(18, 27), '18° – 27°');
  });
  it('todas as condições têm nome', () => {
    for (const c of ['CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'FOG', 'DRIZZLE', 'RAIN', 'HEAVY_RAIN', 'THUNDERSTORM', 'SNOW', 'WINDY'] as const) assert.ok(conditionLabel(c).length > 0);
  });
});
