import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureOpen, toggleGroup } from './side-menu.ts';

test('toggleGroup abre e fecha sem repetir', () => {
  assert.deepEqual(toggleGroup([], 'a'), ['a']);
  assert.deepEqual(toggleGroup(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(toggleGroup(['b'], 'a'), ['b', 'a']);
});

test('ensureOpen abre o grupo da página e mantém a lista quando já está aberto', () => {
  const open = ['a'];
  assert.equal(ensureOpen(open, 'a'), open);
  assert.equal(ensureOpen(open, undefined), open);
  assert.deepEqual(ensureOpen(open, 'b'), ['a', 'b']);
});
