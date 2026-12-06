import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reportStatusLabel, reportSubjectLabel } from './my-reports.ts';

describe('suas denúncias', () => {
  it('diz o que foi denunciado', () => {
    assert.equal(reportSubjectLabel({ kind: 'POST', name: 'ana' }), 'Post de @ana');
    assert.equal(reportSubjectLabel({ kind: 'EVENT', name: 'Festa Junina' }), 'Evento Festa Junina');
    assert.equal(reportSubjectLabel({ kind: 'VENUE_STORY', name: 'Bar do Zé' }), 'Flash de Bar do Zé');
    assert.equal(reportSubjectLabel({ kind: 'CONVERSATION', name: 'bia' }), 'Conversa com @bia');
    assert.equal(reportSubjectLabel({ kind: 'GROUP', name: null }), 'Conversa em grupo');
    assert.equal(reportSubjectLabel({ kind: 'FEED_COMMENT', name: 'caio' }), 'Comentário de @caio no feed');
    assert.equal(reportSubjectLabel({ kind: 'PROFILE', name: null }), 'Perfil');
  });
  it('mostra a situação', () => {
    assert.equal(reportStatusLabel('OPEN'), 'Em análise');
    assert.equal(reportStatusLabel('ACTIONED'), 'Providência tomada');
    assert.equal(reportStatusLabel('DISMISSED'), 'Analisada, sem violação');
  });
});
