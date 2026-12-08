import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './testing/world.ts';
import { brtParts, nextSend, runPushId, suggestSlots } from './now-nudge-service.ts';

const admin = (userId: string) => ({ userId, role: 'ADMIN' as const });
const ios = (n: string) => 'apns:' + n.repeat(64).slice(0, 64);
const android = (n: string) => 'fcm:' + n.repeat(40).slice(0, 40);
const HOUR = 3_600_000;

async function setup() {
  const w = makeWorld();
  const { ana, bia, caio } = await w.signUpMany('ana', 'bia', 'caio');
  await w.pushSubscriptions.upsert({ userId: bia!, endpoint: ios('b'), p256dh: 'apns', auth: 'apns', createdAt: w.clock.now(), device: 'iPhone' });
  await w.pushSubscriptions.upsert({ userId: caio!, endpoint: android('c'), p256dh: 'fcm', auth: 'fcm', createdAt: w.clock.now(), device: 'Motorola' });
  return { w, ana: ana!, bia: bia!, caio: caio! };
}

/** Avança o relógio até o próximo `hour`:`minute` (horário de Brasília). */
function goTo(w: ReturnType<typeof makeWorld>, hour: number, minute = 0) {
  for (let i = 0; i < 48 * 60; i += 1) {
    const p = brtParts(w.clock.now());
    if (p.hour === hour && p.minute === minute) return;
    w.clock.tick(60_000 - (w.clock.now().getTime() % 60_000));
  }
  throw new Error('não chegou na hora');
}

test('quem topa hoje: só a gestão vê e muda; confere os campos', async () => {
  const { w, ana, bia } = await setup();
  await assert.rejects(w.core.nowNudge.view({ userId: bia, role: 'USER' }), /administradores/);
  await assert.rejects(w.core.nowNudge.save({ userId: bia, role: 'USER' }, {}), /administradores/);
  const start = await w.core.nowNudge.view(admin(ana));
  assert.equal(start.config.enabled, false);
  assert.equal(start.config.title, 'Quem topa hoje?');
  assert.equal(start.next, null);
  await assert.rejects(w.core.nowNudge.save(admin(ana), { enabled: true, title: 'Oi', body: 'Bora', slots: [], platforms: ['IOS'] }), (e: { details?: Record<string, string> }) => !!e.details?.slots);
  await assert.rejects(w.core.nowNudge.save(admin(ana), { enabled: false, title: '', body: 'Bora', slots: [{ day: 7, hour: 1 }], platforms: [] }), (e: { details?: Record<string, string> }) => !!e.details?.title && !!e.details?.slots && !!e.details?.platforms);
  const saved = await w.core.nowNudge.save(admin(ana), { enabled: true, title: ' Quem topa? ', body: 'Bora sair', slots: [{ day: 5, hour: 18 }, { day: 2, hour: 10 }, { day: 5, hour: 18 }], platforms: ['IOS', 'ANDROID'] });
  assert.deepEqual(saved.config.slots, [{ day: 2, hour: 10 }, { day: 5, hour: 18 }], 'sem repetir, em ordem');
  assert.equal(saved.config.title, 'Quem topa?');
  // Relógio: terça 09:00 em Brasília. O próximo é terça 10:00.
  assert.equal(saved.next, '2026-10-13T13:00:00.000Z');
});

test('quem topa hoje: sai uma vez na hora marcada, para todo mundo com o app, e conta quem ligou o NOW depois', async () => {
  const { w, ana, bia, caio } = await setup();
  await w.core.nowNudge.save(admin(ana), { enabled: true, title: 'Quem topa hoje?', body: 'Liga o NOW', slots: [{ day: 2, hour: 10 }], platforms: ['IOS', 'ANDROID'] });
  assert.equal(await w.core.nowNudge.runDue(), false, 'ainda são 9h');
  goTo(w, 10, 5);
  assert.equal(await w.core.nowNudge.runDue(), true);
  assert.equal(await w.core.nowNudge.runDue(), false, 'não sai duas vezes na mesma hora');
  assert.equal(await w.core.adminPushes.sendDue(), 1);
  assert.deepEqual([...new Set(w.push.sent.map((s) => s.message.url))], [`/now?pn=${runPushId('2026-10-13 10')}`]);
  assert.equal(w.push.sent.length, 2, 'bia e caio');

  w.clock.tick(30 * 60_000);
  await w.core.flash.turnOn(bia, { hours: 1 });
  await w.core.flash.turnOn(ana, { hours: 1 }); // ana não recebeu: não conta
  await w.core.adminPushes.opened({ userId: bia, role: 'USER' }, runPushId('2026-10-13 10'));

  const view = await w.core.nowNudge.view(admin(ana));
  assert.equal(view.runs.length, 1);
  const run = view.runs[0]!;
  assert.deepEqual([run.slot, run.status, run.delivered, run.reached, run.opened, run.turnedOn, run.counting], ['2026-10-13 10', 'SENT', 2, 2, 1, 1, true]);
  assert.equal(view.peaks.nowOn[2]![10], 2, 'terça 10h: dois NOW ligados');
  // Próximo: terça que vem, 10h.
  assert.equal(view.next, '2026-10-20T13:00:00.000Z');

  // Uma semana depois sai de novo; desligado não sai.
  goTo(w, 10, 0);
  w.clock.tick(6 * 24 * HOUR);
  goTo(w, 10, 0);
  assert.equal(brtParts(w.clock.now()).day, 2);
  await w.core.nowNudge.save(admin(ana), { enabled: false, title: 'Quem topa hoje?', body: 'Liga o NOW', slots: [{ day: 2, hour: 10 }], platforms: ['IOS'] });
  assert.equal(await w.core.nowNudge.runDue(), false);
  await w.core.nowNudge.save(admin(ana), { enabled: true, title: 'Quem topa hoje?', body: 'Liga o NOW', slots: [{ day: 2, hour: 10 }], platforms: ['IOS'] });
  assert.equal(await w.core.nowNudge.runDue(), true);
  assert.equal((await w.core.nowNudge.view(admin(ana))).runs.length, 2);
});

