import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageWindow } from './page-size.ts';

test('números de página: poucas páginas aparecem todas', () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(2, 5), [1, 2, 3, 4, 5]);
});

test('números de página: muitas páginas mostram início, vizinhas e fim com reticências', () => {
  assert.deepEqual(pageWindow(1, 500), [1, 2, 3, '…', 500]);
  assert.deepEqual(pageWindow(250, 500), [1, '…', 248, 249, 250, 251, 252, '…', 500]);
  assert.deepEqual(pageWindow(500, 500), [1, '…', 498, 499, 500]);
  assert.deepEqual(pageWindow(4, 500), [1, 2, 3, 4, 5, 6, '…', 500]);
});
