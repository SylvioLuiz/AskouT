import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import postcss from 'postcss';
import { hoverOnlyPointer } from './hover-only-pointer.ts';

const run = (css: string) => postcss([hoverOnlyPointer()]).process(css, { from: undefined }).css.replace(/\s*([{}])\s*/g, ' $1 ').replace(/\s+/g, ' ').trim();

describe('hover só com mouse', () => {
  it('leva a regra de :hover para dentro do @media', () => {
    assert.equal(run('.a:hover { color: red; }'), '@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } }');
  });

  it('separa os seletores sem :hover, que continuam valendo no toque', () => {
    assert.equal(
      run('.a:hover, .a:focus-visible { color: red; }'),
      '.a:focus-visible { color: red; } @media (hover: hover) and (pointer: fine) { .a:hover { color: red; } }',
    );
  });

  it('mantém a ordem em relação às regras seguintes', () => {
    assert.equal(
      run('.a:hover { color: red; } .b { color: blue; }'),
      '@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } } .b { color: blue; }',
    );
  });

  it('não mexe no que já está num @media de hover nem em regra sem :hover', () => {
    const css = '@media (hover: hover) { .a:hover { color: red; } } .b:focus { color: blue; }';
    assert.equal(run(css), css);
  });

  it('funciona dentro de outro @media', () => {
    assert.equal(
      run('@media (min-width: 1024px) { .a:hover:not(:disabled) { color: red; } }'),
      '@media (min-width: 1024px) { @media (hover: hover) and (pointer: fine) { .a:hover:not(:disabled) { color: red; } } }',
    );
  });
});
