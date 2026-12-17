import { useEffect, useState } from 'react';
import { EmptyState, ErrorState, Loading, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { AlertIcon } from '../components/icons.tsx';
import { useTitle } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import { reportReasonLabel, reportStatusLabel, reportSubjectLabel } from '../lib/my-reports.ts';
import type { MyReport } from '../lib/my-reports.ts';

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Configurações > Suas denúncias: o que você denunciou, se a equipe já analisou e a resposta dela, quando houver.
 * Abrir a tela conta como ter visto as respostas (o aviso ao abrir o app não volta).
 */
export function MyReportsScreen() {
  useTitle(t('Suas denúncias'));
  const [items, setItems] = useState<MyReport[] | undefined>();
  const [error, setError] = useState<string | undefined>();

  async function load() {
    setError(undefined);
    try {
      const { items: list } = await api.myReports();
      setItems(list);
      if (list.some((r) => r.reply && !r.reply.seen)) api.markReportRepliesSeen().catch(() => undefined);
    } catch (failure) {
      setError(toApiError(failure).message);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <PageHead title={t('Suas denúncias')} back="/configuracao" />
      {items && items.length > 0 ? <p className="muted">{t('O que você denunciou e o que a equipe do AskouT decidiu.')}</p> : null}
      {error && !items ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!items && !error ? <Loading /> : null}
      {items && items.length === 0 ? <EmptyState title={t('Nenhuma denúncia')} icon={<AlertIcon />}>{t('Quando você denunciar algo, acompanhe aqui a análise da equipe.')}</EmptyState> : null}
      {items && items.length > 0 ? (
        <ul className="myreports">
          {items.map((r) => (
            <li key={r.key} className="myreports__item">
              <div className="myreports__head">
                <span className="myreports__title">{reportSubjectLabel(r.subject)}</span>
                <span className={`myreports__status myreports__status--${r.status.toLowerCase()}`}>{reportStatusLabel(r.status)}</span>
              </div>
              <span className="myreports__sub">
                {reportReasonLabel(r.reason)} · {t('denunciado em {day}', { day: day(r.createdAt) })}
              </span>
              {r.reply ? (
                <div className={`myreports__reply${r.reply.seen ? '' : ' myreports__reply--new'}`}>
                  <span className="myreports__replyhead">
                    {t('Resposta da equipe')} · {day(r.reply.createdAt)}
                  </span>
                  <p className="myreports__replytext">{r.reply.message}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
