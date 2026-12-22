import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extraMeetupCount, groupMeetupsByEvent, meetupEventKey } from './meetup-list.ts';
import type { MeetupView } from './types.ts';

function m(id: string, over: Partial<MeetupView> = {}): MeetupView {
  return {
    id,
    title: 'Samba no parque',
    startsAt: '2026-12-27T20:00:00.000Z',
    endsAt: '2026-12-27T23:00:00.000Z',
    organizer: { userId: 'u1', username: 'ana', displayName: 'Ana', avatarUrl: null, isPrivate: false },
    eventRef: 'e1',
    event: null,
    conversationId: `c-${id}`,
    isGroup: false,
    groupName: null,
    confirmedCount: 1,
    invitedCount: 1,
    declinedCount: 0,
    status: 'ACTIVE',
    canManage: true,
    myStatus: 'ORGANIZER',
    ...over,
  };
}

test('junta pelo evento e põe os repetidos primeiro', () => {
  const groups = groupMeetupsByEvent([
    m('a', { eventRef: 'e2', title: 'Show', startsAt: '2026-12-30T20:00:00.000Z' }),
    m('b'),
    m('c', { confirmedCount: 3 }),
    m('d', { status: 'CANCELLED', confirmedCount: 5 }),
  ]);
  assert.deepEqual(groups.map((g) => [g.key, g.meetups.map((x) => x.id), g.repeated]), [
    ['ref:e1', ['c', 'b', 'd'], true],
    ['ref:e2', ['a'], false],
  ]);
  assert.equal(groups[0]!.mineCount, 3);
  assert.equal(extraMeetupCount(groups), 2);
});

test('sem evento de origem, junta pelo nome e horário', () => {
  assert.equal(meetupEventKey(m('x', { eventRef: null, title: ' Samba ' })), meetupEventKey(m('y', { eventRef: null, title: 'samba' })));
  assert.notEqual(meetupEventKey(m('x', { eventRef: null })), meetupEventKey(m('y', { eventRef: null, startsAt: '2026-12-28T20:00:00.000Z' })));
});

test('conta só os encontros que você criou', () => {
  const [g] = groupMeetupsByEvent([m('a'), m('b', { myStatus: 'CONFIRMED' })]);
  assert.equal(g!.mineCount, 1);
});
