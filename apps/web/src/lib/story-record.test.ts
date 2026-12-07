import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickRecordMime, recordFileType } from './story-record.ts';

test('pickRecordMime: prefere MP4 e cai para WebM', () => {
  assert.equal(pickRecordMime((m) => m.startsWith('video/mp4')), 'video/mp4;codecs=avc1,mp4a.40.2');
  assert.equal(pickRecordMime((m) => m === 'video/webm'), 'video/webm');
  assert.equal(pickRecordMime(() => false), undefined);
  assert.equal(pickRecordMime(() => { throw new Error('x'); }), undefined);
});

test('recordFileType: tira os codecs e acha a extensão', () => {
  assert.deepEqual(recordFileType('video/webm;codecs=vp9,opus'), { type: 'video/webm', ext: 'webm' });
  assert.deepEqual(recordFileType('video/mp4'), { type: 'video/mp4', ext: 'mp4' });
  assert.deepEqual(recordFileType(''), { type: 'video/webm', ext: 'webm' });
});
