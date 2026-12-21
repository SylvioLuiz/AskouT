import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupNotifications, groupText, pluralizeVerbPhrase } from './notification-groups.ts';
import type { NotificationItem } from './types.ts';

let seq = 0;
function n(partial: Partial<Omit<NotificationItem, 'actor'>> & { actor?: string | null }): NotificationItem {
  seq += 1;
  const { actor, ...rest } = partial;
  return {
    id: `n${seq}`,
    type: 'POST_LIKE',
    title: `${actor ?? 'Alguém'} curtiu seu post`,
    body: 'Toque para ver',
    url: '/posts/p1',
    read: false,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 100 - seq)).toISOString(),
    actor: actor ? { userId: `u-${actor}`, username: actor, avatarUrl: null } : null,
    ...rest,
  };
}

test('junta curtidas do mesmo post e mantém o lugar do aviso mais novo', () => {
  const items = [n({ actor: 'ana' }), n({ actor: 'caio', type: 'FOLLOW_NEW', title: 'caio começou a seguir você', url: '/u/caio' }), n({ actor: 'bia' }), n({ actor: 'duda' })];
  const groups = groupNotifications(items);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0]?.items.map((i) => i.actor?.username), ['ana', 'bia', 'duda']);
  assert.equal(groupText(groups[0]!).title, 'ana, bia e mais 1 pessoa curtiram seu post');
  assert.equal(groupText(groups[1]!).title, 'caio começou a seguir você');
});

test('posts diferentes e frases diferentes não se juntam', () => {
  const items = [n({ actor: 'ana' }), n({ actor: 'bia', url: '/posts/p2' }), n({ actor: 'caio', type: 'POST_COMMENT', title: 'caio comentou no seu post', url: '/posts/p1?comentarios=1' }), n({ actor: 'duda', type: 'POST_COMMENT', title: 'duda mencionou você num comentário', url: '/posts/p1?comentarios=1' })];
  assert.equal(groupNotifications(items).length, 4);
});

test('novos seguidores se juntam mesmo com perfis diferentes', () => {
  const items = ['ana', 'bia', 'caio', 'duda'].map((who) => n({ actor: who, type: 'FOLLOW_NEW', title: `${who} começou a seguir você`, url: `/u/${who}` }));
  const groups = groupNotifications(items);
  assert.equal(groups.length, 1);
  assert.equal(groupText(groups[0]!).title, 'ana, bia e mais 2 pessoas começaram a seguir você');
});

test('marcações nunca se juntam', () => {
  const items = [n({ actor: 'ana', type: 'POST_TAG', title: 'ana marcou você' }), n({ actor: 'bia', type: 'POST_TAG', title: 'bia marcou você' })];
  assert.equal(groupNotifications(items).length, 2);
});

test('a mesma pessoa várias vezes mantém o título do aviso mais novo', () => {
  const items = [n({ actor: 'ana', type: 'POST_COMMENT', title: 'ana comentou no seu post', body: 'oi' }), n({ actor: 'ana', type: 'POST_COMMENT', title: 'ana comentou no seu post', body: 'tchau' })];
  const groups = groupNotifications(items);
  assert.equal(groups.length, 1);
  assert.equal(groupText(groups[0]!).title, 'ana comentou no seu post');
});

test('duas pessoas: "a e b"', () => {
  const groups = groupNotifications([n({ actor: 'ana', type: 'MEETUP_ACCEPTED', title: 'Pizza', body: 'ana vai ao encontro' }), n({ actor: 'bia', type: 'MEETUP_ACCEPTED', title: 'Pizza', body: 'bia vai ao encontro' })]);
  assert.equal(groups.length, 1);
  // nome no texto, não no título: junta os nomes no texto
  assert.deepEqual(groupText(groups[0]!), { title: 'Pizza', body: 'ana e bia vão ao encontro' });
  const likes = groupNotifications([n({ actor: 'ana' }), n({ actor: 'bia' })]);
  assert.equal(groupText(likes[0]!).title, 'ana e bia curtiram seu post');
});

test('verbos no plural', () => {
  assert.equal(pluralizeVerbPhrase('curtiu sua foto'), 'curtiram sua foto');
  assert.equal(pluralizeVerbPhrase('comentou no seu post'), 'comentaram no seu post');
  assert.equal(pluralizeVerbPhrase('respondeu seu comentário'), 'responderam seu comentário');
  assert.equal(pluralizeVerbPhrase('vai ao encontro'), 'vão ao encontro');
  assert.equal(pluralizeVerbPhrase('xyz algo'), null);
});

test('"ligou o NOW" só se junta com quem esteve com o NOW ligado ao mesmo tempo', () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 1, h, m)).toISOString();
  const on = (who: string, from: string, until: string | null) =>
    n({ actor: who, type: 'FLASH_INVITE', title: `${who} ligou o NOW`, body: 'Tá livre agora. Bora sair?', url: '/now', createdAt: from, nowPeriod: until ? { from, until } : null });
  const items = [
    on('ana', at(22), at(23)), // cruza com a bia
    on('bia', at(21), at(22, 30)),
    on('caio', at(18), at(19)), // sozinho: ninguém ligado entre 18h e 19h
    on('duda', at(12), at(14)), // cruza com o edu (encosta no fim)
    on('edu', at(11), at(12)),
    on('fabi', at(9), null), // aviso antigo, sem período
    on('gabi', at(8, 30), at(10)),
  ];
  const groups = groupNotifications(items);
  assert.deepEqual(
    groups.map((g) => g.items.map((i) => i.actor?.username)),
    [['ana', 'bia'], ['caio'], ['duda', 'edu'], ['fabi'], ['gabi']],
  );
  assert.equal(new Set(groups.map((g) => g.key)).size, groups.length, 'cada linha tem chave própria');
  assert.equal(groupText(groups[0]!).title, 'ana e bia ligaram o NOW');
});
