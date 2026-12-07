import { useState } from 'react';
import { Sheet } from './agenda.tsx';
import { CheckIcon, ChevronRightIcon, GlobeIcon, LockIcon, TagIcon, UserIcon, UsersIcon } from './icons.tsx';
import { api } from '../client.ts';
import { toApiError } from '../lib/errors.ts';
import { t } from '../lib/i18n/index.ts';
import { showToast } from '../lib/toast.ts';
import type { AlbumLimit, AlbumPhotoVisibility } from '../lib/types.ts';

/** A escolha cabe no limite do evento? (Nada público: tudo menos pública; só marcados: só marcados.) */
export function allowedByLimit(visibility: AlbumPhotoVisibility, limit: AlbumLimit | undefined): boolean {
  if (limit === 'TAGGED_ONLY') return visibility === 'TAGGED';
  if (limit === 'NO_PUBLIC') return visibility !== 'PUBLIC';
  return true;
}

export function albumLimitLabel(limit: AlbumLimit | undefined): string {
  if (limit === 'NO_PUBLIC') return t('Nada público');
  if (limit === 'TAGGED_ONLY') return t('Só marcados');
  return t('Sem limite');
}

/** O que quem posta escolhe: quem vê a foto (e, com GROUP, qual grupo do evento). */
export interface AlbumVisibilityChoice {
  visibility: AlbumPhotoVisibility;
  groupId?: string;
}

/** Texto curto de quem vê a foto, para o menu da foto. */
export function albumVisibilityLabel(visibility: AlbumPhotoVisibility | undefined, groupName?: string | null): string {
  switch (visibility) {
    case 'PUBLIC':
      return t('Público');
    case 'TAGGED':
      return t('Só marcados na foto');
    case 'GROUP':
      return groupName ? t('Só o grupo {name}', { name: groupName }) : t('Só o grupo');
    default:
      return t('Só amigos que foram');
  }
}

/** Ícone de quem vê a foto. */
export function AlbumVisibilityIcon({ visibility }: { visibility: AlbumPhotoVisibility | undefined }) {
  if (visibility === 'PUBLIC') return <GlobeIcon />;
  if (visibility === 'TAGGED') return <TagIcon />;
  if (visibility === 'GROUP') return <UsersIcon />;
  return <UserIcon />;
}

/**
 * "Quem pode ver?": pergunta na hora de publicar no álbum (e ao trocar depois). Quem postou e quem está marcado sempre
 * veem. Grupos: os do evento em que a pessoa está (um evento pode ter vários, como um grupo privado de amigos que vão).
 */
export function AlbumVisibilitySheet({ count, groups, photosCanBePublic, current, limit, onPick, onClose }: { count?: number; groups: { id: string; name: string }[]; photosCanBePublic: boolean; current?: AlbumVisibilityChoice; /** Limite do evento: o que não cabe fica desligado. */ limit?: AlbumLimit; onPick: (choice: AlbumVisibilityChoice) => void; onClose: () => void }) {
  const options: { key: string; choice: AlbumVisibilityChoice; icon: React.ReactNode; title: string; hint: string }[] = [
    { key: 'PUBLIC', choice: { visibility: 'PUBLIC' }, icon: <GlobeIcon />, title: t('Público'), hint: photosCanBePublic ? t('Todos que abrem o evento veem. Aparece também nas fotos do local.') : t('Todos que abrem o evento veem.') },
    { key: 'FRIENDS', choice: { visibility: 'FRIENDS' }, icon: <UserIcon />, title: t('Só amigos que foram'), hint: t('Quem foi ao evento e é seu amigo.') },
    { key: 'TAGGED', choice: { visibility: 'TAGGED' }, icon: <TagIcon />, title: t('Só marcados na foto'), hint: t('Só quem você marcar na foto.') },
    ...groups.map((g) => ({ key: `GROUP:${g.id}`, choice: { visibility: 'GROUP' as const, groupId: g.id }, icon: <UsersIcon />, title: t('Só o grupo {name}', { name: g.name }), hint: t('Só quem está nesse grupo do evento.') })),
  ];
  const currentKey = current ? (current.visibility === 'GROUP' ? `GROUP:${current.groupId ?? ''}` : current.visibility) : undefined;
  return (
    <Sheet title={count === undefined ? t('Quem pode ver esta foto?') : count === 1 ? t('Quem pode ver a foto?') : t('Quem pode ver as {n} fotos?', { n: count })} onClose={onClose}>
      <ul className="menulist albumvis" role="radiogroup" aria-label={t('Quem pode ver')}>
        {options.map((o) => {
          const blocked = !allowedByLimit(o.choice.visibility, limit);
          return (
          <li key={o.key}>
            <button type="button" role="radio" aria-checked={o.key === currentKey} className="menulist__item albumvis__item" disabled={blocked} onClick={() => onPick(o.choice)}>
              <span className="menulist__lead">{blocked ? <LockIcon /> : o.icon}</span>
              <span className="albumvis__text">
                <span>{o.title}</span>
                <span className="muted albumvis__hint">{blocked ? t('Quem organiza o evento não deixa neste álbum.') : o.hint}</span>
              </span>
              {o.key === currentKey ? <CheckIcon /> : null}
            </button>
          </li>
          );
        })}
      </ul>
      {limit && limit !== 'ANY' ? <p className="muted">{t('Limite do álbum, definido por quem organiza: {limit}.', { limit: albumLimitLabel(limit) })}</p> : null}
      <p className="muted">{t('Você e quem estiver marcado na foto sempre veem.')}</p>
    </Sheet>
  );
}

