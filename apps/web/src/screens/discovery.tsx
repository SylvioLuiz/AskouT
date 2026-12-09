/**
 * Telas e blocos para os dias sem evento: "Quero ir", dicas, roleta, "Descobrir", Top 10, check-in pela câmera,
 * "Quem estava lá", ficha e cardápio do local e os números do dono.
 */
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Notice, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { distanceMeters, formatDistance } from '../lib/flash.ts';
import { resizePhoto } from '../lib/image.ts';
import { t } from '../lib/i18n/index.ts';
import {
  ACCESSIBILITY_OPTIONS,
  AGE_RANGES,
  AUDIENCE_OPTIONS,
  DISCOVER_ANSWERS,
  EMPTY_DETAILS,
  MIN_AGES,
  STRUCTURE_OPTIONS,
  accessibilityLabel,
  audienceLabel,
  fileSize,
  isEmptyDetails,
  minAgeLabel,
  parseCheckinQr,
  slotLabel,
  structureLabel,
} from '../lib/discovery.ts';
import type { DiscoverAnswer, DiscoverResult, DiscoveryVenue, RoulettePick, VenueDetails, VenueMenu, VenueTip, WhoWasThere } from '../lib/discovery.ts';
import type { PublicProfile } from '../lib/types.ts';
import { Link, navigate, useSearch } from '../router.tsx';
import { useCurrentPosition } from './explore.tsx';
import { TastePicker, toggleTaste } from '../components/tastes.tsx';
import { themeLabel, themeOfCategory } from '../lib/themes.ts';
import { useThemes } from '../lib/use-themes.ts';

// ---------- Ficha do local ----------

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Campos da ficha no cadastro e na edição do local. */
export function VenueDetailsEditor({ value, onChange }: { value: VenueDetails | null | undefined; onChange: (next: VenueDetails) => void }) {
  const d = value ?? EMPTY_DETAILS;
  const set = (patch: Partial<VenueDetails>) => onChange({ ...d, ...patch });
  return (
    <fieldset className="vdetails-edit">
      <legend className="section__title">{t('Ficha do local (opcional)')}</legend>
      <p className="muted">{t('Ajuda quem precisa de acessibilidade e quem quer saber como é o público antes de ir.')}</p>

      <h3 className="vdetails-edit__h">{t('Acessibilidade')}</h3>
      <div className="chips" role="group" aria-label={t('Acessibilidade')}>
        {ACCESSIBILITY_OPTIONS.map((o) => (
          <button key={o} type="button" className="chip" aria-pressed={d.accessibility.includes(o)} onClick={() => set({ accessibility: toggle(d.accessibility, o) })}>
            {accessibilityLabel(o)}
          </button>
        ))}
      </div>
      <Field label={t('Observações de acessibilidade')} value={d.accessibilityNotes ?? ''} onChange={(v) => set({ accessibilityNotes: v.trim() === '' ? null : v })} maxLength={300} placeholder={t('Ex.: rampa pela entrada lateral')} />

      <h3 className="vdetails-edit__h">{t('Público')}</h3>
      <div className="chips" role="radiogroup" aria-label={t('Idade mínima')}>
        {MIN_AGES.map((age) => (
          <button key={age} type="button" role="radio" className="chip" aria-checked={d.minAge === age} aria-pressed={d.minAge === age} onClick={() => set({ minAge: d.minAge === age ? null : age })}>
            {age === 0 ? t('Livre') : t('{age}+', { age })}
          </button>
        ))}
      </div>
      <p className="muted vdetails-edit__sub">{t('Faixa etária de quem mais vai')}</p>
      <div className="chips" role="group" aria-label={t('Faixa etária')}>
        {AGE_RANGES.map((r) => (
          <button key={r} type="button" className="chip" aria-pressed={d.ageRanges.includes(r)} onClick={() => set({ ageRanges: toggle(d.ageRanges, r) })}>
            {r}
          </button>
        ))}
      </div>
      <p className="muted vdetails-edit__sub">{t('Perfil do público')}</p>
      <div className="chips" role="group" aria-label={t('Perfil do público')}>
        {AUDIENCE_OPTIONS.map((o) => (
          <button key={o} type="button" className="chip" aria-pressed={d.audience.includes(o)} onClick={() => set({ audience: toggle(d.audience, o) })}>
            {audienceLabel(o)}
          </button>
        ))}
      </div>

      <h3 className="vdetails-edit__h">{t('Lotação e estrutura')}</h3>
      <Field
        label={t('Lotação (quantas pessoas cabem)')}
        value={d.capacity === null ? '' : String(d.capacity)}
        inputMode="numeric"
        onChange={(v) => {
          const n = Number(v.replace(/\D/g, ''));
          set({ capacity: v.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : Math.min(n, 100000) });
        }}
      />
      <div className="chips" role="group" aria-label={t('Estrutura')}>
        {STRUCTURE_OPTIONS.map((o) => (
          <button key={o} type="button" className="chip" aria-pressed={d.structure.includes(o)} onClick={() => set({ structure: toggle(d.structure, o) })}>
            {structureLabel(o)}
          </button>
        ))}
      </div>
      <Field label={t('Observações da estrutura')} value={d.structureNotes ?? ''} onChange={(v) => set({ structureNotes: v.trim() === '' ? null : v })} maxLength={300} placeholder={t('Ex.: área externa coberta, 2 andares')} />
    </fieldset>
  );
}

