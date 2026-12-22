import { CompactBar } from '../components/compact-bar.tsx';
import { OpenInMaps } from '../components/open-in-maps.tsx';
import { shareOrigin } from '../lib/public-origin.ts';
import { Suspense, useEffect, useRef, useState } from 'react';
import { lazyWithReload } from '../lib/chunk-reload.ts';
import type { ChangeEvent, ReactNode } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { CoverPicker } from '../components/cover-picker.tsx';
import { PostList } from '../components/post.tsx';
import { PlacePhoto, SampleBadge } from '../components/suggestions.tsx';
import { BellIcon, BellOffIcon, CalendarIcon, ChatIcon, ChevronDownIcon, ChevronLeftIcon, ClockIcon, LocationIcon, ShareIcon, StarIcon } from '../components/icons.tsx';
import { ShareLinkSheet } from '../components/post-actions.tsx';
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Notice, PageHead } from '../components/ui.tsx';
import { AutoFab } from '../components/auto-fab.tsx';
import { api, session } from '../client.ts';
import { VenueEventPhotos } from '../components/venue-event-photos.tsx';
import { useIsVisitor } from '../auth.tsx';
import { askLogin } from '../components/visitor.tsx';
import { useAsync, useTitle } from '../hooks.ts';
import { formatRating, formatWhen, starPercent } from '../lib/chat.ts';
import { distanceMeters, formatDistance } from '../lib/flash.ts';
import { useCurrentPosition } from './explore.tsx';
import { toApiError } from '../lib/errors.ts';
import { kindLabel, safeImage } from '../lib/explore.ts';
import { resizePostPhoto } from '../lib/image.ts';
import type { FeedSettings, VenueEvent, VenueProfile } from '../lib/types.ts';
import { Feed } from '../components/feed.tsx';
import { PullRefresh } from '../components/pull-refresh.tsx';
import { GoingTile } from '../components/profile-attended.tsx';
import { policyNote } from '../lib/feed.ts';
import { DAY_LONG, VENUE_ADDRESS_MAX, VENUE_CATEGORY_MAX, VENUE_DESCRIPTION_MAX, VENUE_NAME_MAX, VENUE_POST_CAPTION_MAX, VENUE_POST_PHOTOS_MAX, applyToAll, daysSummary, draftFromProfile, friendsWentLabel, hoursLines, openStatus, profileBody, profileProblem } from '../lib/venue-profile.ts';
import type { VenueProfileDraft } from '../lib/venue-profile.ts';
import { Link, navigate, useSearch, goBack as routerGoBack } from '../router.tsx';
import { ClaimSheet, VenueEventRow } from './venues.tsx';
import { t } from '../lib/i18n/index.ts';
import { useSwipeTabs } from '../components/swipe-tabs.ts';
import { VenueSkeleton } from '../components/skeletons.tsx';
import { CheckinButton, VenueDetailsEditor, VenueDetailsInfo, VenueMenuInfo, VenueTipsTab, WishButton } from './discovery.tsx';
import type { VenueDetails } from '../lib/discovery.ts';

const MiniPlaceMap = lazyWithReload(() => import('../components/mini-place-map.tsx'));

type Tab = 'feed' | 'about' | 'events' | 'regulars';
const VENUE_TABS: readonly Tab[] = ['events', 'feed', 'about', 'regulars'];
const VISITOR_TABS: readonly Tab[] = ['events', 'about'];
/** Dentro de Publicações: os posts, as dicas e as fotos do local. */
type PubTab = 'posts' | 'tips' | 'photos';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
    </svg>
  );
}

function goBack() {
  routerGoBack(session.get() === undefined ? '/' : '/explorar');
}

/** Topo da página: capa (a fachada) ao fundo, logo em círculo, nome, localização e os três números. */
/** Estrelas para avaliar o rolê, na própria linha da nota: toque na nota; tocar de novo na mesma tira a avaliação. Cinco estrelas ganham uma animação sutil. */
function StarPicker({ venue, onChanged }: { venue: VenueProfile; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [cheer, setCheer] = useState(0);
  const mine = venue.rating.mine;
  async function pick(stars: number) {
    if (busy) return;
    if (session.get() === undefined) {
      askLogin(t('Entre para avaliar o local.'));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      if (mine === stars) await api.clearVenueRating(venue.id);
      else {
        await api.rateVenue(venue.id, stars);
        if (stars === 5) setCheer((n) => n + 1);
      }
      onChanged();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="vrate">
      <div key={cheer} className={`vrate__stars${cheer > 0 && mine === 5 ? ' vrate__stars--five' : ''}`} role="group" aria-label={mine ? `Sua nota: ${mine} de 5` : t('Toque para dar a sua nota de 1 a 5')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" className={`vrate__star${mine !== null && n <= mine ? ' vrate__star--on' : ''}`} aria-pressed={mine === n} aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`} disabled={busy} onClick={() => void pick(n)}>
            ★
          </button>
        ))}
        <span className="vrate__label">{mine ? t('Sua nota') : 'Avaliar'}</span>
      </div>
      {problem ? <p className="field__error">{problem}</p> : null}
    </div>
  );
}

