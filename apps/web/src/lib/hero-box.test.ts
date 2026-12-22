import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { centerInside, clipBehindBars, closestVisible, overlaps } from './hero-box.ts';

const area = { left: 0, top: 64, width: 390, height: 700 };
const card = (top: number, left = 16) => ({ left, top, width: 358, height: 440 });

describe('voo da foto entre o feed e a tela aberta', () => {
  it('na volta, escolhe o cartaz à vista mais perto de onde a pessoa saiu', () => {
    assert.equal(closestVisible([card(-900), card(120), card(600)], card(118), area), 1);
    assert.equal(closestVisible([card(-900), card(120), card(600)], card(590), area), 2);
  });
  it('sem cartaz à vista, não há para onde voltar', () => {
    assert.equal(closestVisible([card(-900), card(2000)], card(120), area), -1);
    assert.equal(closestVisible([], card(120), area), -1);
  });
  it('foto de outra posição do carrossel fica fora', () => {
    assert.equal(centerInside(card(120, 374), { left: 16, top: 120, width: 358, height: 440 }), false);
    assert.equal(centerInside(card(120), { left: 16, top: 120, width: 358, height: 440 }), true);
  });
  it('caixa sem tamanho (foto que não carregou) não conta', () => {
    assert.equal(overlaps({ left: 0, top: 100, width: 0, height: 0 }, area), false);
  });
  it('recorta só o que fica atrás das barras', () => {
    assert.equal(clipBehindBars(card(120), area), 'inset(0px 0px 0px 0px)');
    assert.equal(clipBehindBars(card(24), area), 'inset(40px 0px 0px 0px)');
    assert.equal(clipBehindBars(card(400), area), 'inset(0px 0px 76px 0px)');
  });
});
