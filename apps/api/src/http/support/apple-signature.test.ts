import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appleSignatureValid } from './apple-signature.ts';

describe('assinatura do webhook da Apple', () => {
  it('confere o exemplo da documentação da Apple', () => {
    const header = 'hmacsha256=7f062172b01cb00b53ca068614674a3d982a34062a0f5d37687d5e3377e54657';
    assert.equal(appleSignatureValid('This is my secret', 'Hello, World!', header), true);
    assert.equal(appleSignatureValid('outro', 'Hello, World!', header), false);
    assert.equal(appleSignatureValid('This is my secret', 'Hello, World!', undefined), false);
  });
});
