import { useEffect, useId, useRef, useState } from 'react';
import { api, appUrl, venueMediaUrl } from '../api.ts';
import { VENUE_COVER, VENUE_LOGO, resizeImage } from '../image.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import { CLAIM_LABEL, EVENT_KIND_LABEL, FEED_POLICY_LABEL, formatDate, formatDateTime, formatEventWhen, plural } from '../labels.ts';
import type { FeedPolicy, GeocodeHit, GoogleSuggestion, VenueDetail, VenueFilter, VenueRow } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal, PageHead, Pager, SearchBox, SortTh } from '../ui.tsx';
import { useSort } from '../sort.ts';
import type { ActionSpec } from '../ui.tsx';
import { CheckInput, LinkedList, Mono, NumberInput, PersonLink, RecordLink, RecordModal, RecordView, SelectInput, TextArea, TextInput, YesNo, useOpenRecord, useRecordEditor, useReloadOnChange } from '../record.tsx';
import type { RecordEditor, RecordSection } from '../record.tsx';
import { AuditTrail } from './audit.tsx';
import { ImportVenuesModal } from './venue-import-modal.tsx';

const SOURCE_LABEL = { GOOGLE: 'Google', OSM: 'OpenStreetMap', IMPORT: 'Importação de agenda' } as const;

type VenueEvent = VenueDetail['events'][number];

type VenueDraft = {
  name: string;
  address: string;
  category: string;
  description: string;
  imageUrl: string;
  /** Capa anexada agora (data URL), ainda não salva. */
  imageData: string;
  logoUrl: string;
  /** Logo anexada agora (data URL), ainda não salva. */
  logoData: string;
  instagram: string;
  lat: string;
  lng: string;
  isSample: boolean;
  feedPolicy: FeedPolicy;
};

const VENUE_LABELS: Partial<Record<keyof VenueDraft, string>> = {
  name: 'Nome', address: 'Endereço', category: 'Tipo', description: 'Descrição', imageUrl: 'Capa', imageData: 'Capa', logoUrl: 'Logo', logoData: 'Logo', instagram: 'Instagram', lat: 'Latitude', lng: 'Longitude', feedPolicy: 'Quem publica no feed', isSample: 'Dado de teste',
};

/**
 * Capa ou logo na edição: anexar do computador (reduz no navegador, como o app do dono), colar um endereço https ou tirar.
 * O anexo vai como `imageData`/`logoData`; o endereço, como `imageUrl`/`logoUrl`.
 */
function ImageField({ editor, urlKey, dataKey, logo = false }: { editor: RecordEditor<VenueDraft>; urlKey: 'imageUrl' | 'logoUrl'; dataKey: 'imageData' | 'logoData'; logo?: boolean }) {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const fileId = useId();
  const data = editor.draft[dataKey];
  const url = editor.draft[urlKey];
  const preview = venueMediaUrl(data || url);
  const what = logo ? 'logo' : 'capa';
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setProblem(undefined);
    setReading(true);
    try {
      editor.set(dataKey, await resizeImage(file, logo ? VENUE_LOGO : VENUE_COVER));
      editor.set(urlKey, '');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Não foi possível ler essa imagem.');
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="imagefield">
      {preview ? <img className={logo ? 'imagefield__img imagefield__img--logo' : 'imagefield__img'} src={preview} alt={logo ? 'Logo' : 'Capa'} referrerPolicy="no-referrer" /> : <span className="muted small">Sem {what}.</span>}
      <div className="imagefield__actions">
        <label className="btn btn--small" htmlFor={fileId} aria-busy={reading || undefined}>
          {reading ? 'Lendo…' : data ? `Trocar ${what}` : `Anexar ${what}`}
        </label>
        <input
          id={fileId}
          className="visually-hidden"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={reading}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {preview ? (
          <button
            type="button"
            className="btn btn--small btn--danger-quiet"
            onClick={() => {
              editor.set(dataKey, '');
              editor.set(urlKey, '');
            }}
          >
            Tirar {what}
          </button>
        ) : null}
      </div>
      {data ? <span className="muted small">Imagem anexada: vai junto ao salvar.</span> : null}
      {problem ? (
        <span className="small alert" role="alert">
          {problem}
        </span>
      ) : null}
      <TextInput editor={editor} k={urlKey} type="url" placeholder="ou cole um endereço https://" />
    </div>
  );
}

const FEED_OPTIONS = (Object.keys(FEED_POLICY_LABEL) as FeedPolicy[]).map((value) => ({ value, label: FEED_POLICY_LABEL[value] }));
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Horários (JSON de 7 posições, domingo a sábado) em texto: "Seg 18:00–02:00 · Ter fechado". */
function hoursText(json: string | null): string | null {
  if (!json) return null;
  try {
    const days = JSON.parse(json) as ({ open: string; close: string } | null)[];
    if (!Array.isArray(days)) return null;
    return days.map((d, i) => `${WEEKDAYS[i] ?? i} ${d ? `${d.open}–${d.close}` : 'fechado'}`).join(' · ');
  } catch {
    return null;
  }
}

