import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, networkError } from './errors.ts';
import { Outbox, memoryStore, retryWhenOnline, waitForOnline } from './outbox.ts';
import type { OnlineEnv, OutboxSender } from './outbox.ts';
import type { ChatMessage } from './types.ts';

const msg = (id: string) => ({ id }) as ChatMessage;

function fakeSender(plan: Array<'ok' | 'offline' | 'refused'>) {
  const calls: string[] = [];
  const next = (label: string) => {
    calls.push(label);
    const outcome = plan.shift() ?? 'ok';
    if (outcome === 'offline') return Promise.reject(networkError());
    if (outcome === 'refused') return Promise.reject(new ApiError('VALIDATION', 'não'));
    return Promise.resolve(msg(label));
  };
  const sender: OutboxSender = {
    media: (_c, blob) => next(`media:${blob.size}`),
    gif: (_c, gif) => next(`gif:${gif.id}`),
    text: (_c, body) => next(`text:${body}`),
  };
  return { sender, calls };
}

test('outbox: manda na ordem em que entrou e esvazia', async () => {
  const { sender, calls } = fakeSender([]);
  const box = new Outbox(memoryStore(), sender, () => 1000);
  await box.add({ kind: 'media', owner: 'u', conversationId: 'c1', blob: new Blob(['abc']) });
  await box.add({ kind: 'gif', owner: 'u', conversationId: 'c1', gif: { id: 'g', url: 'https://x' } });
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c2', body: 'oi' });
  assert.equal(box.pending('u', 'c1').length, 2);
  assert.equal(box.pending('u').length, 3);
  const result = await box.flush('u');
  assert.deepEqual(calls, ['media:3', 'gif:g', 'text:oi']);
  assert.equal(result.sent.length, 3);
  assert.equal(result.stillOffline, false);
  assert.equal(box.pending('u').length, 0);
});

test('outbox: sem conexão no meio, para e guarda o resto', async () => {
  const { sender, calls } = fakeSender(['ok', 'offline']);
  const store = memoryStore();
  const box = new Outbox(store, sender);
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'a' });
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'b' });
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'c' });
  const result = await box.flush('u');
  assert.equal(result.stillOffline, true);
  assert.deepEqual(calls, ['text:a', 'text:b']);
  assert.deepEqual(box.pending('u').map((j) => (j.kind === 'text' ? j.body : '')), ['b', 'c']);
  // O que ficou está gravado: um app aberto de novo encontra a mesma fila.
  const reopened = new Outbox(store, fakeSender([]).sender);
  await reopened.flush('u');
  assert.equal(reopened.pending('u').length, 0);
  assert.equal((await store.all()).length, 0);
});

test('outbox: recusado pelo servidor sai da fila e é informado', async () => {
  const { sender } = fakeSender(['refused', 'ok']);
  const box = new Outbox(memoryStore(), sender);
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'a' });
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'b' });
  const result = await box.flush('u');
  assert.equal(result.dropped.length, 1);
  assert.equal(result.sent.length, 1);
  assert.equal(box.pending('u').length, 0);
});

test('outbox: descartar tira o item e avisa quem acompanha', async () => {
  const box = new Outbox(memoryStore(), fakeSender([]).sender);
  let changes = 0;
  box.subscribe(() => changes++);
  const job = await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'a' });
  await box.discard(job.id);
  assert.equal(box.pending('u').length, 0);
  assert.ok(changes >= 2);
});

function fakeEnv() {
  const listeners = new Set<() => void>();
  const timers = new Map<number, () => void>();
  let n = 0;
  const env: OnlineEnv = {
    addEventListener: (_t, l) => void listeners.add(l),
    removeEventListener: (_t, l) => void listeners.delete(l),
    setTimeout: (h) => {
      timers.set(++n, h);
      return n;
    },
    clearTimeout: (h) => void timers.delete(h),
  };
  return { env, goOnline: () => [...listeners].forEach((l) => l()), tick: () => [...timers.values()].forEach((h) => h()), listeners, timers };
}

test('waitForOnline: resolve com o evento online e limpa o temporizador', async () => {
  const { env, goOnline, listeners, timers } = fakeEnv();
  const waiting = waitForOnline(env, 1000);
  goOnline();
  await waiting;
  assert.equal(listeners.size, 0);
  assert.equal(timers.size, 0);
});

test('retryWhenOnline: tenta de novo depois de falha de conexão, avisa que está esperando', async () => {
  const { env, tick } = fakeEnv();
  let tries = 0;
  const states: boolean[] = [];
  const promise = retryWhenOnline(
    async () => {
      tries++;
      if (tries < 3) throw networkError();
      return 'ok';
    },
    { env, onWaiting: (w) => states.push(w) },
  );
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setImmediate(r));
    tick();
  }
  assert.equal(await promise, 'ok');
  assert.equal(tries, 3);
  assert.deepEqual(states, [true, true, false]);
});

test('retryWhenOnline: erro que não é de conexão não repete', async () => {
  const { env } = fakeEnv();
  let tries = 0;
  await assert.rejects(
    retryWhenOnline(
      async () => {
        tries++;
        throw new ApiError('VALIDATION', 'grande demais');
      },
      { env },
    ),
    /grande demais/,
  );
  assert.equal(tries, 1);
});

test('outbox: só manda o que é da conta que está usando o app', async () => {
  const { sender, calls } = fakeSender([]);
  const box = new Outbox(memoryStore(), sender);
  await box.add({ kind: 'text', owner: 'ana', conversationId: 'c', body: 'da ana' });
  await box.add({ kind: 'text', owner: 'bia', conversationId: 'c', body: 'da bia' });
  await box.flush('bia');
  assert.deepEqual(calls, ['text:da bia']);
  assert.equal(box.pending('ana').length, 1);
  assert.equal(box.pending('bia').length, 0);
});

test('outbox: sessão vencida não apaga o item', async () => {
  const box = new Outbox(memoryStore(), {
    media: () => Promise.reject(new ApiError('UNAUTHORIZED', 'entre de novo')),
    gif: () => Promise.reject(new ApiError('UNAUTHORIZED', 'entre de novo')),
    text: () => Promise.reject(new ApiError('UNAUTHORIZED', 'entre de novo')),
  });
  await box.add({ kind: 'text', owner: 'u', conversationId: 'c', body: 'a' });
  const result = await box.flush('u');
  assert.equal(result.stillOffline, true);
  assert.equal(box.pending('u').length, 1);
});
