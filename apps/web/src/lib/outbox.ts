import { ApiError } from './errors.ts';
import type { ChatMessage, CommentGif } from './types.ts';

/**
 * Fila de envios sem internet. Foto, vídeo, GIF ou texto de conversa que não saiu por falta de conexão fica guardado
 * NESTE aparelho (IndexedDB, sobrevive a fechar o app) e sai sozinho, na ordem em que foi escrito, quando a conexão volta.
 * Erro que não é de conexão (conversa apagada, arquivo recusado) tira o item da fila e avisa: tentar de novo não adiantaria.
 */

interface JobBase {
  id: string;
  /** Quem escreveu: outra conta entrando no mesmo aparelho não manda o que não é dela. */
  owner: string;
  conversationId: string;
  replyTo?: string;
  /** Ordem de envio (ms). */
  createdAt: number;
}

export type OutboxJob =
  | (JobBase & { kind: 'media'; blob: Blob })
  | (JobBase & { kind: 'gif'; gif: CommentGif })
  | (JobBase & { kind: 'text'; body: string });

export type NewOutboxJob = Omit<OutboxJob & { kind: 'media' }, 'id' | 'createdAt'> | Omit<OutboxJob & { kind: 'gif' }, 'id' | 'createdAt'> | Omit<OutboxJob & { kind: 'text' }, 'id' | 'createdAt'>;

export interface OutboxStore {
  all(): Promise<OutboxJob[]>;
  put(job: OutboxJob): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface OutboxSender {
  media(conversationId: string, blob: Blob, replyTo?: string): Promise<ChatMessage>;
  gif(conversationId: string, gif: CommentGif, replyTo?: string): Promise<ChatMessage>;
  text(conversationId: string, body: string, replyTo?: string): Promise<ChatMessage>;
}

export interface FlushResult {
  sent: { job: OutboxJob; message: ChatMessage }[];
  /** Recusados pelo servidor (não voltam para a fila). */
  dropped: { job: OutboxJob; error: unknown }[];
  /** A conexão caiu de novo no meio (ou o servidor não respondeu): o resto continua na fila. */
  stillOffline: boolean;
}

/** Falha de conexão (sem internet, servidor fora do ar no caminho): vale guardar e tentar depois. */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'NETWORK';
}

/** Vale parar a rodada e guardar o item: sem conexão, sessão vencida ou muitos pedidos seguidos. */
function worthKeeping(error: unknown): boolean {
  return isNetworkFailure(error) || (error instanceof ApiError && (error.code === 'UNAUTHORIZED' || error.code === 'RATE_LIMITED' || error.code === 'INTERNAL'));
}

export class Outbox {
  private readonly store: OutboxStore;
  private readonly sender: OutboxSender;
  private readonly now: () => number;
  private readonly listeners = new Set<() => void>();
  private jobs: OutboxJob[] = [];
  private loaded: Promise<void> | undefined;
  private running: Promise<FlushResult> | undefined;
  private seq = 0;

  constructor(store: OutboxStore, sender: OutboxSender, now: () => number = Date.now) {
    this.store = store;
    this.sender = sender;
    this.now = now;
  }

