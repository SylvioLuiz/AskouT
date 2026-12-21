import { useEffect, useMemo, useState } from 'react';
import { outbox } from '../client.ts';
import type { OutboxJob } from '../lib/outbox.ts';
import { t } from '../lib/i18n/index.ts';
import { PlayIcon, XIcon } from './icons.tsx';

/** O que está esperando a internet nesta conversa (atualiza sozinho quando a fila muda). */
export function useQueued(owner: string | undefined, conversationId: string): readonly OutboxJob[] {
  const [queued, setQueued] = useState<readonly OutboxJob[]>([]);
  useEffect(() => {
    if (!owner) {
      setQueued([]);
      return;
    }
    const sync = () => setQueued(outbox.pending(owner, conversationId));
    sync();
    return outbox.subscribe(sync);
  }, [owner, conversationId]);
  return queued;
}

/** Faixa acima do campo: os envios guardados sem internet, com a opção de tentar já ou tirar um da fila. */
export function OutboxBar({ queued, onRetry }: { queued: readonly OutboxJob[]; onRetry: () => void }) {
  const previews = useMemo(() => new Map(queued.flatMap((job) => (job.kind === 'media' && job.blob.type.startsWith('image/') ? [[job.id, URL.createObjectURL(job.blob)] as const] : []))), [queued]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);
  if (queued.length === 0) return null;
  return (
    <div className="stagebar outboxbar" role="status" aria-live="polite">
      <p className="outboxbar__text">
        {queued.length === 1 ? t('1 envio esperando a internet. Sai sozinho quando a conexão voltar.') : t('{count} envios esperando a internet. Saem sozinhos quando a conexão voltar.', { count: queued.length })}{' '}
        <button type="button" className="outboxbar__retry" onClick={onRetry}>
          {t('Tentar agora')}
        </button>
      </p>
      <ul className="stagebar__list">
        {queued.map((job) => (
          <li key={job.id} className="stagebar__item outboxbar__item">
            {job.kind === 'media' ? (
              previews.has(job.id) ? (
                <img src={previews.get(job.id)} alt="" draggable={false} />
              ) : (
                <span className="stagebar__video">
                  <PlayIcon />
                </span>
              )
            ) : job.kind === 'gif' ? (
              <span className="outboxbar__label">GIF</span>
            ) : (
              <span className="outboxbar__label outboxbar__label--text">{job.body}</span>
            )}
            <button type="button" className="stagebar__remove" aria-label={t('Tirar da fila')} onClick={() => void outbox.discard(job.id)}>
              <XIcon />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
