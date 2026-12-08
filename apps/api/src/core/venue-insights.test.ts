import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const D = 24 * H;

test('números do dono: quem volta, horários fortes, procura com o local fechado e só para quem administra', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('dono', 'ana', 'bia', 'caio');
  const dono = u['dono']!;
  const ana = u['ana']!;
  const bia = u['bia']!;
  const caio = u['caio']!;
  // Aberto só às terças, das 18h às 23h. O relógio começa numa terça às 9h em São Paulo.
  const tue = { open: '18:00', close: '23:00' };
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.58, lng: -46.65, isSample: false, ownerId: dono, hours: [null, null, tue, null, null, null, null] });
  const t0 = w.clock.now().getTime();

  // Ana: veio há 40 dias e de novo agora (volta). Bia: duas vezes no período (volta). Caio: primeira vez.
  await w.places.addVenueCheckin({ id: 'c0', venueId: 'v1', userId: ana, createdAt: new Date(t0 - 40 * D) });
  await w.places.addVenueCheckin({ id: 'c1', venueId: 'v1', userId: ana, createdAt: new Date(t0 - 7 * D + 11 * H) });
  await w.places.addVenueCheckin({ id: 'c2', venueId: 'v1', userId: bia, createdAt: new Date(t0 - 14 * D + 11 * H) });
  await w.places.addVenueCheckin({ id: 'c3', venueId: 'v1', userId: bia, createdAt: new Date(t0 - 7 * D + 12 * H) });
  await w.places.addVenueCheckin({ id: 'c4', venueId: 'v1', userId: caio, createdAt: new Date(t0 - 7 * D + 11 * H) });
  await w.places.followVenue(ana, 'v1', w.clock.now());

  // Página aberta às 9h (fechado) por ana e bia, e o dono não conta.
  await w.core.venueInsights.recordVisit(ana, 'v1');
  await w.core.venueInsights.recordVisit(ana, 'v1');
  await w.core.venueInsights.recordVisit(bia, 'v1');
  await w.core.venueInsights.recordVisit(dono, 'v1');
  w.clock.tick(10 * H); // 19h, aberto
  await w.core.venueInsights.recordVisit(caio, 'v1');

  await rejectsWith(w.core.venueInsights.insights(ana, 'v1'), 'FORBIDDEN');
  await rejectsWith(w.core.venueInsights.insights(dono, 'v1', 15), 'VALIDATION');
  await rejectsWith(w.core.venueInsights.recordVisit(ana, 'nao-existe'), 'NOT_FOUND');

  const n = await w.core.venueInsights.insights(dono, 'v1');
  assert.equal(n.period.days, 30);
  assert.deepEqual(n.checkins, { total: 4, people: 3, firstTime: 1, returning: 2, returnRate: 67 });
  assert.deepEqual(n.regulars.map((r) => r.user.userId), [ana], 'só quem segue aparece pelo nome');
  assert.equal(n.regularsNotShown, 1);
  assert.deepEqual(n.peaks.slice(0, 2), [{ weekday: 2, hour: 20, count: 3 }, { weekday: 2, hour: 21, count: 1 }]);
  assert.equal(n.visits.people, 3);
  assert.equal(n.visits.closedPeople, 2);
  assert.deepEqual(n.visits.closedSlots, [{ weekday: 2, hour: 9, count: 2 }]);
  assert.equal(n.visits.becameCheckin, 3);
  assert.equal(n.audience.followers, 1);
  assert.equal(n.audience.ageRanges, null, 'amostra pequena não mostra idade');
  assert.deepEqual(n.profile, { hasMenu: false, hasHours: true, hasDetails: false });
});