const coordProblem = (v: string, max: number, label: string) => {
  const n = Number(v.replace(',', '.'));
  return v.trim() === '' || !Number.isFinite(n) || Math.abs(n) > max ? `${label} entre -${max} e ${max}` : undefined;
};

/** Detalhe do local: capa e logo, cadastro, origem, equipe, pedidos, seguidores e eventos. "Editar" corrige o cadastro. */
function VenueDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useAsync(() => api.venue(id), [id]);
  return (
    <RecordModal state={detail} label="Local" onClose={onClose}>
      {(v) => <VenueRecord v={v} onClose={onClose} reload={detail.reload} />}
    </RecordModal>
  );
}

export { VenueDetailModal as VenueDetail };

function VenueRecord({ v, onClose, reload }: { v: VenueDetail; onClose: () => void; reload: () => void }) {
  const x = v.extra;
  const editor = useRecordEditor<VenueDraft>({
    initial: {
      name: v.name, address: v.address ?? '', category: v.category ?? '', description: v.description ?? '', imageUrl: v.coverUrl ?? '', imageData: '', logoUrl: v.logoUrl ?? '', logoData: '', instagram: v.instagram ? `@${v.instagram}` : '',
      lat: String(v.lat), lng: String(v.lng), isSample: v.isSample, feedPolicy: x?.feedPolicy ?? 'OWNER_ONLY',
    },
    labels: VENUE_LABELS,
    // Motivo é opcional ao editar o local (capa, logo…): salva direto e a janela fecha.
    noteRequired: false,
    // A API chama de `image` o problema do arquivo anexado.
    alias: { image: 'imageData' },
    check: (d) => {
      const lat = coordProblem(d.lat, 90, 'Latitude');
      const lng = coordProblem(d.lng, 180, 'Longitude');
      return { ...(d.name.trim().length < 2 ? { name: 'O nome precisa de pelo menos 2 caracteres' } : {}), ...(lat ? { lat } : {}), ...(lng ? { lng } : {}) };
    },
    save: (c, note, d) => {
      const opt = (t: string) => (t.trim() === '' ? null : t.trim());
      return api.editVenue(
        v.id,
        {
          ...(c.name !== undefined ? { name: c.name.trim() } : {}),
          ...(c.address !== undefined ? { address: opt(c.address) } : {}),
          ...(c.category !== undefined ? { category: opt(c.category) } : {}),
          ...(c.description !== undefined ? { description: c.description.trim() === '' ? null : c.description } : {}),
          // Anexo novo vai como arquivo; senão, o endereço (vazio tira a imagem).
          ...(d.imageData ? { imageData: d.imageData } : c.imageUrl !== undefined ? { imageUrl: opt(c.imageUrl) } : {}),
          ...(d.logoData ? { logoData: d.logoData } : c.logoUrl !== undefined ? { logoUrl: opt(c.logoUrl) } : {}),
          ...(c.instagram !== undefined ? { instagram: opt(c.instagram) } : {}),
          ...(c.lat !== undefined ? { lat: Number(c.lat.replace(',', '.')) } : {}),
          ...(c.lng !== undefined ? { lng: Number(c.lng.replace(',', '.')) } : {}),
          ...(c.isSample !== undefined ? { isSample: c.isSample } : {}),
          ...(c.feedPolicy !== undefined ? { feedPolicy: c.feedPolicy } : {}),
        },
        note,
      );
    },
    onSaved: () => {
      reload();
      onClose();
    },
  });
  const p = editor.problems;
  const upcoming = v.events.filter((e) => e.upcoming);
  const past = v.events.filter((e) => !e.upcoming);
  const eventItem = (e: VenueEvent) => ({
    main: (
      <>
        <RecordLink kind="event" id={e.id}>
          <strong>{e.title}</strong>
        </RecordLink>{' '}
        {e.isSample ? <Badge>Teste</Badge> : null} {e.isFree ? <Badge tone="ok">Grátis</Badge> : null}
      </>
    ),
    side: `${formatEventWhen(e.startsAt, e.endsAt)}${EVENT_KIND_LABEL[e.kind] ? ` · ${EVENT_KIND_LABEL[e.kind]}` : ''}`,
    past: !e.upcoming,
  });

  const sections: RecordSection[] = [
    {
      title: 'Cadastro',
      fields: [
        { label: 'Nome', value: <strong>{v.name}</strong>, input: <TextInput editor={editor} k="name" maxLength={80} />, problem: p.name },
        { label: 'Tipo', value: v.category, input: <TextInput editor={editor} k="category" maxLength={40} placeholder="bar, balada, casa de shows…" />, problem: p.category },
        { label: 'Endereço', value: v.address, input: <TextInput editor={editor} k="address" maxLength={200} />, problem: p.address, wide: true },
        { label: 'Descrição', value: v.description ? <span className="pre">{v.description}</span> : null, input: <TextArea editor={editor} k="description" maxLength={1000} rows={4} />, wide: true, problem: p.description },
        {
          label: 'Instagram',
          value: v.instagram ? (
            <a href={`https://www.instagram.com/${encodeURIComponent(v.instagram)}/`} target="_blank" rel="noopener noreferrer">
              @{v.instagram}
            </a>
          ) : null,
          input: <TextInput editor={editor} k="instagram" maxLength={120} placeholder="@bardoze ou link do perfil" />,
          hint: 'Vazio tira o Instagram.',
          problem: p.instagram,
        },
        { label: 'Horários', value: hoursText(x?.hoursJson ?? null), wide: true },
        { label: 'Capa', value: v.coverUrl ? <span className="clip mono small">{v.coverUrl}</span> : null, input: <ImageField editor={editor} urlKey="imageUrl" dataKey="imageData" />, hint: 'JPEG, PNG ou WebP; reduzida para até 1280 px.', problem: p.imageData ?? p.imageUrl, wide: true },
        { label: 'Logo', value: v.logoUrl ? <span className="clip mono small">{v.logoUrl}</span> : null, input: <ImageField editor={editor} urlKey="logoUrl" dataKey="logoData" logo />, hint: 'Quadrada de preferência; reduzida para até 384 px.', problem: p.logoData ?? p.logoUrl, wide: true },
      ],
    },
    {
      title: 'Posição e origem',
      fields: [
        { label: 'Latitude', value: v.lat.toFixed(6), input: <NumberInput editor={editor} k="lat" />, problem: p.lat },
        { label: 'Longitude', value: v.lng.toFixed(6), input: <NumberInput editor={editor} k="lng" />, problem: p.lng },
        { label: 'Entrou por', value: v.source ? SOURCE_LABEL[v.source] : 'Cadastro no app' },
        { label: 'Chave externa', value: x?.externalKey ? <Mono>{x.externalKey}</Mono> : null },
        { label: 'Foto do Google', value: x?.photoRef ? `Sim${x.photoAuthor ? ` · crédito: ${x.photoAuthor}` : ''}` : x ? 'Não' : null },
        { label: 'Organização', value: <YesNo value={v.isOrganization} /> },
        { label: 'Criado no app', value: <YesNo value={v.isUserCreated} /> },
      ],
    },
    {
      title: 'Gestão',
      fields: [
        { label: 'Responsável', value: v.owner ? <PersonLink id={v.owner.id} username={v.owner.username} displayName={v.owner.displayName} /> : <span className="muted">Ninguém</span> },
        { label: 'Quem publica no feed', value: x ? FEED_POLICY_LABEL[x.feedPolicy] : null, input: <SelectInput editor={editor} k="feedPolicy" options={FEED_OPTIONS} /> },
        { label: 'Dado de teste', value: <YesNo value={v.isSample} />, input: <CheckInput editor={editor} k="isSample" label="Marcar como teste (nunca aparece como real)" /> },
        { label: 'Criado em', value: x ? formatDateTime(x.createdAt) : null },
        { label: 'Atualizado em', value: x ? formatDateTime(x.updatedAt) : null },
        { label: 'ID', value: <Mono>{v.id}</Mono> },
      ],
    },
    {
      title: 'Números',
      fields: [
        { label: 'Seguidores', value: v.followers },
        { label: 'Eventos', value: `${v.eventsTotal} (${v.upcomingCount} por vir)` },
        { label: 'Nota', value: x ? (x.rating.average === null ? 'Sem avaliações' : `${x.rating.average.toLocaleString('pt-BR')} ★ · ${plural(x.rating.count, 'avaliação', 'avaliações')}`) : null },
        { label: 'Check-ins', value: x?.counts.checkins },
        { label: 'Posts do local', value: x?.counts.posts },
        { label: 'Publicações no feed', value: x?.counts.feedPosts },
        { label: 'Stories', value: x?.counts.stories },
        { label: 'Pedidos de dono', value: x?.counts.claims },
        { label: 'Ofertas', value: x?.counts.offers },
        { label: 'Impulsionamentos', value: x?.counts.boosts },
        { label: 'Conversas', value: x?.counts.conversations },
      ],
    },
    {
      title: 'Equipe',
      count: x?.managers.length,
      hidden: !x,
      children: x ? (
        <LinkedList
          items={x.managers}
          empty="Ninguém além do responsável."
          keyOf={(m) => m.id}
          render={(m) => ({ main: <PersonLink id={m.id} username={m.username} displayName={m.displayName} />, side: `${m.status === 'ACCEPTED' ? 'Administra' : 'Convite pendente'} · ${formatDate(m.at)}` })}
        />
      ) : null,
    },
    {
      title: 'Pedidos para administrar',
      count: x?.claims.length,
      hidden: !x || x.claims.length === 0,
      children: x ? (
        <LinkedList
          items={x.claims}
          empty=""
          keyOf={(c) => c.id}
          render={(c) => ({ main: <PersonLink id={c.userId} username={c.username} />, side: `${CLAIM_LABEL[c.status]} · ${formatDate(c.createdAt)}${c.reviewedAt ? ` · decidido ${formatDate(c.reviewedAt)}` : ''}` })}
        />
      ) : null,
    },
    {
      title: 'Seguidores',
      count: v.followers,
      hidden: !x,
      children: x ? (
        <LinkedList
          items={x.followersSample}
          total={v.followers}
          empty="Ninguém segue ainda."
          keyOf={(f) => f.id}
          render={(f) => ({ main: <PersonLink id={f.id} username={f.username} displayName={f.displayName} />, side: `desde ${formatDate(f.at)}` })}
        />
      ) : null,
    },
    {
      title: 'Eventos por vir',
      count: v.upcomingCount,
      children: (
        <>
          <LinkedList items={upcoming} empty="Nenhum evento por vir." keyOf={(e) => e.id} render={eventItem} />
          {v.upcomingCount > upcoming.length ? <p className="muted small">Mostrando os {upcoming.length} mais próximos.</p> : null}
        </>
      ),
    },
    {
      title: 'Eventos que já passaram',
      count: v.eventsTotal - v.upcomingCount,
      hidden: past.length === 0,
      children: (
        <>
          <LinkedList items={past} empty="" keyOf={(e) => e.id} render={eventItem} />
          {v.eventsTotal - v.upcomingCount > past.length ? <p className="muted small">Mostrando os {past.length} mais recentes.</p> : null}
        </>
      ),
    },
    { title: 'Auditoria', children: <AuditTrail filter={{ targetId: v.id }} empty="Nada registrado sobre este local." /> },
  ];

  return (
    <RecordView
      title={v.name}
      subtitle={v.address ?? 'Sem endereço'}
      status={
        <>
          {v.owner ? <Badge tone="ok">Com responsável</Badge> : <Badge tone="warn">Sem responsável</Badge>} {v.isOrganization ? <Badge tone="info">Organização</Badge> : null}{' '}
          {v.isUserCreated ? <Badge tone="info">Criado no app</Badge> : null} {v.isSample ? <Badge>Teste</Badge> : null}
        </>
      }
      media={
        v.coverUrl || v.logoUrl ? (
          <div className={v.logoUrl ? 'venuehead venuehead--logo' : 'venuehead'}>
            {v.coverUrl ? <img className="venuehead__cover" src={venueMediaUrl(v.coverUrl) ?? undefined} alt="" referrerPolicy="no-referrer" /> : <div className="venuehead__cover venuehead__cover--empty" />}
            {v.logoUrl ? <img className="venuehead__logo" src={venueMediaUrl(v.logoUrl) ?? undefined} alt={`Logo de ${v.name}`} referrerPolicy="no-referrer" /> : null}
          </div>
        ) : undefined
      }
      links={
        <>
          <a href={`https://www.google.com/maps?q=${v.lat},${v.lng}`} target="_blank" rel="noopener noreferrer">
            Ver no mapa
          </a>
          <a href={appUrl(`/bares/${encodeURIComponent(v.id)}`)} target="_blank" rel="noopener noreferrer">
            Abrir no app
          </a>
        </>
      }
      sections={sections}
      actions={[{ label: 'Tirar responsável', danger: true, hidden: !v.owner, confirm: removeOwnerAction(v.id, v.name, v.owner?.username ?? '') }]}
      editor={editor}
      editHint="Corrige o que o dono edita e o que só a gestão troca (posição, teste, feed). Capa e logo podem ser anexadas aqui. Horários e equipe continuam com o dono. O que mudou fica na auditoria."
      onClose={onClose}
      onChanged={reload}
    />
  );
}

