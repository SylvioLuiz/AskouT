import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanCrumb, cleanEvent, createCrashBridge, type CrashSdk } from './crash-bridge.ts';

function fakeSdk() {
  const calls: unknown[][] = [];
  const sdk: CrashSdk = {
    init: (o) => void calls.push(['init', o]),
    captureException: (e, h) => void calls.push(['capture', e, h]),
    setUser: (u) => void calls.push(['user', u]),
  };
  return { sdk, calls };
}

describe('relatório de falhas', () => {
  it('sem DSN não liga nada', () => {
    const { sdk, calls } = fakeSdk();
    assert.equal(createCrashBridge({ sdk, dsn: '', environment: '' }), undefined);
    assert.deepEqual(calls, []);
  });

  it('com DSN liga sem dados pessoais e manda só o id da conta', () => {
    const { sdk, calls } = fakeSdk();
    const bridge = createCrashBridge({ sdk, dsn: 'https://k@o1.ingest.sentry.io/1', environment: '' })!;
    const options = calls[0]![1] as Record<string, unknown>;
    assert.equal(options['sendDefaultPii'], false);
    assert.equal(options['environment'], 'production');
    const error = new Error('x');
    bridge.setUser('u1');
    bridge.setUser(undefined);
    bridge.capture(error, { tela: '/agenda' });
    assert.deepEqual(calls.slice(1), [['user', { id: 'u1' }], ['user', null], ['capture', error, { extra: { tela: '/agenda' } }]]);
  });

  it('tira o nome das pessoas dos toques e dos endereços', () => {
    assert.equal(cleanCrumb({ category: 'ui.click', message: 'div > button.btn[aria-label="Conversa com Ana"][type="button"]' })?.message, 'div > button.btn');
    assert.equal(cleanCrumb({ category: 'navigation', data: { to: '/u/ana/seguidores' } })?.data?.['to'], '/u/_/seguidores');
    assert.equal(cleanCrumb({ category: 'fetch', data: { url: 'https://api/profiles/ana/events' } })?.data?.['url'], 'https://api/profiles/_/events');
    assert.equal(cleanCrumb({ category: 'fetch', data: { url: 'https://api/profiles/me' } })?.data?.['url'], 'https://api/profiles/me');
  });

  it('tira a posição e a busca dos endereços, e ignora o console', () => {
    assert.equal(cleanCrumb({ category: 'console', message: 'oi' }), null);
    assert.deepEqual(cleanCrumb({ category: 'fetch', data: { url: 'https://api/explore?q=a&lat=-23.5&lng=-46.6', status_code: 200 } }), {
      category: 'fetch',
      data: { url: 'https://api/explore', status_code: 200 },
    });
    assert.deepEqual(cleanCrumb({ category: 'navigation', data: { from: '/explorar?q=a', to: '/agenda#x' } })?.data, { from: '/explorar', to: '/agenda' });
    assert.deepEqual(cleanEvent({ request: { url: 'https://localhost/explorar?q=a', headers: { Referer: 'https://localhost/?q=a' } } }), {
      request: { url: 'https://localhost/explorar' },
    });
  });
});
