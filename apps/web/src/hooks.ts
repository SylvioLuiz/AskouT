import { useCallback, useEffect, useRef, useState } from 'react';
import { toApiError } from './lib/errors.ts';
import type { ApiError } from './lib/errors.ts';
import { setBaseTitle } from './lib/tab-badge.ts';
import { shareEqual } from './lib/stable.ts';

export interface AsyncState<T> {
  data: T | undefined;
  error: ApiError | undefined;
  loading: boolean;
  reload: () => void;
  setData: (data: T) => void;
}

/** Carrega dados quando `deps` mudam; ignora respostas antigas se a tela já pediu outra coisa. */
/** `initial`: dado já conhecido (ex.: a tela voltou e guardou o que mostrava); aparece na hora e não busca de novo até `deps` mudarem. */
export function useAsync<T>(load: () => Promise<T>, deps: readonly unknown[], initial?: T): AsyncState<T> {
  const [data, setData] = useState<T | undefined>(initial);
  const [error, setError] = useState<ApiError | undefined>(undefined);
  const [loading, setLoading] = useState(initial === undefined);
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  // Enquanto `deps` forem os mesmos da abertura, o dado inicial vale (sem buscar de novo).
  const initialDeps = useRef<readonly unknown[] | null>(initial !== undefined ? [...deps] : null);

  useEffect(() => {
    const kept = initialDeps.current;
    if (kept && tick === 0 && kept.length === deps.length && kept.every((value, i) => Object.is(value, deps[i]))) return;
    initialDeps.current = null;
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    loadRef.current().then(
      (result) => {
        if (cancelled) return;
        setData(result);
        setLoading(false);
      },
      (failure: unknown) => {
        if (cancelled) return;
        setError(toApiError(failure));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  return { data, error, loading, reload, setData };
}

/** Título da aba do navegador. `undefined`: não mexe (parte de outra tela, que já põe o próprio título). */
export function useTitle(title: string | undefined): void {
  useEffect(() => {
    if (title === undefined) return;
    // O número de mensagens novas, se houver, entra na frente (lib/tab-badge.ts).
    setBaseTitle(title === '' ? 'AskouT' : `${title} · AskouT`);
  }, [title]);
}

/** Valor que só muda depois de `delayMs` sem novas alterações (para a busca não disparar a cada tecla). */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const handle = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(handle);
  }, [value, delayMs]);
  return debounced;
}

/** Chama `tick` a cada `everyMs` enquanto a aba está visível, e de novo quando ela volta a ficar visível. */
export function usePolling(tick: () => void, everyMs: number, enabled = true): void {
  const ref = useRef(tick);
  ref.current = tick;
  useEffect(() => {
    if (!enabled) return;
    const run = () => {
      if (document.visibilityState === 'visible') ref.current();
    };
    const handle = window.setInterval(run, everyMs);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener('visibilitychange', run);
    };
  }, [everyMs, enabled]);
}

/** Evento disparado na janela quando chega um aviso (Web Push) com o app aberto. */
export const PUSH_EVENT = 'askout:push';

/**
 * Mantém uma tela atualizada sozinha: de tempos em tempos (só com a aba visível), ao voltar para o app,
 * ao reconectar à internet e na hora em que chega um aviso.
 */
/**
 * Com a aba escondida (você está em outra aba ou janela), continua chamando `tick`, mais espaçado: é o que mantém o
 * aviso de mensagem nova na aba do navegador. Com a aba aberta, quem atualiza é o usePolling/useLiveRefresh.
 */
export function useHiddenPolling(tick: () => void, everyMs: number): void {
  const ref = useRef(tick);
  ref.current = tick;
  useEffect(() => {
    const handle = window.setInterval(() => {
      if (document.visibilityState === 'hidden') ref.current();
    }, everyMs);
    return () => window.clearInterval(handle);
  }, [everyMs]);
}

export function useLiveRefresh(tick: () => void, everyMs: number): void {
  usePolling(tick, everyMs);
  const ref = useRef(tick);
  ref.current = tick;
  useEffect(() => {
    const run = () => ref.current();
    window.addEventListener('focus', run);
    window.addEventListener('online', run);
    window.addEventListener(PUSH_EVENT, run);
    return () => {
      window.removeEventListener('focus', run);
      window.removeEventListener('online', run);
      window.removeEventListener(PUSH_EVENT, run);
    };
  }, []);
}

/**
 * O mesmo valor de antes enquanto o conteúdo não muda (partilha de estrutura, ver lib/stable.ts): cada recarga traz
 * objetos novos do servidor, e sem isso tudo o que depende deles redesenhava a cada poucos segundos.
 */
export function useShared<T>(value: T): T {
  const ref = useRef(value);
  const shared = shareEqual(ref.current, value);
  ref.current = shared;
  return shared;
}
