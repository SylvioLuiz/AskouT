import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allDeletable, copyText, dayLabel, dayPillLabel, firstUnreadId, filterConversations, inConversationTab, unreadInTab, formatDistances, formatWhen, listTimeLabel, mergeMessages, mergeStableMessages, previewOf, replyPreview, selectable, toCard } from './chat.ts';
import { fitWithin, mediaKind, mediaProblem, typingLabel } from './chat-media.ts';
import type { ChatMessage, ConversationItem, SuggestionItem } from './types.ts';

const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m);
const iso = (d: Date) => d.toISOString();
const NOW = at(13, 18, 0);

test('formatWhen: agora, hoje, amanhã, sem horário', () => {
  assert.equal(formatWhen(iso(at(13, 17, 0)), iso(at(13, 21, 30)), NOW), 'Até 21:30');
  assert.equal(formatWhen(iso(at(13, 17, 0)), null, NOW), 'Agora');
  assert.equal(formatWhen(iso(at(13, 20, 15)), iso(at(13, 23, 0)), NOW), 'Hoje às 20:15 até 23:00');
  assert.equal(formatWhen(iso(at(14, 9, 0)), null, NOW), 'Amanhã às 09:00');
  assert.equal(formatWhen(iso(at(13, 22, 0)), iso(at(14, 2, 0)), NOW), 'Hoje às 22:00 até 02:00');
  assert.match(formatWhen(iso(at(13, 20, 0)), iso(at(16, 12, 0)), NOW), /^Hoje às 20:00 até 16 de out\. às 12:00$/);
  assert.match(formatWhen(iso(at(13, 17, 0)), iso(at(15, 10, 0)), NOW), /^Até 15 de out\. às 10:00$/);
  assert.equal(formatWhen(iso(at(13, 17, 0)), iso(at(14, 1, 0)), NOW), 'Até 01:00');
  assert.equal(formatWhen(null, null, NOW), 'Horário não informado');
  assert.equal(formatWhen('lixo', null, NOW), 'Horário não informado');
});

test('dayLabel e listTimeLabel', () => {
  assert.equal(dayLabel(iso(at(13, 9)), NOW), 'Hoje');
  assert.equal(dayLabel(iso(at(12, 23, 59)), NOW), 'Ontem');
  assert.match(dayLabel(iso(at(1, 9)), NOW), /out/);
  assert.equal(listTimeLabel(iso(at(13, 9, 5)), NOW), '09:05');
  assert.equal(listTimeLabel(iso(at(12, 9, 5)), NOW), 'Ontem');
  assert.equal(dayLabel('lixo', NOW), '');
});

const item: SuggestionItem = { key: 'osm:node/1', source: 'OSM', title: 'Bar', venueName: 'Bar', category: 'bar', startsAt: null, endsAt: null, sample: false, lat: -23.5, lng: -46.6, rating: null, ratingCount: null, photoPath: null, photoAuthor: null, mapsUri: null, distanceFromMeM: 1240, distanceFromThemM: 830, distanceFromMidM: 100 };

test('previewOf: encontro e mensagem de grupo', () => {
  assert.equal(previewOf(msg('a', '2026-10-13T10:00:00Z', { kind: 'MEETUP', body: 'Encontro: Show', mine: true })), 'Você: Encontro: Show');
  assert.equal(previewOf(msg('b', '2026-10-13T10:00:00Z', { body: 'oi gente', senderName: 'Bia' })), 'Bia: oi gente');
  assert.equal(previewOf(msg('c', '2026-10-13T10:00:00Z', { body: 'oi', mine: true, senderName: 'Ana' })), 'Você: oi');
});

test('formatDistances usa o nome da outra pessoa', () => {
  assert.equal(formatDistances(item, 'Bia'), 'a 1,2 km de você · 850 m de Bia');
});

