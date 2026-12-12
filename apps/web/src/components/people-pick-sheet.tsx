import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Sheet } from './agenda.tsx';
import { CheckIcon, SearchIcon } from './icons.tsx';
import { Avatar, Button, ErrorState, Loading } from './ui.tsx';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { filterTargets } from '../lib/share-targets.ts';
import type { ShareTarget } from '../lib/share-targets.ts';
import { t } from '../lib/i18n/index.ts';
import './share-sheet.css';

/**
 * Escolher pessoas (só amigos, nunca grupos) no mesmo formato da folha "Convidar pessoas": busca + grade com foto.
 * Usada para convidar ao criar um evento e para marcar pessoas num post. Quem escolheu fica com o ✓; "Concluir" fecha.
 */
export function PeoplePickSheet({ title, note, picked, onToggle, onClose }: { title: string; note?: ReactNode; picked: readonly string[]; onToggle: (userId: string) => void; onClose: () => void }) {
  const friends = useAsync(() => api.friends(), []);
  const [query, setQuery] = useState('');
  const targets = useMemo<ShareTarget[]>(
    () => (friends.data ?? []).map((p) => ({ key: `u:${p.userId}`, name: p.username, subtitle: p.displayName, userId: p.userId, profile: p })),
    [friends.data],
  );
  const visible = useMemo(() => filterTargets(targets, query), [targets, query]);
  const loading = friends.loading && !friends.data;
  const count = picked.length;

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="sharesheet">
        {targets.length > 0 ? (
          <label className="sharesheet__search">
            <SearchIcon />
            <span className="visually-hidden">{t('Buscar amigo')}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Buscar')} autoComplete="off" enterKeyHint="search" />
          </label>
        ) : null}
        {note ? <p className="muted sharesheet__note">{note}</p> : null}
        {loading ? <Loading /> : null}
        {!loading && friends.error ? <ErrorState message={friends.error.message} onRetry={friends.reload} /> : null}
        {!loading && !friends.error && targets.length === 0 ? (
          <div className="sharesheet__empty">
            <strong>{t('Você ainda não tem amigos no AskouT')}</strong>
            <span>{t('Amigos são quem você segue e que segue você de volta. Encontre pessoas no Explorar.')}</span>
          </div>
        ) : null}
        {!loading && targets.length > 0 && visible.length === 0 ? <p className="sharesheet__none">{t('Ninguém encontrado com esse nome.')}</p> : null}

        {!loading && visible.length > 0 ? (
          <ul className="sharesheet__grid" aria-label={t('Amigos')}>
            {visible.map((target) => {
              const userId = target.userId!;
              const on = picked.includes(userId);
              return (
                <li key={target.key}>
                  <button type="button" className={`sharesheet__person${on ? ' sharesheet__person--on' : ''}`} aria-pressed={on} onClick={() => onToggle(userId)}>
                    <span className="sharesheet__face">
                      {target.profile ? <Avatar profile={target.profile} size={56} /> : null}
                      {on ? (
                        <span className="sharesheet__check" aria-hidden="true">
                          <CheckIcon />
                        </span>
                      ) : null}
                    </span>
                    <span className="sharesheet__name">{target.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        <div className="sharesheet__foot">
          <Button full onClick={onClose}>
            {count === 0 ? t('Concluir') : count === 1 ? t('Concluir (1 pessoa)') : t('Concluir ({n} pessoas)', { n: count })}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
