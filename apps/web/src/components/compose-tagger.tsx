import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { Sheet } from './agenda.tsx';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from './icons.tsx';
import { Avatar, Loading, EmptyState } from './ui.tsx';
import { api } from '../client.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import type { DraftImage } from '../lib/post-draft.ts';
import type { PublicProfile } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';

/** Onde a pessoa está numa das fotos do rascunho (pela `key` do item, que não muda se a ordem mudar). */
export interface DraftTagSpot {
  key: string;
  x: number;
  y: number;
}

export const POST_TAGS_MAX = 10;

/** Quem foi marcado e não é amigo: guardado aqui para o nome e a foto continuarem aparecendo no rascunho. */
const strangersSeen = new Map<string, PublicProfile>();
export function taggedProfile(userId: string): PublicProfile | undefined {
  return strangersSeen.get(userId);
}

/**
 * Marcar pessoas como no Instagram: a foto em tela cheia, toca no ponto onde a pessoa está,
 * busca o nome e a etiqueta fica na foto. Tocar no × da etiqueta tira a marcação.
 */
export function ComposeTagger({
  items,
  tags,
  spots,
  onChange,
  onClose,
  strangers = false,
}: {
  /** Post: dá para marcar quem não é amigo (perfil público); a marcação fica esperando a pessoa aprovar. */
  strangers?: boolean;
  items: readonly DraftImage[];
  tags: readonly string[];
  spots: Readonly<Record<string, DraftTagSpot>>;
  onChange: (tags: string[], spots: Record<string, DraftTagSpot>) => void;
  onClose: () => void;
}) {
  const friends = useAsync(() => api.friends(), []);
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState<{ x: number; y: number } | undefined>();
  const image = items[index];
  const byId = useMemo(() => new Map([...strangersSeen, ...(friends.data ?? []).map((f) => [f.userId, f] as const)]), [friends.data, tags]);
  const friendIds = useMemo(() => new Set((friends.data ?? []).map((f) => f.userId)), [friends.data]);
  const name = (id: string) => byId.get(id)?.username ?? '…';
  const here = image ? Object.entries(spots).filter(([, s]) => s.key === image.key) : [];
  const withoutSpot = tags.filter((id) => !spots[id] || !items.some((i) => i.key === spots[id]!.key));

  function tap(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('.tagspot')) return;
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    setPending({ x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) });
  }

  function pick(person: PublicProfile) {
    if (!friendIds.has(person.userId)) strangersSeen.set(person.userId, person);
    if (!image || !pending) return;
    const nextTags = tags.includes(person.userId) ? [...tags] : [...tags, person.userId];
    onChange(nextTags, { ...spots, [person.userId]: { key: image.key, ...pending } });
    setPending(undefined);
  }

  function remove(id: string) {
    const next = { ...spots };
    delete next[id];
    onChange(tags.filter((x) => x !== id), next);
  }

  return (
    <div className="tagger" role="dialog" aria-modal="true" aria-label={t('Marcar pessoas')}>
      <header className="compose__bar tagger__bar">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t('Voltar')}>
          <ChevronLeftIcon />
        </button>
        <h1 className="compose__title">{t('Marcar pessoas')}</h1>
        <button type="button" className="compose__next" onClick={onClose}>
          {t('Concluir')}
        </button>
      </header>

      {image ? (
        <div className="tagger__stage" onClick={tap}>
          <img src={image.preview} alt="" draggable={false} />
          <span className="tagspots">
            {here.map(([id, s]) => (
              <span key={id} className={`tagspot tagger__spot${s.y > 0.8 ? ' tagspot--up' : ''}`} style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}>
                {name(id)}
                <button type="button" className="tagger__x" aria-label={t('Tirar {name}', { name: name(id) })} onClick={() => remove(id)}>
                  <XIcon />
                </button>
              </span>
            ))}
            {pending ? <span className="tagspot tagspot--new" style={{ left: `${pending.x * 100}%`, top: `${pending.y * 100}%` }} aria-hidden="true" /> : null}
          </span>
          {items.length > 1 ? (
            <>
              {index > 0 ? (
                <button type="button" className="tagger__nav tagger__nav--prev" aria-label={t('Foto anterior')} onClick={(e) => { e.stopPropagation(); setIndex(index - 1); setPending(undefined); }}>
                  <ChevronLeftIcon />
                </button>
              ) : null}
              {index < items.length - 1 ? (
                <button type="button" className="tagger__nav tagger__nav--next" aria-label={t('Próxima foto')} onClick={(e) => { e.stopPropagation(); setIndex(index + 1); setPending(undefined); }}>
                  <ChevronRightIcon />
                </button>
              ) : null}
              <span className="tagger__dots" aria-hidden="true">
                {items.map((it, i) => <span key={it.key} className={i === index ? 'is-on' : undefined} />)}
              </span>
            </>
          ) : null}
        </div>
      ) : null}

      <p className="tagger__hint">{image ? t('Toque na foto para marcar pessoas.') : t('Escolha quem estava com você.')}</p>
      <p className="muted tagger__note">{strangers ? t('Quem não é seu amigo recebe a marcação para aprovar. Cada pessoa precisa aceitar para o post aparecer no perfil e no feed dela.') : t('Só amigos. Cada pessoa precisa aceitar a marcação para o post aparecer no perfil e no feed dela.')}</p>

      {tags.length > 0 ? (
        <ul className="tagger__list" aria-label={t('Marcados')}>
          {tags.map((id) => {
            const p = byId.get(id);
            return (
              <li key={id} className="tagger__row">
                {p ? <Avatar profile={p} size={36} /> : null}
                <span className="tagger__who">
                  <strong>{p?.username ?? '…'}</strong>
                  {withoutSpot.includes(id) && image ? <span className="muted">{t('Sem lugar na foto')}</span> : !friendIds.has(id) && friends.data ? <span className="muted">{t('Vai pedir aprovação')}</span> : p?.displayName ? <span className="muted">{p.displayName}</span> : null}
                </span>
                <button type="button" className="iconbtn" aria-label={t('Tirar {name}', { name: p?.username ?? '' })} onClick={() => remove(id)}>
                  <XIcon />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {!image ? (
        <button type="button" className="tagger__add" onClick={() => setPending({ x: 0.5, y: 0.5 })}>
          {t('Adicionar pessoa')}
        </button>
      ) : null}

      {pending ? (
        <TagSearchSheet
          friends={friends.data}
          loading={friends.loading && !friends.data}
          full={tags.length >= POST_TAGS_MAX}
          strangers={strangers}
          onPick={(p) => (image ? pick(p) : (!friendIds.has(p.userId) && strangersSeen.set(p.userId, p), onChange(tags.includes(p.userId) ? [...tags] : [...tags, p.userId], { ...spots }), setPending(undefined)))}
          onClose={() => setPending(undefined)}
        />
      ) : null}
    </div>
  );
}

function TagSearchSheet({ friends, loading, full, strangers, onPick, onClose }: { friends: PublicProfile[] | undefined; loading: boolean; full: boolean; strangers: boolean; onPick: (p: PublicProfile) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const friendIds = new Set((friends ?? []).map((f) => f.userId));
  const matchFriends = (friends ?? []).filter((m) => q === '' || m.username.toLowerCase().includes(q) || (m.displayName ?? '').toLowerCase().includes(q));
  // Quem não é amigo vem da busca geral (2 letras ou mais). Perfil privado só pode ser marcado por amigos.
  const debounced = useDebounced(q, 250);
  const [others, setOthers] = useState<{ q: string; people: PublicProfile[] }>({ q: '', people: [] });
  useEffect(() => {
    if (!strangers || debounced.length < 2) return;
    let live = true;
    void api.searchProfiles(debounced, 12).then((people) => live && setOthers({ q: debounced, people })).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [strangers, debounced]);
  const extra = strangers && q.length >= 2 && others.q === debounced ? others.people.filter((p) => !friendIds.has(p.userId)) : [];
  const people = [...matchFriends, ...extra];
  return (
    <Sheet title={t('Quem está aqui?')} onClose={onClose}>
      <label className="sharesheet__search">
        <SearchIcon />
        <span className="visually-hidden">{strangers ? t('Buscar pessoa') : t('Buscar amigo')}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Buscar')} autoComplete="off" enterKeyHint="search" autoFocus />
      </label>
      {loading ? <Loading shape="rows" /> : null}
      {full ? <p className="muted">{t('Você pode marcar até {n} pessoas.', { n: POST_TAGS_MAX })}</p> : null}
      {!loading && friends && people.length === 0 ? <EmptyState compact title={strangers ? t('Ninguém com esse nome.') : t('Ninguém com esse nome entre os seus amigos.')} /> : null}
      {!full ? (
        <ul className="albumpeoplelist">
          {people.map((m) => (
            <li key={m.userId}>
              <button type="button" className="albumpick" onClick={() => onPick(m)} disabled={!friendIds.has(m.userId) && m.isPrivate}>
                <Avatar profile={m} size={40} />
                <span className="albumpick__text">
                  <span className="albumperson__name">{m.username}</span>
                  {friendIds.has(m.userId) ? (m.displayName ? <span className="muted">{m.displayName}</span> : null) : <span className="muted">{m.isPrivate ? t('Perfil privado: só amigos marcam') : t('Não é seu amigo · vai pedir aprovação')}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Sheet>
  );
}
