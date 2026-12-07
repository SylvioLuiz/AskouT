import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCategory } from './venue-service.ts';

test('tipo night_club do Google vira Balada; o resto fica', () => {
  assert.equal(normalizeCategory('night_club'), 'Balada');
  assert.equal(normalizeCategory(' Night Club '), 'Balada');
  assert.equal(normalizeCategory('bar'), 'bar');
  assert.equal(normalizeCategory(null), null);
});