  private load(): Promise<void> {
    this.loaded ??= this.store
      .all()
      .then((jobs) => {
        this.jobs = [...jobs, ...this.jobs].sort((a, b) => a.createdAt - b.createdAt);
      })
      .catch(() => undefined)
      .then(() => this.emit());
    return this.loaded;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  /** Avisa a cada mudança na fila (para a tela mostrar o que está esperando). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    void this.load();
    return () => this.listeners.delete(listener);
  }

  /** Itens esperando de quem está usando o app, desta conversa ou de todas. */
  pending(owner: string, conversationId?: string): readonly OutboxJob[] {
    return this.jobs.filter((j) => j.owner === owner && (conversationId === undefined || j.conversationId === conversationId));
  }

  async add(job: NewOutboxJob): Promise<OutboxJob> {
    await this.load();
    // Mesmo milissegundo: a ordem de chegada continua valendo.
    const last = this.jobs[this.jobs.length - 1]?.createdAt ?? 0;
    const full = { ...job, id: `${this.now().toString(36)}-${(this.seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`, createdAt: Math.max(this.now(), last + 1) } as OutboxJob;
    this.jobs = [...this.jobs, full];
    this.emit();
    // Se não der para gravar (janela privada), o item ainda sai enquanto o app estiver aberto.
    await this.store.put(full).catch(() => undefined);
    return full;
  }

  /** Desiste de um item (a pessoa tocou em tirar). */
  async discard(id: string): Promise<void> {
    await this.load();
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.emit();
    await this.store.remove(id).catch(() => undefined);
  }

  /** Tenta mandar tudo o que é de `owner`, em ordem. Só uma rodada por vez: chamadas no meio recebem a mesma rodada. */
  flush(owner: string): Promise<FlushResult> {
    this.running ??= this.run(owner).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async run(owner: string): Promise<FlushResult> {
    await this.load();
    const result: FlushResult = { sent: [], dropped: [], stillOffline: false };
    for (const job of this.jobs.filter((j) => j.owner === owner)) {
      if (!this.jobs.some((j) => j.id === job.id)) continue;
      try {
        const message = job.kind === 'media' ? await this.sender.media(job.conversationId, job.blob, job.replyTo) : job.kind === 'gif' ? await this.sender.gif(job.conversationId, job.gif, job.replyTo) : await this.sender.text(job.conversationId, job.body, job.replyTo);
        result.sent.push({ job, message });
      } catch (error) {
        if (worthKeeping(error)) {
          result.stillOffline = true;
          break;
        }
        result.dropped.push({ job, error });
      }
      this.jobs = this.jobs.filter((j) => j.id !== job.id);
      this.emit();
      await this.store.remove(job.id).catch(() => undefined);
    }
    return result;
  }
}

/** Guarda a fila no IndexedDB do navegador (o Blob do vídeo vai inteiro, sem virar base64). */
export function indexedDbStore(name = 'askout-outbox'): OutboxStore {
  const STORE = 'jobs';
  let db: Promise<IDBDatabase> | undefined;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  const run = <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>) =>
    open().then(
      (database) =>
        new Promise<T>((resolve, reject) => {
          const request = act(database.transaction(STORE, mode).objectStore(STORE));
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        }),
    );
  return {
    all: () => run<OutboxJob[]>('readonly', (s) => s.getAll() as IDBRequest<OutboxJob[]>),
    put: (job) => run('readwrite', (s) => s.put(job)).then(() => undefined),
    remove: (id) => run('readwrite', (s) => s.delete(id)).then(() => undefined),
  };
}

/** Sem IndexedDB (testes, navegador muito antigo): a fila vale só enquanto o app está aberto. */
export function memoryStore(): OutboxStore {
  const jobs = new Map<string, OutboxJob>();
  return {
    all: async () => [...jobs.values()],
    put: async (job) => void jobs.set(job.id, job),
    remove: async (id) => void jobs.delete(id),
  };
}

export interface OnlineEnv {
  addEventListener(type: 'online', listener: () => void): void;
  removeEventListener(type: 'online', listener: () => void): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

/**
 * Espera a conexão voltar: o evento `online` do aparelho ou, no máximo, `maxMs` (o aviso do sistema às vezes não vem,
 * então tenta de novo de tempos em tempos). Interrompido pelo `signal`, rejeita.
 */
export function waitForOnline(env: OnlineEnv, maxMs = 15_000, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('cancelado'));
      return;
    }
    const done = () => {
      env.removeEventListener('online', done);
      env.clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve();
    };
    const stop = () => {
      env.removeEventListener('online', done);
      env.clearTimeout(timer);
      reject(new Error('cancelado'));
    };
    const timer = env.setTimeout(done, maxMs);
    env.addEventListener('online', done);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/**
 * Faz `task` e, se falhar por falta de conexão, espera a internet voltar e tenta de novo (até `maxTries` vezes).
 * `onWaiting(true)` enquanto espera, para a tela dizer que vai continuar sozinho. Outros erros passam direto.
 */
export async function retryWhenOnline<T>(task: () => Promise<T>, options: { env: OnlineEnv; onWaiting?: (waiting: boolean) => void; maxTries?: number; waitMs?: number; signal?: AbortSignal }): Promise<T> {
  const maxTries = options.maxTries ?? 40;
  for (let attempt = 1; ; attempt++) {
    try {
      const value = await task();
      options.onWaiting?.(false);
      return value;
    } catch (error) {
      if (!isNetworkFailure(error) || attempt >= maxTries) {
        options.onWaiting?.(false);
        throw error;
      }
      options.onWaiting?.(true);
      await waitForOnline(options.env, options.waitMs, options.signal);
    }
  }
}