test('quem topa hoje: fora da janela do começo da hora não sai (servidor fora do ar)', async () => {
  const { w, ana } = await setup();
  await w.core.nowNudge.save(admin(ana), { enabled: true, title: 'Quem topa hoje?', body: 'Liga o NOW', slots: [{ day: 2, hour: 10 }], platforms: ['IOS'] });
  goTo(w, 10, 45);
  assert.equal(await w.core.nowNudge.runDue(), false);
});

test('quem topa hoje: sugestão pega o pico de cada dia, nos dias mais fortes; sem dados, um palpite', () => {
  const empty = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const guess = suggestSlots(empty(), empty());
  assert.equal(guess.fromData, false);
  assert.equal(guess.slots.length, 3);
  const activity = empty();
  const nowOn = empty();
  activity[5]![19] = 50;
  activity[5]![3] = 500; // madrugada não entra
  activity[6]![16] = 40;
  nowOn[6]![16] = 10;
  activity[1]![12] = 5;
  activity[0]![20] = 2;
  const got = suggestSlots(activity, nowOn);
  assert.equal(got.fromData, true);
  assert.deepEqual(got.slots, [{ day: 1, hour: 12 }, { day: 5, hour: 19 }, { day: 6, hour: 16 }]);
});

test('quem topa hoje: próximo envio pula a hora atual se já saiu', () => {
  const now = new Date('2026-10-13T13:05:00.000Z'); // terça 10:05
  const slots = [{ day: 2, hour: 10 }];
  assert.equal(nextSend(slots, now, () => false)?.toISOString(), now.toISOString());
  assert.equal(nextSend(slots, now, () => true)?.toISOString(), '2026-10-20T13:00:00.000Z');
  assert.equal(nextSend([], now, () => false), null);
});

test('quem topa hoje: com os limites por pessoa, a lista sai só com quem pode receber e fica registrada', async () => {
  const { w, ana, bia, caio } = await setup();
  const { NowNudgeService } = await import('./now-nudge-service.ts');
  const queries: unknown[] = [];
  const recorded: { ids: string[]; at: Date }[] = [];
  const audience = {
    // Como o banco: só a Bia passa nos filtros (a Caio já recebeu esta semana, por exemplo).
    listCandidates: async (q: unknown, after: string | null) => {
      queries.push(q);
      return after === null ? [bia] : [];
    },
    record: async (ids: string[], at: Date) => {
      recorded.push({ ids, at });
    },
  };
  const service = new NowNudgeService({ adminPushes: w.adminPushes, settings: w.settings, dwell: w.dwell, flash: w.flash, clock: w.clock, nowNudgeAudience: audience });
  await service.save(admin(ana), { enabled: true, title: 'Quem topa hoje?', body: 'Liga o NOW', slots: [{ day: 2, hour: 10 }], platforms: ['IOS', 'ANDROID'] });
  goTo(w, 10, 5);
  assert.equal(await service.runDue(), true);
  assert.equal(await service.runDue(), false, 'uma vez por horário');
  assert.equal(queries.length, 1, 'a lista é montada uma vez só');
  const q = queries[0] as { maxPerWeek: number; nudgedSince: Date; activeSince: Date; onSince: Date };
  const now = w.clock.now().getTime();
  assert.equal(q.maxPerWeek, 2);
  assert.equal(now - q.nudgedSince.getTime(), 44 * HOUR);
  assert.equal(now - q.activeSince.getTime(), 30 * 24 * HOUR);
  assert.equal(q.onSince.toISOString(), '2026-10-13T03:00:00.000Z', 'meia-noite de hoje em Brasília');
  assert.deepEqual(recorded.map((r) => r.ids), [[bia]]);
  assert.equal(await w.core.adminPushes.sendDue(), 1);
  assert.equal(w.push.sent.length, 1, 'só a Bia');
  assert.equal(w.push.sent[0]!.subscription.userId, bia);
  assert.ok(!w.push.sent.some((s) => s.subscription.userId === caio));
});