/** Linha de informação no estilo "ficha do lugar": ícone, conteúdo e, quando abre, uma seta. */
export function InfoRow({ icon, children, open, onToggle, label }: { icon: ReactNode; children: ReactNode; open?: boolean; onToggle?: () => void; label?: string }) {
  const body = (
    <>
      <span className="vinfo__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="vinfo__body">{children}</span>
      {onToggle ? (
        <span className={`vinfo__chev${open ? ' vinfo__chev--open' : ''}`} aria-hidden="true">
          <ChevronDownIcon />
        </span>
      ) : null}
    </>
  );
  return onToggle ? (
    <button type="button" className="vinfo vinfo--btn" aria-expanded={open} aria-label={label} onClick={onToggle}>
      {body}
    </button>
  ) : (
    <div className="vinfo">{body}</div>
  );
}

/** Horário de funcionamento: fechado mostra o estado e o dia de hoje; aberto (sanfona), a semana toda. */
export function HoursInfo({ venue, now }: { venue: VenueProfile; now: Date }) {
  const [open, setOpen] = useState(false);
  const lines = hoursLines(venue.hours, now);
  const status = openStatus(venue.hours, now);
  if (lines.length === 0) {
    return <InfoRow icon={<ClockIcon />}><span className="muted">{venue.canManage ? t('Informe os horários em Administrar > Painel > Editar perfil.') : t('O local ainda não informou os horários.')}</span></InfoRow>;
  }
  const today = lines.find((l) => l.today);
  return (
    <>
      <InfoRow icon={<ClockIcon />} open={open} onToggle={() => setOpen((o) => !o)} label={open ? t('Esconder os horários da semana') : t('Ver os horários da semana')}>
        <span className={`vinfo__status${status ? (status.closingSoon ? ' vinfo__status--soon' : status.open ? ' vinfo__status--open' : ' vinfo__status--closed') : ''}`}>{status?.label ?? t('Horário de funcionamento')}</span>
        {today && !open ? <span className="vinfo__sub">{t('Hoje: {text}', { text: today.text })}</span> : null}
      </InfoRow>
      {open ? (
        <ul className="vhours vhours--panel">
          {lines.map((l) => (
            <li key={l.day} className={l.today ? 'vhours__row vhours__row--today' : 'vhours__row'}>
              <span>{l.label}</span>
              <span>{l.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Nota do rolê: média, estrelas e quantas avaliações; quem não é dono avalia na mesma linha. */
function RatingInfo({ venue, onChanged }: { venue: VenueProfile; onChanged: () => void }) {
  const r = venue.rating;
  return (
    <InfoRow icon={<StarIcon />}>
      <span className="vinfo__rate">
        {r.count > 0 ? (
          <>
            <strong>{formatRating(r.average ?? 0)}</strong>
            <span className="vinfo__stars" aria-hidden="true" style={{ ['--fill' as string]: `${starPercent(r.average ?? 0)}%` }}>
              ★★★★★
            </span>
            <span className="vinfo__sub vinfo__sub--inline">
              {r.count === 1 ? t('1 avaliação') : t('{count} avaliações', { count: r.count })}
            </span>
          </>
        ) : (
          <span className="vinfo__sub vinfo__sub--inline">{t('Ainda sem avaliações')}</span>
        )}
      </span>
      {!venue.canManage ? <StarPicker venue={venue} onChanged={onChanged} /> : null}
    </InfoRow>
  );
}

export function VenueHero({ venue, now, onShare, preview = false }: { venue: VenueProfile; now: Date; onShare: () => void; preview?: boolean }) {
  const [coverFailed, setCoverFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const own = safeImage(venue.coverUrl);
  const google = own === null && venue.photoPath ? api.assetUrl(venue.photoPath) : null;
  const bg = !coverFailed ? (own ?? google) : null;
  const logo = !logoFailed ? safeImage(venue.logoUrl) : null;
  const status = openStatus(venue.hours, now);
  const days = daysSummary(venue.hours);
  const place = venue.address ?? venue.category;
  return (
    <>
    <header className="vhero">
      {bg ? <img className="vhero__bg" src={bg} alt="" referrerPolicy="no-referrer" onError={() => setCoverFailed(true)} /> : null}
      <div className="vhero__shade" />
      {preview ? null : (
        <>
          <button type="button" className="vhero__back" onClick={goBack} aria-label={t('Voltar')}>
            <ChevronLeftIcon />
          </button>
          <button type="button" className="vhero__share" onClick={onShare} aria-label={t('Compartilhar página do local')}>
            <ShareIcon />
          </button>
        </>
      )}
      <div className="vhero__body">
        {logo ? (
          <img className="vhero__logo" src={logo} alt={t('Logo de {name}', { name: venue.name })} onError={() => setLogoFailed(true)} />
        ) : (
          <span className="vhero__logo vhero__logo--initials" aria-hidden="true">
            {initialsOf(venue.name)}
          </span>
        )}
        <h1 className="vhero__name">{venue.name}</h1>
        {place ? (
          <p className="vhero__place">
            <PinIcon />
            <span>{place}</span>
          </p>
        ) : null}
        <p className="vhero__rating" aria-label={venue.rating.count > 0 ? (venue.rating.count === 1 ? t('Nota {rating} de 5, 1 avaliação', { rating: formatRating(venue.rating.average ?? 0) }) : t('Nota {rating} de 5, {count} avaliações', { rating: formatRating(venue.rating.average ?? 0), count: venue.rating.count })) : t('Ainda sem avaliações')}>
          {venue.rating.count > 0 ? (
            <>
              <span aria-hidden="true">★ {formatRating(venue.rating.average ?? 0)}</span>
              <span aria-hidden="true"> · {venue.rating.count === 1 ? t('1 avaliação') : t('{count} avaliações', { count: venue.rating.count })}</span>
            </>
          ) : (
            <span aria-hidden="true">{t('Ainda sem avaliações')}</span>
          )}
        </p>
        {venue.friendsWent.count > 0 ? (
          <p className="vhero__friends">
            <span className="vhero__faces" aria-hidden="true">
              {venue.friendsWent.sample.map((p) => (
                <Avatar key={p.userId} profile={p} size={24} />
              ))}
            </span>
            <span>{friendsWentLabel(venue.friendsWent)}</span>
          </p>
        ) : null}
        {venue.sample ? <SampleBadge /> : null}
      </div>
      <dl className="vstats">
        <div className="vstat vstat--followers">
          <dd className="vstat__value">{venue.followerCount}</dd>
          <dt className="vstat__label">{venue.followerCount === 1 ? t('Seguidor') : t('Seguidores')}</dt>
        </div>
        <div className="vstat vstat--days">
          <dd className="vstat__value">{days ?? '—'}</dd>
          <dt className="vstat__label">{t('Funcionamento')}</dt>
        </div>
        <div className={`vstat vstat--hours${status ? (status.closingSoon ? ' vstat--soon' : status.open ? ' vstat--open' : '') : ''}`}>
          <dd className="vstat__value">{status ? status.short : '—'}</dd>
          <dt className="vstat__label">{t('Horário')}</dt>
        </div>
      </dl>
      {google && !coverFailed ? <p className="vhero__credit">{t('Foto:')} {venue.photoAuthor ? `${venue.photoAuthor} · ` : ''}Google</p> : null}
    </header>
    {preview ? null : <CompactBar title={venue.name} onBack={goBack} action={<button type="button" className="evbar__btn" onClick={onShare} aria-label={t('Compartilhar página do local')}><ShareIcon /></button>} />}
    </>
  );
}

/** Eventos do local em duas colunas, com o mesmo cartão (foto + título + quando) do perfil pessoal. */
function EventTiles({ events, label, goingNote, past = false, now }: { events: Array<VenueEvent & { goingCount?: number }>; label: string; goingNote?: boolean; past?: boolean; now: Date }) {
  const tiles = events.map((e) => (
    <GoingTile
      key={e.id}
      event={e}
      past={past}
      {...(past ? {} : todayBadge(e, now))}
      {...(goingNote && e.goingCount ? { note: e.goingCount === 1 ? t('1 pessoa foi') : t('{n} pessoas foram', { n: e.goingCount }) } : {})}
    />
  ));
  return (
    <div className="pgrid" aria-label={label}>
      {[tiles.filter((_, i) => i % 2 === 0), tiles.filter((_, i) => i % 2 === 1)].map((column, index) => (
        <ul className="pgrid__col" key={index}>
          {column}
        </ul>
      ))}
    </div>
  );
}

/** "Rolando agora" ou "É hoje" (no evento diário, vale a sessão do dia). */
function todayBadge(e: VenueEvent, now: Date): { badge?: string } {
  if (e.phase === 'LIVE') return { badge: t('Rolando agora') };
  const start = new Date(e.session?.startsAt ?? e.startsAt);
  const sameDay = start.getFullYear() === now.getFullYear() && start.getMonth() === now.getMonth() && start.getDate() === now.getDate();
  return sameDay ? { badge: t('É hoje') } : {};
}

export function AgendaRow({ event, now, preview = false, goingCount }: { event: VenueEvent; now: Date; preview?: boolean; goingCount?: number }) {
  const body = (
    <>
      <strong className="vagenda__title">
        {event.title}
        {event.sample ? <span className="tag tag--sample vagenda__tag">{t('Exemplo de teste')}</span> : null}
      </strong>
      <span className="vagenda__when">{formatWhen(event.startsAt, event.endsAt, now)}</span>
      <span className="vagenda__meta">
        {kindLabel(event.kind)}
        {event.isFree ? t(' · Grátis') : ''}
        {event.phase === 'LIVE' ? ' · Rolando agora' : ''}
        {goingCount === undefined || goingCount === 0 ? '' : goingCount === 1 ? t(' · 1 pessoa foi') : t(' · {n} pessoas foram', { n: goingCount })}
      </span>
    </>
  );
  return (
    <li className="vagenda__item">
      {preview ? (
        <div className="vagenda__link">{body}</div>
      ) : (
        <Link to={`/eventos/${encodeURIComponent(event.id)}`} className="vagenda__link">
          {body}
        </Link>
      )}
    </li>
  );
}

function HoursEditor({ draft, onChange }: { draft: VenueProfileDraft; onChange: (days: VenueProfileDraft['days']) => void }) {
  const firstOpen = [1, 2, 3, 4, 5, 6, 0].find((i) => draft.days[i]!.open);
  const set = (i: number, patch: Partial<VenueProfileDraft['days'][number]>) => onChange(draft.days.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  return (
    <fieldset className="hours">
      <legend className="field__label">{t('Horário de funcionamento')}</legend>
      {[1, 2, 3, 4, 5, 6, 0].map((i) => {
        const d = draft.days[i]!;
        return (
          <div key={i} className="hours__row">
            <label className="hours__day">
              <input type="checkbox" checked={d.open} onChange={(e) => set(i, { open: e.target.checked })} />
              <span>{DAY_LONG[i]}</span>
            </label>
            {d.open ? (
              <span className="hours__times">
                <input type="time" aria-label={t('Abre {i}', { i: DAY_LONG[i] ?? '' })} value={d.from} onChange={(e) => set(i, { from: e.target.value })} />
                <span aria-hidden="true">{t('às')}</span>
                <input type="time" aria-label={t('Fecha {i}', { i: DAY_LONG[i] ?? '' })} value={d.to} onChange={(e) => set(i, { to: e.target.value })} />
                {i === firstOpen ? (
                  <button type="button" className="linkbtn" onClick={() => onChange(applyToAll(draft.days, i))}>
                    {t('Copiar para todos')}
                  </button>
                ) : null}
              </span>
            ) : (
              <span className="hours__closed">{t('Fechado')}</span>
            )}
          </div>
        );
      })}
      <p className="field__hint">{t('Se fechar de madrugada, é só colocar a hora do dia seguinte (ex.: abre 18:00, fecha 02:00).')}</p>
    </fieldset>
  );
}

export function ProfileEditSheet({ venue, onClose, onSaved }: { venue: VenueProfile; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<VenueProfileDraft>(() => draftFromProfile(venue));
  const [details, setDetails] = useState<VenueDetails | null>(venue.details ?? null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const set = <K extends keyof VenueProfileDraft>(key: K, value: VenueProfileDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function save() {
    const problem = profileProblem(draft);
    if (problem) {
      setMessage(problem);
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      await api.updateVenueProfile(venue.id, { ...profileBody(draft), details });
      onSaved();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('Editar perfil do local')} onClose={onClose}>
      <div className="claim">
        <CoverPicker imageUrl={draft.imageUrl} imageData={draft.imageData} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} hint={t('Foto de fundo da página, de preferência a fachada do local.')} />
        <CoverPicker logo imageUrl={draft.logoUrl} imageData={draft.logoData} onChange={(patch) => setDraft((d) => ({ ...d, ...(patch.imageUrl !== undefined ? { logoUrl: patch.imageUrl } : {}), ...(patch.imageData !== undefined ? { logoData: patch.imageData } : {}) }))} hint={t('Aparece em círculo sobre a capa.')} />
        <Field label={t('Nome do local')} value={draft.name} onChange={(v) => set('name', v)} maxLength={VENUE_NAME_MAX} />
        <Field label={t('Tipo de local (opcional)')} value={draft.category} onChange={(v) => set('category', v)} maxLength={VENUE_CATEGORY_MAX} placeholder={t('Bar, balada, casa de shows…')} />
        <Field label={t('Endereço (opcional)')} value={draft.address} onChange={(v) => set('address', v)} maxLength={VENUE_ADDRESS_MAX} />
        <Field label={t('Sobre o local (opcional)')} value={draft.description} onChange={(v) => set('description', v)} multiline maxLength={VENUE_DESCRIPTION_MAX} hint={t('O que as pessoas encontram aí: música, comida, ambiente.')} />
        <HoursEditor draft={draft} onChange={(days) => set('days', days)} />
        <VenueDetailsEditor value={details} onChange={setDetails} />
        {message ? <Notice tone="error">{message}</Notice> : null}
        <Button full loading={busy} onClick={save}>
          {t('Salvar')}
        </Button>
      </div>
    </Sheet>
  );
}

export function VenuePostSheet({ venueId, onClose, onSaved }: { venueId: string; onClose: () => void; onSaved: () => void }) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const fileRef = useRef<HTMLInputElement>(null);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, VENUE_POST_PHOTOS_MAX - photos.length);
    e.target.value = '';
    if (files.length === 0) return;
    setReading(true);
    setMessage(undefined);
    try {
      const done: string[] = [];
      for (const f of files) done.push(await resizePostPhoto(f));
      setPhotos((cur) => [...cur, ...done].slice(0, VENUE_POST_PHOTOS_MAX));
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : t('Não foi possível usar essa foto.'));
    } finally {
      setReading(false);
    }
  }

  async function publish() {
    if (photos.length === 0) {
      setMessage(t('Escolha pelo menos uma foto.'));
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      await api.createVenuePost(venueId, { images: photos, ...(caption.trim() !== '' ? { caption: caption.trim() } : {}) });
      onSaved();
    } catch (failure) {
      setMessage(toApiError(failure).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={t('Novo post do local')} onClose={onClose}>
      <div className="claim">
        {photos.length > 0 ? (
          <ul className="vpost__thumbs" aria-label={t('Fotos do post')}>
            {photos.map((src, i) => (
              <li key={i}>
                <img src={src} alt={t('Foto {i}', { i: i + 1 })} />
                <button type="button" className="vpost__remove" aria-label={t('Tirar foto {i}', { i: i + 1 })} onClick={() => setPhotos((cur) => cur.filter((_, k) => k !== i))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {photos.length < VENUE_POST_PHOTOS_MAX ? (
          <Button variant="secondary" full loading={reading} onClick={() => fileRef.current?.click()}>
            {photos.length === 0 ? t('Escolher fotos do aparelho') : t('Adicionar mais fotos')}
          </Button>
        ) : null}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={pick} aria-label={t('Escolher fotos do aparelho')} />
        <Field label={t('Legenda (opcional)')} value={caption} onChange={setCaption} multiline maxLength={VENUE_POST_CAPTION_MAX} />
        {message ? <Notice tone="error">{message}</Notice> : null}
        <Button full loading={busy} onClick={publish}>
          {t('Publicar')}
        </Button>
      </div>
    </Sheet>
  );
}

/** Aba de eventos de quem administra: todos (os que já passaram também), com editar e apagar. */
export function OwnerEvents({ venueId, now, reloadKey, onNew, onEdit, onChanged }: { venueId: string; now: Date; reloadKey: number; onNew: () => void; onEdit: (e: VenueEvent) => void; onChanged: () => void }) {
  const panel = useAsync(() => api.venuePanel(venueId), [venueId, reloadKey]);
  return (
    <section className="vowner">
      <AutoFab label={t('Novo evento')} onClick={onNew} />
      {panel.loading && !panel.data ? <Loading shape="lines" /> : null}
      {panel.error && !panel.data ? <ErrorState message={panel.error.message} onRetry={panel.reload} /> : null}
      {panel.data && panel.data.events.length === 0 ? <EmptyState title={t('Nenhum evento ainda')}>{t('Toque em Novo evento para criar. Os eventos aparecem aqui e no Explorar para quem está perto.')}</EmptyState> : null}
      {panel.data && panel.data.events.length > 0 ? (
        <ul className="velist" aria-label={t('Eventos do local')}>
          {panel.data.events.map((e) => (
            <VenueEventRow
              key={e.id}
              venueId={venueId}
              event={e}
              now={now}
              onEdit={() => onEdit(e)}
              onChanged={() => {
                panel.reload();
                onChanged();
              }}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function VenuePageScreen({ venueId }: { venueId: string }) {
  const visitor = useIsVisitor();
  const backTo = visitor ? '/' : '/explorar';
  const page = useAsync(() => api.venueProfile(venueId), [venueId]);
  // Puxar para baixo: busca o local de novo (a página fica como está até chegar) e recarrega as abas.
  const [refreshKey, setRefreshKey] = useState(0);
  const v = page.data;
  useTitle(v?.name ?? t('Local'));
  // A página do local sempre abre na aba Eventos (a primeira); Publicações vem logo depois.
  // Visitante: só Eventos e Sobre (publicações, ranking e fotos têm gente).
  const [tab, setTab] = useState<Tab>('events');
  const [photoTab, setPhotoTab] = useState<'venue' | 'events'>('venue');
  // Deslizar o conteúdo para o lado troca entre as abas principais (na ordem em que aparecem).
  const swipeTabs = useSwipeTabs(visitor ? VISITOR_TABS : VENUE_TABS, tab, setTab);
  const [pubTab, setPubTab] = useState<PubTab>('posts');
  const [feedSettings, setFeedSettings] = useState<FeedSettings | undefined>();
  const search = useSearch();
  const [followBusy, setFollowBusy] = useState(false);
  const [bellBusy, setBellBusy] = useState(false);
  const [messageBusy, setMessageBusy] = useState(false);

  /** Mensagem pela página: chega direto para quem administra o local, que recebe um aviso para responder. */
  async function openMessage() {
    if (visitor) {
      askLogin(t('Entre para mandar mensagem para o local.'));
      return;
    }
    setMessageBusy(true);
    setProblem(undefined);
    try {
      const { id } = await api.openVenueConversation(venueId);
      navigate(`/conversas/${id}`);
    } catch (failure) {
      setProblem(toApiError(failure).message);
      setMessageBusy(false);
    }
  }
  const [bellNote, setBellNote] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [sharing, setSharing] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimSent, setClaimSent] = useState(false);
  const where = useCurrentPosition();
  const [postsKey] = useState(0);
  const now = new Date();
  // Conta a visita à página para os números do dono (uma por dia; quem administra não conta).
  const visitFor = v && !visitor && !v.canManage && !v.sample ? v.id : undefined;
  useEffect(() => {
    if (visitFor) void api.recordVenueVisit(visitFor).catch(() => undefined);
  }, [visitFor]);

  /** Sininho: ligar já segue e avisa de cada evento novo; desligar só para os avisos. */
  async function toggleBell() {
    if (!v || bellBusy) return;
    if (visitor) {
      askLogin(t('Entre para receber um aviso a cada evento novo deste local.'));
      return;
    }
    setBellBusy(true);
    setProblem(undefined);
    try {
      const r = await api.setVenueNotify(v.id, !v.notify);
      setBellNote(r.notify ? t('Pronto! Você recebe um aviso a cada evento novo de {name}.', { name: v.name }) : t('Avisos de eventos novos desligados.'));
      page.reload();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBellBusy(false);
    }
  }

  async function toggleFollow() {
    if (!v || followBusy) return;
    if (visitor) {
      askLogin(t('Entre para seguir o local e ver os eventos dele no seu feed.'));
      return;
    }
    setFollowBusy(true);
    setProblem(undefined);
    setBellNote(undefined);
    try {
      if (v.following) await api.unfollowVenue(v.id);
      else await api.followVenue(v.id);
      page.reload();
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setFollowBusy(false);
    }
  }

  if (page.loading && !v) {
    return (
      <>
        <VenueSkeleton onBack={goBack} />
      </>
    );
  }
  if (!v) {
    return (
      <>
        <PageHead title={t('Local')} back={backTo} />
        <ErrorState message={page.error?.message ?? t('Não foi possível abrir esta página.')} onRetry={page.reload} />
      </>
    );
  }

  const lines = hoursLines(v.hours, now);
  // Eventos é sempre a primeira aba, Publicações a segunda (com Dicas e Fotos dentro dela).
  const allTabs: { id: Tab; label: string; n?: number }[] = [
    { id: 'events', label: t('Eventos'), n: v.upcomingEvents.length },
    { id: 'feed', label: t('Publicações') },
    { id: 'about', label: t('Sobre') },
    { id: 'regulars', label: t('Ranking') },
  ];
  const tabs = visitor ? allTabs.filter((x) => x.id === 'events' || x.id === 'about') : allTabs;
  const status = openStatus(v.hours, now);
  const today = lines.find((l) => l.today);

  return (
    <>
      <PullRefresh
        onRefresh={async () => {
          const fresh = await api.venueProfile(venueId).catch(() => undefined);
          if (fresh) page.setData(fresh);
          setRefreshKey((k) => k + 1);
        }}
      >
      {/* No celular os dois blocos são transparentes (display: contents); no computador, capa e ações ficam à esquerda e as abas à direita. */}
      <div className="vpage" key={refreshKey}>
      <div className="vpage__side">
      <VenueHero venue={v} now={now} onShare={() => setSharing(true)} />
      <div className="vhead">
        {v.canManage ? (
          <div className="vhead__actions">
            <Link to={`/bares/${encodeURIComponent(v.id)}/painel`} className="btn btn--primary">
              {t('Administrar')}
            </Link>
          </div>
        ) : (
          <div className="vhead__actions">
            <Button variant={v.following ? 'secondary' : 'primary'} loading={followBusy} aria-pressed={v.following} onClick={() => toggleFollow()}>
              {v.following ? t('Seguindo') : t('Seguir')}
            </Button>
            <button
              type="button"
              className={`btn ${v.notify ? 'btn--primary' : 'btn--secondary'} vhead__bell`}
              aria-pressed={v.notify === true}
              aria-label={v.notify ? t('Desligar avisos de eventos novos') : t('Avisar de eventos novos')}
              title={v.notify ? t('Desligar avisos de eventos novos') : t('Avisar de eventos novos')}
              disabled={bellBusy}
              aria-busy={bellBusy || undefined}
              onClick={() => void toggleBell()}
            >
              {v.notify ? <BellIcon /> : <BellOffIcon />}
            </button>
            {v.claimed ? (
              <button
                type="button"
                className="btn btn--secondary vhead__bell"
                aria-label={t('Mandar mensagem para {name}', { name: v.name })}
                title={t('Mandar mensagem para {name}', { name: v.name })}
                disabled={messageBusy}
                aria-busy={messageBusy || undefined}
                onClick={() => void openMessage()}
              >
                <ChatIcon />
              </button>
            ) : null}
            <OpenInMaps className="btn btn--quiet" mode="route" lat={v.lat} lng={v.lng} label={v.name}>
              {where.status === 'ok' ? t('Rota · a {distance}', { distance: formatDistance(distanceMeters(where.position, { lat: v.lat, lng: v.lng })) }) : t('Rota')}
            </OpenInMaps>
          </div>
        )}
        {!visitor && !v.canManage && !v.sample ? (
          <div className="vhead__actions vhead__actions--more">
            <WishButton venueId={v.id} />
            <CheckinButton />
          </div>
        ) : null}
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        {bellNote ? <Notice tone="ok">{bellNote}</Notice> : null}
        {claimSent ? <Notice tone="ok">{t('Pedido enviado para {name}. Um administrador vai analisar o documento e você recebe um aviso com a resposta.', { name: v.name })}</Notice> : null}
        {claiming ? <ClaimSheet fixed={{ id: v.id, name: v.name, address: v.address }} onClose={() => setClaiming(false)} onSent={() => { setClaiming(false); setClaimSent(true); }} /> : null}
        {!v.claimed && !claimSent ? (
          <p className="muted vhead__unclaimed">
            {t('Esta página ainda não tem responsável.')}{' '}
            <button type="button" className="linkbtn" onClick={() => (visitor ? askLogin(t('Entre para pedir a administração da página.')) : setClaiming(true))}>
              {t('É o dono? Peça para administrar.')}
            </button>
          </p>
        ) : null}
      </div>
      </div>

      <div className="vpage__main">
      <div className="segtabs segtabs--fill" role="tablist" aria-label={t('Seções da página')}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="segtabs__tab" onClick={() => setTab(t.id)}>
            {t.label}
            {t.n ? <span className="segtabs__n">{t.n}</span> : null}
          </button>
        ))}
      </div>

      <div className="vpage__panel" {...swipeTabs}>
      {tab === 'feed' && !visitor ? (
        <div className="segtabs segtabs--fill vphotos__tabs" role="tablist" aria-label={t('Publicações do local')}>
          {([['posts', t('Posts')], ['tips', t('Dicas')], ['photos', t('Fotos')]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={pubTab === id} className="segtabs__tab" onClick={() => setPubTab(id)}>
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'feed' && pubTab === 'posts' && !visitor ? (
        <Feed
          where="venues"
          targetId={v.id}
          openPostId={search.get('post')}
          openPending={search.get('pendentes') === '1'}
          onSettings={setFeedSettings}
          intro={
            <div className="feedintro">
              {v.description ? <p className="feedintro__text">{v.description}</p> : null}
              <ul className="feedintro__facts">
                {status || today ? (
                  <li>
                    <ClockIcon /> {status?.label ?? t('Horário de funcionamento')}
                    {today ? ` · ${t('Hoje')}: ${today.text}` : ''}
                  </li>
                ) : null}
                {v.address ? (
                  <li>
                    <LocationIcon /> {v.address}
                  </li>
                ) : null}
                {v.upcomingEvents[0] ? (
                  <li>
                    <CalendarIcon />{' '}
                    <Link to={`/eventos/${encodeURIComponent(v.upcomingEvents[0].id)}`}>{v.upcomingEvents[0].title}</Link>
                    {' · '}
                    {formatWhen(v.upcomingEvents[0].startsAt, v.upcomingEvents[0].endsAt, now)}
                  </li>
                ) : null}
              </ul>
              <button type="button" className="linkbtn" onClick={() => setTab('about')}>
                {t('Ver todas as informações')}
              </button>
            </div>
          }
        />
      ) : null}

      {tab === 'about' ? (
        <section className="vabout">
          {v.description ? <p className="vabout__text">{v.description}</p> : v.canManage ? <p className="muted">{t('Conte o que as pessoas encontram aí. Abra Administrar e toque em Editar perfil.')}</p> : null}
          <div className="vinfolist">
            <HoursInfo venue={v} now={now} />
            {v.address ? (
              <InfoRow icon={<LocationIcon />}>
                <span className="vinfo__addr">{v.address}</span>
                <OpenInMaps className="vinfo__sub vinfo__link" mode="route" lat={v.lat} lng={v.lng} label={v.name}>
                  {t('Como chegar')}
                </OpenInMaps>
              </InfoRow>
            ) : v.canManage ? (
              <InfoRow icon={<LocationIcon />}>
                <span className="muted">{t('Informe o endereço em Administrar > Painel > Editar perfil.')}</span>
              </InfoRow>
            ) : null}
            <RatingInfo venue={v} onChanged={page.reload} />
          </div>
          {Number.isFinite(v.lat) && Number.isFinite(v.lng) && (v.lat !== 0 || v.lng !== 0) ? (
            // Mapa já aberto com o pin do local; tocar nele abre o mesmo "Como chegar" (Google Maps, Waze…).
            <OpenInMaps className="vabout__map" lat={v.lat} lng={v.lng} label={v.name} address={v.address}>
              <Suspense fallback={<div className="minimap vabout__canvas" aria-hidden="true" />}>
                <MiniPlaceMap lat={v.lat} lng={v.lng} name={v.name} pin="drop" zoom={16} className="vabout__canvas" />
              </Suspense>
            </OpenInMaps>
          ) : null}
          <VenueDetailsInfo details={v.details} />
          {v.canManage && !v.details ? <p className="muted">{t('Preencha a ficha do local (acessibilidade, público e estrutura) em Administrar > Editar perfil.')}</p> : null}
          {!visitor ? <VenueMenuInfo venueId={v.id} canManage={v.canManage} /> : null}
          {feedSettings ? (
            <div className="evinfo__block">
              <h2 className="evinfo__title">{t('Publicações')}</h2>
              <p className="muted">{policyNote(feedSettings)}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'events' ? (
        <>
          {v.upcomingEvents.length === 0 && !(v.pastEvents && v.pastEvents.length > 0) ? (
            <EmptyState title={t('Nenhum evento marcado')}>{t('Quando o local divulgar eventos, eles aparecem aqui.')}</EmptyState>
          ) : null}
          {v.upcomingEvents.length > 0 ? <EventTiles events={v.upcomingEvents} label={t('Próximos eventos')} now={now} /> : null}
          {v.pastEvents && v.pastEvents.length > 0 ? (
            <>
              <h2 className="evinfo__title">{t('Passados')}</h2>
              <EventTiles events={v.pastEvents} label={t('Já rolou aqui')} goingNote past now={now} />
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'feed' && pubTab === 'tips' && !visitor ? <VenueTipsTab venueId={v.id} /> : null}

      {tab === 'regulars' && !visitor ? (
        v.regulars.length === 0 ? (
          <EmptyState title={t('O ranking ainda está vazio')}>Quem fizer check-in no QR de {v.name} ou confirmar presença nos eventos e for aparece aqui.</EmptyState>
        ) : (
          <>
            <ol className="vrank" aria-label={t('Quem mais frequenta')}>
              {v.regulars.map((r) => (
                <li key={r.user.userId} className={`vrank__row${r.rank <= 3 ? ' vrank__row--top' : ''}`}>
                  <span className="vrank__pos" aria-label={t('{rank}º lugar', { rank: r.rank })}>
                    {r.rank}
                  </span>
                  <Link to={`/u/${encodeURIComponent(r.user.username)}`} className="vrank__who">
                    <Avatar profile={r.user} size={40} />
                    <span className="vrank__name">
                      <strong>{r.user.username}</strong>
                      {r.user.displayName ? <span className="muted">{r.user.displayName}</span> : null}
                    </span>
                  </Link>
                  <span className="vrank__n">
                    {r.visits === 1 ? t('1 ida') : t('{count} idas', { count: r.visits })}
                    {r.checkins > 0 ? <span className="muted"> · {r.checkins === 1 ? t('1 check-in') : t('{count} check-ins', { count: r.checkins })}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
            <p className="muted vrank__note">{t('Conta os check-ins pelo QR do local (valem mais) e as presenças confirmadas em eventos que já aconteceram. Perfis privados só aparecem para quem os segue.')}</p>
          </>
        )
      ) : null}

      {tab === 'feed' && pubTab === 'photos' && !visitor ? (
        <>
          {/* Fotos do próprio local e as que quem foi aos eventos daqui deixou públicas. */}
          <div className="segtabs segtabs--fill vphotos__tabs" role="tablist" aria-label={t('Fotos do local')}>
            <button type="button" role="tab" aria-selected={photoTab === 'venue'} className="segtabs__tab" onClick={() => setPhotoTab('venue')}>
              {t('Do local')}
            </button>
            <button type="button" role="tab" aria-selected={photoTab === 'events'} className="segtabs__tab" onClick={() => setPhotoTab('events')}>
              {t('Dos eventos')}
            </button>
          </div>
          {photoTab === 'venue' ? (
            <PostList load={(offset) => api.venuePosts(v.id, { limit: 6, offset })} emptyTitle={t('Ainda não há posts')} emptyHint={v.canManage ? t('Abra Administrar e toque em Novo post para publicar fotos do local.') : t('Os posts do local aparecem aqui e no seu feed se você seguir.')} reloadKey={String(postsKey)} />
          ) : (
            <VenueEventPhotos venueId={v.id} />
          )}
        </>
      ) : null}
      </div>

      </div>
      </div>
      </PullRefresh>
      {sharing ? <ShareLinkSheet url={`${shareOrigin()}/bares/${encodeURIComponent(v.id)}`} text={t('{name} no AskouT', { name: v.name })} onClose={() => setSharing(false)} /> : null}
    </>
  );
}
