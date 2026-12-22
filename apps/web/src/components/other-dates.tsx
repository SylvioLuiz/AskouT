import { useState } from 'react';
import { Sheet } from './agenda.tsx';
import { formatWhen } from '../lib/chat.ts';
import { t } from '../lib/i18n/index.ts';
import type { EventDateRef } from '../lib/types.ts';
import { Link } from '../router.tsx';

/** Botão "+3 datas" do evento que se repete no mesmo lugar: abre a lista, e cada data leva ao evento daquele dia. */
export function OtherDates({ dates, className }: { dates: readonly EventDateRef[] | undefined; className: string }) {
  const [open, setOpen] = useState(false);
  if (!dates || dates.length === 0) return null;
  const now = new Date();
  const label = dates.length === 1 ? t('+1 data') : t('+{n} datas', { n: dates.length });
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={t('{label}: ver outras datas deste evento', { label })}>
        {label}
      </button>
      {open ? (
        <Sheet title={t('Outras datas')} onClose={() => setOpen(false)}>
          <ul className="sharelist">
            {dates.map((d) => (
              <li key={d.id}>
                <Link to={`/eventos/${encodeURIComponent(d.id)}`} className="sharelist__item otherdates__item">
                  <strong>{formatWhen(d.startsAt, d.endsAt, now)}</strong>
                  <span>{d.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
    </>
  );
}
