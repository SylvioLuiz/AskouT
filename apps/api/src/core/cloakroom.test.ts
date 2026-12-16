import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const H = 3_600_000;

/** Ana administra o Bar do Zé, que tem um evento amanhã. Bia e Caio são participantes. */
async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: null, category: 'bar', lat: -23.58, lng: -46.65, isSample: false, ownerId: ana });
  await w.places.createVenue({ id: 'v2', name: 'Outro', address: null, category: 'bar', lat: -23.59, lng: -46.65, isSample: false, ownerId: bia });
  const now = w.clock.now().getTime();
  const ev = { venueId: 'v1', description: null, kind: 'OTHER' as const, isFree: true, imageUrl: null, tags: [], isSample: false };
  await w.places.createEvent({ ...ev, id: 'e1', title: 'Festa', startsAt: new Date(now + 24 * H), endsAt: new Date(now + 30 * H) });
  await w.places.createEvent({ ...ev, id: 'e2', title: 'Festa passada', startsAt: new Date(now - 30 * H), endsAt: new Date(now - 24 * H) });
  return { w, ana, bia, caio };
}

test('sem configurar, o evento não tem chapelaria', async () => {
  const { w, bia } = await setup();
  const view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.equal(view.enabled, false);
  assert.equal(view.canRequest, false);
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' }), 'NOT_FOUND');
});

test('só quem administra o local configura e vê o painel', async () => {
  const { w, ana, bia } = await setup();
  await rejectsWith(w.core.cloakroom.configure(bia, 'v1', 'e1', { enabled: true }), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.panel(bia, 'v1', 'e1'), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.panel(ana, 'v1', 'nao-existe'), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.panel(bia, 'v2', 'e1'), 'NOT_FOUND', );
  await rejectsWith(w.core.cloakroom.panel(ana, 'v2', 'e1'), 'NOT_FOUND');
  const empty = await w.core.cloakroom.panel(ana, 'v1', 'e1');
  assert.equal(empty.setting.enabled, false);
  const panel = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500, capacity: 10, note: ' Só casacos e bolsas ' });
  assert.deepEqual(panel.setting, { enabled: true, priceMode: 'ITEM', bagSizes: [], priceCents: 500, capacity: 10, note: 'Só casacos e bolsas', payInApp: false, payInAppAvailable: true });
  const view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.deepEqual([view.enabled, view.priceCents, view.spotsLeft, view.canRequest], [true, 500, 10, true]);
});

test('valida a configuração', async () => {
  const { w, ana } = await setup();
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', {}), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: -1 }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 1.5 }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, capacity: 0 }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, note: 'x'.repeat(201) }), 'VALIDATION');
  const free = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 0 });
  assert.equal(free.setting.priceCents, null, 'zero vira grátis');
  assert.equal(free.setting.capacity, null);
});

test('ciclo completo: pede o ticket, entrega, retira', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true });
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: ' Casaco preto ', itemCount: 2 });
  assert.equal(ticket.status, 'ISSUED');
  assert.equal(ticket.number, 1);
  assert.equal(ticket.description, 'Casaco preto');
  assert.match(ticket.code, /^[A-Z0-9]{6}$/);

  // O participante vê o ticket; a equipe ainda não recebeu nada.
  assert.deepEqual((await w.core.cloakroom.publicView(bia, 'e1')).mine.map((t) => t.status), ['ISSUED']);
  await rejectsWith(w.core.cloakroom.giveBack(ana, 'v1', 'e1', ticket.code), 'CONFLICT');

  // A equipe confere (aceita minúsculas e espaços) e guarda.
  const found = await w.core.cloakroom.lookup(ana, 'v1', 'e1', ` ${ticket.code.toLowerCase()} `);
  assert.equal(found.owner?.username, 'bia');
  assert.equal(found.status, 'ISSUED');
  w.clock.tick(1000);
  const stored = await w.core.cloakroom.receive(ana, 'v1', 'e1', ticket.code);
  assert.equal(stored.status, 'STORED');
  assert.ok(stored.storedAt);
  await rejectsWith(w.core.cloakroom.receive(ana, 'v1', 'e1', ticket.code), 'CONFLICT');
  await rejectsWith(w.core.cloakroom.cancel(bia, ticket.id), 'CONFLICT');
  assert.equal((await w.core.cloakroom.panel(ana, 'v1', 'e1')).stats.stored, 1);

  w.clock.tick(1000);
  const back = await w.core.cloakroom.giveBack(ana, 'v1', 'e1', ticket.code);
  assert.equal(back.status, 'RETURNED');
  assert.ok(back.returnedAt);
  await rejectsWith(w.core.cloakroom.giveBack(ana, 'v1', 'e1', ticket.code), 'CONFLICT');
  assert.equal((await w.core.cloakroom.publicView(bia, 'e1')).mine[0]!.status, 'RETURNED');

  const panel = await w.core.cloakroom.panel(ana, 'v1', 'e1');
  assert.deepEqual([panel.stats.waiting, panel.stats.stored, panel.stats.returned, panel.stats.itemsInUse], [0, 0, 1, 0]);
});