/** Ficha na página do local e na folha "Detalhes do local" do evento. */
export function VenueDetailsInfo({ details }: { details: VenueDetails | null | undefined }) {
  if (!details || isEmptyDetails(details)) return null;
  const d = details;
  return (
    <div className="vdetails">
      {d.accessibility.length > 0 || d.accessibilityNotes ? (
        <div className="evinfo__block">
          <h2 className="evinfo__title">{t('Acessibilidade')}</h2>
          {d.accessibility.length > 0 ? <ul className="vdetails__tags">{d.accessibility.map((o) => <li key={o}>{accessibilityLabel(o)}</li>)}</ul> : null}
          {d.accessibilityNotes ? <p className="muted">{d.accessibilityNotes}</p> : null}
        </div>
      ) : null}
      {d.minAge !== null || d.ageRanges.length > 0 || d.audience.length > 0 ? (
        <div className="evinfo__block">
          <h2 className="evinfo__title">{t('Público')}</h2>
          {d.minAge !== null ? <p>{minAgeLabel(d.minAge)}</p> : null}
          {d.ageRanges.length > 0 ? <p className="muted">{t('Faixa etária: {ranges}', { ranges: d.ageRanges.join(', ') })}</p> : null}
          {d.audience.length > 0 ? <ul className="vdetails__tags">{d.audience.map((o) => <li key={o}>{audienceLabel(o)}</li>)}</ul> : null}
        </div>
      ) : null}
      {d.capacity !== null || d.structure.length > 0 || d.structureNotes ? (
        <div className="evinfo__block">
          <h2 className="evinfo__title">{t('Lotação e estrutura')}</h2>
          {d.capacity !== null ? <p>{t('Cabem até {n} pessoas', { n: d.capacity.toLocaleString('pt-BR') })}</p> : null}
          {d.structure.length > 0 ? <ul className="vdetails__tags">{d.structure.map((o) => <li key={o}>{structureLabel(o)}</li>)}</ul> : null}
          {d.structureNotes ? <p className="muted">{d.structureNotes}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** No evento: abre a ficha e o cardápio do local numa folha. */
export function VenueDetailsLink({ venueId, venueName }: { venueId: string; venueName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="linkbtn" onClick={() => setOpen(true)}>
        {t('Ver detalhes do local')}
      </button>
      {open ? <VenueDetailsSheet venueId={venueId} venueName={venueName} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function VenueDetailsSheet({ venueId, venueName, onClose }: { venueId: string; venueName: string; onClose: () => void }) {
  const page = useAsync(() => api.venueProfile(venueId), [venueId]);
  const v = page.data;
  return (
    <Sheet title={venueName} onClose={onClose}>
      {page.loading && !v ? <Loading shape="lines" rows={3} /> : null}
      {page.error ? <ErrorState message={page.error.message} onRetry={page.reload} /> : null}
      {v ? (
        <div className="vdetails-sheet">
          {v.description ? <p>{v.description}</p> : null}
          {isEmptyDetails(v.details) ? <p className="muted">{t('O local ainda não preencheu a ficha de acessibilidade, público e estrutura.')}</p> : <VenueDetailsInfo details={v.details} />}
          <VenueMenuInfo venueId={venueId} canManage={false} />
          <Link to={`/bares/${encodeURIComponent(venueId)}`} className="btn btn--secondary btn--full">
            {t('Abrir a página do local')}
          </Link>
        </div>
      ) : null}
    </Sheet>
  );
}

// ---------- Cardápio ----------

export function VenueMenuInfo({ venueId, canManage }: { venueId: string; canManage: boolean }) {
  const menu = useAsync(() => api.venueMenu(venueId), [venueId]);
  const m = menu.data?.menu;
  if (menu.loading && !menu.data) return null;
  if (!m) {
    return canManage ? (
      <div className="evinfo__block">
        <h2 className="evinfo__title">{t('Cardápio')}</h2>
        <p className="muted">{t('Seu local ainda não tem cardápio.')}</p>
        <Link to={`/bares/${encodeURIComponent(venueId)}/cardapio`}>{t('Cadastrar o cardápio')}</Link>
      </div>
    ) : null;
  }
  return <MenuView menu={m} venueId={venueId} canManage={canManage} />;
}

function MenuView({ menu, venueId, canManage }: { menu: VenueMenu; venueId: string; canManage: boolean }) {
  const pdfs = menu.files.filter((f) => f.kind === 'PDF');
  const images = menu.files.filter((f) => f.kind === 'IMAGE');
  return (
    <div className="evinfo__block vmenu">
      <h2 className="evinfo__title">{t('Cardápio')}</h2>
      {menu.sections.map((s, i) => (
        <div key={i} className="vmenu__section">
          {s.title ? <h3 className="vmenu__title">{s.title}</h3> : null}
          <ul className="vmenu__items">
            {s.items.map((item, j) => (
              <li key={j} className="vmenu__item">
                <span>{item.name}</span>
                {item.price ? <span className="vmenu__price">{t('R$ {price}', { price: item.price })}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {pdfs.map((f, i) => (
        <a key={f.id} className="btn btn--secondary btn--full" href={api.venueMenuFileUrl(f.url)} target="_blank" rel="noopener">
          {pdfs.length > 1 ? t('Abrir cardápio em PDF ({n})', { n: i + 1 }) : t('Abrir cardápio em PDF')} · {fileSize(f.size)}
        </a>
      ))}
      {images.length > 0 ? (
        <div className="vmenu__photos">
          {images.map((f) => (
            <a key={f.id} href={api.venueMenuFileUrl(f.url)} target="_blank" rel="noopener">
              <img src={api.venueMenuFileUrl(f.url)} alt={t('Foto do cardápio')} loading="lazy" />
            </a>
          ))}
        </div>
      ) : null}
      {canManage ? <Link to={`/bares/${encodeURIComponent(venueId)}/cardapio`}>{t('Editar cardápio')}</Link> : null}
    </div>
  );
}

const MENU_HINT = 'Escreva como num bloco de notas. Cada bloco separado por uma linha em branco vira uma seção: a primeira linha é o nome e as outras são os itens. O preço no fim da linha é opcional.';
const MENU_EXAMPLE = 'Drinks\nCaipirinha ..... 25\nGin tônica 32\n\nPetiscos\nBatata frita 28\nBolinho de bacalhau 39';

/** Cadastro do cardápio: texto, PDF ou fotos. */
export function VenueMenuEditorScreen({ venueId }: { venueId: string }) {
  useTitle(t('Cardápio'));
  const venue = useAsync(() => api.venueProfile(venueId), [venueId]);
  const menu = useAsync(() => api.venueMenu(venueId), [venueId]);
  const [text, setText] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const input = useRef<HTMLInputElement>(null);
  const back = `/bares/${encodeURIComponent(venueId)}/painel`;
  const current = menu.data?.menu ?? null;
  const value = text ?? current?.text ?? '';

  if ((venue.loading && !venue.data) || (menu.loading && !menu.data)) return (<><PageHead title={t('Cardápio')} back={back} /><Loading shape="lines" rows={4} /></>);
  if (!venue.data) return <ErrorState message={venue.error?.message ?? t('Não foi possível abrir esta página.')} onRetry={venue.reload} />;
  if (!venue.data.canManage) return <EmptyState title={t('Só quem administra o local muda o cardápio')} />;

  async function save() {
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = await api.setVenueMenuText(venueId, value);
      menu.setData(saved);
      setText(undefined);
      setMessage({ tone: 'ok', text: t('Cardápio salvo.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    } finally {
      setSaving(false);
    }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    setMessage(undefined);
    try {
      for (const file of files) {
        let blob: Blob = file;
        if (file.type !== 'application/pdf') {
          // Fotos grandes do celular: reduz para caber em 2 MB.
          const dataUrl = await resizePhoto(file, { side: 2000, maxBytes: 1_900_000 });
          blob = await (await fetch(dataUrl)).blob();
        }
        const saved = await api.addVenueMenuFile(venueId, blob);
        menu.setData(saved);
      }
      setMessage({ tone: 'ok', text: files.length === 1 ? t('Arquivo adicionado.') : t('{n} arquivos adicionados.', { n: files.length }) });
    } catch (failure) {
      setMessage({ tone: 'error', text: failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message });
    } finally {
      setUploading(false);
    }
  }

  async function remove(fileId: string) {
    try {
      menu.setData(await api.removeVenueMenuFile(venueId, fileId));
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    }
  }

  return (
    <>
      <PageHead title={t('Cardápio')} subtitle={venue.data.name} back={back} />
      <section className="section">
        <h2 className="section__title">{t('Em texto')}</h2>
        <p className="muted">{t(MENU_HINT)}</p>
        <label className="field">
          <span className="field__label">{t('Cardápio')}</span>
          <textarea className="field__input vmenu-edit__text" value={value} rows={12} maxLength={8000} placeholder={MENU_EXAMPLE} onChange={(e) => setText(e.target.value)} />
        </label>
        <Button full loading={saving} onClick={save} disabled={text === undefined}>
          {t('Salvar texto')}
        </Button>
      </section>

      <section className="section">
        <h2 className="section__title">{t('PDF ou fotos')}</h2>
        <p className="muted">{t('PDF de até 10 MB ou fotos do cardápio. Até 12 arquivos.')}</p>
        <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void upload(e)} />
        <Button full variant="secondary" loading={uploading} onClick={() => input.current?.click()}>
          {t('Enviar PDF ou fotos')}
        </Button>
        {current && current.files.length > 0 ? (
          <ul className="vmenu-edit__files">
            {current.files.map((f) => (
              <li key={f.id}>
                <a href={api.venueMenuFileUrl(f.url)} target="_blank" rel="noopener">
                  {f.kind === 'PDF' ? t('PDF') : t('Foto')} · {fileSize(f.size)}
                </a>
                <button type="button" className="linkbtn" onClick={() => void remove(f.id)}>
                  {t('Tirar')}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {current ? <MenuView menu={current} venueId={venueId} canManage={false} /> : null}
    </>
  );
}

// ---------- Quero ir ----------

export function WishButton({ venueId }: { venueId: string }) {
  const status = useAsync(() => api.wishStatus(venueId), [venueId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const wanted = status.data?.wanted ?? false;
  async function flip() {
    setBusy(true);
    setError(undefined);
    try {
      status.setData(wanted ? await api.unwishVenue(venueId) : await api.wishVenue(venueId));
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  const friends = status.data?.friends ?? [];
  return (
    <>
      <Button variant={wanted ? 'secondary' : 'quiet'} loading={busy} aria-pressed={wanted} onClick={flip}>
        {wanted ? t('Na sua lista') : t('Quero ir')}
      </Button>
      {friends.length > 0 ? (
        <p className="muted vwish__friends">
          {friends.length === 1 ? t('{name} também quer ir', { name: friends[0]?.displayName ?? '' }) : t('{name} e mais {n} amigos também querem ir', { name: friends[0]?.displayName ?? '', n: friends.length - 1 })}
        </p>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

/** Abre (ou cria) a conversa com a pessoa e vai direto para marcar a data. */
async function planWith(friend: PublicProfile): Promise<void> {
  const conversation = await api.openConversation(friend.userId);
  navigate(`/planejar/nova/${encodeURIComponent(conversation.id)}`);
}

export function WishListScreen() {
  useTitle(t('Quero ir'));
  const list = useAsync(() => api.myWishes(), []);
  const search = useSearch();
  const highlight = search.get('local');
  const [error, setError] = useState<string | undefined>();

  if (list.loading && !list.data) return (<><PageHead title={t('Quero ir')} back="/perfil" /><Loading /></>);
  if (!list.data) return <ErrorState message={list.error?.message ?? t('Não foi possível abrir sua lista.')} onRetry={list.reload} />;
  const items = [...list.data.items].sort((a, b) => (a.venue.id === highlight ? -1 : b.venue.id === highlight ? 1 : 0));

  return (
    <>
      <PageHead title={t('Quero ir')} back="/perfil" />
      <p className="muted">{t('Lugares que você quer conhecer. Quando um amigo também quer, vocês dois recebem um aviso.')}</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {items.length === 0 ? (
        <EmptyState title={t('Sua lista está vazia')} action={<Link to="/explorar" className="btn btn--primary">{t('Explorar lugares')}</Link>}>
          {t('Toque em Quero ir na página de um local para guardar aqui.')}
        </EmptyState>
      ) : (
        <ul className="wishlist">
          {items.map((item) => (
            <li key={item.venue.id} className={`wishlist__item${item.venue.id === highlight ? ' wishlist__item--hl' : ''}`}>
              <Link to={`/bares/${encodeURIComponent(item.venue.id)}`} className="wishlist__venue">
                <strong>{item.venue.name}</strong>
                {item.venue.address ? <span className="muted">{item.venue.address}</span> : null}
              </Link>
              {item.friends.length > 0 ? (
                <div className="wishlist__friends">
                  <span className="muted">{t('Amigos que também querem ir:')}</span>
                  {item.friends.map((f) => (
                    <div key={f.userId} className="wishlist__friend">
                      <Avatar profile={f} size={32} />
                      <span>{f.displayName}</span>
                      <Button small variant="secondary" onClick={() => planWith(f).catch((failure) => setError(toApiError(failure).message))}>
                        {t('Marcar data')}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------- Dicas ----------

export function VenueTipsTab({ venueId }: { venueId: string }) {
  const tips = useAsync(() => api.venueTips(venueId), [venueId]);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setPhoto(await resizePhoto(file, { side: 1080, maxBytes: 290_000 }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Não foi possível usar essa foto.'));
    }
  }

  async function send() {
    setBusy(true);
    setError(undefined);
    try {
      const tip = await api.createVenueTip(venueId, text, photo);
      tips.setData({ ...(tips.data ?? { textMax: 280, photoMaxBytes: 300_000, items: [] }), items: [tip, ...(tips.data?.items ?? [])] });
      setText('');
      setPhoto(undefined);
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(tip: VenueTip) {
    try {
      await api.deleteVenueTip(tip.id);
      tips.setData({ ...(tips.data ?? { textMax: 280, photoMaxBytes: 300_000, items: [] }), items: (tips.data?.items ?? []).filter((x) => x.id !== tip.id) });
    } catch (failure) {
      setError(toApiError(failure).message);
    }
  }

  return (
    <section className="vtips">
      <div className="vtips__form">
        <Field label={t('Deixe uma dica')} value={text} onChange={setText} multiline maxLength={tips.data?.textMax ?? 280} placeholder={t('Ex.: peça o drink da casa e chegue antes das 21h')} />
        {photo ? <img className="vtips__preview" src={photo} alt={t('Foto da dica')} /> : null}
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void pick(e)} />
        <div className="vtips__actions">
          <Button variant="quiet" small onClick={() => (photo ? setPhoto(undefined) : input.current?.click())}>
            {photo ? t('Tirar foto') : t('Adicionar foto')}
          </Button>
          <Button small loading={busy} disabled={text.trim() === ''} onClick={send}>
            {t('Publicar dica')}
          </Button>
        </div>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {tips.loading && !tips.data ? <Loading shape="lines" rows={3} /> : null}
      {tips.data && tips.data.items.length === 0 ? <p className="muted">{t('Ninguém deixou dica ainda. Seja a primeira pessoa.')}</p> : null}
      <ul className="vtips__list">
        {(tips.data?.items ?? []).map((tip) => (
          <li key={tip.id} className="vtip">
            <Link to={`/u/${encodeURIComponent(tip.author.username)}`} className="vtip__who">
              <Avatar profile={tip.author} size={32} />
              <strong>{tip.author.displayName}</strong>
              {tip.friend ? <span className="vtip__badge">{t('amigo')}</span> : null}
            </Link>
            <p className="vtip__text">{tip.text}</p>
            {tip.photoUrl ? <img className="vtip__photo" src={api.venueTipPhotoUrl(tip.photoUrl)} alt={t('Foto da dica')} loading="lazy" /> : null}
            {tip.canDelete ? (
              <button type="button" className="linkbtn" onClick={() => void remove(tip)}>
                {t('Apagar')}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Check-in pela câmera ----------

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}

function barcodeDetector(): BarcodeDetectorLike | undefined {
  const Ctor = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  if (!Ctor) return undefined;
  try {
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return undefined;
  }
}

/** Botão "Fazer check-in": lê o QR do local com a câmera (ou explica como usar a câmera do celular). */
export function CheckinButton({ label, variant = 'secondary' }: { label?: string; variant?: 'primary' | 'secondary' | 'quiet' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        {label ?? t('Fazer check-in')}
      </Button>
      {open ? <CheckinScanSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CheckinScanSheet({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'scanning' | 'unsupported' | 'denied'>('starting');
  useEffect(() => {
    const detector = barcodeDetector();
    if (!detector || !navigator.mediaDevices?.getUserMedia) {
      setState('unsupported');
      return;
    }
    let stream: MediaStream | undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (!alive || !video.current) return;
      try {
        const found = await detector.detect(video.current);
        for (const code of found) {
          const qr = parseCheckinQr(code.rawValue);
          if (qr) {
            alive = false;
            navigate(`/checkin/${encodeURIComponent(qr.venueId)}?codigo=${encodeURIComponent(qr.code)}`);
            return;
          }
        }
      } catch {
        /* quadro ruim: tenta o próximo */
      }
      timer = setTimeout(() => void tick(), 300);
    };
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (s) => {
        stream = s;
        if (!alive || !video.current) return;
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
        setState('scanning');
        void tick();
      })
      .catch(() => setState('denied'));
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  return (
    <Sheet title={t('Fazer check-in')} onClose={onClose}>
      <div className="checkscan">
        {state === 'unsupported' || state === 'denied' ? (
          <p>
            {state === 'denied'
              ? t('Sem acesso à câmera. Abra a câmera do celular e aponte para o QR code do local: o link abre o check-in no AskouT.')
              : t('Abra a câmera do celular e aponte para o QR code do local (na mesa ou no balcão). O link abre o check-in no AskouT.')}
          </p>
        ) : (
          <>
            <video ref={video} className="checkscan__video" playsInline muted />
            <p className="muted">{state === 'starting' ? t('Abrindo a câmera…') : t('Aponte para o QR code do local.')}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

// ---------- Roleta "Não sei o que fazer hoje" ----------

function reasonLabel(pick: RoulettePick): string {
  if (pick.reason === 'WISH') return t('Está na sua lista Quero ir');
  if (pick.reason === 'EVENT' && pick.event) return t('Hoje: {title}', { title: pick.event.title });
  return pick.openUntil ? t('Aberto agora, até {time}', { time: pick.openUntil }) : t('Aberto agora');
}

export function RouletteCard() {
  const where = useCurrentPosition();
  const [pick, setPick] = useState<RoulettePick | null | undefined>();
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [spinning, setSpinning] = useState(false);

  async function spin() {
    if (where.status !== 'ok') return;
    setBusy(true);
    setError(undefined);
    setSpinning(true);
    try {
      const [result] = await Promise.all([api.roulette(where.position, seen), new Promise((r) => setTimeout(r, 700))]);
      setPick(result.pick);
      if (result.pick) setSeen((s) => [...s, result.pick!.venue.id].slice(-30));
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
      setSpinning(false);
    }
  }

  return (
    <section className="roulette" aria-labelledby="roulette-title">
      <h2 id="roulette-title" className="roulette__title">{t('Não sei o que fazer hoje')}</h2>
      {where.status !== 'ok' ? (
        <p className="muted">{where.status === 'asking' ? t('Pegando sua localização…') : t('Ligue a localização para a roleta sugerir lugares perto de você.')}</p>
      ) : pick === undefined ? (
        <p className="muted">{t('Gire a roleta e a gente sugere um lugar: da sua lista, com evento hoje ou aberto agora.')}</p>
      ) : pick === null ? (
        <p className="muted">{t('Não achei nada perto agora. Tente o Descobrir com outra cidade.')}</p>
      ) : (
        <div className={`roulette__pick${spinning ? ' roulette__pick--spin' : ''}`}>
          <Link to={`/bares/${encodeURIComponent(pick.venue.id)}`} className="roulette__venue">
            <strong>{pick.venue.name}</strong>
            <span className="muted">{reasonLabel(pick)} · {formatDistance(pick.distanceM)}</span>
          </Link>
          {pick.offer ? <p className="roulette__offer">{pick.offer.text}</p> : null}
          <FriendsLine pick={pick} />
          {pick.event ? <Link to={`/eventos/${encodeURIComponent(pick.event.id)}`}>{t('Ver o evento')}</Link> : null}
        </div>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="roulette__actions">
        <Button loading={busy} disabled={where.status !== 'ok'} onClick={spin}>
          {pick ? t('Girar de novo') : t('Girar a roleta')}
        </Button>
        <Link to="/descobrir" className="btn btn--quiet">
          {t('Descobrir')}
        </Link>
      </div>
    </section>
  );
}

function FriendsLine({ pick }: { pick: RoulettePick }) {
  const groups: [PublicProfile[], (name: string, n: number) => string][] = [
    [pick.friends.now, (name, n) => (n === 0 ? t('{name} está com o NOW ligado', { name }) : t('{name} e mais {n} estão com o NOW ligado', { name, n }))],
    [pick.friends.wanting, (name, n) => (n === 0 ? t('{name} também quer ir', { name }) : t('{name} e mais {n} também querem ir', { name, n }))],
    [pick.friends.following, (name, n) => (n === 0 ? t('{name} segue o local', { name }) : t('{name} e mais {n} seguem o local', { name, n }))],
  ];
  const lines = groups.filter(([list]) => list.length > 0).map(([list, label]) => label(list[0]?.displayName ?? '', list.length - 1));
  if (lines.length === 0) return null;
  return (
    <ul className="roulette__friends">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

// ---------- Descobrir ----------

type DiscoverWhen = 'NOW' | 'TODAY' | 'SOON';
type DiscoverWhere = 'near' | 'region' | 'city';
type DiscoverVibe = Extract<DiscoverAnswer, 'CALM' | 'LIVELY' | 'MEET' | 'DATE' | 'DIFFERENT' | 'BUDGET'>;

/** Desenhos simples (traço, 24×24) das opções do Descobrir que não são tipos de lugar. */
const DQ_ICONS: Record<string, readonly string[]> = {
  now: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M12 7v5l3 2'],
  today: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  soon: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  calm: ['M17 8a5 5 0 0 0-10 0c0 4 5 9 5 9s5-5 5-9z', 'M12 17v4'],
  lively: ['M9 18V5l11-2v13', 'M6 21a3 3 0 1 0 0-6a3 3 0 1 0 0 6', 'M17 19a3 3 0 1 0 0-6a3 3 0 1 0 0 6'],
  meet: ['M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8', 'M2 21v-1a6 6 0 0 1 12 0v1', 'M16 3.5a4 4 0 0 1 0 7.5', 'M22 21v-1a6 6 0 0 0-4-5.6'],
  date: ['M12 20s-7-4.5-9-9a4.5 4.5 0 0 1 9-3a4.5 4.5 0 0 1 9 3c-2 4.5-9 9-9 9z'],
  different: ['M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z'],
  budget: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M15 9.5c-.5-1-1.6-1.5-3-1.5c-1.7 0-3 .8-3 2s1.3 1.7 3 2s3 .8 3 2s-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5', 'M12 6v2', 'M12 16v2'],
  near: ['M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z', 'M12 7a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5'],
  region: ['M3 6l6-3l6 3l6-3v15l-6 3l-6-3l-6 3z', 'M9 3v15', 'M15 6v15'],
  city: ['M3 21h18', 'M5 21V8l6-4v17', 'M11 21V10h8v11', 'M8 9v.01', 'M8 13v.01', 'M8 17v.01', 'M15 14v.01', 'M15 17v.01'],
  check: ['M5 12l5 5L20 7'],
};

function DqIcon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg className="dq__icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {(DQ_ICONS[name] ?? []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** Um botão grande do questionário: desenho, título e uma linha de explicação. */
function DqOption({ icon, title, hint, on, onClick }: { icon: string; title: string; hint: string; on: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" className={`dq__opt${on ? ' dq__opt--on' : ''}`} aria-pressed={on} onClick={onClick}>
        <DqIcon name={icon} />
        <strong>{title}</strong>
        <span>{hint}</span>
      </button>
    </li>
  );
}

const WHEN_OPTIONS: readonly { id: DiscoverWhen; icon: string; title: string; hint: string }[] = [
  { id: 'NOW', icon: 'now', title: 'Agora', hint: 'Aberto ou começando nas próximas horas' },
  { id: 'TODAY', icon: 'today', title: 'Hoje', hint: 'Mais tarde, ainda hoje' },
  { id: 'SOON', icon: 'soon', title: 'Nos próximos dias', hint: 'Para planejar com calma' },
];

const VIBE_OPTIONS: readonly { id: DiscoverVibe; icon: string; title: string; hint: string }[] = [
  { id: 'CALM', icon: 'calm', title: 'Tranquilo', hint: 'Dá para conversar' },
  { id: 'LIVELY', icon: 'lively', title: 'Animado', hint: 'Música, gente, agito' },
  { id: 'MEET', icon: 'meet', title: 'Conhecer gente', hint: 'Lugar bom para enturmar' },
  { id: 'DATE', icon: 'date', title: 'Encontro a dois', hint: 'Um lugar bom para um date' },
  { id: 'DIFFERENT', icon: 'different', title: 'Um lugar novo', hint: 'Onde você ainda não foi' },
  { id: 'BUDGET', icon: 'budget', title: 'Gastar pouco', hint: 'Entrada grátis e ofertas' },
];

const WHERE_OPTIONS: readonly { id: DiscoverWhere; icon: string; title: string; hint: string }[] = [
  { id: 'near', icon: 'near', title: 'Bem perto', hint: 'Até uns 3 km de você' },
  { id: 'region', icon: 'region', title: 'Na minha região', hint: 'Até uns 10 km de você' },
  { id: 'city', icon: 'city', title: 'Em outra cidade', hint: 'Diga qual e eu procuro lá' },
];

const DQ_STEPS = ['Quando?', 'Que clima você quer?', 'Que tipo de lugar?', 'Onde?'] as const;

/** Tipo do local em português, pelo gosto que ele casa (o tipo cru pode vir em inglês do Google ou do OpenStreetMap). */
function venueKindLabel(category: string | null): string | null {
  const id = themeOfCategory(category);
  return id ? themeLabel(id) : null;
}

export function DiscoverScreen() {
  useTitle(t('Descobrir'));
  useThemes();
  const where = useCurrentPosition();
  const [step, setStep] = useState(0);
  const [when, setWhen] = useState<DiscoverWhen>('TODAY');
  const [vibes, setVibes] = useState<DiscoverVibe[]>([]);
  const [tastes, setTastes] = useState<ReadonlySet<string>>(new Set());
  const [place, setPlace] = useState<DiscoverWhere>('region');
  const [city, setCity] = useState('');
  const [result, setResult] = useState<DiscoverResult | undefined>();
  const [seen, setSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const located = where.status === 'ok';
  const last = DQ_STEPS.length - 1;

  function answers(): DiscoverAnswer[] {
    const list: DiscoverAnswer[] = [...vibes];
    if (when !== 'SOON') list.push(when);
    if (place === 'near') list.push('NEAR');
    return list;
  }

  async function run(more: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      const exclude = more ? seen : [];
      const base = { answers: answers(), tastes: [...tastes], exclude };
      const input = place === 'city' ? { ...base, city } : located ? { ...base, lat: where.position.lat, lng: where.position.lng } : undefined;
      if (!input) {
        setError(t('Ligue a localização ou escolha Em outra cidade.'));
        return;
      }
      const found = await api.discover(input);
      setResult(found);
      setSeen((s) => [...(more ? s : []), ...found.items.map((i) => i.venue.id)].slice(-30));
      window.scrollTo({ top: 0 });
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  const canFinish = place === 'city' ? city.trim().length >= 2 : located;

  if (result) {
    const summary = [
      t(WHEN_OPTIONS.find((o) => o.id === when)!.title),
      ...vibes.map((v) => t(VIBE_OPTIONS.find((o) => o.id === v)!.title)),
      ...[...tastes].map((id) => themeLabel(id)).filter(Boolean),
      place === 'city' ? result.where : t(WHERE_OPTIONS.find((o) => o.id === place)!.title),
    ];
    return (
      <>
        <PageHead title={t('Descobrir')} back="/" />
        <section className="dq dq--result">
          <div className="dq__summary">
            <p className="dq__summaryline">{summary.join(' · ')}</p>
            <button type="button" className="linkbtn" onClick={() => { setResult(undefined); setStep(0); }}>
              {t('Mudar respostas')}
            </button>
          </div>
          <h2 className="dq__title">{result.items.length > 0 ? t('Minhas sugestões para você') : t('Não achei nada com essas escolhas')}</h2>
          {error ? <Notice tone="error">{error}</Notice> : null}
          {result.items.length === 0 ? <p className="dq__hint">{t('Tire alguma escolha ou tente outra região.')}</p> : null}
          <ul className="dq__results">
            {result.items.map((s) => {
              const kind = venueKindLabel(s.venue.category);
              const meta = [kind, place === 'city' ? s.venue.address : formatDistance(s.distanceM), s.rating !== null ? t('{rating} ★', { rating: s.rating.toFixed(1).replace('.', ',') }) : null].filter(Boolean);
              return (
                <li key={s.venue.id} className="dq__card">
                  <Link to={`/bares/${encodeURIComponent(s.venue.id)}`} className="dq__cardhead">
                    {s.venue.coverUrl || s.venue.logoUrl ? <img className="dq__thumb" src={(s.venue.coverUrl ?? s.venue.logoUrl)!} alt="" loading="lazy" /> : <span className="dq__thumb dq__thumb--empty" aria-hidden="true"><DqIcon name="near" size={26} /></span>}
                    <span className="dq__cardtext">
                      <strong className="dq__name">{s.venue.name}</strong>
                      {meta.length > 0 ? <span className="dq__meta">{meta.join(' · ')}</span> : null}
                    </span>
                  </Link>
                  {s.reasons.length > 0 ? (
                    <ul className="dq__reasons">
                      {s.reasons.map((r) => (
                        <li key={r}>
                          <DqIcon name="check" size={16} />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {s.offer ? <p className="dq__offer">{s.offer.text}</p> : null}
                  <div className="dq__cardactions">
                    {s.event ? (
                      <Link to={`/eventos/${encodeURIComponent(s.event.id)}`} className="btn btn--secondary btn--small">
                        {t('Ver o evento')}
                      </Link>
                    ) : (
                      <Link to={`/bares/${encodeURIComponent(s.venue.id)}`} className="btn btn--secondary btn--small">
                        {t('Ver o local')}
                      </Link>
                    )}
                    <WishButton venueId={s.venue.id} />
                  </div>
                </li>
              );
            })}
          </ul>
          {result.notes.map((n) => (
            <p key={n} className="dq__hint">
              {n}
            </p>
          ))}
          <div className="dq__foot">
            {result.items.length > 0 ? (
              <Button full loading={busy} onClick={() => run(true)}>
                {t('Outras sugestões')}
              </Button>
            ) : null}
            <Button full variant="secondary" onClick={() => { setResult(undefined); setStep(0); }}>
              {t('Começar de novo')}
            </Button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHead title={t('Descobrir')} back="/" />
      <section className="dq">
        <div className="dq__progress" aria-label={t('Passo {n} de {total}', { n: step + 1, total: DQ_STEPS.length })}>
          {DQ_STEPS.map((label, i) => (
            <span key={label} className={`dq__bar${i <= step ? ' dq__bar--on' : ''}`} />
          ))}
        </div>
        <p className="dq__step">{t('Passo {n} de {total}', { n: step + 1, total: DQ_STEPS.length })}</p>
        <h2 className="dq__title">{t(DQ_STEPS[step]!)}</h2>
        {step === 0 ? (
          <ul className="dq__opts dq__opts--rows">
            {WHEN_OPTIONS.map((o) => (
              <DqOption key={o.id} icon={o.icon} title={t(o.title)} hint={t(o.hint)} on={when === o.id} onClick={() => { setWhen(o.id); setStep(1); }} />
            ))}
          </ul>
        ) : null}
        {step === 1 ? (
          <>
            <p className="dq__hint">{t('Escolha quantos quiser, ou pule.')}</p>
            <ul className="dq__opts">
              {VIBE_OPTIONS.map((o) => (
                <DqOption key={o.id} icon={o.icon} title={t(o.title)} hint={t(o.hint)} on={vibes.includes(o.id)} onClick={() => setVibes((cur) => toggle(cur, o.id))} />
              ))}
            </ul>
          </>
        ) : null}
        {step === 2 ? (
          <>
            <p className="dq__hint">{t('Escolha quantos quiser. Sem escolher, vale qualquer lugar.')}</p>
            <TastePicker chosen={tastes} onToggle={(ids) => setTastes((cur) => toggleTaste(cur, ids))} />
          </>
        ) : null}
        {step === 3 ? (
          <>
            <ul className="dq__opts dq__opts--rows">
              {WHERE_OPTIONS.map((o) => (
                <DqOption key={o.id} icon={o.icon} title={t(o.title)} hint={t(o.hint)} on={place === o.id} onClick={() => setPlace(o.id)} />
              ))}
            </ul>
            {place === 'city' ? <Field label={t('Cidade')} value={city} onChange={setCity} maxLength={80} placeholder={t('Ex.: Florianópolis')} /> : null}
            {place !== 'city' && !located && where.status !== 'asking' ? <p className="dq__hint">{t('Sem localização. Escolha Em outra cidade e diga onde você está.')}</p> : null}
          </>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="dq__nav">
          {step > 0 ? (
            <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
              {t('Voltar')}
            </Button>
          ) : (
            <span />
          )}
          {step === 0 ? null : step < last ? (
            <Button onClick={() => setStep((s) => s + 1)}>{(step === 1 && vibes.length === 0) || (step === 2 && tastes.size === 0) ? t('Pular') : t('Continuar')}</Button>
          ) : (
            <Button loading={busy} disabled={!canFinish} onClick={() => run(false)}>
              {t('Me mostre lugares')}
            </Button>
          )}
        </div>
      </section>
    </>
  );
}

export function TopScreen() {
  useTitle(t('Top 10'));
  const top = useAsync(() => api.venueTop(), []);
  const [niche, setNiche] = useState<string | undefined>();
  if (top.loading && !top.data) return (<><PageHead title={t('Top 10')} back="/explorar" /><Loading /></>);
  if (!top.data) return <ErrorState message={top.error?.message ?? t('O Top 10 não está disponível.')} onRetry={top.reload} />;
  const current = top.data.niches.find((n) => n.niche.id === niche) ?? top.data.niches[0];
  return (
    <>
      <PageHead title={t('Top 10')} back="/explorar" />
      <div className="chips" role="tablist" aria-label={t('Nichos')}>
        {top.data.niches.map((n) => (
          <button key={n.niche.id} type="button" role="tab" aria-selected={current?.niche.id === n.niche.id} aria-pressed={current?.niche.id === n.niche.id} className="chip" onClick={() => setNiche(n.niche.id)}>
            {n.niche.label}
          </button>
        ))}
      </div>
      <ol className="toplist">
        {(current?.venues ?? []).map((row) => (
          <li key={row.venue.id} className="toplist__item">
            <span className="toplist__rank">{row.rank}</span>
            <Link to={`/bares/${encodeURIComponent(row.venue.id)}`} className="toplist__venue">
              <strong>{row.venue.name}</strong>
              <span className="muted">{t('{rating} ★ · {count} avaliações', { rating: row.rating.toFixed(1).replace('.', ','), count: row.ratingCount })}</span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Atalho para o Top 10, só quando a gestão deixou aparecer. */
export function TopEntry() {
  const available = useAsync(() => api.topAvailable(), []);
  if (!available.data?.available) return null;
  return (
    <Link to="/top" className="btn btn--secondary">
      {t('Top 10 por nicho')}
    </Link>
  );
}

// ---------- Quem estava lá ----------

export function WhoWasThereSection({ eventId }: { eventId: string }) {
  const view = useAsync<WhoWasThere | undefined>(() => api.whoWasThere(eventId).catch(() => undefined), [eventId]);
  const [busy, setBusy] = useState(false);
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLElement>(null);
  const section = useSearch().get('secao');
  const v = view.data;
  useEffect(() => {
    if (v?.open && section === 'quem-estava') ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [v?.open, section]);
  if (!v || !v.open || !v.wasThere) return null;

  async function turnOn() {
    setBusy(true);
    try {
      await api.setWhoWasThereSetting(true);
      view.setData(await api.whoWasThere(eventId));
    } finally {
      setBusy(false);
    }
  }

  async function follow(person: PublicProfile) {
    await api.follow(person.userId);
    setFollowing((s) => new Set(s).add(person.userId));
  }

  return (
    <section ref={ref} className="evinfo__block whowas" aria-labelledby="whowas-title" id="quem-estava">
      <h2 id="whowas-title" className="evinfo__title">{t('Quem estava lá')}</h2>
      {!v.visible ? (
        <>
          <p className="muted">
            {v.count === 0
              ? t('Ligue a opção para ver quem estava no mesmo rolê que você e aparecer para essas pessoas.')
              : v.count === 1
                ? t('1 pessoa que estava lá aparece para quem também ligou. Ligue para ver quem é e aparecer para ela.')
                : t('{n} pessoas que estavam lá aparecem para quem também ligou. Ligue para ver quem são e aparecer para elas.', { n: v.count })}
          </p>
          <Button small loading={busy} onClick={turnOn}>
            {t('Aparecer para quem estava no mesmo rolê')}
          </Button>
        </>
      ) : v.people.length === 0 ? (
        <p className="muted">{t('Ninguém mais que estava lá ligou a opção ainda.')}</p>
      ) : (
        <ul className="whowas__list">
          {v.people.map((p) => (
            <li key={p.userId} className="whowas__person">
              <Link to={`/u/${encodeURIComponent(p.username)}`} className="whowas__who">
                <Avatar profile={p} size={40} />
                <span>{p.displayName}</span>
              </Link>
              {p.following || following.has(p.userId) ? (
                <span className="muted">{t('Seguindo')}</span>
              ) : (
                <Button small variant="secondary" onClick={() => follow(p)}>
                  {t('Seguir')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Vocês já estiveram em N rolês juntos" no perfil de outra pessoa. */
export function TogetherLine({ userId }: { userId: string }) {
  const together = useAsync(() => api.togetherWith(userId).catch(() => ({ count: 0 })), [userId]);
  const n = together.data?.count ?? 0;
  if (n === 0) return null;
  return <p className="together muted">{n === 1 ? t('Vocês já estiveram em 1 rolê juntos') : t('Vocês já estiveram em {n} rolês juntos', { n })}</p>;
}

/** Opção nas configurações de privacidade. */
export function WhoWasThereToggle() {
  const status = useAsync(() => api.whoWasThereSetting(), []);
  const [busy, setBusy] = useState(false);
  const on = status.data?.visible ?? false;
  async function flip() {
    setBusy(true);
    try {
      status.setData(await api.setWhoWasThereSetting(!on));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="setting">
      <div className="setting__text">
        <h2 className="setting__title" id="quem-estava-titulo">
          {t('Aparecer para quem estava no mesmo rolê')}
        </h2>
        <p className="setting__help">{t('Depois de um evento, quem também esteve lá e ligou esta opção vê você na lista Quem estava lá. Quem não liga não vê ninguém.')}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-labelledby="quem-estava-titulo" className="switch" onClick={() => void flip()} disabled={busy || status.loading}>
        <span className="switch__thumb" />
      </button>
    </section>
  );
}

// ---------- Números do dono ----------

export function VenueInsightsScreen({ venueId }: { venueId: string }) {
  useTitle(t('Números do local'));
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const data = useAsync(() => api.venueInsights(venueId, days), [venueId, days]);
  const back = `/bares/${encodeURIComponent(venueId)}/painel`;
  const n = data.data;
  return (
    <>
      <PageHead title={t('Números do local')} back={back} />
      <div className="segtabs segtabs--fill" role="tablist" aria-label={t('Período')}>
        {([7, 30, 90] as const).map((d) => (
          <button key={d} type="button" role="tab" aria-selected={days === d} className="segtabs__tab" onClick={() => setDays(d)}>
            {t('{n} dias', { n: d })}
          </button>
        ))}
      </div>
      {data.loading && !n ? <Loading shape="panel" /> : null}
      {data.error && !n ? <ErrorState message={data.error.message} onRetry={data.reload} /> : null}
      {n ? (
        <>
          <ul className="vadmin__stats" aria-label={t('Check-ins')}>
            <li className="vadmin__stat">
              <strong>{n.checkins.people}</strong>
              <span>{n.checkins.people === 1 ? t('cliente com check-in') : t('clientes com check-in')}</span>
            </li>
            <li className="vadmin__stat">
              <strong>{n.checkins.returnRate === null ? '–' : `${n.checkins.returnRate}%`}</strong>
              <span>{t('voltaram')}</span>
            </li>
            <li className="vadmin__stat">
              <strong>{n.checkins.firstTime}</strong>
              <span>{n.checkins.firstTime === 1 ? t('primeira vez') : t('primeiras vezes')}</span>
            </li>
          </ul>

          <section className="section insights__block">
            <h2 className="section__title">{t('Quem volta')}</h2>
            {n.checkins.returning === 0 ? (
              <p className="muted">{t('Ninguém voltou neste período ainda. Uma oferta relâmpago para quem segue o local ajuda a trazer de volta.')}</p>
            ) : (
              <>
                <p>{n.checkins.returning === 1 ? t('1 pessoa voltou ao seu local.') : t('{n} pessoas voltaram ao seu local.', { n: n.checkins.returning })}</p>
                <ul className="insights__people">
                  {n.regulars.map((r) => (
                    <li key={r.user.userId}>
                      <Avatar profile={r.user} size={32} />
                      <span>{r.user.displayName}</span>
                      <span className="muted">{r.checkins === 1 ? t('1 check-in') : t('{n} check-ins', { n: r.checkins })}</span>
                    </li>
                  ))}
                </ul>
                {n.regularsNotShown > 0 ? <p className="muted">{t('Mais {n} voltaram, mas não seguem o local, então não mostramos o nome.', { n: n.regularsNotShown })}</p> : null}
              </>
            )}
          </section>

          <section className="section insights__block">
            <h2 className="section__title">{t('Clientes que você perde com o local fechado')}</h2>
            {!n.visits.hasHours ? (
              <p className="muted">{t('Cadastre o horário de funcionamento em Editar perfil para saber quantas pessoas procuram seu local quando ele está fechado.')}</p>
            ) : n.visits.closedPeople === 0 ? (
              <p className="muted">{t('Ninguém procurou seu local fora do horário neste período.')}</p>
            ) : (
              <>
                <p>
                  {n.visits.closedPeople === 1
                    ? t('1 pessoa abriu a página do seu local enquanto ele estava fechado.')
                    : t('{n} pessoas abriram a página do seu local enquanto ele estava fechado.', { n: n.visits.closedPeople })}
                </p>
                {n.visits.closedSlots.length > 0 ? <p className="muted">{t('Horários em que mais procuraram: {slots}.', { slots: n.visits.closedSlots.map(slotLabel).join(', ') })}</p> : null}
              </>
            )}
            <p className="muted">
              {t('{people} pessoas abriram a página no período; {checked} fizeram check-in.', { people: n.visits.people, checked: n.visits.becameCheckin })}
            </p>
          </section>

          <section className="section insights__block">
            <h2 className="section__title">{t('Horários mais fortes')}</h2>
            {n.peaks.length === 0 ? <p className="muted">{t('Sem check-ins no período. Imprima o QR code do painel e deixe na mesa ou no balcão.')}</p> : <p>{n.peaks.map((s) => `${slotLabel(s)} (${s.count})`).join(' · ')}</p>}
          </section>

          <section className="section insights__block">
            <h2 className="section__title">{t('Público')}</h2>
            <ul className="insights__facts">
              <li>{t('{n} seguidores', { n: n.audience.followers })}</li>
              <li>{t('{n} pessoas com seu local na lista Quero ir', { n: n.audience.wishers })}</li>
              <li>{n.audience.rating.average === null ? t('Sem avaliações ainda') : t('Nota {avg} em {n} avaliações', { avg: n.audience.rating.average.toFixed(1).replace('.', ','), n: n.audience.rating.count })}</li>
              <li>{t('{n} dicas de clientes', { n: n.audience.tips })}</li>
            </ul>
            {n.audience.ageRanges ? (
              <ul className="insights__ages">
                {n.audience.ageRanges.map((a) => (
                  <li key={a.range}>
                    <span>{a.range}</span>
                    <span className="insights__bar" style={{ width: `${Math.max(2, a.share)}%` }} />
                    <span className="muted">{a.share}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t('A faixa etária aparece quando pelo menos 10 clientes com idade informada fizerem check-in.')}</p>
            )}
          </section>

          {!n.profile.hasMenu || !n.profile.hasDetails || !n.profile.hasHours ? (
            <section className="section insights__block">
              <h2 className="section__title">{t('Complete a página')}</h2>
              <ul className="insights__todo">
                {!n.profile.hasMenu ? <li><Link to={`/bares/${encodeURIComponent(venueId)}/cardapio`}>{t('Cadastre o cardápio')}</Link></li> : null}
                {!n.profile.hasDetails ? <li>{t('Preencha a ficha (acessibilidade, público, estrutura) em Editar perfil')}</li> : null}
                {!n.profile.hasHours ? <li>{t('Cadastre o horário de funcionamento em Editar perfil')}</li> : null}
              </ul>
            </section>
          ) : null}
          <p className="muted insights__note">{t('Drinks mais pedidos não aparecem aqui: o AskouT não recebe as vendas do seu caixa.')}</p>
        </>
      ) : null}
    </>
  );
}

/** Mesmas medidas de distância em outros cartões. */
export function venueDistance(position: { lat: number; lng: number } | undefined, venue: DiscoveryVenue): string | null {
  return position ? formatDistance(distanceMeters(position, { lat: venue.lat, lng: venue.lng })) : null;
}
