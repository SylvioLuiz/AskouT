import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeEventOrigin, userEventOrigin } from './event-origin.ts';

const base = { hunterRef: null, fromCalendar: false, isSample: false, description: null };

test('origem do evento de local: Hunter, agenda, importação, teste ou o próprio local', () => {
  assert.deepEqual(placeEventOrigin({ ...base, hunterRef: 'hunter:abc', fromCalendar: true }), { kind: 'HUNTER', detail: 'hunter:abc' });
  assert.deepEqual(placeEventOrigin({ ...base, hunterRef: 'hunter:abc', hunterSource: 'Instagram dos locais', fromCalendar: false }), { kind: 'HUNTER', detail: 'hunter:abc', source: 'Instagram dos locais' });
  assert.deepEqual(placeEventOrigin({ ...base, fromCalendar: true }), { kind: 'CALENDAR', detail: null });
  assert.deepEqual(placeEventOrigin({ ...base, description: 'Show de jazz.\n\nFonte: Sesc SP — https://www.sescsp.org.br/x' }), { kind: 'IMPORT', detail: 'Sesc SP' });
  assert.deepEqual(placeEventOrigin({ ...base, description: 'Fonte: CCSP — https://centrocultural.sp.gov.br/y' }), { kind: 'IMPORT', detail: 'CCSP' });
  assert.deepEqual(placeEventOrigin({ ...base, description: 'Fonte: minha cabeça' }), { kind: 'VENUE', detail: null });
  assert.deepEqual(placeEventOrigin({ ...base, isSample: true }), { kind: 'SAMPLE', detail: null });
  assert.deepEqual(placeEventOrigin(base), { kind: 'VENUE', detail: null });
});

test('origem do evento de pessoa: grupo de amigos, post do local ou a pessoa', () => {
  assert.deepEqual(userEventOrigin({ originGroupId: 'g1', venueId: null }), { kind: 'GROUP', detail: null });
  assert.deepEqual(userEventOrigin({ originGroupId: null, venueId: 'v1' }), { kind: 'VENUE', detail: null });
  assert.deepEqual(userEventOrigin({ originGroupId: null, venueId: null }), { kind: 'PERSON', detail: null });
});