test('toCard leva só os campos do cartão', () => {
  const card = toCard(item);
  assert.deepEqual(Object.keys(card).sort(), ['endsAt', 'externalId', 'lat', 'lng', 'sample', 'source', 'startsAt', 'title', 'venueName']);
  assert.equal(card.externalId, 'osm:node/1');
});

const msg = (id: string, createdAt: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, senderId: 'u', mine: false, senderName: null, kind: 'TEXT', body: id, suggestion: null, audio: null, meetup: null, response: null, respondedAt: null, distances: null, deleted: false, replyTo: null, reactions: [], createdAt, ...extra }) as ChatMessage;

test('mergeMessages: sem repetir, em ordem, a versão mais nova vence', () => {
  const a = [msg('1', '2026-10-13T10:00:00.000Z'), msg('2', '2026-10-13T10:01:00.000Z')];
  const b = [msg('2', '2026-10-13T10:01:00.000Z', { body: 'novo' }), msg('3', '2026-10-13T10:02:00.000Z')];
  const merged = mergeMessages(a, b);
  assert.deepEqual(merged.map((m) => m.id), ['1', '2', '3']);
  assert.equal(merged[1]!.body, 'novo');
});

test('mergeStableMessages: devolve a mesma lista quando nada mudou e uma nova quando algo mudou', () => {
  const a = [msg('1', '2026-10-13T10:00:00.000Z'), msg('2', '2026-10-13T10:01:00.000Z')];
  const same = [msg('1', '2026-10-13T10:00:00.000Z'), msg('2', '2026-10-13T10:01:00.000Z')];
  assert.equal(mergeStableMessages(a, same), a);
  const edited = mergeStableMessages(a, [msg('2', '2026-10-13T10:01:00.000Z', { body: 'novo' })]);
  assert.notEqual(edited, a);
  assert.equal(edited[0], a[0]);
  assert.equal(edited[1]!.body, 'novo');
  assert.equal(mergeStableMessages(a, [msg('3', '2026-10-13T10:02:00.000Z')]).length, 3);
});

test('previewOf', () => {
  assert.equal(previewOf(null), 'Nenhuma mensagem ainda');
  assert.equal(previewOf(msg('1', 'x', { body: 'oi\n  tudo?', mine: true })), 'Você: oi tudo?');
  assert.equal(previewOf(msg('2', 'x', { kind: 'SUGGESTION', suggestion: toCard(item) })), 'Sugeriu Bar');
});

import { formatRating, ratingLabel, sourceLabel, starPercent } from './chat.ts';

test('nota do Google: texto, rótulo acessível e estrelas em meias unidades', () => {
  assert.equal(formatRating(4.62), '4,6');
  assert.equal(formatRating(5), '5,0');
  assert.equal(ratingLabel(4.6, 321), 'Nota 4,6 de 5, 321 avaliações no Google');
  assert.equal(ratingLabel(4.6, 1), 'Nota 4,6 de 5, 1 avaliação no Google');
  assert.equal(ratingLabel(4.6, null), 'Nota 4,6 de 5 no Google');
  assert.equal(starPercent(4.6), 90);
  assert.equal(starPercent(4.2), 80);
  assert.equal(starPercent(9), 100);
  assert.equal(starPercent(-1), 0);
});

test('fonte', () => {
  assert.equal(sourceLabel('GOOGLE'), 'Local do Google');
});

test('previewOf: mensagem de voz mostra a duração', () => {
  const m = msg('a', '2026-10-14T10:00:00Z', { kind: 'AUDIO', body: 'Mensagem de voz', audio: { durationMs: 7400 }, mine: true });
  assert.equal(previewOf(m), 'Você: Mensagem de voz (0:07)');
  assert.equal(previewOf({ ...m, mine: false, senderName: 'Bia' }), 'Bia: Mensagem de voz (0:07)');
});

