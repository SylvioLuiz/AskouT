import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FEED_DATE_FLOOR, FEED_JITTER, applyDateFloor, dateBonus, jitter, FEED_MAX_RUN, FEED_RANK_WINDOW, diversify, engagementScore, feedScore, quantizeNow, recencyScore } from './feed-ranking.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
const DAY = 86_400_000;

describe('contas do ranking do Início', () => {
  it('novidade cai pela metade a cada 1,5 dia; engajamento tem teto 1', () => {
    assert.equal(recencyScore(1000, 1000), 1);
    assert.ok(Math.abs(recencyScore(0, 1.5 * DAY) - 0.5) < 1e-9);
    assert.equal(engagementScore(0, 0), 0);
    assert.equal(engagementScore(1000, 1000), 1);
    assert.ok(engagementScore(3, 1) < engagementScore(10, 5));
  });

  it('nota: o que já foi visto perde força; soma máxima 1', () => {
    const all = { recent: 1, affinity: 1, taste: 1, engagement: 1, declared: 1, profile: 1, date: 1, near: 1, seen: false };
    assert.ok(Math.abs(feedScore(all) - 1) < 1e-9);
    assert.ok(feedScore({ ...all, seen: true }) < feedScore(all));
  });

  it('diversidade: no máximo 2 seguidas do mesmo autor quando há alternativa', () => {
    const rows = [
      { key: 'a1', score: 0.9, at: 5, authorId: 'a' },
      { key: 'a2', score: 0.8, at: 4, authorId: 'a' },
      { key: 'a3', score: 0.7, at: 3, authorId: 'a' },
      { key: 'b1', score: 0.1, at: 2, authorId: 'b' },
    ];
    assert.deepEqual(diversify(rows).map((r) => r.key), ['a1', 'a2', 'b1', 'a3']);
    assert.equal(FEED_MAX_RUN, 2);
    assert.deepEqual(diversify(rows.slice(0, 3)).map((r) => r.key), ['a1', 'a2', 'a3'], 'sem alternativa, mantém');
  });

  it('a hora cheia vale para a nota (a ordem não muda entre páginas)', () => {
    assert.equal(quantizeNow(new Date('2026-12-12T20:43:10Z')).toISOString(), '2026-12-12T20:00:00.000Z');
    assert.ok(FEED_RANK_WINDOW >= 20);
  });
});

describe('data próxima, variação e piso', () => {
  const H = 3_600_000;
  it('bônus de data: 1 no início, 0 depois de 72 h; passado e sem data não ganham', () => {
    assert.equal(dateBonus(1000, 1000), 1);
    assert.equal(dateBonus(1000 + 72 * H, 1000), 0);
    assert.ok(dateBonus(1000 + 24 * H, 1000) > dateBonus(1000 + 48 * H, 1000));
    assert.equal(dateBonus(500, 1000), 0);
    assert.equal(dateBonus(null, 1000), 0);
  });

  it('variação: dentro do limite, igual para a mesma chave e semente, diferente entre sementes', () => {
    for (const k of ['a', 'b', 'c', 'd']) assert.ok(Math.abs(jitter('s1', k)) <= FEED_JITTER);
    assert.equal(jitter('s1', 'a'), jitter('s1', 'a'));
    assert.ok(['a', 'b', 'c', 'd', 'e'].some((k) => jitter('s1', k) !== jitter('s2', k)));
  });

  it('piso: evento nas próximas 24 h sobe até a posição 8, sem passar quem já está na frente; os outros ficam', () => {
    const now = 0;
    const rows = Array.from({ length: 12 }, (_, i) => ({ key: `r${i}`, startsAt: i === 10 ? 5 * H : i === 11 ? 60 * H : null }));
    const out = applyDateFloor(rows, now).map((r) => r.key);
    assert.equal(out.indexOf('r10'), FEED_DATE_FLOOR - 1, 'o iminente vai para a posição 8');
    assert.ok(out.indexOf('r11') > FEED_DATE_FLOOR, 'quem começa daqui a 60 h não sobe');
    const early = [{ key: 'x', startsAt: 2 * H }, ...rows.slice(0, 5)];
    assert.equal(applyDateFloor(early, now)[0]!.key, 'x', 'quem já está no topo continua');
  });
});

describe('Início por relevância', () => {
  async function setup() {
    const w = makeWorld();
    const u = await w.signUpMany('ana', 'bia', 'caio', 'duda');
    const [ana, bia, caio, duda] = [u['ana']!, u['bia']!, u['caio']!, u['duda']!];
    for (const f of [bia, caio, duda]) await w.core.follows.follow(ana, f);
    await w.core.follows.follow(bia, ana);
    return { w, ana, bia, caio, duda };
  }
  const post = (w: Awaited<ReturnType<typeof setup>>['w'], who: string, caption: string) => w.core.posts.create(who, { placeName: 'Bar do Zé', caption, images: [JPEG] });
  const order = async (w: Awaited<ReturnType<typeof setup>>['w'], who: string, rank: boolean, personalize = true) =>
    (await w.core.posts.feed(who, {}, { rank, personalize })).items.map((i) => ('type' in i ? i.id : i.caption));

  it('sem relevância continua por data; com relevância, o post de um amigo próximo bem curtido passa o mais novo de quem ela não conhece bem', async () => {
    const { w, ana, bia, caio, duda } = await setup();
    const old = await post(w, bia, 'da bia');
    w.clock.tick(3 * 3_600_000);
    await post(w, caio, 'do caio');
    w.clock.tick(3_600_000);
    await post(w, duda, 'da duda');
    // ana é próxima da bia: curte e comenta o que ela posta; o post da bia também é curtido por outros.
    await w.core.posts.like(ana, old.id);
    await w.core.posts.addComment(ana, old.id, 'top');
    await w.core.posts.like(caio, old.id);
    await w.core.posts.like(duda, old.id);
    assert.deepEqual(await order(w, ana, false), ['da duda', 'do caio', 'da bia'], 'por data');
    const ranked = await order(w, ana, true);
    assert.equal(ranked[0], 'da bia', 'afinidade e engajamento vencem 4 horas de diferença');
    assert.equal(ranked.length, 3, 'nada some, só muda a ordem');
  });

  it('sem personalizar, só relação e novidade: a curtida dela não conta como afinidade', async () => {
    const { w, ana, bia, duda } = await setup();
    const old = await post(w, bia, 'da bia');
    w.clock.tick(2 * 86_400_000);
    await post(w, duda, 'da duda');
    await w.core.posts.like(ana, old.id);
    await w.core.posts.addComment(ana, old.id, 'top');
    const r = await order(w, ana, true, false);
    assert.equal(r[0], 'da duda', 'a diferença de 2 dias pesa mais que a relação (bia é amiga)');
  });

  it('paginação por relevância não repete nem perde itens', async () => {
    const { w, ana, bia, caio, duda } = await setup();
    for (let i = 0; i < 5; i++) {
      await post(w, [bia, caio, duda][i % 3]!, `p${i}`);
      w.clock.tick(60_000);
    }
    const p1 = await w.core.posts.feed(ana, { limit: 2, offset: 0 }, { rank: true });
    const p2 = await w.core.posts.feed(ana, { limit: 2, offset: 2 }, { rank: true });
    const p3 = await w.core.posts.feed(ana, { limit: 2, offset: 4 }, { rank: true });
    const all = [...p1.items, ...p2.items, ...p3.items].map((i) => i.id);
    assert.equal(new Set(all).size, 5);
    assert.equal(p3.hasMore, false);
  });
});