/**
 * Quem organiza: limite do álbum do evento (sem limite, nada público ou só marcados). Nenhuma foto fica mais aberta que
 * isso; a escolha de cada foto fica guardada e volta a valer se o limite afrouxar.
 */
export function AlbumLimitControl({ eventId, limit, onChanged }: { eventId: string; limit: AlbumLimit; onChanged: (limit: AlbumLimit) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const options: { key: AlbumLimit; title: string; hint: string }[] = [
    { key: 'ANY', title: t('Sem limite'), hint: t('Cada um escolhe quem vê as próprias fotos, até público.') },
    { key: 'NO_PUBLIC', title: t('Nada público'), hint: t('Fotos públicas valem como só amigos que foram.') },
    { key: 'TAGGED_ONLY', title: t('Só marcados'), hint: t('Toda foto aparece só para quem postou e quem está marcado.') },
  ];
  async function pick(next: AlbumLimit) {
    setOpen(false);
    if (next === limit) return;
    setBusy(true);
    try {
      onChanged((await api.setEventAlbumLimit(eventId, next)).limit);
      showToast(t('Limite do álbum: {limit}', { limit: albumLimitLabel(next) }), 1800);
    } catch (failure) {
      showToast(toApiError(failure).message, 3000);
    }
    setBusy(false);
  }
  return (
    <>
      <ul className="menulist albumlimit">
        <li>
          <button type="button" className="menulist__item" disabled={busy} aria-busy={busy || undefined} onClick={() => setOpen(true)}>
            <span className="menulist__lead"><LockIcon /></span>
            <span className="albumvis__text">
              <span>{t('Limite do álbum')}</span>
              <span className="muted albumvis__hint">{t('Você organiza: nenhuma foto fica mais aberta que isso.')}</span>
            </span>
            <span className="muted">{albumLimitLabel(limit)}</span>
            <ChevronRightIcon />
          </button>
        </li>
      </ul>
      {open ? (
        <Sheet title={t('Limite do álbum')} onClose={() => setOpen(false)}>
          <ul className="menulist albumvis" role="radiogroup" aria-label={t('Limite do álbum')}>
            {options.map((o) => (
              <li key={o.key}>
                <button type="button" role="radio" aria-checked={o.key === limit} className="menulist__item albumvis__item" onClick={() => void pick(o.key)}>
                  <span className="albumvis__text">
                    <span>{o.title}</span>
                    <span className="muted albumvis__hint">{o.hint}</span>
                  </span>
                  {o.key === limit ? <CheckIcon /> : null}
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">{t('A escolha de cada foto fica guardada: se você afrouxar o limite, ela volta a valer.')}</p>
        </Sheet>
      ) : null}
    </>
  );
}