test('código errado ou de outro evento não acha ticket; outro responsável não mexe', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true });
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: 'Mochila' });
  await rejectsWith(w.core.cloakroom.receive(ana, 'v1', 'e1', 'ZZZZZZ'), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.receive(ana, 'v1', 'e1', ''), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.receive(bia, 'v1', 'e1', ticket.code), 'NOT_FOUND');
});

test('limite de itens: lota, libera ao retirar ou cancelar', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, capacity: 3 });
  const a = await w.core.cloakroom.request(bia, 'e1', { description: 'Casacos', itemCount: 2 });
  await rejectsWith(w.core.cloakroom.request(caio, 'e1', { description: 'Casacos', itemCount: 2 }), 'CONFLICT');
  const b = await w.core.cloakroom.request(caio, 'e1', { description: 'Bolsa' });
  const view = await w.core.cloakroom.publicView(caio, 'e1');
  assert.equal(view.full, true);
  assert.equal(view.canRequest, false);
  assert.equal(view.spotsLeft, 0);

  // Cancelar libera a vaga; entregue e depois retirado também.
  const canceled = await w.core.cloakroom.cancel(caio, b.id);
  assert.equal(canceled.status, 'CANCELED');
  await rejectsWith(w.core.cloakroom.receive(ana, 'v1', 'e1', b.code), 'CONFLICT');
  assert.equal((await w.core.cloakroom.publicView(caio, 'e1')).spotsLeft, 1);
  await w.core.cloakroom.receive(ana, 'v1', 'e1', a.code);
  await w.core.cloakroom.giveBack(ana, 'v1', 'e1', a.code);
  assert.equal((await w.core.cloakroom.publicView(caio, 'e1')).spotsLeft, 3);
  const c = await w.core.cloakroom.request(caio, 'e1', { description: 'Casacos', itemCount: 3 });
  assert.equal(c.number, 3, 'a numeração segue a ordem de emissão no evento');
});

test('só o dono do ticket cancela; limites de entrada e de tickets abertos', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true });
  const t = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  await rejectsWith(w.core.cloakroom.cancel(caio, t.id), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.cancel(bia, 'nada'), 'NOT_FOUND');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: '' }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'x'.repeat(81) }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco', itemCount: 0 }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco', itemCount: 11 }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.request(bia, 'nao-existe', { description: 'Casaco' }), 'NOT_FOUND');
  await w.core.cloakroom.request(bia, 'e1', { description: 'Bolsa' });
  await w.core.cloakroom.request(bia, 'e1', { description: 'Capacete' });
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Mais um' }), 'CONFLICT');
  // Cancelar libera um dos três; os códigos nunca se repetem.
  await w.core.cloakroom.cancel(bia, t.id);
  const again = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  const codes = (await w.core.cloakroom.panel(ana, 'v1', 'e1')).tickets.map((x) => x.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(again.number > 3);
});

test('desligar a chapelaria bloqueia novos pedidos; evento que terminou não aceita ticket', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true });
  const t = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: false });
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Outro' }), 'NOT_FOUND');
  // A equipe ainda consegue atender quem já tinha ticket.
  assert.equal((await w.core.cloakroom.receive(ana, 'v1', 'e1', t.code)).status, 'STORED');

  await w.core.cloakroom.configure(ana, 'v1', 'e2', { enabled: true });
  assert.equal((await w.core.cloakroom.publicView(bia, 'e2')).canRequest, false);
  await rejectsWith(w.core.cloakroom.request(bia, 'e2', { description: 'Casaco' }), 'CONFLICT');
});

