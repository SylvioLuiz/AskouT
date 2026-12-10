/**
 * Feed da Home: posts de quem você segue e eventos do "Veja mais" numa lista só, do publicado mais recente ao mais antigo.
 * As duas listas chegam em páginas, cada uma já em ordem de publicação. Para nada pular de lugar quando chega a próxima
 * página, só aparece o que é mais novo que o item mais antigo já carregado de cada lista que ainda tem mais: o resto espera
 * a lista de lá alcançar. Assim um evento novo nunca entra acima do que já está na tela.
 */
export type Merged<A, B> = { kind: 'post'; item: A; at: number } | { kind: 'extra'; item: B; at: number };

export interface MergeSide<T> {
  items: readonly T[];
  hasMore: boolean;
  at: (item: T) => number;
}

/** Até onde dá para mostrar sem risco: o item mais antigo carregado de uma lista que ainda tem mais (sem nada carregado, nada). */
function floor<T>(side: MergeSide<T>): number {
  if (!side.hasMore) return -Infinity;
  if (side.items.length === 0) return Infinity;
  return side.at(side.items[side.items.length - 1]!);
}

export function mergeByDate<A, B>(posts: MergeSide<A>, extras: MergeSide<B>): { items: Merged<A, B>[]; next: 'posts' | 'extras' | null } {
  const cut = Math.max(floor(posts), floor(extras));
  const items: Merged<A, B>[] = [];
  let i = 0;
  let j = 0;
  while (i < posts.items.length || j < extras.items.length) {
    const a = i < posts.items.length ? posts.at(posts.items[i]!) : -Infinity;
    const b = j < extras.items.length ? extras.at(extras.items[j]!) : -Infinity;
    // Na mesma data, o post vem antes. Cada lista mantém a própria ordem.
    const takePost = i < posts.items.length && (j >= extras.items.length || a >= b);
    const at = takePost ? a : b;
    if (at < cut) break;
    if (takePost) items.push({ kind: 'post', item: posts.items[i++]!, at });
    else items.push({ kind: 'extra', item: extras.items[j++]!, at });
  }
  // Quem segura a lista é a que parou mais no alto: é dela a próxima página.
  const next = !posts.hasMore && !extras.hasMore ? null : !extras.hasMore ? 'posts' : !posts.hasMore ? 'extras' : floor(posts) >= floor(extras) ? 'posts' : 'extras';
  return { items, next };
}

/** Data de publicação em milissegundos; sem data (API antiga), conta como agora. */
export function publishedTime(iso: string | null | undefined, now = Date.now()): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? now : t;
}
