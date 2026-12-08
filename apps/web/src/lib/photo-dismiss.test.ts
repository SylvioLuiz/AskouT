import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exitAlong, exitInPlace, exitInto, exitTransform, pullScale } from './photo-dismiss.ts';

const screen = { width: 400, height: 800 };

describe('fechar a foto em tela cheia', () => {
  it('arrastada para baixo, sai para baixo diminuindo', () => {
    const exit = exitAlong({ x: 0, y: 150 }, { x: 0, y: 150 }, screen);
    assert.equal(exit.x, 0);
    assert.equal(exit.y, 150 + 280);
    assert.ok(exit.scale < 1);
  });

  it('arrastada na diagonal para cima, sai na mesma direção', () => {
    const exit = exitAlong({ x: 60, y: -80 }, { x: 60, y: -80 }, screen);
    assert.ok(exit.x > 60);
    assert.ok(exit.y < -80);
    assert.ok(Math.abs(exit.x / exit.y - 60 / -80) < 1e-9);
  });

  it('sem direção clara, desce', () => {
    const exit = exitAlong({ x: 0, y: 0 }, { x: 0, y: 0 }, screen);
    assert.equal(exit.x, 0);
    assert.ok(exit.y > 0);
  });

  it('pelo X, vai até o centro do botão e fica do tamanho dele', () => {
    const exit = exitInto({ x: 200, y: 400 }, { width: 400, height: 300 }, { left: 340, top: 16, width: 44, height: 44 });
    assert.equal(exit.x, 362 - 200);
    assert.equal(exit.y, 38 - 400);
    assert.equal(exit.scale, 44 / 400);
  });

  it('pelo X, nunca encolhe a zero', () => {
    assert.equal(exitInto({ x: 0, y: 0 }, { width: 10000, height: 10000 }, { left: 0, top: 0, width: 10, height: 10 }).scale, 0.04);
  });

  it('sem direção, diminui no lugar', () => {
    assert.deepEqual(exitInPlace({ x: 5, y: -3 }, 2), { x: 5, y: -3, scale: 1.7 });
  });

  it('enquanto arrasta, a foto diminui um pouco, até 75%', () => {
    assert.equal(pullScale(0, 0), 1);
    assert.ok(pullScale(0, 200) < 1);
    assert.equal(pullScale(0, 5000), 0.75);
  });

  it('monta a transformação', () => {
    assert.equal(exitTransform({ x: 1, y: 2, scale: 0.5 }), 'translate(1px, 2px) scale(0.5)');
  });
});