test('"meus tickets" lista tudo da pessoa com o nome do evento', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true });
  await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  w.clock.tick(1000);
  await w.core.cloakroom.request(bia, 'e1', { description: 'Bolsa' });
  await w.core.cloakroom.request(caio, 'e1', { description: 'Capacete' });
  const mine = await w.core.cloakroom.mine(bia);
  assert.deepEqual(mine.map((t) => [t.description, t.event.title]), [['Bolsa', 'Festa'], ['Casaco', 'Festa']]);
});

// ---------------------------------------------------------------- pagamento pelo app (opcional)

test('pagar pelo app só quando o organizador aceita e há preço', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500 });
  let view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.equal(view.canPayInApp, false, 'sem aceitar, é só na porta');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco', pay: true }), 'CONFLICT');
  const doorTicket = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  assert.equal(doorTicket.paymentStatus, 'NONE');
  await rejectsWith(w.core.cloakroom.pay(bia, doorTicket.id), 'CONFLICT');

  // Grátis não tem o que pagar, mesmo aceitando.
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: null, payInApp: true });
  assert.equal((await w.core.cloakroom.publicView(bia, 'e1')).canPayInApp, false);

  const panel = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500 });
  assert.equal(panel.setting.payInApp, true, 'mantém a escolha quando não vem no pedido');
  assert.equal(panel.setting.payInAppAvailable, true);
  view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.equal(view.canPayInApp, true);
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, payInApp: 'sim' }), 'VALIDATION');
});

test('pede e paga pelo app: cobrança, aviso do provedor e painel da equipe', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500, payInApp: true });
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: 'Mochila', itemCount: 2, pay: true });
  assert.equal(ticket.paymentStatus, 'PENDING');
  assert.equal(ticket.amountCents, 1000);
  assert.ok(ticket.payment?.pixCode);
  const charge = w.payments.charges.at(-1)!;
  assert.deepEqual([charge.reference, charge.amountCents, charge.returnPath], [ticket.id, 1000, '/eventos/e1']);

  // Pedir para pagar de novo devolve a mesma cobrança.
  await w.core.cloakroom.pay(bia, ticket.id);
  assert.equal(w.payments.charges.length, 1);

  // Aviso com valor errado não libera; o certo libera, e repetir não muda nada.
  const hook = (body: object) => w.core.paymentWebhook({ 'x-signature': 'segredo-de-teste' }, JSON.stringify(body));
  await hook({ chargeId: charge.chargeId, status: 'paid', amountCents: 999 });
  assert.equal((await w.core.cloakroom.publicView(bia, 'e1')).mine[0]!.paymentStatus, 'PENDING');
  assert.deepEqual(await hook({ chargeId: charge.chargeId, status: 'paid', amountCents: 1000 }), { accepted: true });
  await hook({ chargeId: charge.chargeId, status: 'paid', amountCents: 1000 });
  const mine = (await w.core.cloakroom.publicView(bia, 'e1')).mine[0]!;
  assert.equal(mine.paymentStatus, 'PAID');
  assert.equal(mine.payment, null);
  assert.ok(mine.paidAt);

  // A equipe vê que já foi pago; pago não se cancela pelo app.
  const staff = await w.core.cloakroom.lookup(ana, 'v1', 'e1', ticket.code);
  assert.equal(staff.paymentStatus, 'PAID');
  await rejectsWith(w.core.cloakroom.cancel(bia, ticket.id), 'CONFLICT');
  const actions = [...w.admin.audit.values()].map((r) => r.action);
  assert.ok(actions.includes('CLOAKROOM_PAID'));
  assert.ok(actions.includes('CLOAKROOM_PAYMENT_REFUSED'));
});

