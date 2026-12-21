import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swipeTarget } from './swipe-tabs.ts';

const tabs = ['events', 'posts', 'attended'] as const;

test('swipeTarget: esquerda avança e direita volta', () => {
  assert.equal(swipeTarget(tabs, 'events', -80, 5), 'posts');
  assert.equal(swipeTarget(tabs, 'posts', -80, 5), 'attended');
  assert.equal(swipeTarget(tabs, 'posts', 80, 5), 'events');
});

test('swipeTarget: para nas pontas', () => {
  assert.equal(swipeTarget(tabs, 'events', 80, 0), undefined);
  assert.equal(swipeTarget(tabs, 'attended', -80, 0), undefined);
});

test('swipeTarget: ignora toque curto ou rolagem vertical', () => {
  assert.equal(swipeTarget(tabs, 'events', -30, 0), undefined);
  assert.equal(swipeTarget(tabs, 'events', -80, 70), undefined);
});
