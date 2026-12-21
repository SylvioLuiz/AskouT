import { useEffect } from 'react';
import { useOptionalUser } from '../auth.tsx';
import { outbox } from '../client.ts';
import type { FlushResult } from '../lib/outbox.ts';

/** Avisado depois de cada rodada da fila: a conversa aberta junta as mensagens que acabaram de sair. */
export const OUTBOX_EVENT = 'askout:outbox-flushed';

/**
 * Manda a fila de envios guardada sem internet: ao abrir o app, quando o aparelho avisa que voltou a conexão,
 * ao voltar para o app e a cada 20 segundos.
 */
export function OutboxFlusher() {
  const owner = useOptionalUser()?.profile.userId;
  useEffect(() => {
    if (!owner) return;
    let stopped = false;
    const run = () => {
      // Fila vazia não faz pedido nenhum.
      if (stopped) return;
      void outbox.flush(owner).then((result: FlushResult) => {
        if (result.sent.length > 0 || result.dropped.length > 0) window.dispatchEvent(new CustomEvent<FlushResult>(OUTBOX_EVENT, { detail: result }));
      });
    };
    // Um instante depois de abrir, para não disputar com o carregamento das telas.
    const first = window.setTimeout(run, 1500);
    const timer = window.setInterval(run, 20_000);
    const onVisible = () => document.visibilityState === 'visible' && run();
    window.addEventListener('online', run);
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('online', run);
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [owner]);
  return null;
}
