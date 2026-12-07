import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import { DEFAULT_EVENT_TYPES, EVENT_TYPES_SETTING_KEY, eventKindKeyFor } from './event-types.ts';

const H = 3_600_000;
const JPEG = (n = 10) => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('adm', 'ana');
  const adm = u['adm']!, ana = u['ana']!;
  w.users.users.set(adm, { ...w.users.users.get(adm)!, role: 'ADMIN' });
  return { w, A: { userId: adm, role: 'ADMIN' as const }, ana };
}

test('sem nada cadastrado valem os tipos de origem, com Festa; só admin mexe', async () => {
  const { w, A, ana } = await setup();
  const items = await w.core.eventTypes.list();
  assert.deepEqual(items.map((t) => t.id), DEFAULT_EVENT_TYPES.map((t) => t.id));
  assert.deepEqual(items.find((t) => t.id === 'PARTY'), { id: 'PARTY', label: 'Festa', icon: 'party', active: true });
  assert.ok((await w.core.admin.eventTypes(A)).icons.includes('party'));
  await rejectsWith(w.core.admin.eventTypes({ userId: ana, role: 'USER' }), 'FORBIDDEN');
  await rejectsWith(w.core.admin.createEventType({ userId: ana, role: 'USER' }, { label: 'X', icon: 'star' }), 'FORBIDDEN');
});

test('a gestão cadastra, edita, ordena e desativa tipos, com validação e auditoria', async () => {
  const { w, A } = await setup();
  await rejectsWith(w.core.admin.createEventType(A, { label: 'Sem ícone' }), 'VALIDATION');
  await rejectsWith(w.core.admin.createEventType(A, { label: 'Lives', icon: 'foguete' }), 'VALIDATION');
  await rejectsWith(w.core.admin.createEventType(A, { label: '  ', icon: 'star' }), 'VALIDATION');
  await rejectsWith(w.core.admin.createEventType(A, { label: 'festa', icon: 'star' }), 'CONFLICT');

  const { items } = await w.core.admin.createEventType(A, { label: ' Festa  junina ', icon: 'balloon' });
  const junina = items.find((t) => t.label === 'Festa junina')!;
  assert.deepEqual(junina, { id: 'FESTA_JUNINA', label: 'Festa junina', icon: 'balloon', active: true });
  assert.equal(items.at(-1)!.id, 'OTHER', 'entra antes de Outros');

  const moved = await w.core.admin.moveEventType(A, junina.id, 'up');
  assert.equal(moved.items.findIndex((t) => t.id === junina.id), items.findIndex((t) => t.id === junina.id) - 1);
  const edited = await w.core.admin.updateEventType(A, junina.id, { label: 'Arraiá', icon: 'party', active: false });
  assert.deepEqual(edited.items.find((t) => t.id === junina.id), { id: 'FESTA_JUNINA', label: 'Arraiá', icon: 'party', active: false });
  assert.equal((await w.core.eventTypes.list()).find((t) => t.id === junina.id)?.label, 'Arraiá', 'o app vê na hora');

  await rejectsWith(w.core.admin.updateEventType(A, 'OTHER', { label: 'Outros', icon: 'star', active: false }), 'CONFLICT');
  await rejectsWith(w.core.admin.updateEventType(A, 'NADA', { label: 'X', icon: 'star' }), 'NOT_FOUND');
  assert.deepEqual([...w.admin.audit.values()].map((a) => a.action), ['EVENT_TYPE_CREATED', 'EVENT_TYPE_MOVED', 'EVENT_TYPE_UPDATED']);
});

test('evento pode ser Festa; tipo desativado não vale em evento novo, mas quem já tem continua', async () => {
  const { w, A, ana } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * H).toISOString();
  const festa = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Casa da Ana', event: { title: 'Aniversário', startsAt: start, kind: 'PARTY' } });
  assert.equal(festa.event?.kind, 'PARTY');

  await w.core.admin.updateEventType(A, 'PARTY', { label: 'Festa', icon: 'party', active: false });
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar', event: { title: 'X', startsAt: start, kind: 'PARTY' } }), 'VALIDATION');
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], placeName: 'Bar', event: { title: 'X', startsAt: start, kind: 'NADA' } }), 'VALIDATION');
  const kept = await w.core.posts.update(ana, festa.id, { event: { title: 'Aniversário da Ana', startsAt: start, kind: 'PARTY' } });
  assert.equal(kept.event?.kind, 'PARTY', 'editar sem trocar o tipo continua valendo');

  const { items } = await w.core.admin.createEventType(A, { label: 'Churrasco', icon: 'food' });
  assert.ok(items.some((t) => t.id === 'CHURRASCO'));
  const churras = await w.core.posts.create(ana, { images: [JPEG()], placeName: 'Laje', event: { title: 'Churras', startsAt: start, kind: 'CHURRASCO' } });
  assert.equal(churras.event?.kind, 'CHURRASCO');
});

test('lista gravada sem um tipo de origem ganha o que falta; linha estragada volta à de origem', async () => {
  const { w } = await setup();
  const at = w.clock.now();
  await w.settings.set({ key: EVENT_TYPES_SETTING_KEY, value: JSON.stringify([{ id: 'SHOW', label: 'Shows', icon: 'mic', active: true }, { id: 'OTHER', label: 'Outros', icon: 'star', active: false }]), updatedAt: at, updatedBy: null });
  const items = await w.core.eventTypes.list();
  assert.deepEqual(items.slice(0, 2), [{ id: 'SHOW', label: 'Shows', icon: 'mic', active: true }, { id: 'OTHER', label: 'Outros', icon: 'star', active: true }]);
  assert.ok(items.some((t) => t.id === 'PARTY'));
  await w.settings.set({ key: EVENT_TYPES_SETTING_KEY, value: '{estragado', updatedAt: at, updatedBy: null });
  assert.equal((await w.core.eventTypes.list()).length, DEFAULT_EVENT_TYPES.length);
});

test('id do tipo sai do nome, sem acento e sem repetir', () => {
  assert.equal(eventKindKeyFor('Ação & Diversão!', new Set()), 'ACAO_DIVERSAO');
  assert.equal(eventKindKeyFor('Show', new Set(['SHOW', 'SHOW_2'])), 'SHOW_3');
  assert.equal(eventKindKeyFor('!!!', new Set()), 'TIPO');
});
