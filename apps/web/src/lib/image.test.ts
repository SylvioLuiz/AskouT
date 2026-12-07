import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { dataUrlBytes, differenceHash, fitWithin, groupPhotoSrc, safeGroupImage } from './image.ts';

describe('image', () => {
  it('reduz mantendo a proporção e não amplia', () => {
    assert.deepEqual(fitWithin(1024, 512, 256), { width: 256, height: 128 });
    assert.deepEqual(fitWithin(100, 50, 256), { width: 100, height: 50 });
    assert.deepEqual(fitWithin(0, 10, 256), { width: 1, height: 1 });
  });
  it('conta bytes do base64', () => {
    assert.equal(dataUrlBytes('data:image/png;base64,AAAA'), 3);
    assert.equal(dataUrlBytes('data:image/png;base64,AA=='), 1);
  });
  it('só aceita data URL de imagem', () => {
    assert.equal(safeGroupImage('data:image/jpeg;base64,/9j/4A=='), 'data:image/jpeg;base64,/9j/4A==');
    assert.equal(safeGroupImage('https://x/y.png'), null);
    assert.equal(safeGroupImage('data:text/html;base64,AAAA'), null);
    assert.equal(safeGroupImage(null), null);
  });
});

it('foto do grupo: a própria (data URL) ou a capa do evento mandada pelo servidor', () => {
  assert.equal(groupPhotoSrc('data:image/jpeg;base64,/9j/4A=='), 'data:image/jpeg;base64,/9j/4A==');
  assert.equal(groupPhotoSrc('/posts/images/abc-123'), '/posts/images/abc-123');
  assert.equal(groupPhotoSrc('https://cdn.exemplo.com/capa.jpg'), 'https://cdn.exemplo.com/capa.jpg');
  assert.equal(groupPhotoSrc('javascript:alert(1)'), null);
  assert.equal(groupPhotoSrc('/outra/coisa'), null);
  assert.equal(groupPhotoSrc(null), null);
});

test('impressão visual: 64 dígitos hex; mais claro à esquerda vira 1', () => {
  const fading = Array.from({ length: 17 * 16 }, (_, i) => 255 - (i % 17) * 10);
  const rising = Array.from({ length: 17 * 16 }, (_, i) => (i % 17) * 10);
  assert.equal(differenceHash(fading), 'f'.repeat(64));
  assert.equal(differenceHash(rising), '0'.repeat(64));
});
