/**
 * Imagem colada no campo de mensagem (print, imagem copiada do navegador, da galeria do celular...).
 * O navegador entrega a imagem como arquivo na área de transferência, às vezes repetida em `items` e em `files`.
 */

type ClipboardLike = Pick<DataTransfer, 'items' | 'files'> | null | undefined;

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif' };

/** Nome para a imagem colada (print vem sem nome ou como "image.png"). Função pura. */
export function pastedName(type: string, at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `imagem-colada-${stamp}.${EXT[type] ?? 'png'}`;
}

/** As imagens da área de transferência, sem repetir. Texto colado devolve lista vazia (cola normal). */
export function pastedImages(data: ClipboardLike, now: Date = new Date()): File[] {
  if (!data) return [];
  const found: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) found.push(file);
  }
  if (found.length === 0) for (const file of Array.from(data.files ?? [])) if (file.type.startsWith('image/')) found.push(file);
  const seen = new Set<string>();
  const out: File[] = [];
  for (const file of found) {
    const key = `${file.name}|${file.size}|${file.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const generic = file.name === '' || /^image\.\w+$/i.test(file.name);
    out.push(generic ? new File([file], pastedName(file.type, now), { type: file.type, lastModified: now.getTime() }) : file);
  }
  return out;
}
