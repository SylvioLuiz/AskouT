/** Contas puras (sem navegador) do voo da foto entre o feed e a tela aberta, para testar; quem desenha é o hero.ts. */

export type Box = { left: number; top: number; width: number; height: number };

/** O meio da caixa está dentro da janela (ou do pedaço dela que sobra entre as barras)? */
export function centerInside(box: Box, area: Box): boolean {
  if (box.width < 2 || box.height < 2) return false;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return x >= area.left && x <= area.left + area.width && y >= area.top && y <= area.top + area.height;
}

/** Alguma parte da caixa aparece na área? */
export function overlaps(box: Box, area: Box): boolean {
  if (box.width < 2 || box.height < 2) return false;
  return box.left < area.left + area.width && box.left + box.width > area.left && box.top < area.top + area.height && box.top + box.height > area.top;
}

/**
 * O mesmo evento pode aparecer em mais de um cartaz da Home. Na volta, vale o que está na tela e mais perto da altura
 * de onde a pessoa saiu (a rolagem volta para o mesmo ponto). -1 quando nenhum está à vista.
 */
export function closestVisible(boxes: readonly Box[], from: Box, area: Box): number {
  let best = -1;
  let bestOff = Infinity;
  boxes.forEach((box, i) => {
    if (!overlaps(box, area)) return;
    const off = Math.abs(box.top - from.top) + Math.abs(box.left - from.left);
    if (off < bestOff) {
      best = i;
      bestOff = off;
    }
  });
  return best;
}

/** Recorte da foto que pousa em parte atrás da barra de cima ou da de baixo (senão ela passaria por cima delas). */
export function clipBehindBars(box: Box, area: Box): string {
  const top = Math.min(box.height, Math.max(0, area.top - box.top));
  const bottom = Math.min(box.height, Math.max(0, box.top + box.height - (area.top + area.height)));
  return `inset(${top}px 0px ${bottom}px 0px)`;
}
