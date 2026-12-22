/**
 * Comemoração que acontece uma vez só por coisa (um encontro, um selo): guarda no aparelho quais ids já foram
 * comemorados. Sem armazenamento (navegação privada), não comemora, para não repetir a cada visita.
 */
export interface CelebrateStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const LIMIT = 60;

/** true na primeira vez que `id` aparece em `kind`; marca como visto. */
export function firstTime(kind: string, id: string, storage: CelebrateStore | undefined): boolean {
  if (!storage) return false;
  const key = `askout.celebrated.${kind}`;
  let seen: string[] = [];
  try {
    const raw = JSON.parse(storage.getItem(key) ?? '[]') as unknown;
    if (Array.isArray(raw)) seen = raw.filter((x): x is string => typeof x === 'string');
  } catch {
    seen = [];
  }
  if (seen.includes(id)) return false;
  try {
    storage.setItem(key, JSON.stringify([...seen, id].slice(-LIMIT)));
  } catch {
    return false;
  }
  return true;
}
