import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FlashNudgeService, NUDGE_DEFAULT_SLOTS, NUDGE_MIN_SAMPLE, nudgeText, pickPeakSlots, weekdayOf } from './flash-nudge-service.ts';
import type { FlashNudgeCandidateQuery, FlashNudgeRepository, FlashWeekHourCount, Notifier } from './ports.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

type World = ReturnType<typeof makeWorld>;

async function befriend(w: World, a: string, b: string) {
  await w.core.follows.follow(a, b);
  await w.core.follows.follow(b, a);
}

/** Dublê do repositório: candidatos fixos, registro em memória (o filtro de verdade é testado contra o Postgres). */
class FakeNudges implements FlashNudgeRepository {
  rows: FlashWeekHourCount[] = [];
  candidates: string[] = [];
  recorded: { userId: string; at: Date }[] = [];
  queries: FlashNudgeCandidateQuery[] = [];
  onsCalls = 0;
  async onsByWeekHour(): Promise<FlashWeekHourCount[]> {
    this.onsCalls += 1;
    return this.rows;
  }
  async listCandidates(query: FlashNudgeCandidateQuery, after: string | null, limit: number): Promise<string[]> {
    this.queries.push(query);
    // Como o banco: quem já recebeu sai da lista.
    const done = new Set(this.recorded.map((r) => r.userId));
    return this.candidates.filter((id) => !done.has(id) && (after === null || id > after)).sort().slice(0, limit);
  }
  async record(userId: string, at: Date): Promise<void> {
    this.recorded.push({ userId, at });
  }
  async stats(): Promise<{ sent: number; turnedOn: number }> {
    return { sent: this.recorded.length, turnedOn: 1 };
  }
}

class CapturingNotifier implements Notifier {
  sent: { userId: string; title: string; body: string; url: string; dedupeKey?: string }[] = [];
  async notify(input: { userId: string; title: string; body: string; url: string; dedupeKey?: string }): Promise<void> {
    this.sent.push({ userId: input.userId, title: input.title, body: input.body, url: input.url, ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}) });
  }
}

const HOUR = 3_600_000;
// O relógio de teste começa na terça 2026-10-13 às 09:00 de Brasília. Quinta 19h = +2 dias e 10 h.
const TO_THURSDAY_19H = 2 * 24 * HOUR + 10 * HOUR;

function setup() {
  const w = makeWorld();
  const nudges = new FakeNudges();
  const notifier = new CapturingNotifier();
  const service = new FlashNudgeService({ flashNudges: nudges, flash: w.flash, follows: w.follows, users: w.users, notifier, clock: w.clock, settings: w.settings });
  return { w, nudges, notifier, service };
}

test('horários de pico: com pouco NOW valem os padrões', () => {
  const plan = pickPeakSlots([{ weekday: 5, hour: 20, users: NUDGE_MIN_SAMPLE - 1 }]);
  assert.equal(plan.fromData, false);
  assert.deepEqual(plan.slots, NUDGE_DEFAULT_SLOTS);
});

test('horários de pico: o melhor horário dos 3 dias com mais gente, entre 12h e 22h', () => {
  const rows: FlashWeekHourCount[] = [
    { weekday: 6, hour: 2, users: 50 }, // madrugada de sábado: fora da faixa
    { weekday: 6, hour: 18, users: 20 },
    { weekday: 6, hour: 21, users: 25 },
    { weekday: 5, hour: 20, users: 30 },
    { weekday: 5, hour: 19, users: 10 },
    { weekday: 0, hour: 16, users: 12 },
    { weekday: 3, hour: 13, users: 5 },
  ];
  const plan = pickPeakSlots(rows);
  assert.equal(plan.fromData, true);
  assert.deepEqual(plan.slots, [
    { weekday: 0, hour: 16 },
    { weekday: 5, hour: 20 },
    { weekday: 6, hour: 21 },
  ]);
});

test('texto do convite: com e sem amigo no NOW', () => {
  assert.match(nudgeText(null, 0).body, /Liga o NOW/);
  assert.equal(nudgeText(null, 0).title, 'Quem topa hoje?');
  assert.equal(nudgeText('bia', 1).body, 'bia já está no NOW. Liga o seu e bora sair?');
  assert.equal(nudgeText('bia', 2).body, 'bia e mais 1 amigo estão no NOW agora. Liga o seu e bora?');
  assert.equal(nudgeText('bia', 4).body, 'bia e mais 3 amigos estão no NOW agora. Liga o seu e bora?');
});

test('fora do horário de pico nada sai (e nem procura gente)', async () => {
  const { w, nudges, notifier, service } = setup();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await befriend(w, ana, bia);
  nudges.candidates = [ana];
  assert.equal(weekdayOf(w.clock.now()), 2, 'terça');
  assert.equal(await service.sendDue(), 0);
  assert.equal(nudges.queries.length, 0);
  assert.equal(notifier.sent.length, 0);
});

