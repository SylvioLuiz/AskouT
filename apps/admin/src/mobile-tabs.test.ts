import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROUTES } from './routes.ts';
import { TAB_BAR, cleanHeader, tabLabel } from './mobile-tabs.ts';

test('abas do celular apontam para telas que existem, sem repetir', () => {
  const paths = ROUTES.map((r) => r.path as string);
  for (const p of TAB_BAR) assert.ok(paths.includes(p), p);
  assert.equal(new Set(TAB_BAR).size, TAB_BAR.length);
  assert.ok(TAB_BAR.length <= 4, 'a quinta aba é o Menu');
});

test('nome curto das abas', () => {
  assert.equal(tabLabel('/'), 'Início');
  assert.equal(tabLabel('/pessoas'), 'Pessoas');
});

test('nome da coluna sem as setas de ordenar', () => {
  assert.equal(cleanHeader('Pessoa ↕'), 'Pessoa');
  assert.equal(cleanHeader('  Abriu\n o app ▼ '), 'Abriu o app');
  assert.equal(cleanHeader(''), '');
});
