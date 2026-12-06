import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';

const admin = (userId: string) => ({ userId, role: 'ADMIN' as const });
const ios = (n: string) => 'apns:' + n.repeat(64).slice(0, 64);
const android = (n: string) => 'fcm:' + n.repeat(40).slice(0, 40);

async function setup() {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: ios('b'), p256dh: 'apns', auth: 'apns', createdAt: w.clock.now(), device: 'iPhone' });
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: android('b'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Samsung SM-S918B' });
  await w.pushSubscriptions.upsert({ userId: caio!, endpoint: android('c'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Motorola' });
  return { w, ana: ana!, bia: bia!, caio: caio! };
}

test('agendador: para uma pessoa, nos dois aparelhos, com o relatório de entrega', async () => {
  const { w, ana, bia } = await setup();
  const sendAt = new Date(w.clock.now().getTime() + 10 * 60_000).toISOString();
  const created = await w.core.adminPushes.schedule(admin(ana), { title: 'Oi', body: 'Novidade no app', url: '/explorar', audience: 'USERS', userIds: [bia], platforms: ['IOS', 'ANDROID'], sendAt });
  assert.equal(created.status, 'SCHEDULED');
  assert.equal(await w.core.adminPushes.sendDue(), 0, 'ainda não é a hora');
  w.clock.tick(11 * 60_000);
  assert.equal(await w.core.adminPushes.sendDue(), 1);
  const detail = await w.core.adminPushes.detail(admin(ana), created.id);
  assert.deepEqual([detail.status, detail.total, detail.delivered], ['SENT', 2, 2]);
  assert.deepEqual(detail.deliveries.map((d) => [d.user?.username, d.platform, d.device]).sort(), [['bia', 'ANDROID', 'Samsung SM-S918B'], ['bia', 'IOS', 'iPhone']]);
  assert.equal(await w.core.adminPushes.sendDue(), 0, 'não manda duas vezes');
});

test('agendador: todo mundo só no Android; aparelho vencido conta como falha; cancelar; só admin', async () => {
  const { w, ana, bia } = await setup();
  w.push.results.set(android('c'), 'GONE');
  const all = await w.core.adminPushes.schedule(admin(ana), { title: 'Oi', body: 'Para todos', audience: 'ALL', platforms: ['ANDROID'] });
  await w.core.adminPushes.sendDue();
  const detail = await w.core.adminPushes.detail(admin(ana), all.id);
  assert.deepEqual([detail.total, detail.delivered, detail.failed], [2, 1, 1]);
  assert.ok(detail.deliveries.every((d) => d.platform === 'ANDROID'));
  const later = await w.core.adminPushes.schedule(admin(ana), { title: 'Depois', body: 'x', audience: 'ALL', platforms: ['IOS'], sendAt: new Date(w.clock.now().getTime() + 3_600_000).toISOString() });
  assert.equal((await w.core.adminPushes.cancel(admin(ana), later.id)).status, 'CANCELED');
  await assert.rejects(w.core.adminPushes.list({ userId: bia, role: 'USER' }), /administradores/);
  await assert.rejects(w.core.adminPushes.schedule(admin(ana), { title: '', body: 'x', audience: 'ALL', platforms: [] }), /Confira/);
});
