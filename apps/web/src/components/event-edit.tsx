import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { CalendarIcon, CameraIcon, CarouselIcon, ChevronDownIcon, CropIcon, EventKindIcon, GlobeIcon, LocationIcon, LockIcon, PhotoIcon, PlusIcon, UsersIcon, XIcon } from './icons.tsx';
import { EventAudienceSheet, EventKindSheet, EventRow, EventWhenSheet } from './event-compose.tsx';
import { EventExtrasFields } from './event-extras.tsx';
import { EventPlaylistRow } from './event-playlist.tsx';
import { EventTicketRow } from './event-ticket.tsx';
import { EventEntryRow, EventLateJoinRow } from './event-entry.tsx';
import { EventInviteSheet } from './event-invite-picker.tsx';
import { LinkPlaceSheet } from './link-place-sheet.tsx';
import { PlacePhotoGrid } from './place-photo-grid.tsx';
import { Sheet } from './agenda.tsx';
import { useAlbumPhoto } from './album-photo.tsx';
import { PostponeQuestion } from './event-dates.tsx';
import { Button, EmptyState, ErrorState, Loading, Notice } from './ui.tsx';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { cropPostPhoto, looksLikeImage } from '../lib/image.ts';
import { CoverCropper } from './avatar-cropper.tsx';
import { WebImageButton } from './web-image-picker.tsx';
import { extrasDraftFrom, extrasFromDraft } from '../lib/event-extras.ts';
import type { EventExtrasDraft } from '../lib/event-extras.ts';
import { whenLabel } from '../lib/event-when.ts';
import { kindLabel as labelOfKind } from '../lib/event-types.ts';
import { entryUntilIso, entryUntilTime, eventProblem, isoToLocalInput, localToIso, POST_CAPTION_MAX } from '../lib/post-draft.ts';
import type { LinkedPlace } from '../lib/post-draft.ts';
import type { EventKind, ExplorePlace, PostView } from '../lib/types.ts';
import { t } from '../lib/i18n/index.ts';

type SheetName = 'when' | 'kind' | 'audience' | 'place' | 'invite' | 'cover' | 'placePhoto' | 'album';

/** Capa nova: foto enviada (galeria, câmera, web ou álbum, já ajustada) ou a foto de um local do Google, com o crédito. */
type NewCover =
  | { kind: 'UPLOAD'; file: File; dataUrl: string; /** Veio do álbum do evento: não oferece pôr no álbum de novo. */ fromAlbum: boolean }
  | { kind: 'PLACE'; photoPath: string; author: string | null; placeName: string };

/** Uma foto do álbum do evento na grade de escolher a capa. */
function AlbumPick({ albumId, photoId, onPick, busy }: { albumId: string; photoId: string; onPick: () => void; busy: boolean }) {
  const { url } = useAlbumPhoto(albumId, photoId);
  return (
    <button type="button" className="placegrid__item" onClick={onPick} disabled={busy || !url} aria-busy={busy || undefined}>
      {url ? <img src={url} alt={t('Foto do álbum')} loading="lazy" /> : null}
    </button>
  );
}

/** Folha "Do álbum": as fotos do álbum do evento que você pode ver. */
function AlbumCoverSheet({ eventId, onPick, onClose }: { eventId: string; onPick: (file: File) => void; onClose: () => void }) {
  const album = useAsync(() => api.eventAlbum(eventId), [eventId]);
  const [loading, setLoading] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const open = album.data?.state === 'OPEN' ? album.data.album : null;
  const photos = open?.photos ?? [];

  async function pick(photoId: string) {
    if (!open) return;
    setLoading(photoId);
    setFailed(false);
    try {
      const blob = await api.albumPhoto(open.id, photoId, true).catch(() => api.albumPhoto(open.id, photoId));
      onPick(new File([blob], 'capa.jpg', { type: blob.type || 'image/jpeg' }));
    } catch {
      setFailed(true);
      setLoading(undefined);
    }
  }

  return (
    <Sheet title={t('Foto do álbum')} onClose={onClose}>
      {album.loading && !album.data ? <Loading shape="grid" rows={6} /> : null}
      {album.error ? <ErrorState message={album.error.message} onRetry={album.reload} /> : null}
      {failed ? <Notice tone="error">{t('Não foi possível abrir essa foto. Tente outra.')}</Notice> : null}
      {album.data && photos.length === 0 ? <EmptyState compact title={t('Ainda não tem fotos no álbum que você possa ver.')} /> : null}
      {open && photos.length > 0 ? (
        <>
          <ul className="placegrid" aria-label={t('Fotos do álbum')}>
            {photos.map((p) => (
              <li key={p.id}>
                <AlbumPick albumId={open.id} photoId={p.id} busy={loading === p.id} onPick={() => void pick(p.id)} />
              </li>
            ))}
          </ul>
          <p className="muted">{t('A capa aparece para todo mundo que vê o evento.')}</p>
        </>
      ) : null}
    </Sheet>
  );
}