test('previewOf e replyPreview: apagada, foto e vídeo', () => {
  assert.equal(previewOf(msg('1', 'x', { deleted: true, mine: true })), 'Você: Mensagem apagada');
  assert.equal(previewOf(msg('2', 'x', { kind: 'IMAGE', senderName: 'Bia' })), 'Bia: Foto');
  assert.equal(previewOf(msg('3', 'x', { kind: 'VIDEO', mine: true })), 'Você: Vídeo');
  assert.equal(replyPreview(msg('4', 'x', { deleted: true })), 'Mensagem apagada');
  assert.equal(replyPreview(msg('5', 'x', { kind: 'IMAGE' })), 'Foto');
  assert.equal(replyPreview(msg('6', 'x', { body: 'a'.repeat(300) })).length, 100);
});

test('fitWithin reduz sem ampliar e mantém a proporção', () => {
  assert.deepEqual(fitWithin(4000, 2000, 1600), { width: 1600, height: 800 });
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(0, 10, 1600), { width: 0, height: 0 });
});

test('mediaProblem e mediaKind', () => {
  assert.equal(mediaProblem({ type: 'image/jpeg', size: 9_000_000 }), null);
  assert.equal(mediaProblem({ type: 'image/gif', size: 10 }) !== null, true);
  assert.equal(mediaProblem({ type: 'video/mp4', size: 21 * 1024 * 1024 }), null, 'vídeo de celular de 21 MB passa (antes o teto era 20 MB)');
  assert.equal(mediaProblem({ type: 'video/mp4', size: 61 * 1024 * 1024 }) !== null, true);
  assert.equal(mediaProblem({ type: 'video/mp4', size: 200 * 1024 * 1024 }, { canCompress: true }), null, 'com compressão, o vídeo grande é reduzido antes');
  assert.equal(mediaProblem({ type: 'video/mp4', size: 1024 }), null);
  assert.equal(mediaProblem({ type: 'application/pdf', size: 10 }) !== null, true);
  assert.equal(mediaProblem({ type: 'image/png', size: 0 }) !== null, true);
  assert.equal(mediaKind({ type: 'video/webm' }), 'VIDEO');
  assert.equal(mediaKind({ type: 'text/plain' }), null);
});

test('typingLabel', () => {
  assert.equal(typingLabel([]), '');
  assert.equal(typingLabel(['Bia']), 'Bia está digitando…');
  assert.equal(typingLabel(['Bia', 'Caio']), 'Bia e Caio estão digitando…');
  assert.equal(typingLabel(['a', 'b', 'c']), '3 pessoas estão digitando…');
});

test('filterConversations ignora acento e procura na última mensagem', () => {
  const conv = (id: string, name: string, last: string): ConversationItem => ({ id, type: 'GROUP', other: null, name, imageUrl: null, memberCount: 3, lastMessage: msg(id, 'x', { body: last }), unread: 0, canSend: true, pinned: false, muted: false });
  const items = [conv('1', 'Futebol de quinta', 'bora?'), conv('2', 'Família', 'almoço domingo')];
  assert.deepEqual(filterConversations(items, 'familia').map((c) => c.id), ['2']);
  assert.deepEqual(filterConversations(items, 'ALMOCO').map((c) => c.id), ['2']);
  assert.deepEqual(filterConversations(items, 'quinta bora').map((c) => c.id), ['1']);
  assert.equal(filterConversations(items, '  ').length, 2);
});

test('abas da lista: individuais (com local) e grupos', () => {
  const base = { other: null, name: 'x', imageUrl: null, memberCount: 2, lastMessage: null, canSend: true, pinned: false } as const;
  const items: ConversationItem[] = [
    { ...base, id: 'g1', type: 'GROUP', unread: 3, muted: false },
    { ...base, id: 'g2', type: 'GROUP', unread: 1, muted: true },
    { ...base, id: 'd1', type: 'DIRECT', unread: 2, muted: false },
    { ...base, id: 'v1', type: 'DIRECT', unread: 0, muted: false, venue: { id: 'l', name: 'Bar', logoUrl: null, role: 'CUSTOMER' } as ConversationItem['venue'] },
  ];
  assert.deepEqual(items.filter((c) => inConversationTab(c, 'direct')).map((c) => c.id), ['d1', 'v1']);
  assert.deepEqual(items.filter((c) => inConversationTab(c, 'group')).map((c) => c.id), ['g1', 'g2']);
  assert.equal(items.filter((c) => inConversationTab(c, 'all')).length, 4);
  assert.equal(unreadInTab(items, 'all'), 2);
  assert.equal(unreadInTab(items, 'group'), 1);
  assert.equal(unreadInTab(items, 'direct'), 1);
});