test('no pico: convida quem tem amigos, mostra quem já está no NOW e não repete', async () => {
  const { w, nudges, notifier, service } = setup();
  const { ana, bia, cris, duda, solo } = await w.signUpMany('ana', 'bia', 'cris', 'duda', 'solo');
  await befriend(w, ana, bia);
  await befriend(w, ana, cris);
  await befriend(w, duda, bia);
  nudges.candidates = [ana, bia, cris, duda, solo];
  w.clock.tick(TO_THURSDAY_19H);
  assert.equal(weekdayOf(w.clock.now()), 4, 'quinta');
  await w.core.flash.turnOn(bia, { hours: 2 });
  notifier.sent = [];

  const sent = await service.sendDue();
  // Bia está com o NOW ligado; Solo não tem amigos.
  assert.equal(sent, 3);
  const by = new Map(notifier.sent.map((n) => [n.userId, n]));
  assert.deepEqual([...by.keys()].sort(), [ana, cris, duda].sort());
  assert.equal(by.get(ana)!.title, 'Quem topa hoje?');
  assert.equal(by.get(ana)!.body, 'bia já está no NOW. Liga o seu e bora sair?');
  assert.equal(by.get(ana)!.url, '/now?abrir=ligar');
  assert.equal(by.get(ana)!.dedupeKey, 'flash-nudge');
  assert.match(by.get(cris)!.body, /^Dia de rolê/, 'Cris não tem amigo no NOW');
  assert.equal(nudges.recorded.length, 3);

  // Limites da consulta: 44 h entre convites, 2 por semana, só quem abriu o app em 30 dias e não ligou o NOW hoje.
  const q = nudges.queries[0]!;
  const now = w.clock.now().getTime();
  assert.equal(now - q.nudgedSince.getTime(), 44 * HOUR);
  assert.equal(q.maxPerWeek, 2);
  assert.equal(now - q.activeSince.getTime(), 30 * 24 * HOUR);
  assert.equal(q.onSince.toISOString(), '2026-10-15T03:00:00.000Z', 'meia-noite de hoje em Brasília');

  // Rodada seguinte, no mesmo pico: ninguém recebe de novo.
  w.clock.tick(5 * 60_000);
  assert.equal(await service.sendDue(), 0);
  assert.equal(notifier.sent.length, 3);
});

test('amigo que escondeu o NOW não aparece no convite', async () => {
  const { w, nudges, notifier, service } = setup();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await befriend(w, ana, bia);
  await w.core.flash.setVisibility(bia, ana, { hideMine: true });
  nudges.candidates = [ana];
  w.clock.tick(TO_THURSDAY_19H);
  await w.core.flash.turnOn(bia, { hours: 2 });
  await service.sendDue();
  assert.equal(notifier.sent.length, 1);
  assert.match(notifier.sent[0]!.body, /^Dia de rolê/);
});

test('a gestão desliga para todo mundo e vê os números', async () => {
  const { w, nudges, notifier, service } = setup();
  const { ana, bia } = await w.signUpMany('ana', 'bia');
  await befriend(w, ana, bia);
  nudges.candidates = [ana];
  const admin = { userId: ana, role: 'ADMIN' as const };
  await rejectsWith(service.overview({ userId: ana, role: 'USER' }), 'FORBIDDEN');
  await rejectsWith(service.setEnabled(admin, { enabled: 'não' }), 'VALIDATION');
  const off = await service.setEnabled(admin, { enabled: false });
  assert.equal(off.enabled, false);
  w.clock.tick(TO_THURSDAY_19H);
  assert.equal(await service.sendDue(), 0);
  assert.equal(notifier.sent.length, 0);
  const on = await service.setEnabled(admin, { enabled: true });
  assert.equal(on.enabled, true);
  assert.equal(await service.sendDue(), 1);
  const calls = nudges.onsCalls;
  const view = await service.overview(admin);
  assert.deepEqual(view.slots, NUDGE_DEFAULT_SLOTS);
  assert.equal(view.fromData, false);
  assert.deepEqual(view.last7, { sent: 1, turnedOn: 1 });
  assert.equal(nudges.onsCalls, calls, 'horários guardados por 6 h, não recalcula a cada pedido');
});

test('silenciar: o "Quem topa hoje?" tem a própria chave', async () => {
  const w = makeWorld();
  const { ana } = await w.signUpMany('ana');
  assert.deepEqual(await w.core.notifications.setMuteSettings(ana, { nudges: true }), { all: false, chats: false, events: false, nudges: true });
  assert.deepEqual(await w.core.notifications.muteSettings(ana), { all: false, chats: false, events: false, nudges: true });
  await rejectsWith(w.core.notifications.setMuteSettings(ana, { nudges: 'sim' }), 'VALIDATION');
});
