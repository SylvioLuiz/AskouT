import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays, creditOutcomes } from './feed-poll-service.ts';
import { commonest, interleave, neighborhoodOfAddress } from './feed-fill-service.ts';
import { makeWorld } from './testing/world.ts';
import type { BlogPostRecord } from './blog-ports.ts';
import type { Actor, PlaceEventRecord, VenueRecord } from './types.ts';

const ADMIN: Actor = { userId: 'admin', role: 'ADMIN' } as Actor;
const SP = { lat: -23.561, lng: -46.691 };
const DAY = 86_400_000;

async function withPolls(n = 2) {
  const w = makeWorld();
  for (let i = 1; i <= n; i += 1) await w.core.feedPolls.create(ADMIN, { question: `Pergunta número ${i}?`, options: ['Bar', 'Show', 'Sofá'] });
  return w;
}

describe('enquete do dia', () => {
  it('saem três por dia, só quando alguém abre o app, e a fila acaba', async () => {
    const w = await withPolls(5);
    const { ana } = await w.signUpMany('ana');
    let view = await w.core.feedPolls.adminList(ADMIN);
    assert.deepEqual(view.polls.map((p) => p.day), [view.today, view.today, view.today, addDays(view.today, 1), addDays(view.today, 1)]);
    const first = await w.core.feedPolls.today(ana);
    assert.deepEqual(first.map((p) => p.question), ['Pergunta número 1?', 'Pergunta número 2?', 'Pergunta número 3?']);
    assert.deepEqual((await w.core.feedPolls.today(ana)).map((p) => p.id), first.map((p) => p.id));
    view = await w.core.feedPolls.adminList(ADMIN);
    assert.deepEqual(view.polls.map((p) => p.status), ['TODAY', 'TODAY', 'TODAY', 'QUEUED', 'QUEUED']);
    // Três dias sem ninguém não gastam enquete; fila curta, sai o que houver.
    w.clock.tick(3 * DAY);
    assert.deepEqual((await w.core.feedPolls.today(ana)).map((p) => p.question), ['Pergunta número 4?', 'Pergunta número 5?']);
    await assert.rejects(w.core.feedPolls.vote(ana, first[0]!.id, { option: '1' }), /encerrou/);
    // Enquete nova no meio do dia ocupa a vaga livre.
    await w.core.feedPolls.create(ADMIN, { question: 'Pergunta número 6?', options: ['Sim', 'Não'] });
    assert.equal((await w.core.feedPolls.today(ana)).length, 3);
    w.clock.tick(DAY);
    assert.deepEqual(await w.core.feedPolls.today(ana), []);
  });

  it('sugere só quem votou igual e é de região próxima', async () => {
    const w = await withPolls();
    const u = await w.signUpMany('ana', 'bia', 'caio', 'davi', 'edu', 'fabi');
    const poll = (await w.core.feedPolls.today(u.ana))[0]!;
    const vote = (id: string, option: string, at?: { lat: number; lng: number }) => w.core.feedPolls.vote(id, poll.id, { option, ...at });
    await vote(u.bia, '1', { lat: -23.6, lng: -46.65 }); // igual e perto
    await vote(u.caio, '2', SP); // perto, voto diferente
    await vote(u.davi, '1', { lat: -23.96, lng: -46.33 }); // igual, em Santos
    await vote(u.edu, '1'); // igual, sem localização
    await vote(u.fabi, '1', SP);
    await w.core.blocks.block(u.fabi, u.ana);
    const mine = await vote(u.ana, '1', SP);
    assert.deepEqual(mine.people.map((p) => p.username), ['bia']);
    assert.equal(mine.mine, '1');
    // 6 votos: já dá para mostrar a porcentagem.
    assert.equal(mine.options[0]?.percent, 83);
    // Trocar o voto troca as pessoas.
    assert.deepEqual((await vote(u.ana, '2', SP)).people.map((p) => p.username), ['caio']);
    // Só a região aproximada fica guardada.
    const stored = await w.feedPolls.findVote(poll.id, u.ana);
    assert.deepEqual([stored?.latCell, stored?.lngCell], [-236, -467]);
  });

  it('sem localização o voto conta, não sugere ninguém e não mostra porcentagem com poucos votos', async () => {
    const w = await withPolls();
    const u = await w.signUpMany('ana', 'bia');
    const poll = (await w.core.feedPolls.today(u.ana))[0]!;
    await w.core.feedPolls.vote(u.bia, poll.id, { option: '1', ...SP });
    const mine = await w.core.feedPolls.vote(u.ana, poll.id, { option: '1' });
    assert.deepEqual([mine.located, mine.people.length, mine.options[0]?.percent], [false, 0, null]);
    await assert.rejects(w.core.feedPolls.vote(u.ana, poll.id, { option: '9' }));
    await assert.rejects(w.core.feedPolls.vote(u.ana, poll.id, { option: '1', lat: 1 }));
  });

  it('a região do voto some depois de 7 dias', async () => {
    const w = await withPolls(4);
    const { ana } = await w.signUpMany('ana');
    const poll = (await w.core.feedPolls.today(ana))[0]!;
    await w.core.feedPolls.vote(ana, poll.id, { option: '1', ...SP });
    w.clock.tick(8 * DAY);
    const next = (await w.core.feedPolls.today(ana))[0]!;
    await w.core.feedPolls.vote(ana, next.id, { option: '1', ...SP });
    assert.equal((await w.feedPolls.findVote(poll.id, ana))?.latCell, null);
    assert.equal((await w.feedPolls.findVote(poll.id, ana))?.option, '1');
  });

  it('a gestão vê as amizades que surgiram da enquete', async () => {
    const w = await withPolls();
    const u = await w.signUpMany('ana', 'bia', 'caio');
    // Já eram amigos antes: não conta.
    await w.core.follows.follow(u.ana, u.caio);
    await w.core.follows.follow(u.caio, u.ana);
    const poll = (await w.core.feedPolls.today(u.ana))[0]!;
    for (const id of [u.caio, u.bia, u.ana]) await w.core.feedPolls.vote(id, poll.id, { option: '1', ...SP });
    w.clock.tick(60_000);
    await w.core.follows.follow(u.ana, u.bia);
    let view = await w.core.feedPolls.adminList(ADMIN);
    assert.deepEqual([view.polls[0]?.follows, view.friendships.total], [1, 0]);
    await w.core.follows.follow(u.bia, u.ana);
    view = await w.core.feedPolls.adminList(ADMIN);
    assert.equal(view.friendships.total, 1);
    assert.deepEqual([...view.friendships.recent[0]!.people].sort(), ['ana', 'bia']);
    assert.equal(view.polls[0]?.friendships, 1);
    await assert.rejects(w.core.feedPolls.adminList({ userId: u.ana, role: 'USER' } as Actor));
  });

  it('dá o crédito à última enquete antes da amizade e conta o par uma vez', () => {
    const at = (d: number) => new Date(d * DAY);
    const base = { userId: 'a', suggestedId: 'b', accepted: true, followedAt: at(3), followedBackAt: at(4) };
    const rows = [
      { ...base, pollId: 'p1', shownAt: at(1) },
      { ...base, pollId: 'p2', shownAt: at(2) },
      { ...base, pollId: 'p2', userId: 'b', suggestedId: 'a', followedAt: at(4), followedBackAt: at(3), shownAt: at(2) },
      { ...base, pollId: 'p1', userId: 'a', suggestedId: 'c', followedBackAt: at(30), shownAt: at(1) },
    ];
    assert.deepEqual(creditOutcomes(rows).friendships.map((f) => f.pollId), ['p2']);
  });

  it('gestão: ordem da fila, edição e o que já saiu não muda', async () => {
    const w = await withPolls(5);
    const { ana } = await w.signUpMany('ana');
    let v = await w.core.feedPolls.adminList(ADMIN);
    v = await w.core.feedPolls.move(ADMIN, v.polls[2]!.id, 'up');
    assert.deepEqual(v.polls.slice(0, 3).map((p) => p.question), ['Pergunta número 1?', 'Pergunta número 3?', 'Pergunta número 2?']);
    v = await w.core.feedPolls.update(ADMIN, v.polls[1]!.id, { question: 'Outra pergunta?', options: ['Sim', 'Não'] });
    assert.equal(v.polls[1]?.options.length, 2);
    await w.core.feedPolls.today(ana);
    await assert.rejects(w.core.feedPolls.remove(ADMIN, v.polls[0]!.id), /já foi publicada/);
    v = await w.core.feedPolls.remove(ADMIN, v.polls[4]!.id);
    assert.deepEqual(v.polls.map((p) => p.status), ['TODAY', 'TODAY', 'TODAY', 'QUEUED']);
    assert.deepEqual(v.polls.slice(0, 3).map((p) => p.question), ['Pergunta número 1?', 'Outra pergunta?', 'Pergunta número 2?']);
    await assert.rejects(w.core.feedPolls.create(ADMIN, { question: 'Repetida?', options: ['Sim', 'sim'] }));
    await assert.rejects(w.core.feedPolls.create(ADMIN, { question: 'Uma só?', options: ['Sim'] }));
  });
});

