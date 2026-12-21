import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';
import { SIGNUP_PER_NETWORK_PER_HOUR, brazilPhone, instagramHandle } from './venue-signup-service.ts';

const form = (extra: Record<string, unknown> = {}) => ({
  venueName: 'Bar do Zé', city: 'São Paulo', address: 'Rua A, 1', instagram: '@Bar.Do.Ze', contactName: 'Zé', email: 'ZE@bar.com', phone: '(11) 98888-7777', message: 'Queremos entrar', consent: true, ...extra,
});

async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('adm', 'ana');
  w.users.users.set(u['adm']!, { ...w.users.users.get(u['adm']!)!, role: 'ADMIN' });
  return { w, A: { userId: u['adm']!, role: 'ADMIN' as const }, U: { userId: u['ana']!, role: 'USER' as const } };
}

test('inscrição do site cai na gestão como pendente, sem expor a rede de quem enviou', async () => {
  const { w, A } = await setup();
  assert.deepEqual(await w.core.venueSignups.submit('rede1', form()), { ok: true });
  const list = await w.core.venueSignups.list(A, {});
  assert.equal(list.length, 1);
  const s = list[0]!;
  assert.equal(s.status, 'PENDING');
  assert.equal(s.email, 'ze@bar.com');
  assert.equal(s.phone, '11988887777');
  assert.equal(s.instagram, 'bar.do.ze');
  assert.equal('networkKey' in s, false);
  assert.equal((await w.core.admin.stats(A)).pendingVenueSignups, 1);
});

test('campos obrigatórios, consentimento e robô', async () => {
  const { w, A } = await setup();
  const e = await rejectsWith(w.core.venueSignups.submit('r', form({ venueName: '', email: 'x', phone: '123', consent: false })), 'VALIDATION');
  assert.ok(e.message);
  // Campo escondido preenchido: responde ok e não guarda nada
  assert.deepEqual(await w.core.venueSignups.submit('r', form({ website: 'http://spam' })), { ok: true });
  assert.equal((await w.core.venueSignups.list(A, {})).length, 0);
});

test('mesmo local e e-mail em análise não duplica; muitos envios da mesma rede são barrados', async () => {
  const { w, A } = await setup();
  await w.core.venueSignups.submit('r', form());
  await w.core.venueSignups.submit('r', form({ venueName: 'bar do zé' }));
  assert.equal((await w.core.venueSignups.list(A, {})).length, 1);
  for (let i = 1; i < SIGNUP_PER_NETWORK_PER_HOUR; i++) await w.core.venueSignups.submit('r', form({ venueName: `Bar ${i}` }));
  await rejectsWith(w.core.venueSignups.submit('r', form({ venueName: 'Mais um' })), 'RATE_LIMITED');
  await w.core.venueSignups.submit('outra', form({ venueName: 'Mais um' }));
});

test('só a gestão lista e decide; decidir duas vezes não dá; fica na auditoria', async () => {
  const { w, A, U } = await setup();
  await w.core.venueSignups.submit('r', form());
  const [s] = await w.core.venueSignups.list(A, {});
  await rejectsWith(w.core.venueSignups.list(U, {}), 'FORBIDDEN');
  await rejectsWith(w.core.venueSignups.review(U, s!.id, 'APPROVED', null), 'FORBIDDEN');
  const done = await w.core.venueSignups.review(A, s!.id, 'APPROVED', 'Ligamos para o Zé');
  assert.equal(done.status, 'APPROVED');
  await rejectsWith(w.core.venueSignups.review(A, s!.id, 'REJECTED', 'x'), 'CONFLICT');
  assert.equal((await w.core.venueSignups.list(A, { status: 'APPROVED' })).length, 1);
  assert.equal((await w.core.venueSignups.list(A, {})).length, 0);
  const audit = await w.core.admin.audit(A, {});
  assert.ok(audit.items.some((r) => r.action === 'VENUE_SIGNUP_APPROVED' && r.targetLabel === 'Bar do Zé'));
});

test('telefone e Instagram', () => {
  assert.equal(brazilPhone('+55 (11) 3333-4444'), '1133334444');
  assert.equal(brazilPhone('12345'), null);
  assert.equal(instagramHandle('https://www.instagram.com/bar.do.ze/'), 'bar.do.ze');
  assert.equal(instagramHandle('não é @ válido!'), null);
});
