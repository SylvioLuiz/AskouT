import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportKind } from './support/report-kind.ts';
import { parseEmailList, pickRecipients } from './support/moderation-recipients.ts';

test('reconhece as rotas de denúncia e ignora o resto', () => {
  assert.equal(reportKind('POST', '/posts/abc/report'), 'post');
  assert.equal(reportKind('POST', '/posts/abc/comments/def/report'), 'comentário');
  assert.equal(reportKind('POST', '/conversations/abc/report'), 'conversa');
  assert.equal(reportKind('POST', '/conversations/abc/messages/def/report'), 'mensagem do chat');
  assert.equal(reportKind('POST', '/feed/posts/abc/report'), 'publicação do feed');
  assert.equal(reportKind('POST', '/api/feed/comments/abc/report'), 'comentário do feed');
  assert.equal(reportKind('POST', '/events/abc/stories/def/report'), 'flash de evento');
  assert.equal(reportKind('POST', '/venue-stories/def/report'), 'flash de local');
  assert.equal(reportKind('POST', '/profiles/ana/report?x=1'), 'perfil');
  assert.equal(reportKind('GET', '/posts/abc/report'), undefined);
  assert.equal(reportKind('POST', '/posts/abc/like'), undefined);
});

test('alertas de moderação vão para os admins; sem admin, para o endereço de reserva', () => {
  assert.deepEqual(pickRecipients(['Adm1@AskouT.com.br', 'adm2@askout.com.br', 'adm1@askout.com.br'], 'suporte@askout.com.br'), ['adm1@askout.com.br', 'adm2@askout.com.br']);
  assert.deepEqual(pickRecipients([], 'suporte@askout.com.br, outro@exemplo.com'), ['suporte@askout.com.br', 'outro@exemplo.com']);
  assert.deepEqual(parseEmailList(''), []);
});