test('puxar para responder: curva de borracha e ponto de disparo', async () => {
  const { rubberOffset, swipeTriggered } = await import('./swipe.ts');
  assert.equal(rubberOffset(-20), 0);
  assert.equal(rubberOffset(0), 0);
  assert.ok(rubberOffset(30) > 20 && rubberOffset(30) < 30);
  assert.ok(rubberOffset(2000) < 96);
  assert.equal(swipeTriggered(rubberOffset(20)), false);
  assert.equal(swipeTriggered(rubberOffset(120)), true);
});

test('selecionar várias: copiar e apagar', () => {
  const a = msg('1', '2026-10-14T13:00:00Z', { body: 'oi', mine: true });
  const b = msg('2', '2026-10-14T13:01:00Z', { body: 'tudo bem?', senderName: 'Bia' });
  const foto = msg('3', '2026-10-14T13:02:00Z', { kind: 'IMAGE', mine: true });
  assert.equal(copyText([a]), 'oi');
  assert.match(copyText([a, b]), /^\[\d\d:\d\d\] Você: oi\n\[\d\d:\d\d\] Bia: tudo bem\?$/);
  assert.match(copyText([a, foto]), /Você: oi$/);
  assert.equal(copyText([foto]), '');
  assert.equal(allDeletable([a, foto]), true);
  assert.equal(allDeletable([a, b]), false);
  assert.equal(allDeletable([]), false);
  assert.equal(allDeletable([msg('4', 'x', { mine: true, deleted: true })]), false);
  assert.equal(selectable(msg('5', 'x', { kind: 'SYSTEM' })), false);
  assert.equal(selectable(a), true);
});

import { breakLabel, groupAlbums, isDoubleTap, runPositions, seenLabel, timeBreak } from './chat.ts';
import type { ChatMemberRead } from './types.ts';

test('blocos de balões: mesma pessoa e perto no tempo ficam juntos', () => {
  const list = [
    msg('a', iso(at(13, 10, 0)), { senderId: 'x' }),
    msg('b', iso(at(13, 10, 1)), { senderId: 'x' }),
    msg('c', iso(at(13, 10, 2)), { senderId: 'x' }),
    msg('d', iso(at(13, 10, 3)), { senderId: 'y' }),
    msg('e', iso(at(13, 10, 20)), { senderId: 'y' }),
    msg('f', iso(at(13, 12, 0)), { senderId: 'y' }),
    msg('g', iso(at(13, 12, 1)), { senderId: 'y', kind: 'SYSTEM' }),
  ];
  assert.deepEqual(runPositions(list), ['first', 'middle', 'last', 'single', 'single', 'single', 'single']);
});

test('hora no meio da conversa: começo, dia novo ou mais de 1 h', () => {
  assert.equal(timeBreak(undefined, msg('a', iso(at(13, 10)))), true);
  assert.equal(timeBreak(msg('a', iso(at(13, 10))), msg('b', iso(at(13, 10, 59)))), false);
  assert.equal(timeBreak(msg('a', iso(at(13, 10))), msg('b', iso(at(13, 11, 1)))), true);
  assert.equal(timeBreak(msg('a', iso(at(12, 23, 50))), msg('b', iso(at(13, 0, 5)))), true);
  assert.equal(breakLabel(iso(at(13, 9, 5)), NOW), 'Hoje 09:05');
});

