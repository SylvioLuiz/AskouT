import { Sheet } from './agenda.tsx';
import { CheckIcon, GlobeIcon, TagIcon, UserIcon, UsersIcon } from './icons.tsx';
import { t } from '../lib/i18n/index.ts';
import type { AlbumPhotoVisibility } from '../lib/types.ts';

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
export function AlbumVisibilitySheet({ count, groups, photosCanBePublic, current, onPick, onClose }: { count?: number; groups: { id: string; name: string }[]; photosCanBePublic: boolean; current?: AlbumVisibilityChoice; onPick: (choice: AlbumVisibilityChoice) => void; onClose: () => void }) {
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
        {options.map((o) => (
          <li key={o.key}>
            <button type="button" role="radio" aria-checked={o.key === currentKey} className="menulist__item albumvis__item" onClick={() => onPick(o.choice)}>
              <span className="menulist__lead">{o.icon}</span>
              <span className="albumvis__text">
                <span>{o.title}</span>
                <span className="muted albumvis__hint">{o.hint}</span>
              </span>
              {o.key === currentKey ? <CheckIcon /> : null}
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">{t('Você e quem estiver marcado na foto sempre veem.')}</p>
    </Sheet>
  );
}
