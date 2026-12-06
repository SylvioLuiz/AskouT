import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nameMatchesFuzzy, placeMatchesQuery, typoDistance } from './explore-match.ts';

test('typoDistance: erros para achar o texto em qualquer parte do nome', () => {
  assert.equal(typoDistance('buxixo', 'barbuxixo', 2), 0);
  assert.equal(typoDistance('buxico', 'buxixobar', 2), 1);
  assert.equal(typoDistance('jaoo', 'bardojoao', 2), 1, 'duas letras invertidas contam como um erro');
  assert.equal(typoDistance('abcdef', 'zzzz', 2), 3, 'passa do teto: devolve teto + 1');
});

test('nameMatchesFuzzy: tolera erro de digitação conforme o tamanho do texto', () => {
  assert.ok(nameMatchesFuzzy('Buxixo Bar', 'buxicho'), '"ch" e "x" soam igual');
  assert.ok(nameMatchesFuzzy('Buxixo Bar', 'buxivo'), 'uma letra trocada');
  assert.ok(nameMatchesFuzzy('Bar do João', 'bar do jao'));
  assert.ok(nameMatchesFuzzy('Choperia Brahma', 'chopperia brama'), 'dois erros num texto longo');
  assert.ok(!nameMatchesFuzzy('Bar do Zé', 'baar'), 'até 4 letras, só exato');
  assert.ok(!nameMatchesFuzzy('Padaria Central', 'buxixo'));
});

test('placeMatchesQuery: cada palavra no nome ou no endereço', () => {
  assert.ok(placeMatchesQuery('Buxixo Bar', 'Rua X, 10 - Mogi das Cruzes', 'buxixo mogi'));
  assert.ok(!placeMatchesQuery('Buxixo Bar', 'Rua X, 10 - Santos', 'buxixo mogi'));
});