test('fotos seguidas da mesma pessoa viram grade', () => {
  const img = (id: string, min: number, extra: Partial<ChatMessage> = {}) => msg(id, iso(at(13, 10, min)), { kind: 'IMAGE', senderId: 'x', ...extra });
  const groups = groupAlbums([img('a', 0), img('b', 0), img('c', 1), msg('t', iso(at(13, 10, 1)), { senderId: 'x' }), img('d', 2), img('e', 2, { senderId: 'y' }), img('f', 9, { senderId: 'y' })]);
  assert.deepEqual(groups.map((g) => g.map((m) => m.id)), [['a', 'b', 'c'], ['t'], ['d'], ['e'], ['f']]);
  const reacted = groupAlbums([img('a', 0), img('b', 0, { reactions: [{ emoji: '❤️', count: 1, mine: true, people: [] }] })]);
  assert.equal(reacted.length, 2);
});

test('visto: só na sua última mensagem e depois que leram', () => {
  const member = (name: string, readAt: Date | null): ChatMemberRead => ({ profile: { userId: name, username: name, displayName: `${name} Silva`, avatarUrl: null, isPrivate: false }, readAt: readAt ? iso(readAt) : null });
  const mine = [msg('a', iso(at(13, 10)), { senderId: 'x' }), msg('b', iso(at(13, 11)), { mine: true, senderId: 'me' })];
  assert.equal(seenLabel(mine, [member('Bia', null)], false), null);
  assert.equal(seenLabel(mine, [member('Bia', at(13, 10, 30))], false), null);
  assert.equal(seenLabel(mine, [member('Bia', at(13, 11, 5))], false), 'Visto');
  assert.equal(seenLabel([...mine, msg('c', iso(at(13, 12)), { senderId: 'x' })], [member('Bia', at(13, 12))], false), null);
  const late = at(13, 12);
  assert.equal(seenLabel(mine, [member('Bia', late), member('Caio', null)], true), 'Visto por Bia');
  assert.equal(seenLabel(mine, [member('Bia', late), member('Caio', late), member('Dani', null)], true), 'Visto por Bia e Caio');
  assert.equal(seenLabel(mine, [member('Bia', late), member('Caio', late)], true), 'Visto por todos');
});

test('toque duplo: rápido e no mesmo lugar', () => {
  assert.equal(isDoubleTap(undefined, { at: 0, x: 0, y: 0 }), false);
  assert.equal(isDoubleTap({ at: 0, x: 10, y: 10 }, { at: 250, x: 14, y: 12 }), true);
  assert.equal(isDoubleTap({ at: 0, x: 10, y: 10 }, { at: 400, x: 10, y: 10 }), false);
  assert.equal(isDoubleTap({ at: 0, x: 10, y: 10 }, { at: 100, x: 80, y: 10 }), false);
});

import { firstEmoji } from './chat-media.ts';
test('primeiro emoji digitado no "+"', () => {
  assert.equal(firstEmoji('🔥 legal'), '🔥');
  assert.equal(firstEmoji('👍🏽'), '👍🏽');
  assert.equal(firstEmoji('❤️‍🔥'), '❤️‍🔥');
  assert.equal(firstEmoji('oi'), undefined);
  assert.equal(firstEmoji(''), undefined);
});

test('formatWhen: evento que já terminou não aparece como acontecendo agora', () => {
  assert.match(formatWhen(iso(at(10, 20, 0)), iso(at(11, 2, 0)), NOW), /^Aconteceu em 10 de out\.$/);
  assert.match(formatWhen(iso(at(11, 20, 0)), null, NOW), /^Aconteceu em 11 de out\.$/);
  assert.match(formatWhen("2024-11-26T23:00:00.000Z", "2024-11-27T03:00:00.000Z", NOW), /^Aconteceu em 26 de nov. de 2024$/);
});

