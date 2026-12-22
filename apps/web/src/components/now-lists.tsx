import { useState } from 'react';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { intlLocale, t } from '../lib/i18n/index.ts';
import type { FlashBroadcastList } from '../lib/types.ts';
import { Sheet } from './agenda.tsx';
import { CheckIcon, ChevronRightIcon, EditIcon, PlusIcon } from './icons.tsx';
import { NowFace } from './now-invite.tsx';
import { Button, Confirm, ErrorState, Field, Loading, Notice, EmptyState } from './ui.tsx';

/** Limites iguais aos da API. */
export const FLASH_LIST_NAME_MAX = 40;
export const FLASH_LIST_MESSAGE_MAX = 140;
const FLASH_LIST_MEMBERS_MAX = 200;

type Feedback = { tone: 'ok' | 'error'; text: string };

/**
 * Listas de transmissão do NOW: grupos de amigos que você monta para mandar um aviso extra ("estou disponível"), com
 * mensagem, além do aviso que vai para todos os amigos quando você liga o NOW. Só você vê as listas: quem recebe não
 * sabe o nome nem quem mais está nela. Com o NOW desligado dá para montar as listas, mas não avisar.
 */
export function NowListsSheet({ active, onClose, onFeedback }: { active: boolean; onClose: () => void; onFeedback: (f: Feedback) => void }) {
  const lists = useAsync(() => api.flashLists(), []);
  const [editing, setEditing] = useState<FlashBroadcastList | 'new' | undefined>();
  const [chosen, setChosen] = useState<string | undefined>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  if (editing) {
    return (
      <ListEditor
        list={editing === 'new' ? undefined : editing}
        onBack={() => setEditing(undefined)}
        onSaved={(saved) => {
          setEditing(undefined);
          if (saved) setChosen(saved.id);
          lists.reload();
        }}
      />
    );
  }

  const items = lists.data ?? [];
  const selected = items.find((l) => l.id === (chosen ?? (items.length === 1 ? items[0]!.id : undefined)));
  const waitUntil = selected?.cooldownUntil && Date.parse(selected.cooldownUntil) > Date.now() ? selected.cooldownUntil : null;
  const tooLong = Array.from(message.trim()).length > FLASH_LIST_MESSAGE_MAX;

  async function send() {
    if (!selected) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.sendFlashList(selected.id, message);
      onFeedback({ tone: 'ok', text: result.sent === 1 ? t('Aviso enviado para 1 amigo da lista {name}.', { name: selected.name }) : t('Aviso enviado para {count} amigos da lista {name}.', { count: result.sent, name: selected.name }) });
      onClose();
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('Listas de transmissão')} onClose={() => (busy ? undefined : onClose())}>
      <p className="muted">{t('Avise só um grupo de amigos que você está disponível, com uma mensagem. É um aviso extra, além do que vai para todos quando você liga o NOW. Só você vê as listas.')}</p>
      {lists.loading && !lists.data ? <Loading /> : null}
      {lists.error && !lists.data ? <ErrorState message={lists.error.message} onRetry={lists.reload} /> : null}
      {lists.data && items.length === 0 ? <EmptyState compact title={t('Você ainda não tem listas. Crie uma, por exemplo "Rolê de sexta" ou "Galera do trampo".')} /> : null}
      {items.length > 0 ? (
        <ul className="nowlists" role={active ? 'radiogroup' : undefined} aria-label={active ? t('Escolha a lista') : t('Suas listas')}>
          {items.map((l) => (
            <li key={l.id} className="nowlists__row">
              <span className="nowlists__main">
                <span className="nowlists__faces">
                  {l.members.slice(0, 3).map((m) => (
                    <NowFace key={m.userId} profile={m} size={28} link />
                  ))}
                </span>
                {active ? (
                  <button type="button" role="radio" aria-checked={selected?.id === l.id} className="nowlists__item" onClick={() => setChosen(l.id)}>
                    <span className="nowpick__name">
                      <strong>{l.name}</strong>
                      <span>{l.members.length === 1 ? t('1 amigo') : t('{count} amigos', { count: l.members.length })}</span>
                    </span>
                    <span className="nowpick__check" aria-hidden="true">
                      {selected?.id === l.id ? <CheckIcon /> : null}
                    </span>
                  </button>
                ) : (
                  // NOW desligado: não há o que mandar, então a escolha da lista fica desativada (só dá para editar).
                  <span className="nowlists__item nowlists__item--off" aria-disabled="true">
                    <span className="nowpick__name">
                      <strong>{l.name}</strong>
                      <span>{l.members.length === 1 ? t('1 amigo') : t('{count} amigos', { count: l.members.length })}</span>
                    </span>
                  </span>
                )}
              </span>
              <button type="button" className="nowlists__edit" aria-label={t('Editar a lista {name}', { name: l.name })} onClick={() => setEditing(l)}>
                <EditIcon />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="nowask nowask--dashed nowlists__new" onClick={() => setEditing('new')}>
        <PlusIcon />
        {t('Nova lista')}
      </button>

      {items.length > 0 ? (
        active ? (
          <div className="nowlists__send">
            <Field
              label={t('Mensagem (opcional)')}
              placeholder={t('Ex.: Quem topa um chopp na Augusta?')}
              value={message}
              onChange={setMessage}
              multiline
              autoComplete="off"
              maxLength={FLASH_LIST_MESSAGE_MAX + 20}
              error={tooLong ? t('Use no máximo {max} caracteres', { max: FLASH_LIST_MESSAGE_MAX }) : undefined}
              hint={message ? `${Array.from(message.trim()).length}/${FLASH_LIST_MESSAGE_MAX}` : undefined}
            />
            {waitUntil ? <p className="muted">{t('Você já avisou essa lista há pouco. Dá para mandar de novo às {time}.', { time: new Date(waitUntil).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) })}</p> : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button full loading={busy} disabled={!selected || tooLong || waitUntil !== null || selected.members.length === 0} onClick={() => void send()}>
              {selected ? t('Avisar {name}', { name: selected.name }) : t('Escolha uma lista')}
            </Button>
          </div>
        ) : (
          <p className="muted">{t('Ligue o NOW para avisar uma lista que você está disponível.')}</p>
        )
      ) : null}
    </Sheet>
  );
}

/** Criar ou editar uma lista: nome e amigos. */
function ListEditor({ list, onBack, onSaved }: { list?: FlashBroadcastList; onBack: () => void; onSaved: (list?: FlashBroadcastList) => void }) {
  const friends = useAsync(() => api.friends(), []);
  const [name, setName] = useState(list?.name ?? '');
  const [picked, setPicked] = useState<Set<string>>(new Set(list?.members.map((m) => m.userId) ?? []));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const q = query.trim().toLowerCase();
  const all = friends.data ?? [];
  const shown = all.filter((p) => p.username.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q));
  const nameTooLong = Array.from(name.trim()).length > FLASH_LIST_NAME_MAX;

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < FLASH_LIST_MEMBERS_MAX) next.add(id);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      const userIds = [...picked];
      const saved = list ? await api.updateFlashList(list.id, { name: name.trim(), userIds }) : await api.createFlashList(name.trim(), userIds);
      onSaved(saved);
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!list) return;
    setBusy(true);
    try {
      await api.deleteFlashList(list.id);
      onSaved();
    } catch (failure) {
      setError(toApiError(failure).message);
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  return (
    <Sheet title={list ? t('Editar lista') : t('Nova lista')} onClose={() => (busy ? undefined : onBack())}>
      <button type="button" className="nowlists__back" onClick={onBack} disabled={busy}>
        <span aria-hidden="true">
          <ChevronRightIcon />
        </span>
        {t('Voltar para as listas')}
      </button>
      <Field
        label={t('Nome da lista')}
        placeholder={t('Ex.: Rolê de sexta')}
        value={name}
        onChange={setName}
        autoComplete="off"
        maxLength={FLASH_LIST_NAME_MAX + 10}
        error={nameTooLong ? t('Use no máximo {max} caracteres', { max: FLASH_LIST_NAME_MAX }) : undefined}
      />
      <Field label={t('Buscar amigo')} hideLabel placeholder={t('Buscar amigo')} value={query} onChange={setQuery} autoComplete="off" />
      {friends.loading && !friends.data ? <Loading /> : null}
      {friends.error && !friends.data ? <ErrorState message={friends.error.message} onRetry={friends.reload} /> : null}
      {friends.data && all.length === 0 ? <EmptyState compact title={t('Você ainda não tem amigos no AskouT.')} /> : null}
      <ul className="nowpick">
        {shown.map((p) => (
          <li key={p.userId} className="nowpick__row">
            <NowFace profile={p} size={40} link />
            <button type="button" className="nowpick__item" aria-pressed={picked.has(p.userId)} onClick={() => toggle(p.userId)}>
              <span className="nowpick__name">
                <strong>{p.username}</strong>
                <span>{p.displayName}</span>
              </span>
              <span className="nowpick__check" aria-hidden="true">
                {picked.has(p.userId) ? <CheckIcon /> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button full loading={busy} disabled={name.trim() === '' || nameTooLong || picked.size === 0} onClick={() => void save()}>
        {picked.size === 0 ? t('Escolha os amigos') : picked.size === 1 ? t('Salvar lista com 1 amigo') : t('Salvar lista com {count} amigos', { count: picked.size })}
      </Button>
      {list ? (
        <Button full variant="quiet" disabled={busy} onClick={() => setConfirmDelete(true)}>
          {t('Apagar lista')}
        </Button>
      ) : null}
      {confirmDelete ? <Confirm question={t('Apagar a lista {name}? Ninguém é avisado.', { name: list?.name ?? '' })} confirmLabel={t('Apagar')} onConfirm={() => void remove()} onCancel={() => setConfirmDelete(false)} busy={busy} danger /> : null}
    </Sheet>
  );
}
