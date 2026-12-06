import { useEffect, useRef, useState } from 'react';
import { api } from '../client.ts';
import { useUser } from '../auth.tsx';
import { t } from '../lib/i18n/index.ts';
import { reportSubjectLabel } from '../lib/my-reports.ts';
import type { MyReport } from '../lib/my-reports.ts';
import { shouldShowOnboarding } from '../lib/onboarding.ts';
import { navigate, usePathname } from '../router.tsx';
import { Sheet } from './agenda.tsx';
import { Button } from './ui.tsx';

/** Espera um pouco depois de abrir, para não chegar junto com os pedidos do sistema. */
const PROMPT_DELAY_MS = 2500;
/** Ao voltar para o app (estava em segundo plano), confere de novo, no máximo uma vez por este intervalo. */
const RECHECK_MS = 60_000;
const LIST_PATH = '/configuracao/denuncias';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Quando a equipe do AskouT responde uma denúncia sua, a resposta aparece aqui ao abrir o app (ou ao voltar para ele),
 * até você fechar. Uma de cada vez; as outras vêm em seguida. Tudo também fica em Configurações > Suas denúncias.
 */
export function ReportReplyPrompt() {
  const user = useUser();
  const pathname = usePathname();
  const [queue, setQueue] = useState<MyReport[]>([]);
  const lastCheck = useRef(0);

  useEffect(() => {
    if (shouldShowOnboarding(storage(), user)) return;
    let cancelled = false;
    const check = () => {
      if (Date.now() - lastCheck.current < RECHECK_MS) return;
      lastCheck.current = Date.now();
      api
        .reportReplies()
        .then(({ items }) => {
          if (!cancelled && items.length > 0) setQueue(items);
        })
        .catch(() => undefined);
    };
    const timer = setTimeout(check, PROMPT_DELAY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // Uma vez por abertura do app (por conta), mais as voltas do segundo plano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const current = queue[0];
  // Na própria lista as respostas já aparecem (e são marcadas como vistas lá).
  if (!current?.reply || pathname === LIST_PATH) return null;

  function close(goToList: boolean) {
    if (current?.reply) api.markReportRepliesSeen([current.reply.id]).catch(() => undefined);
    setQueue((q) => q.slice(1));
    if (goToList) {
      setQueue([]);
      navigate(LIST_PATH);
    }
  }

  return (
    <Sheet title={t('Resposta à sua denúncia')} onClose={() => close(false)}>
      <p className="muted sheet__lead">{t('A equipe do AskouT analisou sua denúncia sobre: {what}.', { what: reportSubjectLabel(current.subject) })}</p>
      <blockquote className="replyprompt__text">{current.reply.message}</blockquote>
      <div className="sheetactions">
        <Button full onClick={() => close(false)}>
          {queue.length > 1 ? t('Próxima resposta') : t('Entendi')}
        </Button>
        <Button variant="quiet" full onClick={() => close(true)}>
          {t('Ver suas denúncias')}
        </Button>
      </div>
    </Sheet>
  );
}
