/**
 * Telas e blocos para os dias sem evento: "Quero ir", dicas, roleta, "Descobrir", Top 10, check-in pela câmera,
 * "Quem estava lá", ficha e cardápio do local e os números do dono.
 */
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Sheet } from '../components/agenda.tsx';
import { CityPicker } from '../components/city-picker.tsx';
import { CheckIcon } from '../components/icons.tsx';
import { Avatar, Button, EmptyState, ErrorState, Field, Loading, Notice, PageHead } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { distanceMeters, formatDistance } from '../lib/flash.ts';
import { safeImage } from '../lib/explore.ts';
import { resizePhoto } from '../lib/image.ts';
import { t } from '../lib/i18n/index.ts';
import {
  ACCESSIBILITY_OPTIONS,
  AGE_RANGES,
  AUDIENCE_OPTIONS,
  DISCOVER_EXTRAS,
  DISCOVER_MOODS,
  DISCOVER_RADII,
  DISCOVER_WHEN,
  EMPTY_DETAILS,
  MIN_AGES,
  STRUCTURE_OPTIONS,
  accessibilityLabel,
  audienceLabel,
  categoryLabel,
  discoverIcon,
  discoverLabel,
  discoverWhenLabel,
  fileSize,
  isEmptyDetails,
  minAgeLabel,
  parseCheckinQr,
  slotLabel,
  structureLabel,
} from '../lib/discovery.ts';
import type { DiscoverAnswer, DiscoverResult, DiscoverSuggestion, DiscoverWhen, DiscoveryVenue, RoulettePick, VenueDetails, VenueMenu, VenueTip, WhoWasThere, WishStatus } from '../lib/discovery.ts';
import type { PublicProfile } from '../lib/types.ts';
import { Link, navigate, onRouteChange, useSearch } from '../router.tsx';
import { useCurrentPosition } from './explore.tsx';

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
  // Só mostra o botão quando o local tem o que mostrar: descrição, ficha (acessibilidade, público, estrutura) ou cardápio.
  const info = useAsync(async () => {
    const [profile, menu] = await Promise.all([api.venueProfile(venueId), api.venueMenu(venueId).catch(() => ({ menu: null }))]);
    return { profile, hasMenu: menu.menu !== null };
  }, [venueId]);
  const v = info.data?.profile;
  if (!v || (!v.description && isEmptyDetails(v.details) && !info.data?.hasMenu)) return null;
  return (
    <>
      <button type="button" className="linkbtn" onClick={() => setOpen(true)}>
        {t('Ver detalhes do local')}
      </button>
      {open ? (
        <Sheet title={venueName} onClose={() => setOpen(false)}>
          <div className="vdetails-sheet">
            {v.description ? <p>{v.description}</p> : null}
            {isEmptyDetails(v.details) ? null : <VenueDetailsInfo details={v.details} />}
            {info.data?.hasMenu ? <VenueMenuInfo venueId={venueId} canManage={false} /> : null}
            <Link to={`/bares/${encodeURIComponent(venueId)}`} className="btn btn--secondary btn--full">
              {t('Abrir a página do local')}
            </Link>
          </div>
        </Sheet>
      ) : null}
    </>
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
/** Números e Cardápio do local como abas de uma tela só (cada aba tem o seu endereço). */
function VenueToolTabs({ venueId, active }: { venueId: string; active: 'numeros' | 'cardapio' }) {
  const go = (tab: 'numeros' | 'cardapio') => {
    if (tab !== active) navigate(`/bares/${encodeURIComponent(venueId)}/${tab}`, { replace: true });
  };
  return (
    <div className="segtabs segtabs--fill" role="tablist" aria-label={t('Números e cardápio')}>
      <button type="button" role="tab" aria-selected={active === 'numeros'} className="segtabs__tab" onClick={() => go('numeros')}>
        {t('Números')}
      </button>
      <button type="button" role="tab" aria-selected={active === 'cardapio'} className="segtabs__tab" onClick={() => go('cardapio')}>
        {t('Cardápio')}
      </button>
    </div>
  );
}

type MenuKind = 'TEXT' | 'PDF' | 'IMAGE';

export function VenueMenuEditorScreen({ venueId }: { venueId: string }) {
  useTitle(t('Números e cardápio'));
  const venue = useAsync(() => api.venueProfile(venueId), [venueId]);
  const menu = useAsync(() => api.venueMenu(venueId), [venueId]);
  const [text, setText] = useState<string | undefined>();
  const [chosen, setChosen] = useState<MenuKind | undefined>();
  /** Arquivos escolhidos e ainda não salvos (PDF ou fotos). */
  const [staged, setStaged] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const input = useRef<HTMLInputElement>(null);
  const back = `/bares/${encodeURIComponent(venueId)}/painel`;
  const current = menu.data?.menu ?? null;
  const value = text ?? current?.text ?? '';
  // O tipo começa no que o local já usa: PDF, fotos ou texto.
  const kind: MenuKind = chosen ?? (current?.files.some((f) => f.kind === 'PDF') ? 'PDF' : current?.files.some((f) => f.kind === 'IMAGE') ? 'IMAGE' : 'TEXT');
  const files = (current?.files ?? []).filter((f) => f.kind === kind);

  if ((venue.loading && !venue.data) || (menu.loading && !menu.data)) return (<><PageHead title={t('Números e cardápio')} back={back} /><VenueToolTabs venueId={venueId} active="cardapio" /><Loading shape="lines" rows={4} /></>);
  if (!venue.data) return <ErrorState message={venue.error?.message ?? t('Não foi possível abrir esta página.')} onRetry={venue.reload} />;
  if (!venue.data.canManage) return <EmptyState title={t('Só quem administra o local muda o cardápio')} />;

  function pickKind(next: MenuKind) {
    setChosen(next);
    setStaged([]);
    setMessage(undefined);
  }

  function pickFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (picked.length === 0) return;
    setStaged((c) => (kind === 'PDF' ? picked.slice(0, 1) : [...c, ...picked].slice(0, 12)));
    setMessage(undefined);
  }

  async function save() {
    setSaving(true);
    setMessage(undefined);
    try {
      if (kind === 'TEXT') {
        menu.setData(await api.setVenueMenuText(venueId, value));
        setText(undefined);
      } else {
        for (const file of staged) {
          let blob: Blob = file;
          if (file.type !== 'application/pdf') {
            // Fotos grandes do celular: reduz para caber em 2 MB.
            const dataUrl = await resizePhoto(file, { side: 2000, maxBytes: 1_900_000 });
            blob = await (await fetch(dataUrl)).blob();
          }
          menu.setData(await api.addVenueMenuFile(venueId, blob));
        }
        setStaged([]);
      }
      setMessage({ tone: 'ok', text: t('Cardápio salvo.') });
    } catch (failure) {
      setMessage({ tone: 'error', text: failure instanceof Error && !('code' in failure) ? failure.message : toApiError(failure).message });
    } finally {
      setSaving(false);
    }
  }

  async function remove(fileId: string) {
    try {
      menu.setData(await api.removeVenueMenuFile(venueId, fileId));
    } catch (failure) {
      setMessage({ tone: 'error', text: toApiError(failure).message });
    }
  }

  const canSave = kind === 'TEXT' ? text !== undefined : staged.length > 0;
  const kinds: { id: MenuKind; label: string }[] = [
    { id: 'TEXT', label: t('Texto') },
    { id: 'PDF', label: t('PDF') },
    { id: 'IMAGE', label: t('Fotos') },
  ];

  return (
    <>
      <PageHead title={t('Números e cardápio')} subtitle={venue.data.name} back={back} />
      <VenueToolTabs venueId={venueId} active="cardapio" />
      <section className="section vmenu-edit">
        <h2 className="section__title">{t('Como é o seu cardápio?')}</h2>
        <div className="chips" role="radiogroup" aria-label={t('Tipo de cardápio')}>
          {kinds.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} aria-pressed={kind === k.id} className="chip" onClick={() => pickKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>

        {kind === 'TEXT' ? (
          <>
            <p className="muted">{t(MENU_HINT)}</p>
            <label className="field">
              <span className="field__label">{t('Cardápio')}</span>
              <textarea className="field__input vmenu-edit__text" value={value} rows={12} maxLength={8000} placeholder={MENU_EXAMPLE} onChange={(e) => setText(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <p className="muted">{kind === 'PDF' ? t('Um PDF de até 10 MB.') : t('Fotos do cardápio, até 12.')}</p>
            <input ref={input} type="file" accept={kind === 'PDF' ? 'application/pdf' : 'image/jpeg,image/png,image/webp'} multiple={kind === 'IMAGE'} hidden onChange={pickFiles} />
            <button type="button" className="vmenu-edit__pick" onClick={() => input.current?.click()}>
              {kind === 'PDF' ? t('Escolher PDF') : t('Escolher fotos')}
            </button>
            {staged.length > 0 ? (
              <ul className="vmenu-edit__files">
                {staged.map((f, i) => (
                  <li key={`${f.name}-${i}`}>
                    <span>{f.name} · {fileSize(f.size)}</span>
                    <button type="button" className="linkbtn" onClick={() => setStaged((c) => c.filter((_, j) => j !== i))}>
                      {t('Tirar')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {files.length > 0 ? (
              <ul className="vmenu-edit__files" aria-label={t('Já no cardápio')}>
                {files.map((f) => (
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
          </>
        )}
        <Button full loading={saving} onClick={save} disabled={!canSave}>
          {t('Salvar cardápio')}
        </Button>
      </section>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {current ? <MenuView menu={current} venueId={venueId} canManage={false} /> : null}
    </>
  );
}

// ---------- Quero ir e Já fui ----------

/** "Quero ir" e "Já fui" da página do local. Marcar "Já fui" tira o local do "Quero ir"; quem já foi pode querer voltar. */
export function WishButton({ venueId }: { venueId: string }) {
  const status = useAsync(() => api.wishStatus(venueId), [venueId]);
  const [busy, setBusy] = useState<'wish' | 'been' | undefined>();
  const [error, setError] = useState<string | undefined>();
  const wanted = status.data?.wanted ?? false;
  const been = status.data?.been ?? false;
  const byCheckin = status.data?.beenByCheckin ?? false;
  async function run(which: 'wish' | 'been', call: () => Promise<WishStatus>) {
    setBusy(which);
    setError(undefined);
    try {
      status.setData(await call());
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(undefined);
    }
  }
  const flipWish = () => run('wish', () => (wanted ? api.unwishVenue(venueId) : api.wishVenue(venueId)));
  const flipBeen = () => run('been', () => (been ? api.unmarkBeenVenue(venueId) : api.markBeenVenue(venueId)));
  const friends = status.data?.friends ?? [];
  return (
    <>
      <Button variant={wanted ? 'secondary' : 'quiet'} loading={busy === 'wish'} disabled={busy === 'been'} aria-pressed={wanted} onClick={flipWish}>
        {wanted ? t('Na sua lista') : been ? t('Quero voltar') : t('Quero ir')}
      </Button>
      <Button
        variant={been ? 'secondary' : 'quiet'}
        loading={busy === 'been'}
        disabled={busy === 'wish' || byCheckin}
        aria-pressed={been}
        title={byCheckin ? t('Você fez check-in aqui') : undefined}
        onClick={flipBeen}
      >
        {been ? (<><CheckIcon /> {t('Já fui')}</>) : t('Já fui')}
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
      {tips.data && tips.data.items.length === 0 ? <EmptyState compact title={t('Ninguém deixou dica ainda. Seja a primeira pessoa.')} /> : null}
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

function DiscoverStep({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="dstep" aria-labelledby={`dstep-${n}`}>
      <header className="dstep__head">
        <span className="dstep__n" aria-hidden="true">{n}</span>
        <div className="dstep__text">
          <h2 id={`dstep-${n}`} className="dstep__title">{title}</h2>
          {hint ? <p className="dstep__hint">{hint}</p> : null}
        </div>
      </header>
      <div className="dstep__body">{children}</div>
    </section>
  );
}

function DiscoverTile({ icon, label, pressed, onClick, role }: { icon: string; label: string; pressed: boolean; onClick: () => void; role?: 'radio' }) {
  return (
    <button type="button" role={role} className="dtile" aria-pressed={pressed} aria-checked={role === 'radio' ? pressed : undefined} onClick={onClick}>
      <span className="dtile__icon" aria-hidden="true">{icon}</span>
      <span className="dtile__label">{label}</span>
    </button>
  );
}

function FollowVenueButton({ venueId, venueName, following, onChange }: { venueId: string; venueName: string; following: boolean; onChange: (following: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  async function flip() {
    setBusy(true);
    setProblem(undefined);
    try {
      onChange((following ? await api.unfollowVenue(venueId) : await api.followVenue(venueId)).following);
    } catch (failure) {
      setProblem(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button small variant={following ? 'quiet' : 'primary'} loading={busy} aria-pressed={following} onClick={flip} aria-label={following ? t('Deixar de seguir {label}', { label: venueName }) : t('Seguir {label}', { label: venueName })}>
        {following ? t('✓ Seguindo') : t('Seguir')}
      </Button>
      {problem ? <span className="dcard__err" role="alert">{problem}</span> : null}
    </>
  );
}

function DiscoverCard({ s, showDistance, onFollow }: { s: DiscoverSuggestion; showDistance: boolean; onFollow: (following: boolean) => void }) {
  const image = safeImage(s.venue.coverUrl) ?? safeImage(s.venue.logoUrl);
  const category = categoryLabel(s.venue.category);
  const where = showDistance ? t('a {distance}', { distance: formatDistance(s.distanceM) }) : s.venue.address;
  const href = `/bares/${encodeURIComponent(s.venue.id)}`;
  return (
    <li className="dcard">
      <Link to={href} className="dcard__top">
        <span className={`dcard__thumb${image ? '' : ' dcard__thumb--empty'}`} aria-hidden="true">
          {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{s.venue.name.trim().charAt(0).toUpperCase()}</span>}
        </span>
        <span className="dcard__id">
          <strong className="dcard__name">{s.venue.name}</strong>
          <span className="dcard__meta">
            {category ? <span className="dcard__type">{category}</span> : null}
            {where ? <span className="dcard__where">{where}</span> : null}
            {s.rating !== null ? <span className="dcard__rating">{t('{rating} ★', { rating: s.rating.toFixed(1).replace('.', ',') })}</span> : null}
          </span>
        </span>
      </Link>
      {s.reasons.length > 0 ? (
        <ul className="dcard__reasons" aria-label={t('Por que combina')}>
          {s.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {s.offer ? <p className="roulette__offer">{s.offer.text}</p> : null}
      <div className="dcard__actions">
        <FollowVenueButton venueId={s.venue.id} venueName={s.venue.name} following={s.following === true} onChange={onFollow} />
        <Link to={href} className="btn btn--secondary btn--small">
          {t('Ver o local')}
        </Link>
        {s.event ? (
          <Link to={`/eventos/${encodeURIComponent(s.event.id)}`} className="btn btn--quiet btn--small dcard__event">
            {t('Ver o evento')}
          </Link>
        ) : null}
      </div>
    </li>
  );
}

interface DiscoverSaved {
  when: DiscoverWhen;
  moods: DiscoverAnswer[];
  extras: DiscoverAnswer[];
  mode: 'here' | 'city';
  radiusKm: number;
  city: string;
  result: DiscoverResult | undefined;
  seen: string[];
}

/**
 * Busca do Descobrir guardada enquanto a pessoa abre um resultado (local ou evento) e volta.
 * Indo para qualquer outra parte do app, zera.
 */
let savedDiscover: DiscoverSaved | undefined;
if (typeof window !== 'undefined') {
  onRouteChange(() => {
    const path = window.location.pathname;
    if (path !== '/descobrir' && !path.startsWith('/bares/') && !path.startsWith('/eventos/')) savedDiscover = undefined;
  });
}

export function DiscoverScreen() {
  useTitle(t('Descobrir'));
  const where = useCurrentPosition();
  const initial = savedDiscover;
  const [when, setWhen] = useState<DiscoverWhen>(initial?.when ?? 'TODAY');
  const [moods, setMoods] = useState<DiscoverAnswer[]>(initial?.moods ?? []);
  const [extras, setExtras] = useState<DiscoverAnswer[]>(initial?.extras ?? []);
  const [mode, setMode] = useState<'here' | 'city'>(initial?.mode ?? 'here');
  const [radiusKm, setRadiusKm] = useState<number>(initial?.radiusKm ?? 5);
  const [city, setCity] = useState(initial?.city ?? '');
  const [result, setResult] = useState<DiscoverResult | undefined>(initial?.result);
  const [seen, setSeen] = useState<string[]>(initial?.seen ?? []);
  useEffect(() => {
    savedDiscover = { when, moods, extras, mode, radiusKm, city, result, seen };
  }, [when, moods, extras, mode, radiusKm, city, result, seen]);
  const setFollowing = (venueId: string, following: boolean) =>
    setResult((r) => (r ? { ...r, items: r.items.map((i) => (i.venue.id === venueId ? { ...i, following } : i)) } : r));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const resultsRef = useRef<HTMLElement>(null);

  const answers: DiscoverAnswer[] = [...(when === 'SOON' ? [] : [when]), ...moods, ...extras];

  async function run(more: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      const exclude = more ? seen : [];
      const input =
        mode === 'city'
          ? { answers, city: city.replace(/\s+-\s+([A-Z]{2})$/, ', $1'), exclude }
          : where.status === 'ok'
            ? { answers, lat: where.position.lat, lng: where.position.lng, radiusKm, exclude }
            : undefined;
      if (!input) {
        setError(t('Ligue a localização ou escolha uma cidade.'));
        return;
      }
      const found = await api.discover(input);
      setResult(found);
      setSeen((s) => [...(more ? s : []), ...found.items.map((i) => i.venue.id)].slice(-30));
      requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  const canRun = mode === 'city' ? city.trim().length >= 2 : where.status === 'ok';
  const picked = moods.length + extras.length;

  return (
    <>
      <PageHead title={t('Descobrir')} subtitle={t('Responda em poucos toques e a gente sugere lugares.')} back="/" />
      <div className="discover">
        <DiscoverStep n={1} title={t('Onde?')}>
          <div className="dseg" role="radiogroup" aria-label={t('Onde?')}>
            <button type="button" role="radio" aria-checked={mode === 'here'} className="dseg__opt" onClick={() => setMode('here')}>
              {t('Perto de mim')}
            </button>
            <button type="button" role="radio" aria-checked={mode === 'city'} className="dseg__opt" onClick={() => setMode('city')}>
              {t('Em outra cidade')}
            </button>
          </div>
          {mode === 'here' ? (
            <>
              <p className="dstep__label">{t('Até que distância?')}</p>
              <div className="chips" role="radiogroup" aria-label={t('Até que distância?')}>
                {DISCOVER_RADII.map((km) => (
                  <button key={km} type="button" role="radio" className="chip chip--small" aria-checked={radiusKm === km} aria-pressed={radiusKm === km} onClick={() => setRadiusKm(km)}>
                    {t('{km} km', { km })}
                  </button>
                ))}
              </div>
              {where.status === 'asking' ? <p className="muted">{t('Pegando sua localização…')}</p> : null}
              {where.status !== 'ok' && where.status !== 'asking' ? <p className="muted">{t('Sem localização. Escolha Em outra cidade e diga onde você está.')}</p> : null}
            </>
          ) : (
            <CityPicker value={city} onChange={setCity} />
          )}
        </DiscoverStep>

        <DiscoverStep n={2} title={t('Quando?')}>
          <div className="dtiles dtiles--3" role="radiogroup" aria-label={t('Quando?')}>
            {DISCOVER_WHEN.map((w) => (
              <DiscoverTile key={w} role="radio" icon={discoverIcon(w)} label={discoverWhenLabel(w)} pressed={when === w} onClick={() => setWhen(w)} />
            ))}
          </div>
        </DiscoverStep>

        <DiscoverStep n={3} title={t('Que clima você quer?')} hint={t('Escolha quantos quiser, ou nenhum.')}>
          <div className="dtiles" role="group" aria-label={t('Que clima você quer?')}>
            {DISCOVER_MOODS.map((a) => (
              <DiscoverTile key={a} icon={discoverIcon(a)} label={discoverLabel(a)} pressed={moods.includes(a)} onClick={() => setMoods((cur) => toggle(cur, a))} />
            ))}
          </div>
        </DiscoverStep>

        <DiscoverStep n={4} title={t('Algo mais?')} hint={t('Opcional.')}>
          <div className="chips" role="group" aria-label={t('Algo mais?')}>
            {DISCOVER_EXTRAS.map((a) => (
              <button key={a} type="button" className="chip" aria-pressed={extras.includes(a)} onClick={() => setExtras((cur) => toggle(cur, a))}>
                <span aria-hidden="true">{discoverIcon(a)} </span>
                {discoverLabel(a)}
              </button>
            ))}
          </div>
        </DiscoverStep>

        <div className="discover__go">
          <Button full loading={busy} disabled={!canRun} onClick={() => run(false)}>
            {t('Me sugira lugares')}
          </Button>
          <p className="muted discover__summary">
            {[discoverWhenLabel(when), mode === 'city' ? (city.trim() || t('outra cidade')) : t('até {km} km', { km: radiusKm }), picked > 0 ? (picked === 1 ? t('1 preferência') : t('{n} preferências', { n: picked })) : null].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {result ? (
        <section className="discover__results" ref={resultsRef}>
          <h2 className="section__title">{t('Sugestões {where}', { where: mode === 'city' ? t('em {city}', { city: result.where }) : result.where })}</h2>
          {result.items.length === 0 ? <p className="muted">{t('Não achei nada com essas escolhas. Tire uma opção, aumente a distância ou tente outra cidade.')}</p> : null}
          <ul className="discover__list">
            {result.items.map((s) => (
              <DiscoverCard key={s.venue.id} s={s} showDistance={mode === 'here'} onFollow={(f) => setFollowing(s.venue.id, f)} />
            ))}
          </ul>
          {result.notes.map((n) => (
            <p key={n} className="muted discover__note">
              {n}
            </p>
          ))}
          {result.items.length > 0 ? (
            <Button full variant="secondary" loading={busy} onClick={() => run(true)}>
              {t('Outras sugestões')}
            </Button>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

// ---------- Top 10 (aparece só quando a gestão liga) ----------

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
        <EmptyState compact title={t('Ninguém mais que estava lá ligou a opção ainda.')} />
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
  useTitle(t('Números e cardápio'));
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const data = useAsync(() => api.venueInsights(venueId, days), [venueId, days]);
  const back = `/bares/${encodeURIComponent(venueId)}/painel`;
  const n = data.data;
  return (
    <>
      <PageHead title={t('Números e cardápio')} back={back} />
      <VenueToolTabs venueId={venueId} active="numeros" />
      <div className="chips venueinsights__period" role="group" aria-label={t('Período')}>
        {([7, 30, 90] as const).map((d) => (
          <button key={d} type="button" aria-pressed={days === d} className="chip" onClick={() => setDays(d)}>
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
