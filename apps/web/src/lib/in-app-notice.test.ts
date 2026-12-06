import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatBaseline, freshBellNotices, freshChatNotices } from './in-app-notice.ts';
import type { ConversationItem, NotificationItem } from './types.ts';

const note = (id: string, extra: Partial<NotificationItem> = {}): NotificationItem => ({ id, type: 'POST_LIKE', title: `t${id}`, body: 'b', url: '/posts/1', read: false, createdAt: '2026-12-06T10:00:00Z', actor: null, ...extra });

test('sino: só o que chegou depois, não lido, fora da tela aberta e sem os que têm aviso próprio', () => {
  const seen = new Set(['1']);
  const out = freshBellNotices(seen, [note('5', { type: 'MESSAGE' }), note('4', { read: true }), note('3', { url: '/agenda?x=1' }), note('2'), note('1')], '/agenda');
  assert.deepEqual(out.map((n) => n.key), ['n:2']);
  assert.deepEqual(freshBellNotices(seen, [note('2')], '/'), []); // já visto não repete
});

const conv = (id: string, messageId: string, extra: Partial<ConversationItem> = {}): ConversationItem =>
  ({ id, type: 'DIRECT', other: { userId: 'u', username: 'bia', displayName: 'Bia', avatarUrl: null }, name: null, imageUrl: null, memberCount: 2, lastMessage: { id: messageId, mine: false } as ConversationItem['lastMessage'], unread: 1, canSend: true, pinned: false, muted: false, ...extra }) as ConversationItem;

test('conversas: mensagem nova avisa; minha, silenciada, solicitação e a conversa aberta não', () => {
  const last = chatBaseline([conv('a', 'm1'), conv('b', 'm1'), conv('c', 'm1'), conv('d', 'm1')]);
  const items = [conv('a', 'm2'), conv('b', 'm2', { muted: true }), conv('c', 'm2', { lastMessage: { id: 'm2', mine: true } as ConversationItem['lastMessage'] }), conv('d', 'm2'), conv('e', 'm1'), conv('f', 'm1', { request: 'INCOMING' })];
  const out = freshChatNotices(last, items, '/conversas/d', () => 'oi');
  assert.deepEqual(out.map((n) => n.url), ['/conversas/a', '/conversas/e']);
  assert.equal(out[0]!.title, 'Bia');
  assert.deepEqual(freshChatNotices(last, items, '/', () => 'oi'), []);
});
