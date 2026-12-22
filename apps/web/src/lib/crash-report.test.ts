import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportCrash, setCrashUser } from './crash-report.ts';

describe('relatório de falhas (lado do app web)', () => {
  it('sem a ponte (navegador) não faz nada', () => {
    reportCrash(new Error('x'), undefined, {});
    setCrashUser('u1', undefined);
  });

  it('com a ponte, repassa a falha e a conta; erro da ponte não vaza', () => {
    const calls: unknown[][] = [];
    const host = { AskouTCrash: { capture: (...a: unknown[]) => void calls.push(a), setUser: (id?: string) => void calls.push([id]) } };
    const error = new Error('x');
    reportCrash(error, { tela: '/' }, host);
    setCrashUser('u1', host);
    assert.deepEqual(calls, [[error, { tela: '/' }], ['u1']]);
    const broken = { AskouTCrash: { capture: () => { throw new Error('ponte'); }, setUser: () => { throw new Error('ponte'); } } };
    reportCrash(error, undefined, broken);
    setCrashUser(undefined, broken);
  });
});
