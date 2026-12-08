import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileSize, isEmptyDetails, parseCheckinQr, slotLabel, EMPTY_DETAILS } from './discovery.ts';

test('QR de check-in: só o link /checkin/:id com código válido', () => {
  assert.deepEqual(parseCheckinQr('https://askout.com.br/checkin/abc-123?codigo=AbCdEfGh12'), { venueId: 'abc-123', code: 'AbCdEfGh12' });
  assert.equal(parseCheckinQr('https://askout.com.br/bares/abc?codigo=AbCdEfGh12'), undefined);
  assert.equal(parseCheckinQr('https://askout.com.br/checkin/abc?codigo=curto'), undefined);
  assert.equal(parseCheckinQr('não é link'), undefined);
});

test('textos de apoio', () => {
  assert.equal(slotLabel({ weekday: 2, hour: 20 }), 'terça às 20h');
  assert.equal(fileSize(1_258_291), '1,2 MB');
  assert.equal(fileSize(300), '1 KB');
  assert.equal(isEmptyDetails(EMPTY_DETAILS), true);
  assert.equal(isEmptyDetails({ ...EMPTY_DETAILS, capacity: 80 }), false);
});
