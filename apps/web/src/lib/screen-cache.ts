/**
 * Cache do que a Home mostrou por último, neste aparelho. Ao voltar para o feed (ou abrir o app de novo),
 * a tela aparece na hora com o que estava aqui, sem carregamento; os dados novos chegam em segundo plano
 * e só então a tela troca.
 *
 * Fica na memória (tudo o que foi carregado, para a rolagem voltar ao mesmo lugar) e no armazenamento do
 * aparelho (um pedaço menor, para sobreviver ao app fechado). Cada conta tem o seu: trocar de conta ou sair apaga.
 */

/** Mude quando o formato dos dados guardados mudar: o cache antigo é ignorado. */
const STORAGE_KEY = 'askout.screenCache.v1';

interface Stored {
  owner: string;
  entries: Record<string, unknown>;
}

export interface CacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): CacheStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

let storageOverride: CacheStorage | undefined | null = null;
const storage = (): CacheStorage | undefined => (storageOverride === null ? defaultStorage() : storageOverride);

/** Só para os testes: troca o armazenamento do aparelho. */
export function setCacheStorageForTests(next: CacheStorage | undefined): void {
  storageOverride = next;
  memory.clear();
  persisted = undefined;
  owner = undefined;
}

const memory = new Map<string, unknown>();
let persisted: Stored | undefined;
let owner: string | undefined;
let writeTimer: ReturnType<typeof setTimeout> | undefined;

function load(): Stored | undefined {
  if (persisted) return persisted;
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    if (parsed && typeof parsed === 'object' && typeof (parsed as Stored).owner === 'string' && (parsed as Stored).entries && typeof (parsed as Stored).entries === 'object') {
      persisted = parsed as Stored;
    }
  } catch {
    /* cache estragado: começa do zero */
  }
  return persisted;
}

function flush(): void {
  writeTimer = undefined;
  if (!persisted) return;
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // Sem espaço: melhor não guardar do que guardar pela metade.
    try {
      storage()?.removeItem(STORAGE_KEY);
    } catch {
      /* nada a fazer */
    }
  }
}

/** De quem é o cache. Outra conta neste aparelho: o que era da anterior é apagado. */
export function setCacheOwner(userId: string): void {
  if (owner === userId) return;
  if (owner !== undefined) memory.clear();
  owner = userId;
  const stored = load();
  if (!stored || stored.owner !== userId) {
    memory.clear();
    persisted = { owner: userId, entries: {} };
    flush();
  }
}

/** O que foi guardado com `key`, se houver (da memória ou, com o app recém-aberto, do aparelho). */
export function readCache<T>(key: string): T | undefined {
  if (owner === undefined) return undefined;
  if (memory.has(key)) return memory.get(key) as T;
  const stored = load();
  if (!stored || stored.owner !== owner || !(key in stored.entries)) return undefined;
  return stored.entries[key] as T;
}

/** Guarda `value` com `key`. `persist`: versão menor para o aparelho (padrão: a mesma); `null` não guarda no aparelho. */
export function writeCache<T>(key: string, value: T, persist?: unknown): void {
  if (owner === undefined) return;
  memory.set(key, value);
  const stored = load();
  if (!stored || stored.owner !== owner) persisted = { owner, entries: {} };
  if (persist === null) return;
  persisted!.entries[key] = persist === undefined ? value : persist;
  // Junta várias gravações seguidas numa só.
  if (writeTimer === undefined) writeTimer = setTimeout(flush, 300);
}

/** Ao sair da conta: apaga tudo. */
export function clearScreenCache(): void {
  memory.clear();
  owner = undefined;
  persisted = undefined;
  if (writeTimer !== undefined) clearTimeout(writeTimer);
  writeTimer = undefined;
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    /* nada a fazer */
  }
}

/**
 * Atualização da lista do feed: a primeira página nova entra no lugar da antiga e, se a pessoa já tinha
 * descido mais, o resto do que já estava carregado continua embaixo (sem repetir), para a tela não pular.
 */
export function refreshFirstPage<T>(current: readonly T[], fresh: readonly T[], keep: boolean, same: (a: T, b: T) => boolean): T[] {
  if (!keep) return [...fresh];
  return [...fresh, ...current.filter((c) => !fresh.some((f) => same(f, c)))];
}
