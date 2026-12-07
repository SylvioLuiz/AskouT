import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { IbgeAreaCatalog } from '../infra/geo/ibge-area-catalog.ts';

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

test('agendador: o link leva o id da notificação e o toque conta uma vez por pessoa', async () => {
  const { w, ana, bia, caio } = await setup();
  const created = await w.core.adminPushes.schedule(admin(ana), { title: 'Oi', body: 'Novidade', url: '/explorar?aba=mapa#topo', audience: 'USERS', userIds: [bia, caio], platforms: ['IOS', 'ANDROID'] });
  await w.core.adminPushes.sendDue();
  assert.deepEqual([...new Set(w.push.sent.map((s) => s.message.url))], [`/explorar?aba=mapa&pn=${created.id}#topo`]);
  assert.equal((await w.core.adminPushes.detail(admin(ana), created.id)).url, '/explorar?aba=mapa#topo', 'o link guardado não muda');
  const bob = { userId: bia, role: 'USER' as const };
  await w.core.adminPushes.opened(bob, created.id);
  await w.core.adminPushes.opened(bob, created.id);
  await w.core.adminPushes.opened({ userId: ana, role: 'USER' }, created.id);
  await w.core.adminPushes.opened(bob, 'nao-existe');
  await w.core.adminPushes.opened(bob, 42);
  const detail = await w.core.adminPushes.detail(admin(ana), created.id);
  assert.equal(detail.opened, 1, 'bia tocou duas vezes; ana não recebeu');
  assert.equal(detail.reached, 2);
  assert.ok(detail.deliveries.filter((d) => d.user?.id === bia).every((d) => d.openedAt !== null), 'marca os dois aparelhos da bia');
  assert.ok(detail.deliveries.filter((d) => d.user?.id === caio).every((d) => d.openedAt === null));
  assert.equal((await w.core.adminPushes.list(admin(ana))).find((p) => p.id === created.id)?.opened, 1);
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

const areas = new IbgeAreaCatalog();

async function areaSetup() {
  const w = makeWorld({ areas });
  const { ana, bia, caio, dani, edu } = await w.signUpMany('ana', 'bia', 'caio', 'dani', 'edu');
  const at = (userId: string, lat: number, lng: number) => w.regions.upsert({ userId, lat, lng, updatedAt: w.clock.now() });
  await at(bia!, -22.909, -47.062); // Campinas
  await at(caio!, -23.55, -46.633); // São Paulo
  await at(dani!, -23.96, -46.333); // Santos, sem o app
  await at(edu!, -22.906, -43.172); // Rio de Janeiro
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: ios('b'), p256dh: 'apns', auth: 'apns', createdAt: w.clock.now(), device: 'iPhone' });
  await w.pushSubscriptions.upsert({ userId: caio!, endpoint: android('c'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Motorola' });
  await w.pushSubscriptions.upsert({ userId: edu!, endpoint: android('e'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Xiaomi' });
  return { w, ana: ana!, bia: bia!, caio: caio!, dani: dani!, edu: edu! };
}

test('por localização: busca de cidade e estado pelo nome, sem acento', async () => {
  const { w, ana } = await areaSetup();
  const sp = await w.core.adminPushes.areaSearch(admin(ana), 'sao paulo');
  assert.deepEqual(sp.items.slice(0, 2).map((a) => [a.kind, a.label]), [['STATE', 'São Paulo (estado)'], ['CITY', 'São Paulo, SP']]);
  const camp = await w.core.adminPushes.areaSearch(admin(ana), 'Campinas');
  assert.equal(camp.items[0]?.label, 'Campinas, SP');
});

test('por localização: prévia por cidade, estado e raio, com quem tem o app primeiro', async () => {
  const { w, ana, bia, caio, dani } = await areaSetup();
  const campinas = (await w.core.adminPushes.areaSearch(admin(ana), 'Campinas')).items[0]!;
  const city = await w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [{ kind: 'CITY', code: campinas.code }], platforms: ['IOS', 'ANDROID'] });
  assert.deepEqual([city.people, city.withApp, city.devices], [1, 1, 1]);
  assert.deepEqual(city.items.map((i) => [i.username, i.place, i.platforms]), [['bia', 'Campinas, SP', ['IOS']]]);

  const state = await w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [{ kind: 'STATE', code: 'SP' }], platforms: ['IOS', 'ANDROID'] });
  assert.deepEqual([state.people, state.withApp], [3, 2]);
  assert.equal(state.items.at(-1)?.id, dani, 'sem o app vai para o fim da lista');
  assert.deepEqual(new Set(state.items.map((i) => i.id)), new Set([bia, caio, dani]));

  const radius = await w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [{ kind: 'RADIUS', lat: -23.5613, lng: -46.6565, radiusKm: 20, label: 'Av. Paulista' }], platforms: ['ANDROID'] });
  assert.deepEqual(radius.items.map((i) => i.username), ['caio']);

  const both = await w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [{ kind: 'CITY', code: campinas.code }, { kind: 'STATE', code: 'SP' }], platforms: ['ANDROID'] });
  assert.deepEqual([both.people, both.withApp], [3, 1], 'sem repetir quem está nas duas áreas; só Android conta');

  const all = await w.core.adminPushes.preview(admin(ana), { audience: 'ALL', platforms: ['ANDROID'] });
  assert.deepEqual([all.people, all.withApp, all.devices], [2, 2, 2]);

  await assert.rejects(w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [], platforms: ['IOS'] }), /Confira/);
  await assert.rejects(w.core.adminPushes.preview(admin(ana), { audience: 'AREA', areas: [{ kind: 'RADIUS', lat: -23.5, lng: -46.6, radiusKm: 1000 }], platforms: ['IOS'] }), /Confira/);
  await assert.rejects(w.core.adminPushes.preview({ userId: bia, role: 'USER' }, { audience: 'ALL', platforms: ['IOS'] }), /administradores/);
});

test('por localização: agenda com a lista congelada e entrega só para quem está na área', async () => {
  const { w, ana, caio, edu } = await areaSetup();
  const created = await w.core.adminPushes.schedule(admin(ana), { title: 'Show em SP', body: 'Hoje tem', audience: 'AREA', areas: [{ kind: 'STATE', code: 'SP' }], platforms: ['ANDROID'] });
  assert.deepEqual([created.audience, created.recipients, created.areaLabel, created.users.length], ['AREA', 3, 'São Paulo (estado)', 0]);
  // Quem muda para SP depois de agendar não entra: a prévia vale.
  await w.regions.upsert({ userId: edu, lat: -23.55, lng: -46.63, updatedAt: w.clock.now() });
  await w.core.adminPushes.sendDue();
  const detail = await w.core.adminPushes.detail(admin(ana), created.id);
  assert.deepEqual(detail.deliveries.map((d) => d.user?.id), [caio]);
  await assert.rejects(
    w.core.adminPushes.schedule(admin(ana), { title: 'x', body: 'y', audience: 'AREA', areas: [{ kind: 'STATE', code: 'AC' }], platforms: ['IOS'] }),
    (e: unknown) => (e as { details?: Record<string, string> }).details?.areas === 'Ninguém salvou a região dentro dessas áreas',
  );
});