/**
 * Editar um evento com a mesma cara da criação: capa no topo, nome grande, descrição e as linhas Quando / Onde / Tipo /
 * Quem vê, cada uma com sua folha. O local é opcional; a data pode continuar em votação.
 */
export function EditEventSheet({ post, onClose, onSaved }: { post: PostView; onClose: () => void; /** `newCover`: a foto que virou capa agora (para oferecer colocar no álbum). */ onSaved: (post: PostView, newCover?: File) => void }) {
  const event = post.event!;
  const [title, setTitle] = useState(event.title);
  const [caption, setCaption] = useState(post.caption ?? '');
  const [starts, setStarts] = useState(event.startsAt ? isoToLocalInput(event.startsAt) : '');
  const [ends, setEnds] = useState(event.endsAt ? isoToLocalInput(event.endsAt) : '');
  // Evento ainda sem data (a votação decide): continua assim até a pessoa escolher uma data.
  const [byPoll, setByPoll] = useState(event.startsAt === null);
  // Mudou a data de um evento que já tinha data: pergunta se é adiamento (sem resposta, não salva).
  const [postponed, setPostponed] = useState<boolean | undefined>();
  const [kind, setKind] = useState<EventKind>(event.kind ?? 'OTHER');
  const [isPrivate, setPrivate] = useState(event.private === true);
  // Admin do evento edita, mas quem vê (público ou só convidados) continua escolha de quem criou.
  const canChangeAudience = post.mine;
  const [place, setPlace] = useState<LinkedPlace | null>(post.placeName ? { name: post.placeName, address: post.placeAddress ?? null, venueId: post.placeVenueId ?? null } : null);
  const [placeChanged, setPlaceChanged] = useState(false);
  const [extras, setExtras] = useState<EventExtrasDraft>(() => extrasDraftFrom(event.extras));
  const [playlist, setPlaylist] = useState(event.playlistUrl ?? '');
  const [ticketUrl, setTicketUrl] = useState(event.ticketUrl ?? '');
  const [entry, setEntry] = useState(entryUntilTime(event.entryUntil));
  const [lateJoin, setLateJoin] = useState(event.lateJoin === true);
  const extraOptions = useAsync(() => api.eventExtras().then((r) => r.items), []);
  // Amigos novos para convidar: o convite sai ao salvar (quem já foi convidado nem aparece no seletor).
  const [invitees, setInvitees] = useState<string[]>([]);
  const friends = useAsync(() => api.friends(), []);
  const inviteeNames = (friends.data ?? []).filter((f) => invitees.includes(f.userId)).map((f) => `@${f.username}`);
  const [sheet, setSheet] = useState<SheetName | undefined>();
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  // Capa nova escolhida da galeria: vai junto ao salvar (a foto do lugar ou o vídeo que era a capa sai; as outras fotos ficam).
  // Antes de virar capa, a foto passa pela tela de ajuste (pinça para zoom, arrasta para enquadrar).
  const [newCover, setNewCover] = useState<NewCover | undefined>();
  const [adjusting, setAdjusting] = useState<{ file: File; fromAlbum: boolean } | undefined>();
  const coverInput = useRef<HTMLInputElement>(null);
  // Android só oferece a câmera quando o campo pede captura; a galeria fica no outro campo.
  const cameraInput = useRef<HTMLInputElement>(null);

  // A página de trás não rola junto enquanto a edição está aberta.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sheet && !busy && !adjusting) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheet, busy, adjusting, onClose]);

  const captionLength = Array.from(caption).length;
  const dateByPoll = byPoll && !starts;
  const missing = [title.trim() ? null : t('nome'), starts || dateByPoll ? null : t('data')].filter((m): m is string => m !== null);
  const when = dateByPoll ? t('Por votação') : whenLabel(starts, ends, new Date());
  const dateMoved = event.startsAt !== null && !dateByPoll && starts !== '' && starts !== isoToLocalInput(event.startsAt);
  // Tinha data e agora vai para a votação: a data sai ao salvar.
  const toPoll = event.startsAt !== null && dateByPoll;
  const kindLabel = labelOfKind(kind);
  const cover = post.images.find((i) => i.path);
  const coverPreview = newCover ? (newCover.kind === 'UPLOAD' ? newCover.dataUrl : api.assetUrl(newCover.photoPath)) : cover?.path ? api.assetUrl(cover.path) : undefined;
  // Escolheu um local com foto: oferece usar a foto dele como capa (como na criação).
  const linkedPhoto = placeChanged && place?.photo && !(newCover?.kind === 'PLACE' && newCover.photoPath === place.photo.photoPath) ? place.photo : null;
  const answered = extrasFromDraft(extras, extraOptions.data ?? []).length;

  // Foto da busca na web: abre direto na tela de ajuste, como uma foto da galeria.
  function fromWeb(file: File) {
    setMessage(undefined);
    setSheet(undefined);
    setAdjusting({ file, fromAlbum: false });
  }

  function placeCover(photoPath: string, author: string | null, placeName: string) {
    setMessage(undefined);
    setNewCover({ kind: 'PLACE', photoPath, author, placeName });
  }

  function pickPlacePhoto(p: ExplorePlace) {
    if (!p.photoPath) return;
    placeCover(p.photoPath, p.photoAuthor ?? null, p.name);
    setSheet(undefined);
  }

  function onFile(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    if (!looksLikeImage(file)) {
      setMessage(t('Escolha um arquivo de imagem'));
      return;
    }
    setMessage(undefined);
    setSheet(undefined);
    setAdjusting({ file, fromAlbum: false });
  }

  // Ajustar a capa que já está no evento: baixa a foto e abre na tela de ajuste.
  async function adjustCurrent() {
    if (!cover?.path) return;
    try {
      const response = await fetch(api.assetUrl(cover.path));
      if (!response.ok) throw new Error('fetch');
      const blob = await response.blob();
      setAdjusting({ file: new File([blob], 'capa.jpg', { type: blob.type || 'image/jpeg' }), fromAlbum: true });
    } catch {
      setMessage(t('Não foi possível abrir a capa para ajustar. Escolha a foto de novo em Trocar capa.'));
    }
  }

  async function save() {
    setMessage(undefined);
    // O início só precisa ser válido de novo se a pessoa mudou o horário.
    const unchanged = event.startsAt !== null && starts === isoToLocalInput(event.startsAt);
    const problem = eventProblem({ title, kind, startsAt: starts, endsAt: ends, dateByPoll, ticketUrl }, place, unchanged ? new Date(0) : new Date());
    if (problem) {
      setMessage(problem);
      return;
    }
    if (dateMoved && postponed === undefined) {
      setMessage(t('A data mudou: diga se é um adiamento antes de salvar.'));
      return;
    }
    setBusy(true);
    try {
      const updated = await api.editPost(post.id, {
        caption: caption.trim() || null,
        placeName: place?.name ?? null,
        placeAddress: place?.address ?? null,
        // Só manda o local do AskouT quando a pessoa escolheu outro (ou tirou); senão o vínculo fica como está.
        ...(placeChanged ? { placeVenueId: place?.venueId ?? null } : {}),
        event: {
          title: title.trim(),
          kind,
          startsAt: dateByPoll ? null : localToIso(starts),
          ...(toPoll ? { dateByPoll: true } : {}),
          endsAt: !dateByPoll && ends ? localToIso(ends) : null,
          ...(canChangeAudience ? { private: isPrivate } : {}),
          ...(dateMoved && postponed !== undefined ? { postponed } : {}),
          // Sem a lista carregada, não manda `extras` e as respostas ficam como estavam.
          ...(extraOptions.data ? { extras: extrasFromDraft(extras, extraOptions.data) } : {}),
          playlistUrl: playlist.trim() || null,
          ticketUrl: ticketUrl.trim() || null,
          entryUntil: !dateByPoll && entry ? entryUntilIso(starts, entry) : null,
          lateJoin,
        },
        ...(invitees.length > 0 ? { inviteUserIds: invitees } : {}),
      });
      const saved = !newCover ? updated : newCover.kind === 'UPLOAD' ? await api.setPostCover(post.id, newCover.dataUrl) : await api.setPostPlaceCover(post.id, newCover.photoPath, newCover.author);
      onSaved(saved, newCover?.kind === 'UPLOAD' && !newCover.fromAlbum ? newCover.file : undefined);
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setBusy(false);
    }
  }

  return (
    <div className="evedit" role="dialog" aria-modal="true" aria-label={t('Editar evento')}>
      <div className="compose compose--event evedit__inner">
        <header className="compose__bar">
          <button type="button" className="iconbtn" onClick={onClose} aria-label={t('Cancelar')} disabled={busy}>
            <XIcon />
          </button>
          <h1 className="compose__title">{t('Editar evento')}</h1>
          <button type="button" className="compose__next" disabled={busy || missing.length > 0 || captionLength > POST_CAPTION_MAX} onClick={() => void save()}>
            {t('Salvar')}
          </button>
        </header>
        {message ? <Notice tone="error">{message}</Notice> : null}
        {event.postponed && !dateMoved ? <Notice>{event.postponedFrom ? t('Este evento está adiado.') : t('Este evento está adiado, sem nova data. Escolha a nova data em Quando.')}</Notice> : null}

        <input ref={coverInput} type="file" accept="image/*" hidden onChange={onFile} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden tabIndex={-1} onChange={onFile} />
        {adjusting ? (
          <CoverCropper
            source={adjusting.file}
            crop={cropPostPhoto}
            onCancel={() => setAdjusting(undefined)}
            onDone={(dataUrl) => {
              setNewCover({ kind: 'UPLOAD', file: adjusting.file, dataUrl, fromAlbum: adjusting.fromAlbum });
              setAdjusting(undefined);
            }}
          />
        ) : null}
        {coverPreview ? (
          <div className="evcover evcover--compose">
            <img src={coverPreview} alt={t('Capa do evento')} referrerPolicy="no-referrer" />
            <span className="evcover__tools">
              {newCover?.kind === 'PLACE' ? null : (
                <button type="button" className="evcover__change" onClick={() => (newCover?.kind === 'UPLOAD' ? setAdjusting({ file: newCover.file, fromAlbum: newCover.fromAlbum }) : void adjustCurrent())} disabled={busy}>
                  <CropIcon /> {t('Ajustar')}
                </button>
              )}
              <button type="button" className="evcover__change" onClick={() => setSheet('cover')} disabled={busy}>
                <PhotoIcon /> {t('Trocar capa')}
              </button>
              <WebImageButton chip label={t('Da web')} disabled={busy} onPick={fromWeb} />
            </span>
            <span className="evcover__kind evcover__kind--icon" aria-hidden="true">
              <EventKindIcon kind={kind} />
            </span>
            {when ? <span className="evcover__when">{when}</span> : null}
          </div>
        ) : (
          <div className="evcover evcover--compose evcover--empty">
            <p>{t('Adicione uma capa (opcional)')}</p>
            <div className="evcover__actions">
              <Button small variant="secondary" onClick={() => coverInput.current?.click()} disabled={busy}>
                <PhotoIcon /> {t('Galeria')}
              </Button>
              <Button small variant="secondary" onClick={() => cameraInput.current?.click()} disabled={busy}>
                <CameraIcon /> {t('Câmera')}
              </Button>
              <Button small variant="secondary" onClick={() => setSheet('placePhoto')} disabled={busy}>
                <LocationIcon /> {t('Foto de um local')}
              </Button>
              {event.startsAt !== null ? (
                <Button small variant="secondary" onClick={() => setSheet('album')} disabled={busy}>
                  <CarouselIcon /> {t('Do álbum')}
                </Button>
              ) : null}
              <WebImageButton disabled={busy} onPick={fromWeb} />
            </div>
          </div>
        )}
        {linkedPhoto && place ? (
          <div className="evphotohint">
            <img src={api.assetUrl(linkedPhoto.photoPath)} alt="" referrerPolicy="no-referrer" />
            <span>{coverPreview ? t('Trocar a capa pela foto do {place}?', { place: place.name }) : t('Usar a foto do {place} como capa?', { place: place.name })}</span>
            <Button small variant="quiet" onClick={() => placeCover(linkedPhoto.photoPath, linkedPhoto.author, place.name)}>
              {t('Usar')}
            </Button>
          </div>
        ) : null}

        <input className="evtitle" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t('Nome do evento')} aria-label={t('Nome do evento')} disabled={busy} />
        <textarea
          className="evdesc"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder={t('Conte mais sobre o evento…')}
          aria-label={t('Descrição do evento')}
          maxLength={POST_CAPTION_MAX + 20}
          rows={2}
          aria-invalid={captionLength > POST_CAPTION_MAX || undefined}
          disabled={busy}
        />
        {captionLength > POST_CAPTION_MAX * 0.8 ? (
          <p className={`compose__count${captionLength > POST_CAPTION_MAX ? ' compose__count--over' : ''}`} aria-live="polite">
            {captionLength}/{POST_CAPTION_MAX}
          </p>
        ) : null}

        <ul className="evrows">
          <EventRow icon={<CalendarIcon />} label={t('Quando')} value={when} placeholder={t('Escolher')} onClick={() => setSheet('when')} disabled={busy} />
          {dateMoved ? (
            <li className="evrows__extra">
              <PostponeQuestion value={postponed} onChange={setPostponed} />
            </li>
          ) : null}
          {toPoll ? (
            <li className="evrows__extra">
              <Notice>{t('Ao salvar, o evento fica sem data. Depois abra a votação na página do evento: o dia escolhido vira a nova data.')}</Notice>
            </li>
          ) : null}
          <EventRow
            icon={<LocationIcon />}
            label={t('Onde')}
            value={place?.name}
            placeholder={t('Opcional')}
            onClick={() => setSheet('place')}
            disabled={busy}
            trailing={
              place ? (
                <button
                  type="button"
                  className="evrow__clear"
                  onClick={() => {
                    setPlace(null);
                    setPlaceChanged(true);
                  }}
                  aria-label={t('Remover o local')}
                >
                  <XIcon />
                </button>
              ) : null
            }
          />
          <EventRow icon={<EventKindIcon kind={kind} />} label={t('Tipo')} value={kindLabel} onClick={() => setSheet('kind')} disabled={busy} />
          <EventPlaylistRow value={playlist} onChange={setPlaylist} disabled={busy} />
          <EventRow icon={isPrivate ? <LockIcon /> : <GlobeIcon />} label={t('Quem vê')} value={isPrivate ? t('Só convidados') : t('Público')} onClick={() => setSheet('audience')} disabled={busy || !canChangeAudience} />
          <EventRow
            icon={<UsersIcon />}
            label={t('Convidar')}
            value={inviteeNames.length > 0 ? inviteeNames.join(', ') : null}
            placeholder={t('Mais amigos')}
            onClick={() => setSheet('invite')}
            disabled={busy}
            trailing={
              invitees.length > 0 ? (
                <button type="button" className="evrow__clear" onClick={() => setInvitees([])} aria-label={t('Tirar os convidados novos')}>
                  <XIcon />
                </button>
              ) : null
            }
          />
        </ul>

        <div className={`evmore${moreOpen ? ' evmore--open' : ''}`}>
          <button type="button" className="evmore__head" aria-expanded={moreOpen} aria-controls="evedit-more" onClick={() => setMoreOpen((o) => !o)}>
            <span className="evrow__icon" aria-hidden="true">
              <PlusIcon />
            </span>
            <span className="evmore__text">
              <span className="evmore__title">{t('Mais detalhes')}</span>
              <span className="evmore__sub">{answered > 0 ? (answered === 1 ? t('1 informação') : t('{count} informações', { count: answered })) : [t('link dos ingressos'), ...(extraOptions.data ?? []).slice(0, 2).map((o) => o.label.toLowerCase())].join(', ')}</span>
            </span>
            <span className="evmore__chev" aria-hidden="true">
              <ChevronDownIcon />
            </span>
          </button>
          {moreOpen ? (
            <div className="evmore__panel" id="evedit-more">
              {dateByPoll ? null : <EventEntryRow value={entry} onChange={setEntry} disabled={busy} />}
              <EventLateJoinRow value={lateJoin} onChange={setLateJoin} disabled={busy} />
              <EventTicketRow value={ticketUrl} onChange={setTicketUrl} disabled={busy} />
              <EventExtrasFields embedded options={extraOptions.data ?? []} value={extras} onChange={setExtras} />
            </div>
          ) : null}
        </div>

        <div className="compose__footer">
          <Button full loading={busy} disabled={missing.length > 0 || captionLength > POST_CAPTION_MAX} onClick={() => void save()}>
            {t('Salvar')}
          </Button>
          {missing.length > 0 ? <p className="evmissing">{t('Falta: {what}', { what: missing.join(` ${t('e')} `) })}</p> : null}
        </div>
      </div>

      {sheet === 'when' ? (
        <EventWhenSheet
          starts={starts}
          ends={ends}
          dateByPoll={dateByPoll}
          // Como na criação: a data pode ir (ou voltar) para a votação.
          allowPoll
          onDone={(s, e, poll) => {
            setByPoll(poll);
            setStarts(poll ? '' : s);
            setEnds(poll ? '' : e);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {sheet === 'kind' ? (
        <EventKindSheet
          value={kind}
          onPick={(k) => {
            setKind(k);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {sheet === 'audience' ? (
        <EventAudienceSheet
          isPrivate={isPrivate}
          onPick={(v) => {
            setPrivate(v);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {sheet === 'invite' ? (
        <EventInviteSheet
          eventId={post.id}
          picked={invitees}
          onDone={(ids) => {
            setInvitees(ids);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {sheet === 'cover' ? (
        <Sheet title={t('Trocar capa')} onClose={() => setSheet(undefined)}>
          <div className="evcover__actions">
            <Button small variant="secondary" onClick={() => coverInput.current?.click()}>
              <PhotoIcon /> {t('Galeria')}
            </Button>
            <Button small variant="secondary" onClick={() => cameraInput.current?.click()}>
              <CameraIcon /> {t('Câmera')}
            </Button>
            <Button small variant="secondary" onClick={() => setSheet('placePhoto')}>
              <LocationIcon /> {t('Foto de um local')}
            </Button>
            {event.startsAt !== null ? (
              <Button small variant="secondary" onClick={() => setSheet('album')}>
                <CarouselIcon /> {t('Do álbum')}
              </Button>
            ) : null}
            <WebImageButton onPick={fromWeb} />
          </div>
        </Sheet>
      ) : null}
      {sheet === 'placePhoto' ? (
        <Sheet title={t('Foto de um local')} onClose={() => setSheet(undefined)}>
          <PlacePhotoGrid picked={newCover?.kind === 'PLACE' ? newCover.placeName : undefined} onPick={pickPlacePhoto} />
        </Sheet>
      ) : null}
      {sheet === 'album' ? (
        <AlbumCoverSheet
          eventId={post.id}
          onPick={(file) => {
            setSheet(undefined);
            setMessage(undefined);
            setAdjusting({ file, fromAlbum: true });
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {sheet === 'place' ? (
        <LinkPlaceSheet
          onPick={(p) => {
            setPlace(p);
            setPlaceChanged(true);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
    </div>
  );
}
