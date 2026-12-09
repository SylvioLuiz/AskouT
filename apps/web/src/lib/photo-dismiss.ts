/**
 * Fechar a foto em tela cheia com animação: a foto diminui e vai para onde a pessoa puxou, ou para dentro do X.
 * Contas puras (sem navegador) para testar; quem desenha é o visualizador.
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
/** Onde a foto termina: deslocamento (a partir do lugar dela na tela, sem transformação) e tamanho. */
export type Exit = { x: number; y: number; scale: number };

/** Duração da saída, em ms. */
export const DISMISS_MS = 220;
/** Tamanho da foto ao sair arrastada (some antes de ficar pequena demais). */
const DRAG_EXIT_SCALE = 0.35;

/** Enquanto arrasta para fechar, a foto vai diminuindo um pouco (até 75% do tamanho). */
export function pullScale(dx: number, dy: number): number {
  return 1 - Math.min(0.25, Math.hypot(dx, dy) / 1600);
}

/**
 * Saída arrastada: continua na direção do arrasto (de onde está agora), diminuindo.
 * Sem direção clara, desce.
 */
export function exitAlong(from: Point, drag: Point, viewport: Size): Exit {
  const length = Math.hypot(drag.x, drag.y);
  const dir = length < 1 ? { x: 0, y: 1 } : { x: drag.x / length, y: drag.y / length };
  const travel = Math.max(viewport.width, viewport.height) * 0.35;
  return { x: from.x + dir.x * travel, y: from.y + dir.y * travel, scale: DRAG_EXIT_SCALE };
}

/**
 * Saída pelo X: o centro da foto vai até o centro do botão e ela encolhe até o tamanho dele.
 * `center` e `size` são da foto sem transformação; `target` é o retângulo do botão.
 */
export function exitInto(center: Point, size: Size, target: { left: number; top: number; width: number; height: number }): Exit {
  // Foto que ainda não carregou (tamanho 0): sem o limite de 1, a "escala até o tamanho do botão" virava 40x e ela explodia na tela.
  const big = Math.max(size.width, size.height, 1);
  return {
    x: target.left + target.width / 2 - center.x,
    y: target.top + target.height / 2 - center.y,
    scale: Math.min(1, Math.max(0.04, Math.min(target.width, target.height) / big)),
  };
}

/** Saída sem direção (Esc, "voltar", tocar fora): diminui um pouco no lugar e some. */
export function exitInPlace(from: Point, scale: number): Exit {
  return { x: from.x, y: from.y, scale: scale * 0.85 };
}

export function exitTransform(exit: Exit): string {
  return `translate(${exit.x}px, ${exit.y}px) scale(${exit.scale})`;
}
