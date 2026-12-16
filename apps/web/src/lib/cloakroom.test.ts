import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLimitInput, parsePriceInput } from './cloakroom.ts';

test('preço digitado vira centavos; vazio e zero são grátis', () => {
  assert.equal(parsePriceInput(''), null);
  assert.equal(parsePriceInput('0'), null);
  assert.equal(parsePriceInput('12,50'), 1250);
  assert.equal(parsePriceInput('5'), 500);
  assert.equal(parsePriceInput('1.5'), 150);
  assert.equal(parsePriceInput('abc'), undefined);
  assert.equal(parsePriceInput('1,234'), undefined);
});

test('limite digitado: vazio é sem limite; zero e texto são inválidos', () => {
  assert.equal(parseLimitInput(' '), null);
  assert.equal(parseLimitInput('50'), 50);
  assert.equal(parseLimitInput('0'), undefined);
  assert.equal(parseLimitInput('2x'), undefined);
});

test('total e rótulo do preço: por item, por pessoa e por tamanho de saco', async () => {
  const { priceLabel, ticketTotalCents, staffPaymentLabel } = await import('./cloakroom.ts');
  assert.equal(ticketTotalCents({ priceMode: 'ITEM', priceCents: 500 }, 3), 1500);
  assert.equal(ticketTotalCents({ priceMode: 'PERSON', priceCents: 1000 }, 3), 1000);
  assert.equal(ticketTotalCents({ priceCents: null }, 2), null);
  const bag = { priceMode: 'BAG' as const, priceCents: null, bagSizes: [{ name: 'P', priceCents: 500 }, { name: 'G', priceCents: 1200 }, { name: 'Bolsa', priceCents: 0 }] };
  assert.equal(ticketTotalCents(bag, 2, 'G'), 2400);
  assert.equal(ticketTotalCents(bag, 1, 'Bolsa'), null);
  assert.equal(ticketTotalCents(bag, 1, 'X'), null);
  assert.match(priceLabel({ priceMode: 'PERSON', priceCents: 1000 }), /por pessoa/);
  assert.match(priceLabel(500), /por item/);
  assert.match(priceLabel(bag), /^Por saco: P .* · G .* · Bolsa grátis$/);
  assert.equal(staffPaymentLabel({ paymentStatus: 'PAID', itemCount: 1, bagSize: 'G' }, bag), 'Pago pelo app');
  assert.match(staffPaymentLabel({ paymentStatus: 'NONE', itemCount: 1, bagSize: 'G' }, bag) ?? '', /^Cobrar R\$\s?12,00 na porta$/);
});
