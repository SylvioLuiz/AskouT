import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import { cleanPath, cleanSource } from './site-stats-service.ts';

const DAY = 86_400_000;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('adm', 'ana');
  w.users.users.set(u['adm']!, { ...w.users.users.get(u['adm']!)!, role: 'ADMIN' });
  return { w, A: { userId: u['adm']!, role: 'ADMIN' as const }, U: { userId: u['ana']!, role: 'USER' as const } };
}

test('página e origem viram chaves curtas, sem nada de quem visitou', () => {
  assert.equal(cleanPath('/Planos/?utm=x#topo'), '/planos');
  assert.equal(cleanPath('/'), '/');
  assert.equal(cleanPath('<script>'), '/');
  assert.equal(cleanPath(undefined), '/');
  assert.equal(cleanSource('https://l.instagram.com/?u=abc'), 'instagram.com');
  assert.equal(cleanSource('www.google.com.br'), 'google.com.br');
  assert.equal(cleanSource(''), 'direto');
  assert.equal(cleanSource('jóia!'), 'outros');
});

test('acessos e cadastros comparados com o período anterior', async () => {
  const { w, A } = await setup();
  const visit = (extra: Record<string, unknown> = {}) => w.core.siteStats.record({ site: 'askout', path: '/', first: true, ref: 'https://www.google.com/', ...extra }, UA);

  // Período anterior (há 10 dias): uma visita.
  w.clock.tick(-10 * DAY);
  await visit();
  w.clock.tick(10 * DAY);
  // Período atual: duas visitas, uma com duas páginas; robô e site desconhecido não contam.
  await visit();
  await visit({ ref: 'instagram.com' });
  await w.core.siteStats.record({ site: 'askout', path: '/privacidade', first: false, ref: 'x.com' }, UA);
  await w.core.siteStats.record({ site: 'askout', path: '/', first: true }, 'Googlebot/2.1');
  await w.core.siteStats.record({ site: 'outro', path: '/', first: true }, UA);
  await w.signUpMany('bia');

  const r = await w.core.siteStats.report(A, { days: 7 });
  assert.equal(r.trackingSince !== null, true);
  assert.deepEqual(r.visits.current, { views: 3, sessions: 2 });
  assert.deepEqual(r.visits.previous, { views: 1, sessions: 1 });
  assert.equal(r.visits.previousIncomplete, true); // a contagem começou no meio do período anterior
  assert.equal(r.visits.daily.length, 7);
  assert.deepEqual(r.topPages.map((p) => [p.key, p.views]), [['/', 2], ['/privacidade', 1]]);
  // A origem só conta na entrada (a página seguinte não traz "x.com").
  assert.deepEqual(r.topSources.map((s) => [s.key, s.sessions]), [['google.com', 1], ['instagram.com', 1]]);
  assert.equal(r.signups.current, 3);
  assert.equal(r.signups.previous, 0);
  assert.equal(r.signups.daily.reduce((n, d) => n + d.count, 0), 3);
});

test('só a gestão vê, e o período tem de ser um dos oferecidos', async () => {
  const { w, U, A } = await setup();
  await rejectsWith(w.core.siteStats.report(U, {}), 'FORBIDDEN');
  await rejectsWith(w.core.siteStats.report(A, { days: 3 }), 'VALIDATION');
  await rejectsWith(w.core.siteStats.report(A, { site: 'nada' }), 'VALIDATION');
  const r = await w.core.siteStats.report(A, {});
  assert.equal(r.days, 30);
  assert.equal(r.trackingSince, null);
  assert.equal(r.visits.previousIncomplete, true);
});
