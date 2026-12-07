import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MIN_TASTE_VENUES, setThemes, tastePicks, THEMES } from './themes.ts';

const def = (id: string, venueCount?: number) => ({ id, icon: 'star', label: id, hint: id, keywords: [id.toLowerCase()], kinds: [], ...(venueCount === undefined ? {} : { venueCount }) });

describe('tastePicks', () => {
  it('junta baladas e casas de show e esconde tipos com menos de 10 locais', () => {
    setThemes([def('BAR', 40), def('NIGHT', 6), def('SHOW', 5), def('SPORT', 2), def('FOOD')]);
    const none = new Set<string>();
    // NIGHT (6) + SHOW (5) = 11 locais num check só; SPORT (2) some; FOOD sem contagem (API antiga) aparece.
    assert.deepEqual(tastePicks(THEMES, none).map((p) => p.key), ['BAR', 'NIGHT+SHOW', 'FOOD']);
    assert.deepEqual(tastePicks(THEMES, none).find((p) => p.key === 'NIGHT+SHOW')?.ids, ['NIGHT', 'SHOW']);
    // O que a pessoa já marcou continua aparecendo, mesmo com poucos locais.
    assert.ok(tastePicks(THEMES, new Set(['SPORT'])).some((p) => p.key === 'SPORT'));
    assert.equal(MIN_TASTE_VENUES, 10);
  });

  it('se tudo fosse escondido, mostra todos; sem os dois do grupo, não junta', () => {
    setThemes([def('BAR', 1), def('SPORT', 2)]);
    assert.deepEqual(tastePicks(THEMES, new Set()).map((p) => p.key), ['BAR', 'SPORT']);
    setThemes([def('NIGHT', 30)]);
    assert.deepEqual(tastePicks(THEMES, new Set()).map((p) => p.key), ['NIGHT']);
  });

  it('sem juntar (Personalizar o seu gosto): balada e casa de show ficam em checks separados', () => {
    setThemes([def('BAR', 40), def('NIGHT', 6), def('SHOW', 5), def('FOOD', 20)]);
    assert.deepEqual(tastePicks(THEMES, new Set(), false).map((p) => p.key), ['BAR', 'FOOD']);
    setThemes([def('BAR', 40), def('NIGHT', 16), def('SHOW', 15)]);
    assert.deepEqual(tastePicks(THEMES, new Set(), false).map((p) => p.key), ['BAR', 'NIGHT', 'SHOW']);
  });
});