function mergeAction(from: VenueRow, others: VenueRow[]): ActionSpec {
  return {
    title: `Unir ${from.name} a outro local`,
    description: (
      <p>
        Os eventos de <strong>{from.name}</strong> ({from.address ?? 'sem endereço'}) vão para o local escolhido, sem repetir o que já existe no mesmo dia. Horários, descrição, Instagram, capa e logo vão junto, só onde o escolhido está sem eles. Depois <strong>{from.name}</strong> é apagado, e isso não tem como desfazer. Não une se ele tiver responsável, seguidores, equipe ou atividade.
      </p>
    ),
    confirmLabel: 'Unir e apagar este local',
    danger: true,
    noteLabel: 'Motivo',
    noteRequired: true,
    choiceLabel: 'Local que fica',
    choices: others.map((o) => ({ value: o.id, label: `${o.name} · ${o.address ?? 'sem endereço'} · ${plural(o.eventsCount, 'evento', 'eventos')}` })),
    run: (note, _date, choice) => api.mergeVenues(from.id, choice, note),
  };
}

function deleteAction(v: VenueRow): ActionSpec {
  return {
    title: `Apagar ${v.name}`,
    description: (
      <p>
        <strong>{v.name}</strong> ({v.address ?? 'sem endereço'}) é apagado de vez, e isso não tem como desfazer. Não apaga se tiver responsável, seguidores, equipe, eventos ou atividade.
      </p>
    ),
    confirmLabel: 'Apagar este local',
    danger: true,
    noteLabel: 'Motivo',
    noteRequired: true,
    run: (note) => api.deleteVenue(v.id, note),
  };
}

