import { createApi } from './lib/api.ts';
import { Outbox, indexedDbStore, memoryStore } from './lib/outbox.ts';
import { setAssetBase } from './lib/explore.ts';
import { createSessionStore } from './lib/session.ts';
import type { StorageLike } from './lib/session.ts';
import { withShareSession } from './lib/share-session.ts';
import { readApiCache, writeApiCache } from './lib/screen-cache.ts';
import { readVisitorAge } from './lib/visitor-age.ts';

function browserStorage(): StorageLike | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export const session = withShareSession(createSessionStore(browserStorage()), () => apiBaseUrl);

let onUnauthorized: () => void = () => {};

/** O provedor de autenticação registra aqui o que fazer quando a sessão expira. */
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

const baseUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
/** Endereço da API, para o envio nativo em segundo plano (chegada no NOW). */
export const apiBaseUrl = baseUrl;

setAssetBase(baseUrl);

export const api = createApi({
  baseUrl,
  fetch: (input, init) => window.fetch(input, init),
  getToken: () => session.get(),
  onUnauthorized: () => onUnauthorized(),
  onToken: (token) => session.set(token),
  // As telas aparecem na hora com a última resposta guardada e trocam quando chega a nova (hooks.ts).
  cache: { read: readApiCache, write: writeApiCache },
  visitorAdult: () => readVisitorAge(browserStorage()) === 'ADULT',
});

/** Envios de conversa que esperam a internet voltar (guardados neste aparelho). */
export const outbox = new Outbox(typeof indexedDB !== 'undefined' ? indexedDbStore() : memoryStore(), {
  media: (conversationId, blob, replyTo) => api.sendMedia(conversationId, blob, replyTo),
  gif: (conversationId, gif, replyTo) => api.sendGif(conversationId, gif, replyTo),
  text: (conversationId, body, replyTo) => api.sendText(conversationId, body, replyTo),
});
