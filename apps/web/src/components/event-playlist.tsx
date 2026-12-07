import { useState } from 'react';
import { Sheet } from './agenda.tsx';
import { EventRow } from './event-compose.tsx';
import { MusicIcon, XIcon } from './icons.tsx';
import { Button, Field } from './ui.tsx';
import { playlistServiceName } from '../lib/playlist.ts';
import type { EventPlaylistView } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';

const SERVICES = 'Spotify, YouTube Music, Deezer, Apple Music, SoundCloud, Tidal ou Amazon Music';

/** Linha "Playlist" da criação/edição do evento: abre a folha para colar o link; o X tira a playlist. */
export function EventPlaylistRow({ value, onChange, disabled }: { value: string; onChange: (url: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const service = playlistServiceName(value);
  return (
    <>
      <EventRow
        icon={<MusicIcon />}
        label={t('Playlist')}
        value={value.trim() ? (service ?? t('Link colado')) : null}
        placeholder={t('Opcional')}
        onClick={() => setOpen(true)}
        disabled={disabled}
        trailing={
          value.trim() ? (
            <button type="button" className="evrow__clear" onClick={() => onChange('')} aria-label={t('Tirar a playlist')}>
              <XIcon />
            </button>
          ) : null
        }
      />
      {open ? (
        <EventPlaylistSheet
          value={value}
          onClose={() => setOpen(false)}
          onSave={(url) => {
            onChange(url);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function EventPlaylistSheet({ value, onSave, onClose }: { value: string; onSave: (url: string) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(value);
  const trimmed = draft.trim();
  const unknown = trimmed !== '' && playlistServiceName(trimmed) === null;
  return (
    <Sheet title={t('Playlist do evento')} onClose={onClose}>
      <p className="muted">{t('Cole o link de uma playlist do {services}. Quem abrir o evento ouve por aqui ou abre no app de música.', { services: SERVICES })}</p>
      <Field
        label={t('Link da playlist')}
        value={draft}
        onChange={setDraft}
        type="url"
        inputMode="url"
        autoComplete="off"
        maxLength={500}
        autoFocus
        placeholder="https://open.spotify.com/playlist/…"
        error={unknown ? t('Esse link não é de um serviço de música que o AskouT conhece') : undefined}
        hint={t('Dica: no app de música, toque em Compartilhar e depois em Copiar link. Para todo mundo poder adicionar músicas, deixe a playlist colaborativa lá no app.')}
      />
      <Button full disabled={unknown} onClick={() => onSave(trimmed)}>
        {trimmed ? t('Usar esta playlist') : t('Sem playlist')}
      </Button>
    </Sheet>
  );
}

/** Página do evento: o player do próprio serviço (quando ele tem um) e o botão para abrir no app de música. */
export function EventPlaylistPlayer({ playlist }: { playlist: EventPlaylistView }) {
  return (
    <div className="evplaylist">
      {playlist.embedUrl ? (
        <iframe
          className="evplaylist__player"
          src={playlist.embedUrl}
          title={t('Playlist no {service}', { service: playlist.label })}
          height={playlist.embedHeight}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : null}
      <a className="btn btn--secondary btn--full evplaylist__open" href={playlist.url} target="_blank" rel="noopener noreferrer nofollow">
        <MusicIcon />
        {t('Abrir no {service}', { service: playlist.label })}
      </a>
    </div>
  );
}
