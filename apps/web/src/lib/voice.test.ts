import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatVoiceTime, pickVoiceMime, seekPosition, validWave, VOICE_WAVE_BARS, VOICE_WAVE_FLAT, voiceProblemFrom, waveFromPcm, waveHeights } from './voice.ts';

test('formatVoiceTime: minutos e segundos', () => {
  assert.equal(formatVoiceTime(0), '0:00');
  assert.equal(formatVoiceTime(7_400), '0:07');
  assert.equal(formatVoiceTime(90_000), '1:30');
  assert.equal(formatVoiceTime(-5), '0:00');
});

test('pickVoiceMime: escolhe o primeiro formato que o navegador grava', () => {
  assert.equal(pickVoiceMime(() => true), 'audio/webm;codecs=opus');
  assert.equal(pickVoiceMime((m) => m === 'audio/mp4'), 'audio/mp4'); // Safari
  assert.equal(pickVoiceMime((m) => m.startsWith('audio/ogg')), 'audio/ogg;codecs=opus'); // Firefox
  assert.equal(pickVoiceMime(() => false), undefined);
});

test('voiceProblemFrom: traduz o erro do microfone', () => {
  assert.equal(voiceProblemFrom({ name: 'NotAllowedError' }), 'denied');
  assert.equal(voiceProblemFrom({ name: 'NotFoundError' }), 'no-device');
  assert.equal(voiceProblemFrom(new Error('x')), 'failed');
  assert.equal(voiceProblemFrom(undefined), 'failed');
});

test('waveFromPcm: silêncio baixo, fala alta; mudo não tem onda', () => {
  const frames = 48_000;
  const data = new Float32Array(frames);
  // Fala só na segunda metade.
  for (let i = frames / 2; i < frames; i++) data[i] = Math.sin(i / 5) * 0.5;
  const pcm = { numberOfChannels: 1, length: frames, getChannelData: () => data };
  const wave = waveFromPcm(pcm)!;
  assert.equal(wave.length, VOICE_WAVE_BARS);
  assert.ok(wave.slice(0, 23).every((v) => v === 0), 'primeira metade em silêncio');
  assert.ok(wave.slice(25).every((v) => v >= 90), 'segunda metade alta');
  assert.equal(waveFromPcm({ numberOfChannels: 1, length: frames, getChannelData: () => new Float32Array(frames) }), undefined);
  assert.equal(waveFromPcm({ numberOfChannels: 1, length: 10, getChannelData: () => new Float32Array(10) }), undefined);
  assert.equal(waveFromPcm(pcm, 12)!.length, 12);
});

test('waveHeights: reamostra, põe um mínimo e usa barras neutras sem onda', () => {
  assert.deepEqual(waveHeights(undefined, 4), [VOICE_WAVE_FLAT, VOICE_WAVE_FLAT, VOICE_WAVE_FLAT, VOICE_WAVE_FLAT]);
  assert.deepEqual(waveHeights([0, 100], 4), [12, 12, 100, 100]);
  assert.equal(waveHeights(new Array(48).fill(50)).length, VOICE_WAVE_BARS);
  assert.equal(validWave([1, 2, 'x']), undefined);
  assert.deepEqual(validWave([1, 2]), [1, 2]);
  assert.equal(validWave(null), undefined);
});

test('seekPosition: toque na onda vira posição no áudio', () => {
  assert.equal(seekPosition(150, 100, 200, 10_000), 2_500);
  assert.equal(seekPosition(50, 100, 200, 10_000), 0);
  assert.equal(seekPosition(400, 100, 200, 10_000), 10_000);
  assert.equal(seekPosition(150, 100, 0, 10_000), 0);
});
