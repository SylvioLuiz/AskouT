import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchAlertWords } from './content-watch.ts';
import type { AlertWord } from './content-watch.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;
const word = (term: string, mode: AlertWord['mode'] = 'ALERT'): AlertWord => ({ id: term, term, mode, createdAt: '' });

test('casa sem acento e sem maiúscula, palavra inteira, prefixo com * e expressões', () => {
  const list = [word('Lixo'), word('estupr*'), word('vou te matar'), word('bar')];
  assert.deepEqual(matchAlertWords('Você é um LÍXO!!', list).map((w) => w.term), ['Lixo']);
  assert.deepEqual(matchAlertWords('l1x0 total', list).map((w) => w.term), ['Lixo']);
  assert.deepEqual(matchAlertWords('esse cara é um estuprador', list).map((w) => w.term), ['estupr*']);
  assert.deepEqual(matchAlertWords('eu VOU te   matar', list).map((w) => w.term), ['vou te matar']);
  assert.deepEqual(matchAlertWords('vou matar a saudade', list), []);
  assert.deepEqual(matchAlertWords('passeio de barco', list), []);
  assert.deepEqual(matchAlertWords('', list), []);
});

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('adm', 'ana', 'bia');
  const adm = u['adm']!, ana = u['ana']!, bia = u['bia']!;
  w.users.users.set(adm, { ...w.users.users.get(adm)!, role: 'ADMIN' });
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  return { w, A: { userId: adm, role: 'ADMIN' as const }, ana, bia };
}

test('só admin mexe na lista; valida, não repete e registra na auditoria', async () => {
  const { w, A, ana } = await setup();
  await rejectsWith(w.core.admin.alertWords({ userId: ana, role: 'USER' }), 'FORBIDDEN');
  await rejectsWith(w.core.admin.createAlertWord(A, { term: ' ', mode: 'ALERT' }), 'VALIDATION');
  await rejectsWith(w.core.admin.createAlertWord(A, { term: 'lixo', mode: 'TALVEZ' }), 'VALIDATION');
  const { items } = await w.core.admin.createAlertWord(A, { term: ' Lixo ', mode: 'ALERT' });
  assert.deepEqual(items.map((i) => [i.term, i.mode]), [['Lixo', 'ALERT']]);
  await rejectsWith(w.core.admin.createAlertWord(A, { term: 'líxo', mode: 'BLOCK' }), 'CONFLICT');
  const edited = await w.core.admin.updateAlertWord(A, items[0]!.id, { term: 'Lixo', mode: 'BLOCK' });
  assert.equal(edited.items[0]!.mode, 'BLOCK');
  assert.deepEqual((await w.core.admin.deleteAlertWord(A, items[0]!.id)).items, []);
  const actions = [...w.admin.audit.values()].map((a) => a.action);
  for (const a of ['ALERT_WORD_CREATED', 'ALERT_WORD_UPDATED', 'ALERT_WORD_REMOVED']) assert.ok(actions.includes(a as never), a);
});

test('palavra "só alertar" publica, grava o alerta e manda e-mail; "bloquear" não publica e também avisa', async () => {
  const { w, A, ana, bia } = await setup();
  await w.core.admin.createAlertWord(A, { term: 'golpe', mode: 'ALERT' });
  await w.core.admin.createAlertWord(A, { term: 'vou te matar', mode: 'BLOCK' });

  const start = new Date(w.clock.now().getTime() + 24 * H).toISOString();
  const ev = await w.core.posts.create(ana, { caption: 'Cuidado com o GOLPE do pix', placeName: 'Praça', event: { title: 'Corrida', startsAt: start } });
  assert.ok(ev.id);
  const comment = await w.core.posts.addComment(bia, ev.id, 'Golpe mesmo');
  await rejectsWith(w.core.posts.addComment(bia, ev.id, 'Eu vou te matar'), 'VALIDATION');
  const fp = await w.core.feed.create(ana, 'event', ev.id, { body: 'sem problema nenhum' });
  await rejectsWith(w.core.feed.create(ana, 'event', ev.id, { body: 'VOU TE MATAR' }), 'VALIDATION');
  const fc = await w.core.feed.addComment(bia, fp.id, 'é golpe');
  // Editar sem mudar a legenda não gera alerta de novo.
  await w.core.posts.update(ana, ev.id, { placeName: 'Parque' });

  const page = await w.core.admin.contentAlerts(A, { status: 'open' });
  assert.equal(page.total, 5);
  assert.equal(page.open, 5);
  const byKind = page.items.map((i) => [i.kind, i.blocked, i.contentId, i.terms.join(','), i.authorUsername, i.contentExists]).reverse();
  assert.deepEqual(byKind, [
    ['POST', false, ev.id, 'golpe', 'ana', true],
    ['POST_COMMENT', false, comment.id, 'golpe', 'bia', true],
    ['POST_COMMENT', true, null, 'vou te matar', 'bia', false],
    ['FEED_POST', true, null, 'vou te matar', 'ana', false],
    ['FEED_COMMENT', false, fc.id, 'golpe', 'bia', true],
  ]);
  assert.equal(w.contentAlertNotifier.sent.length, 5);
  assert.deepEqual(w.contentAlertNotifier.sent.map((s) => s.blocked), [false, false, true, true, false]);
  assert.equal(w.contentAlertNotifier.sent[0]!.author, 'ana');

  await rejectsWith(w.core.admin.contentAlerts({ userId: ana, role: 'USER' }, {}), 'FORBIDDEN');
  await w.core.admin.reviewContentAlert(A, page.items[0]!.id, true);
  assert.equal((await w.core.admin.contentAlerts(A, { status: 'open' })).total, 4);
  const reviewed = await w.core.admin.contentAlerts(A, { status: 'reviewed' });
  assert.equal(reviewed.items[0]!.reviewedByUsername, 'adm');
  await rejectsWith(w.core.admin.reviewContentAlert(A, 'nao-existe', true), 'NOT_FOUND');
});

test('sem palavras cadastradas nada é conferido', async () => {
  const { w, ana } = await setup();
  const start = new Date(w.clock.now().getTime() + 24 * H).toISOString();
  await w.core.posts.create(ana, { caption: 'golpe', placeName: 'Praça', event: { title: 'X', startsAt: start } });
  assert.equal(w.contentAlerts.alerts.size, 0);
});
