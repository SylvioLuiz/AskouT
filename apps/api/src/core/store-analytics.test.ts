import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appPlatformOf } from './login-log.ts';
import { addDays, daysBetween, parseStoreDays, spDay, StoreAnalyticsService } from './store-analytics.ts';
import type { StoreSnapshot } from './store-analytics.ts';
import { InMemoryLoginEventRepository } from './testing/in-memory.ts';

const clock = { now: () => new Date('2026-12-21T15:00:00Z') };
const A = { userId: 'a', role: 'ADMIN' as const };

describe('análise das lojas', () => {
  it('dias e períodos', () => {
    assert.equal(spDay(new Date('2026-12-21T02:00:00Z')), '2026-12-20');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.deepEqual(daysBetween('2026-02-27', '2026-03-01'), ['2026-02-27', '2026-02-28', '2026-03-01']);
    assert.equal(parseStoreDays('90'), 90);
    assert.equal(parseStoreDays('12'), 30);
    assert.equal(parseStoreDays(undefined), 30);
  });

  it('sistema do app pelo aparelho do login', () => {
    assert.equal(appPlatformOf('App · iPhone (iOS 18.1)'), 'IOS');
    assert.equal(appPlatformOf('App · Android 14 · SM-S918B'), 'ANDROID');
    assert.equal(appPlatformOf('Navegador · Chrome no Windows'), undefined);
    assert.equal(appPlatformOf('Navegador · Android 14'), undefined);
  });

  it('só a gestão vê; sem fonte, os blocos das lojas vêm desligados; cadastros do app por dia e sistema', async () => {
    const logins = new InMemoryLoginEventRepository();
    const row = (userId: string, at: string, device: string, method: 'SIGNUP' | 'PASSWORD' = 'PASSWORD') =>
      logins.add({ id: `${userId}${at}`, userId, at: new Date(at), method, surface: 'APP', ip: null, userAgent: null, device });
    await row('u1', '2026-12-20T12:00:00Z', 'App · iPhone (iOS 18.1)', 'SIGNUP');
    await row('u1', '2026-12-20T13:00:00Z', 'App · iPhone (iOS 18.1)');
    await row('u2', '2026-12-20T14:00:00Z', 'App · Android 14 · SM-S918B', 'SIGNUP');
    await row('u3', '2026-12-20T14:00:00Z', 'Navegador · Chrome no Windows', 'SIGNUP');
    // Hoje (fora do período, que termina ontem).
    await row('u4', '2026-12-21T14:00:00Z', 'App · Android 14', 'SIGNUP');
    const service = new StoreAnalyticsService({ clock, logins });
    await assert.rejects(service.report({ userId: 'x', role: 'USER' }, {}));
    const r = await service.report(A, { days: '7' });
    assert.equal(r.to, '2026-12-20');
    assert.equal(r.from, '2026-12-14');
    assert.equal(r.apple.listing.state, 'off');
    assert.equal(r.google.vitals.state, 'off');
    assert.equal(r.app.state, 'ok');
    if (r.app.state !== 'ok') return;
    assert.equal(r.app.data.length, 7);
    assert.deepEqual(r.app.data.at(-1), { day: '2026-12-20', iosSignups: 1, androidSignups: 1, iosUsers: 1, androidUsers: 1 });
    assert.deepEqual(r.app.data[0], { day: '2026-12-14', iosSignups: 0, androidSignups: 0, iosUsers: 0, androidUsers: 0 });
  });

  it('pede à fonte o período certo e devolve o que ela trouxe', async () => {
    let asked: { from: string; to: string } | undefined;
    const snap: StoreSnapshot = {
      apple: { listing: { state: 'ok', data: { rating: 4.5, ratingCount: 10, ratingCurrentVersion: null, ratingCountCurrentVersion: null, version: '1.0.14', versionDate: null, url: null } }, reviews: { state: 'error', error: 'x' }, downloads: { state: 'off', need: 'y' } },
      google: { reviews: { state: 'ok', data: [] }, installs: { state: 'off', need: 'z' }, vitals: { state: 'off', need: 'z' } },
    };
    const service = new StoreAnalyticsService({ clock, storeAnalytics: { snapshot: async (range) => ((asked = range), snap) } });
    const r = await service.report(A, { days: 30 });
    assert.deepEqual(asked, { from: '2026-11-21', to: '2026-12-20' });
    assert.deepEqual(r.apple, snap.apple);
    assert.equal(r.app.state, 'off');
  });
});
