import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pastedImages, pastedName } from './chat-paste.ts';

const item = (file: File | null, kind = 'file') => ({ kind, type: file?.type ?? 'text/plain', getAsFile: () => file });
const clip = (items: ReturnType<typeof item>[], files: File[] = []) => ({ items: items as unknown as DataTransferItemList, files: files as unknown as FileList });
const at = new Date(2026, 11, 8, 9, 5, 3);

test('pastedName: nome com data e extensão do tipo', () => {
  assert.equal(pastedName('image/png', at), 'imagem-colada-20261208-090503.png');
  assert.equal(pastedName('image/jpeg', at), 'imagem-colada-20261208-090503.jpg');
  assert.equal(pastedName('image/x-raro', at), 'imagem-colada-20261208-090503.png');
});

test('pastedImages: pega a imagem, ignora texto e não repete o que veio em items e files', () => {
  const print = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' });
  const out = pastedImages(clip([item(print), item(null, 'string')], [print]), at);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.name, 'imagem-colada-20261208-090503.png');
  assert.equal(out[0]!.type, 'image/png');
  assert.equal(out[0]!.size, 3);
});

test('pastedImages: guarda o nome de arquivo de verdade e usa files quando items não tem nada', () => {
  const photo = new File([new Uint8Array([9])], 'praia.jpg', { type: 'image/jpeg' });
  assert.deepEqual(pastedImages(clip([], [photo]), at).map((f) => f.name), ['praia.jpg']);
  const pdf = new File([new Uint8Array([9])], 'a.pdf', { type: 'application/pdf' });
  assert.deepEqual(pastedImages(clip([item(pdf)], [pdf]), at), []);
  assert.deepEqual(pastedImages(null), []);
});
