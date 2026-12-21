import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCollapsed, saveCollapsed } from './side-menu.ts';

test('menu recolhido: sem localStorage, começa aberto e salvar não quebra', () => {
  assert.equal(readCollapsed(), false);
  saveCollapsed(true);
});
