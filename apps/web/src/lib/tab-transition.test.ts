import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabDirection, tabIndexOf } from './tab-transition.ts';

test('reconhece só as telas de topo das abas', () => {
  assert.equal(tabIndexOf('/'), 0);
  assert.equal(tabIndexOf('/explorar'), 1);
  assert.equal(tabIndexOf('/conversas/'), 2);
  assert.equal(tabIndexOf('/conversas/abc'), -1);
  assert.equal(tabIndexOf('/eventos/1'), -1);
});

test('a tela nova entra do lado da aba tocada', () => {
  assert.equal(tabDirection('/', '/explorar'), 1);
  assert.equal(tabDirection('/now', '/'), -1);
  assert.equal(tabDirection('/conversas', '/perfil'), 1);
});

test('sem animação ao abrir algo dentro da aba ou ficar na mesma', () => {
  assert.equal(tabDirection('/', '/'), 0);
  assert.equal(tabDirection('/', '/eventos/1'), 0);
  assert.equal(tabDirection('/conversas/abc', '/conversas'), 0);
});
