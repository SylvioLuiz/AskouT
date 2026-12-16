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
  apiCache = undefined;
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
  const api = loadApi();
  if (api.owner !== userId) {
    api.owner = userId;
    api.entries.clear();
    api.size = 0;
    flushApi();
  }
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
  apiCache = undefined;
  if (apiTimer !== undefined) clearTimeout(apiTimer);
  apiTimer = undefined;
  try {
    storage()?.removeItem(API_STORAGE_KEY);
  } catch {
    /* nada a fazer */
  }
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

/*
 * Respostas da API (GET) de todas as telas, pelo caminho pedido. Ao abrir uma tela de novo, ela aparece na hora com a
 * última resposta e a busca nova troca a tela quando chega (hooks.ts e lib/api.ts `replayFromCache`).
 * No aparelho fica o que foi usado mais recentemente, até um limite de tamanho.
 */
const API_STORAGE_KEY = 'askout.apiCache.v1';
/** Tamanho máximo (em caracteres de JSON) guardado no aparelho, e de uma resposta só. */
const API_MAX_TOTAL = 1_500_000;
const API_MAX_ENTRY = 200_000;

interface ApiCache {
  owner: string | undefined;
  /** Caminho → JSON, do usado há mais tempo ao mais recente. */
  entries: Map<string, string>;
  size: number;
}
let apiCache: ApiCache | undefined;
let apiTimer: ReturnType<typeof setTimeout> | undefined;

function loadApi(): ApiCache {
  if (apiCache) return apiCache;
  apiCache = { owner: undefined, entries: new Map(), size: 0 };
  try {
    const raw = storage()?.getItem(API_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    if (parsed && typeof parsed === 'object' && typeof (parsed as { owner?: unknown }).owner === 'string' && Array.isArray((parsed as { items?: unknown }).items)) {
      apiCache.owner = (parsed as { owner: string }).owner;
      for (const item of (parsed as { items: unknown[] }).items) {
        if (Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') {
          apiCache.entries.set(item[0], item[1]);
          apiCache.size += item[1].length;
        }
      }
    }
  } catch {
    /* cache estragado: começa do zero */
  }
  return apiCache;
}

function flushApi(): void {
  apiTimer = undefined;
  const api = apiCache;
  if (!api || api.owner === undefined) return;
  const write = () => storage()?.setItem(API_STORAGE_KEY, JSON.stringify({ owner: api.owner, items: [...api.entries] }));
  try {
    write();
  } catch {
    // Sem espaço no aparelho: larga metade (as mais antigas) e tenta de novo; se ainda não couber, não guarda.
    const keys = [...api.entries.keys()];
    for (const key of keys.slice(0, Math.ceil(keys.length / 2))) {
      api.size -= api.entries.get(key)?.length ?? 0;
      api.entries.delete(key);
    }
    try {
      write();
    } catch {
      try {
        storage()?.removeItem(API_STORAGE_KEY);
      } catch {
        /* nada a fazer */
      }
    }
  }
}

/** A última resposta guardada para `path` (uma cópia nova a cada leitura), se houver. */
export function readApiCache(path: string): unknown {
  if (owner === undefined) return undefined;
  const api = loadApi();
  if (api.owner !== owner) return undefined;
  const json = api.entries.get(path);
  if (json === undefined) return undefined;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
}

/** Guarda a resposta de `path`. Sem conta, ou resposta grande demais, não guarda. */
export function writeApiCache(path: string, payload: unknown): void {
  if (owner === undefined) return;
  const api = loadApi();
  if (api.owner !== owner) {
    api.owner = owner;
    api.entries.clear();
    api.size = 0;
  }
  let json: string;
  try {
    json = JSON.stringify(payload);
  } catch {
    return;
  }
  const old = api.entries.get(path);
  if (old !== undefined) {
    api.size -= old.length;
    api.entries.delete(path);
  }
  if (json.length > API_MAX_ENTRY) return;
  api.entries.set(path, json);
  api.size += json.length;
  for (const [key, value] of api.entries) {
    if (api.size <= API_MAX_TOTAL) break;
    api.entries.delete(key);
    api.size -= value.length;
  }
  if (apiTimer === undefined) apiTimer = setTimeout(flushApi, 2000);
}
