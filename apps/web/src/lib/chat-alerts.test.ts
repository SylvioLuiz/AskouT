import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatAlertsState, unreadMessages } from './chat-alerts.ts';

const env = { hasNotification: true, secureContext: true, native: false, permission: 'granted' as NotificationPermission, enabled: true };

test('chatAlertsState: ligado só com permissão e escolha da pessoa; no app quem avisa é o push', () => {
  assert.equal(chatAlertsState(env), 'on');
  assert.equal(chatAlertsState({ ...env, enabled: false }), 'off');
  assert.equal(chatAlertsState({ ...env, permission: 'default' }), 'off');
  assert.equal(chatAlertsState({ ...env, permission: 'denied' }), 'denied');
  assert.equal(chatAlertsState({ ...env, native: true }), 'unsupported');
  assert.equal(chatAlertsState({ ...env, hasNotification: false }), 'unsupported');
  assert.equal(chatAlertsState({ ...env, secureContext: false }), 'unsupported');
});

test('unreadMessages: soma as mensagens não lidas, sem as conversas silenciadas', () => {
  assert.equal(unreadMessages([{ unread: 2, muted: false }, { unread: 3, muted: false }, { unread: 7, muted: true }, { unread: 0, muted: false }]), 5);
  assert.equal(unreadMessages([]), 0);
});