describe('posts automáticos no feed', () => {
  it('acha o bairro nos formatos de endereço que usamos', () => {
    assert.equal(neighborhoodOfAddress('R. dos Pinheiros, 10 - Pinheiros, São Paulo - SP, 05422-000, Brasil'), 'Pinheiros');
    assert.equal(neighborhoodOfAddress('Rua Augusta, 657 - Consolação - São Paulo - SP'), 'Consolação');
    assert.equal(neighborhoodOfAddress('Rua Augusta - São Paulo - SP'), undefined);
    assert.equal(neighborhoodOfAddress('Rua Augusta, 657, São Paulo - SP'), undefined);
    assert.equal(neighborhoodOfAddress(null), undefined);
    assert.equal(commonest(['A', undefined, 'B', 'B']), 'B');
  });

  async function region(events: number) {
    const w = await withPolls(1);
    const { ana } = await w.signUpMany('ana');
    const now = w.clock.now();
    const venue = { id: 'v1', name: 'Bar do Zé', address: 'Rua A, 1 - Pinheiros, São Paulo - SP', category: 'Bar', ...SP, isSample: false, coverUrl: 'https://img.exemplo/x.jpg', logoUrl: null, ownerId: null } as VenueRecord;
    w.places.venues.set(venue.id, venue);
    for (let i = 0; i < events; i += 1) {
      w.places.events.set(`e${i}`, { id: `e${i}`, venueId: 'v1', title: `Festa ${i}`, startsAt: new Date(now.getTime() + DAY), endsAt: new Date(now.getTime() + DAY + 3_600_000), isFree: true, kind: 'SHOW', tags: [], status: 'PUBLISHED' } as unknown as PlaceEventRecord);
    }
    const post = { id: 'b1', slug: 'festival', title: 'Festival anuncia datas', summary: 'Resumo', body: '', sources: [], angle: null, status: 'PUBLISHED', pitch: null, snoozedUntil: null, aiModel: null, createdById: null, createdAt: now, updatedAt: now, publishedAt: now } satisfies BlogPostRecord;
    await w.blogPosts.create(post);
    return { w, ana };
  }

  it('região com poucos eventos: convite, enquete, lugar e notícia, nesta ordem', async () => {
    const { w, ana } = await region(2);
    const r = await w.core.feedFill.fill(ana, { lat: String(SP.lat), lng: String(SP.lng) });
    assert.equal(r.enough, false);
    assert.deepEqual(r.items.map((i) => i.type), ['INVITE', 'POLL', 'VENUE', 'NEWS']);
    assert.deepEqual(r.items[0], { type: 'INVITE', area: { name: 'Pinheiros', address: 'São Paulo - SP' } });
    assert.equal(r.items[3]?.type === 'NEWS' && r.items[3].news.url, 'https://site.exemplo.com/blog/festival/');
    // Quem já segue o local não recebe ele como novidade.
    await w.places.followVenue(ana, 'v1', w.clock.now());
    assert.deepEqual((await w.core.feedFill.fill(ana, SP)).items.map((i) => i.type), ['INVITE', 'POLL', 'NEWS']);
  });

  it('as enquetes do dia vêm intercaladas com os outros posts automáticos', async () => {
    const { w, ana } = await region(2);
    for (const n of [2, 3]) await w.core.feedPolls.create(ADMIN, { question: `Pergunta número ${n}?`, options: ['Sim', 'Não'] });
    const r = await w.core.feedFill.fill(ana, SP);
    assert.deepEqual(r.items.map((i) => i.type), ['INVITE', 'POLL', 'VENUE', 'POLL', 'NEWS', 'POLL']);
    assert.deepEqual(interleave<string | number>(['a'], [1, 2, 3]), ['a', 1, 2, 3]);
  });

  it('com eventos suficientes, só as enquetes continuam', async () => {
    const { w, ana } = await region(12);
    const r = await w.core.feedFill.fill(ana, SP);
    assert.deepEqual([r.enough, r.items.map((i) => i.type)], [true, ['POLL']]);
  });

  it('sem localização: convite sem bairro e nenhum lugar; notícia velha não volta', async () => {
    const { w, ana } = await region(0);
    w.clock.tick(20 * DAY);
    const r = await w.core.feedFill.fill(ana);
    assert.deepEqual(r.items.map((i) => i.type), ['INVITE', 'POLL']);
    await assert.rejects(w.core.feedFill.fill(ana, { lat: 1 }));
  });
});