test('firstUnreadId: primeira dos outros depois do que você leu (ignora as suas e as de sistema)', () => {
  const m = (id: string, mine: boolean, at: string, kind: 'TEXT' | 'SYSTEM' = 'TEXT') => ({ id, mine, kind, createdAt: at });
  const list = [m('a', false, '2026-11-20T10:00:00.000Z'), m('b', true, '2026-11-20T11:00:00.000Z'), m('s', false, '2026-11-20T11:30:00.000Z', 'SYSTEM'), m('c', false, '2026-11-20T12:00:00.000Z')];
  assert.equal(firstUnreadId(list, '2026-11-20T10:30:00.000Z'), 'c');
  assert.equal(firstUnreadId(list, '2026-11-20T12:00:00.000Z'), undefined);
  assert.equal(firstUnreadId(list, null), 'a');
  assert.equal(firstUnreadId(list, undefined), undefined);
});

test('dayPillLabel: hoje, ontem e data', () => {
  const now = new Date('2026-11-23T15:00:00-03:00');
  assert.equal(dayPillLabel('2026-11-23T09:00:00-03:00', now), 'Hoje');
  assert.equal(dayPillLabel('2026-11-22T23:00:00-03:00', now), 'Ontem');
  assert.match(dayPillLabel('2026-11-18T12:00:00-03:00', now), /18/);
});

test('copyText: na conversa 1 a 1 usa o nome da outra pessoa; arquivo entra pelo nome', () => {
  const base = { senderId: 'b', senderName: null, deleted: false, reactions: [], replyTo: null } as const;
  const m1 = { ...base, id: '1', mine: false, kind: 'TEXT', body: 'oi', createdAt: '2026-11-23T17:00:00.000Z' };
  const m2 = { ...base, id: '2', mine: false, kind: 'FILE', body: 'Ingresso.pdf', createdAt: '2026-11-23T17:01:00.000Z' };
  const text = copyText([m1, m2] as never, 'Bia Souza');
  assert.match(text, /\] Bia Souza: oi\n\[\d\d:\d\d\] Bia Souza: 📎 Ingresso\.pdf$/);
});

test('formatWhenCard: dia na primeira linha, horário na segunda (redondo abreviado, quebrado completo)', async () => {
  const { formatWhenCard } = await import('./chat.ts');
  const now = new Date(2026, 11, 3, 22, 0);
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  assert.deepEqual(formatWhenCard(at(4, 12), at(4, 16), now), { day: 'Amanhã', time: '12h às 16h' });
  assert.deepEqual(formatWhenCard(at(4, 13, 30), at(4, 17, 30), now), { day: 'Amanhã', time: '13:30 às 17:30' });
  assert.deepEqual(formatWhenCard(at(5, 12), at(5, 17, 30), now), { day: '5 de Dez', time: '12h às 17:30' });
  assert.deepEqual(formatWhenCard(at(3, 23), null, new Date(2026, 11, 3, 10, 0)), { day: 'Hoje, 3 de Dez', time: '23h' });
  assert.equal(formatWhenCard(null, null, now).time, '');
});

test('formatWhen: evento diário mostra só a sessão do dia', () => {
  // MIS: 18/11 14:00 até 18/12 20:00, todo dia das 14h às 20h.
  const from = new Date(2026, 10, 18, 14, 0).toISOString();
  const until = new Date(2026, 11, 18, 20, 0).toISOString();
  assert.match(formatWhen(from, until, new Date(2026, 11, 6, 10, 0)), /^Hoje às 14:00 até 20:00$/);
  assert.match(formatWhen(from, until, new Date(2026, 11, 6, 15, 0)), /^Até 20:00$/);
  assert.match(formatWhen(from, until, new Date(2026, 11, 6, 21, 0)), /^Amanhã às 14:00 até 20:00$/);
  assert.match(formatWhen(from, until, new Date(2026, 11, 19, 10, 0)), /^Aconteceu em/);
});
