import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlight, matchesWords, parseSearch } from './search-words.ts';

test('palavras que viram filtro saem do texto', () => {
  assert.deepEqual(parseSearch('samba hoje'), { text: 'samba', filters: { range: 'today' } });
  assert.deepEqual(parseSearch('Jazz hoje à noite perto de mim'), { text: 'Jazz', filters: { range: 'tonight', near: true } });
  assert.deepEqual(parseSearch('festa de graça no fim de semana'), { text: 'festa', filters: { free: true, range: 'weekend' } });
  assert.deepEqual(parseSearch('Grátis'), { text: '', filters: { free: true } });
  assert.deepEqual(parseSearch('#hoje'), { text: '#hoje', filters: {} });
  assert.deepEqual(parseSearch('bar do zé'), { text: 'bar do zé', filters: {} });
  // Duas datas: a segunda fica como texto.
  assert.deepEqual(parseSearch('sexta amanhã'), { text: 'amanhã', filters: { range: 'friday' } });
});

test('enquanto digita, a última palavra só vira filtro depois do espaço', () => {
  assert.deepEqual(parseSearch('samba hoje', false), { text: 'samba hoje', filters: {} });
  assert.deepEqual(parseSearch('samba hoje ', false), { text: 'samba ', filters: { range: 'today' } });
  assert.deepEqual(parseSearch('hoje sam', false), { text: 'sam', filters: { range: 'today' } });
});

test('negrito na parte digitada e busca por palavras no mapa', () => {
  assert.deepEqual(highlight('São Bento', 'sao'), { before: '', match: 'São', after: ' Bento' });
  assert.equal(highlight('Bar', 'x'), null);
  assert.equal(matchesWords('samba pinheiros', 'Roda de Samba', 'Rua dos Pinheiros'), true);
  assert.equal(matchesWords('samba vila', 'Roda de Samba', 'Pinheiros'), false);
  assert.equal(matchesWords('', 'qualquer'), true);
});