test('ticket pedido para a porta pode ser pago depois; aviso de impulsionamento continua funcionando', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 300, payInApp: true });
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' });
  assert.equal(ticket.paymentStatus, 'NONE');
  await rejectsWith(w.core.cloakroom.pay(caio, ticket.id), 'NOT_FOUND');
  const paying = await w.core.cloakroom.pay(bia, ticket.id);
  assert.equal(paying.paymentStatus, 'PENDING');
  assert.equal(paying.amountCents, 300);
  const paid = await w.core.cloakroom.simulatePayment(bia, ticket.id);
  assert.equal(paid.paymentStatus, 'PAID');

  // Cobrança que não é da chapelaria segue para o impulsionamento (sem quebrar nada).
  assert.deepEqual(await w.core.paymentWebhook({ 'x-signature': 'segredo-de-teste' }, JSON.stringify({ chargeId: 'ch_nao_existe', status: 'paid' })), { accepted: true });
  assert.deepEqual(await w.core.paymentWebhook({ 'x-signature': 'errada' }, '{}'), { accepted: false });
});

test('sem provedor de pagamento, não oferece pagar pelo app', async () => {
  const { w, ana, bia } = await setup();
  w.payments.provider = 'none';
  const panel = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500, payInApp: true });
  assert.equal(panel.setting.payInAppAvailable, false);
  assert.equal((await w.core.cloakroom.publicView(bia, 'e1')).canPayInApp, false);
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco', pay: true }), 'CONFLICT');
});

// ---------------------------------------------------------------- formas de cobrança

test('cobrança por pessoa: preço fixo no ticket, qualquer quantidade de itens', async () => {
  const { w, ana, bia } = await setup();
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'PERSON', priceCents: 1000, payInApp: true });
  const view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.equal(view.priceMode, 'PERSON');
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco e bolsa', itemCount: 3, pay: true });
  assert.equal(ticket.amountCents, 1000);
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'POR_HORA' }), 'VALIDATION');
});

test('cobrança por tamanho de saco: escolhe o tamanho e paga o preço dele', async () => {
  const { w, ana, bia } = await setup();
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'BAG' }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'BAG', bagSizes: [{ name: 'P', priceCents: 500 }, { name: 'p', priceCents: 800 }] }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'BAG', bagSizes: [{ name: '', priceCents: 500 }] }), 'VALIDATION');
  const panel = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'BAG', bagSizes: [{ name: ' Pequeno ', priceCents: 500 }, { name: 'Grande', priceCents: 1200 }], payInApp: true });
  assert.deepEqual(panel.setting.bagSizes, [{ name: 'Pequeno', priceCents: 500 }, { name: 'Grande', priceCents: 1200 }]);
  const view = await w.core.cloakroom.publicView(bia, 'e1');
  assert.deepEqual([view.priceMode, view.bagSizes.length, view.canPayInApp], ['BAG', 2, true]);

  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Mochila' }), 'VALIDATION');
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Mochila', bagSize: 'Médio' }), 'VALIDATION');
  const ticket = await w.core.cloakroom.request(bia, 'e1', { description: 'Mochila', bagSize: 'grande', itemCount: 2, pay: true });
  assert.equal(ticket.bagSize, 'Grande');
  assert.equal(ticket.amountCents, 2400);
  assert.equal((await w.core.cloakroom.lookup(ana, 'v1', 'e1', ticket.code)).bagSize, 'Grande');

  // Trocar de modo mantém os tamanhos guardados.
  const back = await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceMode: 'ITEM', priceCents: 300 });
  assert.equal(back.setting.bagSizes.length, 2);
  assert.equal((await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' })).bagSize, null);
});

test('com os pagamentos desligados pela gestão, pagar pelo app fica "em breve"', async () => {
  const w0 = await setup();
  const { w, ana, bia } = w0;
  await w.core.cloakroom.configure(ana, 'v1', 'e1', { enabled: true, priceCents: 500, payInApp: true });
  await w.settings.set({ key: 'payments.enabled', value: 'false', updatedAt: w.clock.now(), updatedBy: ana });
  assert.equal((await w.core.cloakroom.panel(ana, 'v1', 'e1')).setting.payInAppAvailable, false);
  assert.equal((await w.core.cloakroom.publicView(bia, 'e1')).canPayInApp, false);
  await rejectsWith(w.core.cloakroom.request(bia, 'e1', { description: 'Casaco', pay: true }), 'CONFLICT');
  // O pedido normal (pagando na porta) continua funcionando.
  assert.equal((await w.core.cloakroom.request(bia, 'e1', { description: 'Casaco' })).paymentStatus, 'NONE');
});