function removeOwnerAction(id: string, name: string, username: string): ActionSpec {
  return {
    title: `Tirar o responsável de ${name}`,
    description: <p>@{username} deixa de administrar o local e perde o acesso ao painel dele. Os eventos já criados continuam.</p>,
    confirmLabel: 'Tirar responsável',
    danger: true,
    noteLabel: 'Motivo',
    noteRequired: true,
    run: (note) => api.removeOwner(id, note),
  };
}

const SOURCE_FOUND = { FREE: 'OpenStreetMap', GOOGLE: 'Google' } as const;

/** "Buscar posição": acha o endereço no mapa (gratuito primeiro) e preenche latitude e longitude com a opção escolhida. */
function GeocodeField({ editor }: { editor: RecordEditor<VenueDraft> }) {
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<GeocodeHit[]>();
  const [problem, setProblem] = useState<string>();
  const address = editor.draft.address.trim();
  const search = async () => {
    setBusy(true);
    setProblem(undefined);
    setHits(undefined);
    try {
      const { items, googlePaused } = await api.geocode(address);
      setHits(items);
      if (items.length === 0 && googlePaused) setProblem('Não achamos esse endereço no mapa gratuito, e a busca do Google atingiu o limite de hoje (volta amanhã). Confira o texto ou informe latitude e longitude.');
      else if (items.length === 0) setProblem('Não achamos esse endereço no mapa. Confira o texto ou informe latitude e longitude.');
      else if (items.length === 1) pickHit(items[0]!);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Não foi possível buscar agora.');
    } finally {
      setBusy(false);
    }
  };
  const pickHit = (h: GeocodeHit) => {
    editor.set('lat', String(h.lat));
    editor.set('lng', String(h.lng));
  };
  const chosen = (h: GeocodeHit) => editor.draft.lat === String(h.lat) && editor.draft.lng === String(h.lng);
  return (
    <div className="geocode">
      <TextInput editor={editor} k="address" maxLength={200} placeholder="Rua, número, bairro e cidade" />
      <div className="geocode__actions">
        <button type="button" className="btn btn--small" onClick={() => void search()} disabled={busy || address.length < 3} aria-busy={busy || undefined}>
          <span>Buscar posição no mapa</span>
        </button>
        {editor.draft.lat && editor.draft.lng ? (
          <a className="small" href={`https://www.google.com/maps?q=${encodeURIComponent(`${editor.draft.lat},${editor.draft.lng}`)}`} target="_blank" rel="noopener noreferrer">
            Conferir no mapa
          </a>
        ) : null}
      </div>
      {hits && hits.length > 1 ? (
        <ul className="geocode__list" aria-label="Endereços encontrados">
          {hits.map((h) => (
            <li key={`${h.lat},${h.lng}`}>
              <button type="button" className={chosen(h) ? 'geocode__hit geocode__hit--on' : 'geocode__hit'} onClick={() => pickHit(h)} aria-pressed={chosen(h)}>
                <strong>{h.name}</strong>
                <span className="muted small">{[h.address, SOURCE_FOUND[h.source]].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {hits && hits.length === 1 ? <span className="muted small">Posição preenchida ({SOURCE_FOUND[hits[0]!.source]}).</span> : null}
      {problem ? (
        <span className="small alert" role="alert">
          {problem}
        </span>
      ) : null}
    </div>
  );
}

const newSession = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `s${Date.now()}${Math.random().toString(36).slice(2)}`);

/**
 * "Buscar no Google": sugestões do Autocomplete enquanto digita e, ao escolher, preenche nome, endereço, tipo e posição.
 * Só usa o que o Google dá de graça; capa, logo, Instagram e descrição ficam para preencher à mão.
 */
function GooglePicker({ editor, linked, onLink }: { editor: RecordEditor<VenueDraft>; linked: GoogleSuggestion | undefined; onLink: (s: GoogleSuggestion | undefined) => void }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<GoogleSuggestion[]>([]);
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'warn' | 'bad'; text: string; id?: string }>();
  const session = useRef(newSession());
  const openRecord = useOpenRecord();
  const q = useDebounced(text.trim(), 350);
  useEffect(() => {
    if (q.length < 3 || linked) {
      setItems([]);
      return;
    }
    let live = true;
    api.googleSuggest(q, session.current).then(
      (r) => {
        if (!live) return;
        setItems(r.items);
        setOff(!r.available);
      },
      () => live && setItems([]),
    );
    return () => {
      live = false;
    };
  }, [q, linked]);
  const choose = async (s: GoogleSuggestion) => {
    setBusy(true);
    setNotice(undefined);
    try {
      const place = await api.googlePlace(s.placeId, s.name, session.current);
      // A sessão do Autocomplete termina no detalhe: a próxima busca começa outra.
      session.current = newSession();
      if (place.linked) {
        setNotice({ tone: 'bad', text: `Esse lugar já está no AskouT como “${place.linked.name}”.`, id: place.linked.id });
        return;
      }
      editor.set('name', s.name.slice(0, 80));
      if (place.address) editor.set('address', place.address);
      if (place.category && editor.draft.category.trim() === '') editor.set('category', place.category);
      editor.set('lat', String(place.lat));
      editor.set('lng', String(place.lng));
      onLink(s);
      setItems([]);
      setText('');
      if (place.duplicate) setNotice({ tone: 'warn', text: `Já existe “${place.duplicate.name}” com esse nome a menos de 250 m; o cadastro será recusado.`, id: place.duplicate.id });
    } catch (e) {
      setNotice({ tone: 'bad', text: e instanceof Error ? e.message : 'Não foi possível buscar no Google agora.' });
    } finally {
      setBusy(false);
    }
  };
  if (off && !linked) return <span className="muted small">A busca no Google está desligada agora (sem chave ou limite do dia atingido). Preencha à mão.</span>;
  return (
    <div className="gpick">
      {linked ? (
        <div className="gpick__linked">
          <span>
            Vinculado ao Google: <strong>{linked.name}</strong>
            {linked.address ? <span className="muted small"> · {linked.address}</span> : null}
          </span>
          <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => onLink(undefined)}>
            Desvincular
          </button>
        </div>
      ) : (
        <input className="search gpick__input" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nome do local no Google Maps, ex.: Bar Brahma Centro" aria-label="Buscar no Google" maxLength={120} disabled={busy} />
      )}
      {items.length > 0 ? (
        <ul className="geocode__list" aria-label="Lugares do Google">
          {items.map((s) => (
            <li key={s.placeId}>
              <button type="button" className="geocode__hit" onClick={() => void choose(s)} disabled={busy}>
                <strong>{s.name}</strong>
                {s.address ? <span className="muted small">{s.address}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {busy ? <span className="muted small">Buscando endereço e posição…</span> : null}
      {notice ? (
        <span className={notice.tone === 'bad' ? 'small alert' : 'small warntext'} role="alert">
          {notice.text}{' '}
          {notice.id ? (
            <button type="button" className="linkbtn" onClick={() => openRecord({ kind: 'venue', id: notice.id! })}>
              Abrir
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

/** Cadastro manual de local: o mesmo formulário da edição (capa, logo, posição, feed, teste), já aberto para preencher. */
export function NewVenueForm({ onClose }: { onClose: () => void }) {
  const openRecord = useOpenRecord();
  const createdId = useRef<string | undefined>(undefined);
  const [google, setGoogle] = useState<GoogleSuggestion>();
  const editor = useRecordEditor<VenueDraft>({
    initial: { name: '', address: '', category: '', description: '', imageUrl: '', imageData: '', logoUrl: '', logoData: '', instagram: '', lat: '', lng: '', isSample: false, feedPolicy: 'OWNER_ONLY' },
    labels: VENUE_LABELS,
    alias: { image: 'imageData' },
    noteRequired: false,
    startEditing: true,
    check: (d) => {
      const hasLat = d.lat.trim() !== '';
      const hasLng = d.lng.trim() !== '';
      const lat = hasLat || hasLng ? coordProblem(d.lat, 90, 'Latitude') : undefined;
      const lng = hasLat || hasLng ? coordProblem(d.lng, 180, 'Longitude') : undefined;
      return {
        ...(d.name.trim().length < 2 ? { name: 'O nome precisa de pelo menos 2 caracteres' } : {}),
        ...(!hasLat && !hasLng && d.address.trim() === '' ? { address: 'Informe o endereço (ou a latitude e a longitude)' } : {}),
        ...(lat ? { lat } : {}),
        ...(lng ? { lng } : {}),
      };
    },
    save: async (_c, note, d) => {
      const opt = (t: string) => (t.trim() === '' ? undefined : t.trim());
      const num = (t: string) => (t.trim() === '' ? undefined : Number(t.replace(',', '.')));
      const lat = num(d.lat);
      const lng = num(d.lng);
      const created = await api.createVenue(
        {
          name: d.name.trim(),
          ...(opt(d.address) ? { address: opt(d.address) } : {}),
          ...(opt(d.category) ? { category: opt(d.category) } : {}),
          ...(d.description.trim() ? { description: d.description } : {}),
          ...(d.imageData ? { imageData: d.imageData } : opt(d.imageUrl) ? { imageUrl: opt(d.imageUrl) } : {}),
          ...(d.logoData ? { logoData: d.logoData } : opt(d.logoUrl) ? { logoUrl: opt(d.logoUrl) } : {}),
          ...(opt(d.instagram) ? { instagram: opt(d.instagram) } : {}),
          ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
          isSample: d.isSample,
          feedPolicy: d.feedPolicy,
          ...(google ? { googlePlaceId: google.placeId } : {}),
        },
        note,
      );
      createdId.current = created.id;
    },
    onSaved: () => {
      onClose();
      if (createdId.current) openRecord({ kind: 'venue', id: createdId.current });
    },
  });
  const p = editor.problems;
  const sections: RecordSection[] = [
    {
      title: 'Buscar no Google',
      fields: [
        {
          label: 'Lugar',
          value: null,
          input: <GooglePicker editor={editor} linked={google} onLink={setGoogle} />,
          hint: 'Preenche nome, endereço, tipo e posição (só dados grátis do Google). Capa, logo, Instagram e descrição você completa abaixo. Opcional.',
          wide: true,
        },
      ],
    },
    {
      title: 'Cadastro',
      fields: [
        { label: 'Nome', value: null, input: <TextInput editor={editor} k="name" maxLength={80} />, problem: p.name },
        { label: 'Tipo', value: null, input: <TextInput editor={editor} k="category" maxLength={40} placeholder="bar, balada, casa de shows…" />, problem: p.category },
        { label: 'Endereço', value: null, input: <GeocodeField editor={editor} />, problem: p.address, wide: true, hint: 'Sem latitude e longitude, a posição sai do endereço ao cadastrar (busca gratuita primeiro).' },
        { label: 'Descrição', value: null, input: <TextArea editor={editor} k="description" maxLength={600} rows={4} />, wide: true, problem: p.description },
        { label: 'Instagram', value: null, input: <TextInput editor={editor} k="instagram" maxLength={120} placeholder="@bardoze ou link do perfil" />, problem: p.instagram },
        { label: 'Capa', value: null, input: <ImageField editor={editor} urlKey="imageUrl" dataKey="imageData" />, hint: 'JPEG, PNG ou WebP; reduzida para até 1280 px.', problem: p.imageData ?? p.imageUrl, wide: true },
        { label: 'Logo', value: null, input: <ImageField editor={editor} urlKey="logoUrl" dataKey="logoData" logo />, hint: 'Quadrada de preferência; reduzida para até 384 px.', problem: p.logoData ?? p.logoUrl, wide: true },
      ],
    },
    {
      title: 'Posição',
      fields: [
        { label: 'Latitude', value: null, input: <NumberInput editor={editor} k="lat" />, problem: p.lat, hint: 'Vazia: buscamos pelo endereço.' },
        { label: 'Longitude', value: null, input: <NumberInput editor={editor} k="lng" />, problem: p.lng },
      ],
    },
    {
      title: 'Gestão',
      fields: [
        { label: 'Quem publica no feed', value: null, input: <SelectInput editor={editor} k="feedPolicy" options={FEED_OPTIONS} /> },
        { label: 'Dado de teste', value: null, input: <CheckInput editor={editor} k="isSample" label="Marcar como teste (nunca aparece como real)" /> },
      ],
    },
  ];
  return (
    <Modal title="Novo local" onClose={onClose} wide bare>
      <RecordView
        title="Novo local"
        subtitle="Cadastro pela gestão: do Google ou à mão"
        sections={sections}
        editor={editor}
        isNew
        editHint="O local nasce sem responsável, como os que vêm do mapa. Se já existir um com o mesmo nome a menos de 250 m, o cadastro é recusado. Fica registrado na auditoria."
        onClose={onClose}
      />
    </Modal>
  );
}

type VenueSort = 'name' | 'category' | 'owner' | 'events';

export function VenuesPage() {
  const [text, setText] = useState('');
  const [offset, setOffset] = useState(0);
  const [action, setAction] = useState<ActionSpec>();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const q = useDebounced(text.trim());
  const { sort, toggle } = useSort<VenueSort>();
  const onSort = (column: VenueSort, first: 'asc' | 'desc') => {
    toggle(column, first);
    setOffset(0);
  };
  const [filter, setFilter] = useState<VenueFilter>({});
  const change = (patch: Partial<VenueFilter>) => {
    setFilter((f) => {
      const next: Record<string, string | undefined> = { ...f, ...patch };
      for (const k of Object.keys(next)) if (!next[k]) delete next[k];
      return next as VenueFilter;
    });
    setOffset(0);
  };
  const filterKey = JSON.stringify(filter);
  const categories = useAsync(() => api.venueCategories(), []);
  const list = useAsync(() => api.venues({ q, offset, sort, filter }), [q, offset, sort, filterKey]);
  useReloadOnChange(list.reload);
  const openRecord = useOpenRecord();
  const setOpenId = (id: string) => openRecord({ kind: 'venue', id });
  return (
    <>
      <PageHead title="Locais" hint="Rolês cadastrados: bares, baladas e casas. Cadastre um a um ou importe uma planilha. Tire o responsável se o pedido foi indevido.">
        <SearchBox value={text} onChange={(v) => { setText(v); setOffset(0); }} placeholder="Buscar por nome ou endereço…" label="Buscar local" />
        <button type="button" className="btn" onClick={() => setImporting(true)}>
          Importar Excel
        </button>
        <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
          Adicionar local
        </button>
      </PageHead>
      <div className="audit-filters" role="group" aria-label="Filtros">
        <select className="select" aria-label="Responsável" value={filter.owner ?? ''} onChange={(e) => change({ owner: (e.target.value || undefined) as VenueFilter['owner'] })}>
          <option value="">Com ou sem responsável</option>
          <option value="yes">Com responsável</option>
          <option value="no">Sem responsável</option>
        </select>
        <select className="select" aria-label="Pedido de responsável" value={filter.claim ?? ''} onChange={(e) => change({ claim: (e.target.value || undefined) as VenueFilter['claim'] })}>
          <option value="">Qualquer pedido</option>
          <option value="pending">Pedido de responsável pendente</option>
        </select>
        <select className="select" aria-label="Tipo" value={filter.category ?? ''} onChange={(e) => change({ category: e.target.value || undefined })}>
          <option value="">Qualquer tipo</option>
          <option value="-">Sem tipo</option>
          {(categories.data?.items ?? []).map((c) => (
            <option key={c.category} value={c.category}>
              {c.category} ({c.count})
            </option>
          ))}
          {filter.category && filter.category !== '-' && !categories.data?.items.some((c) => c.category === filter.category) ? <option value={filter.category}>{filter.category}</option> : null}
        </select>
        <select className="select" aria-label="Origem" value={filter.source ?? ''} onChange={(e) => change({ source: (e.target.value || undefined) as VenueFilter['source'] })}>
          <option value="">Qualquer origem</option>
          <option value="GOOGLE">Google</option>
          <option value="OSM">OpenStreetMap</option>
          <option value="MANUAL">Cadastrado aqui ou no app</option>
        </select>
        <select className="select" aria-label="Eventos" value={filter.events ?? ''} onChange={(e) => change({ events: (e.target.value || undefined) as VenueFilter['events'] })}>
          <option value="">Com ou sem eventos</option>
          <option value="yes">Com eventos</option>
          <option value="no">Sem eventos</option>
        </select>
        <select className="select" aria-label="Espécie" value={filter.kind ?? ''} onChange={(e) => change({ kind: (e.target.value || undefined) as VenueFilter['kind'] })}>
          <option value="">Estabelecimentos e organizações</option>
          <option value="ORGANIZATION">Só organizações</option>
          <option value="USER_CREATED">Criados por alguém no app</option>
        </select>
        <select className="select" aria-label="Dado de teste" value={filter.sample ?? ''} onChange={(e) => change({ sample: (e.target.value || undefined) as VenueFilter['sample'] })}>
          <option value="">Reais e de teste</option>
          <option value="no">Só reais</option>
          <option value="yes">Só de teste</option>
        </select>
        {Object.keys(filter).length > 0 ? (
          <button type="button" className="btn btn--small" onClick={() => { setFilter({}); setOffset(0); }}>
            Limpar filtros
          </button>
        ) : null}
      </div>
      <Loadable state={list} empty="Nenhum local encontrado." isEmpty={(d) => d.items.length === 0}>
        {(page) => (
          <>
            <table className="table">
              <thead>
                <tr>
                  <SortTh label="Local" column="name" sort={sort} onSort={onSort} />
                  <SortTh label="Tipo" column="category" sort={sort} onSort={onSort} />
                  <SortTh label="Responsável" column="owner" sort={sort} onSort={onSort} />
                  <SortTh label="Eventos" column="events" sort={sort} onSort={onSort} first="desc" className="num" />
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {page.items.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <button type="button" className="linkbtn" onClick={() => setOpenId(v.id)} aria-label={`Abrir o detalhe de ${v.name}`}>
                        <strong>{v.name}</strong>
                      </button>{' '}
                      {v.isSample ? <Badge>Teste</Badge> : null}
                      <div className="muted small">{v.address ?? 'Sem endereço'}</div>
                    </td>
                    <td>{v.category ?? '—'}</td>
                    <td>{v.owner ? <span className="handle">@{v.owner.username}</span> : <span className="muted">Sem responsável</span>}</td>
                    <td className="num" title={plural(v.eventsCount, 'evento', 'eventos')}>{v.eventsCount}</td>
                    <td className="right">
                      <button type="button" className="btn btn--small" onClick={() => setOpenId(v.id)}>
                        Detalhes
                      </button>{' '}
                      {!v.owner ? (
                        <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setAction(mergeAction(v, list.data?.items.filter((o) => o.id !== v.id) ?? []))}>
                          Unir a outro
                        </button>
                      ) : null}{' '}
                      {!v.owner && v.eventsCount === 0 ? (
                        <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setAction(deleteAction(v))}>
                          Apagar
                        </button>
                      ) : null}{' '}
                      {v.owner ? (
                        <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setAction(removeOwnerAction(v.id, v.name, v.owner?.username ?? ''))}>
                          Tirar responsável
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
          </>
        )}
      </Loadable>
      {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={list.reload} /> : null}
      {adding ? <NewVenueForm onClose={() => setAdding(false)} /> : null}
      {importing ? (
        <ImportVenuesModal
          onClose={() => setImporting(false)}
          onImported={list.reload}
          onOpen={(id) => {
            setImporting(false);
            setOpenId(id);
          }}
        />
      ) : null}
    </>
  );
}
