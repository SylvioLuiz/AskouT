import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import { PersonLink } from '../record.tsx';
import type { AdminPushDetail, AdminPushItem, GeocodeHit, PushArea, PushAudience, PushInactive, PushPlatform, PushPreview, UserRow } from '../types.ts';
import { Badge, Loadable, Modal, PageHead, RecordCount } from '../ui.tsx';

const TITLE_MAX = 80;
const BODY_MAX = 240;
const STATUS: Record<AdminPushItem['status'], { label: string; tone: 'info' | 'warn' | 'ok' | 'neutral' }> = {
  SCHEDULED: { label: 'Agendada', tone: 'info' },
  SENDING: { label: 'Enviando', tone: 'warn' },
  SENT: { label: 'Enviada', tone: 'ok' },
  CANCELED: { label: 'Cancelada', tone: 'neutral' },
};
const PLATFORM: Record<PushPlatform, string> = { IOS: 'iPhone', ANDROID: 'Android' };
const RESULT = { SENT: { label: 'Entregue ao aparelho', tone: 'ok' }, GONE: { label: 'App desinstalado / token vencido', tone: 'warn' }, FAILED: { label: 'Falhou', tone: 'bad' } } as const;

type Person = { id: string; username: string; displayName: string };

const pct = (rate: number | null) => (rate === null ? '—' : `${Math.round(rate * 100)}%`);
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

/** "Quem sumiu (7 a 60 dias)" para a lista e o resumo. */
function inactiveLabel(i: { minDays: number; maxDays: number | null }): string {
  return i.maxDays === null ? `Quem sumiu há ${i.minDays}+ dias` : `Quem sumiu há ${i.minDays} a ${i.maxDays} dias`;
}

const MIN_DAYS = [3, 7, 14, 30, 60] as const;
const MAX_DAYS = [null, 30, 60, 90, 180, 365] as const;
const CONTROL = [0, 10, 20] as const;

/** Escolher quem sumiu: há quantos dias sem abrir o app e quanto fica de fora para comparar. */
function InactivePicker({ value, onChange }: { value: PushInactive; onChange: (next: PushInactive) => void }) {
  const maxOptions = MAX_DAYS.filter((m) => m === null || m > value.minDays);
  return (
    <div className="pushpick">
      <label className="pushform__label" htmlFor="push-inactive-min">Sem abrir o app há pelo menos</label>
      <select
        id="push-inactive-min"
        className="pushform__input"
        value={value.minDays}
        onChange={(e) => {
          const minDays = Number(e.target.value);
          onChange({ ...value, minDays, maxDays: value.maxDays !== null && value.maxDays <= minDays ? null : value.maxDays });
        }}
      >
        {MIN_DAYS.map((d) => (
          <option key={d} value={d}>
            {d} dias
          </option>
        ))}
      </select>
      <label className="pushform__label" htmlFor="push-inactive-max">E no máximo</label>
      <select id="push-inactive-max" className="pushform__input" value={value.maxDays ?? ''} onChange={(e) => onChange({ ...value, maxDays: e.target.value === '' ? null : Number(e.target.value) })}>
        {maxOptions.map((d) => (
          <option key={d ?? 'none'} value={d ?? ''}>
            {d === null ? 'Sem limite' : `${d} dias`}
          </option>
        ))}
      </select>
      <span className="pushform__label">Deixar de fora para comparar</span>
      <Choice
        label="Deixar de fora para comparar"
        value={String(value.controlPct)}
        onChange={(v) => onChange({ ...value, controlPct: Number(v) })}
        options={CONTROL.map((c) => ({ value: String(c), label: c === 0 ? 'Ninguém' : `${c}%` }))}
      />
      <p className="muted small">
        Conta a última vez que a pessoa abriu o app, fez login ou viu algum conteúdo (sem nada disso, o dia do cadastro). Contas suspensas ficam de fora. A parte deixada de fora é sorteada e não recebe nada: depois do envio, comparamos quem voltou entre quem recebeu e quem não recebeu, e a diferença é o efeito da notificação.
      </p>
    </div>
  );
}

/** Escolher pessoas: busca na lista de pessoas e junta em chips (uma ou várias). */
function PeoplePicker({ value, onChange }: { value: Person[]; onChange: (next: Person[]) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<UserRow[]>([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api.users({ q: term, offset: 0 }).then((page) => setHits(page.items.slice(0, 8)), () => setHits([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const chosen = new Set(value.map((p) => p.id));
  return (
    <div className="pushpick">
      {value.length > 0 ? (
        <ul className="pushpick__chips">
          {value.map((p) => (
            <li key={p.id}>
              <span>@{p.username}</span>
              <button type="button" className="btn btn--small" aria-label={`Tirar @${p.username}`} onClick={() => onChange(value.filter((x) => x.id !== p.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input className="search" type="search" placeholder="Buscar por nome, @usuário ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar pessoa" />
      {hits.length > 0 ? (
        <ul className="pushpick__list">
          {hits.map((u) => (
            <li key={u.id}>
              <button type="button" disabled={chosen.has(u.id)} onClick={() => onChange([...value, { id: u.id, username: u.username, displayName: u.displayName }])}>
                <strong>
                  {chosen.has(u.id) ? '✓ ' : '+ '}@{u.username}
                </strong>
                <span className="muted small">{u.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Telas do app que a notificação pode abrir. "EVENT" e "VENUE" pedem para escolher qual; "OTHER" é um caminho digitado. */
const DESTINATIONS = [
  { key: 'HOME', label: 'Início', url: '/' },
  { key: 'EXPLORE', label: 'Explorar', url: '/explorar' },
  { key: 'MAP', label: 'Mapa de eventos', url: '/explorar/mapa' },
  { key: 'NOW', label: 'NOW', url: '/now' },
  { key: 'CHATS', label: 'Conversas', url: '/conversas' },
  { key: 'AGENDA', label: 'Agenda', url: '/agenda' },
  { key: 'ACTIVITY', label: 'Notificações (atividades)', url: '/atividades' },
  { key: 'CREATE', label: 'Criar post', url: '/criar' },
  { key: 'PROFILE', label: 'Perfil da pessoa', url: '/perfil' },
  { key: 'ALBUMS', label: 'Álbuns', url: '/albuns' },
  { key: 'VENUES', label: 'Meus locais', url: '/locais' },
  { key: 'SETTINGS', label: 'Configurações', url: '/configuracao' },
  { key: 'EVENT', label: 'Um evento…', url: '' },
  { key: 'VENUE', label: 'Um local…', url: '' },
  { key: 'OTHER', label: 'Outro caminho…', url: '' },
] as const;
type DestKey = (typeof DESTINATIONS)[number]['key'];
type Picked = { id: string; label: string; sub?: string };

/** Busca um evento ou um local da base e devolve o escolhido. */
function RecordPick({ kind, value, onChange }: { kind: 'EVENT' | 'VENUE'; value: Picked | undefined; onChange: (next: Picked | undefined) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Picked[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      const load =
        kind === 'EVENT'
          ? api.placeEvents({ q: term, offset: 0, source: 'PLACE' }).then((page) => page.items.slice(0, 8).map((e) => ({ id: e.id, label: e.title, sub: `${e.venue.name} · ${formatDateTime(e.startsAt)}` })))
          : api.venues({ q: term, offset: 0 }).then((page) => page.items.slice(0, 8).map((v) => ({ id: v.id, label: v.name, ...(v.address ? { sub: v.address } : {}) })));
      load.then(setHits, () => setHits([])).finally(() => setLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, kind]);
  if (value) {
    return (
      <div className="pushdest__picked">
        <span>
          <strong>{value.label}</strong>
          {value.sub ? <span className="muted small"> · {value.sub}</span> : null}
        </span>
        <button type="button" className="btn btn--small" onClick={() => onChange(undefined)}>
          Trocar
        </button>
      </div>
    );
  }
  return (
    <div className="pushpick">
      <input className="search" type="search" placeholder={kind === 'EVENT' ? 'Buscar evento pelo nome' : 'Buscar local pelo nome'} value={q} onChange={(e) => setQ(e.target.value)} aria-label={kind === 'EVENT' ? 'Buscar evento' : 'Buscar local'} autoFocus />
      {loading ? <span className="muted small">Buscando…</span> : null}
      {hits.length > 0 ? (
        <ul className="pushpick__list">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => onChange(h)}>
                <strong>{h.label}</strong>
                {h.sub ? <span className="muted small">{h.sub}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Botões lado a lado no lugar de rádios soltos. */
function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'btn btn--primary' : 'btn'} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const areaKey = (a: PushArea) => (a.kind === 'RADIUS' ? `R:${a.lat},${a.lng},${a.radiusKm}` : `${a.kind}:${a.code}`);

/** Escolher áreas: cidades e estados pelo nome, ou um raio em volta de um endereço. Junta tudo em chips. */
function AreaPicker({ value, onChange }: { value: PushArea[]; onChange: (next: PushArea[]) => void }) {
  const [mode, setMode] = useState<'PLACE' | 'RADIUS'>('PLACE');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Extract<PushArea, { kind: 'CITY' | 'STATE' }>[]>([]);
  const [address, setAddress] = useState('');
  const [centers, setCenters] = useState<GeocodeHit[]>();
  const [center, setCenter] = useState<GeocodeHit>();
  const [radiusKm, setRadiusKm] = useState('5');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api.pushAreas(term).then((r) => setHits(r.items), () => setHits([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [q]);
  const chosen = new Set(value.map(areaKey));
  const add = (a: PushArea) => {
    if (!chosen.has(areaKey(a))) onChange([...value, a]);
  };
  const findCenter = async () => {
    setBusy(true);
    setProblem(undefined);
    setCenters(undefined);
    setCenter(undefined);
    try {
      const typed = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(address);
      if (typed) {
        const hit: GeocodeHit = { name: address.trim(), address: null, lat: Number(typed[1]), lng: Number(typed[2]), source: 'FREE' };
        setCenters([hit]);
        setCenter(hit);
        return;
      }
      const { items, googlePaused } = await api.geocode(address.trim());
      setCenters(items);
      if (items.length === 1) setCenter(items[0]);
      if (items.length === 0) setProblem(googlePaused ? 'Não achamos esse endereço no mapa gratuito, e a busca do Google atingiu o limite de hoje. Tente outro texto ou digite "latitude, longitude".' : 'Não achamos esse endereço. Tente outro texto ou digite "latitude, longitude".');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Não foi possível buscar agora.');
    } finally {
      setBusy(false);
    }
  };
  const km = Number(radiusKm.replace(',', '.'));
  const kmOk = Number.isFinite(km) && km >= 0.5 && km <= 300;
  return (
    <div className="pushpick">
      {value.length > 0 ? (
        <ul className="pushpick__chips">
          {value.map((a) => (
            <li key={areaKey(a)}>
              <span>{a.kind === 'RADIUS' ? `${String(a.radiusKm).replace('.', ',')} km de ${a.label}` : a.label}</span>
              <button type="button" className="btn btn--small" aria-label={`Tirar ${a.label}`} onClick={() => onChange(value.filter((x) => areaKey(x) !== areaKey(a)))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Choice label="Tipo de área" value={mode} onChange={setMode} options={[{ value: 'PLACE', label: 'Cidade ou estado' }, { value: 'RADIUS', label: 'Raio em volta de um ponto' }] as const} />
      {mode === 'PLACE' ? (
        <>
          <input className="search" type="search" placeholder="Ex.: Campinas, Santos, São Paulo (estado)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cidade ou estado" />
          {hits.length > 0 ? (
            <ul className="pushpick__list">
              {hits.map((h) => (
                <li key={areaKey(h)}>
                  <button type="button" disabled={chosen.has(areaKey(h))} onClick={() => add(h)}>
                    <strong>
                      {chosen.has(areaKey(h)) ? '✓ ' : '+ '}
                      {h.label}
                    </strong>
                    <span className="muted small">{h.kind === 'STATE' ? 'Estado inteiro' : 'Município'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <>
          <div className="pushradius">
            <input
              className="search"
              type="search"
              placeholder="Endereço, bairro, local ou latitude, longitude"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (address.trim().length >= 3) void findCenter();
                }
              }}
              aria-label="Centro do raio"
            />
            <button type="button" className="btn btn--small" onClick={() => void findCenter()} disabled={busy || address.trim().length < 3} aria-busy={busy || undefined}>
              <span>Buscar</span>
            </button>
          </div>
          {centers && centers.length > 1 ? (
            <ul className="pushpick__list" aria-label="Pontos encontrados">
              {centers.map((h) => (
                <li key={`${h.lat},${h.lng}`}>
                  <button type="button" aria-pressed={center === h} onClick={() => setCenter(h)}>
                    <strong>
                      {center === h ? '✓ ' : ''}
                      {h.name}
                    </strong>
                    {h.address ? <span className="muted small">{h.address}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {problem ? <span className="small alert" role="alert">{problem}</span> : null}
          {center ? (
            <div className="pushradius">
              <span className="small">
                Centro: <strong>{center.name}</strong>{' '}
                <a href={`https://www.google.com/maps?q=${center.lat},${center.lng}`} target="_blank" rel="noopener noreferrer">
                  ver no mapa
                </a>
              </span>
              <label className="small">
                Raio{' '}
                <input className="pushform__input pushradius__km" inputMode="decimal" value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} aria-label="Raio em km" /> km
              </label>
              <button
                type="button"
                className="btn btn--small btn--primary"
                disabled={!kmOk}
                onClick={() => {
                  add({ kind: 'RADIUS', lat: center.lat, lng: center.lng, radiusKm: km, label: center.name });
                  setCenter(undefined);
                  setCenters(undefined);
                  setAddress('');
                }}
              >
                Adicionar raio
              </button>
            </div>
          ) : null}
          {!kmOk && center ? <span className="muted small">O raio vai de 0,5 a 300 km.</span> : null}
        </>
      )}
      <p className="muted small">Entra quem salvou “Minha região” no app (posição aproximada, de cerca de 1 km). Quem não salvou não aparece aqui.</p>
    </div>
  );
}

/** Para quem vai, antes de mandar: contagem e lista. Confirmar manda (ou agenda). */
function PushReview({ preview, audience, when, busy, error, onBack, onConfirm }: { preview: PushPreview; audience: PushAudience; when: 'now' | 'later'; busy: boolean; error: string | undefined; onBack: () => void; onConfirm: () => void }) {
  const nobody = preview.withApp === 0;
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
  return (
    <Modal title="Quem vai receber" onClose={onBack} wide>
      <div className="pushreview__totals">
        <div>
          <strong>{preview.withApp.toLocaleString('pt-BR')}</strong>
          <span className="muted small">{preview.withApp === 1 ? 'pessoa recebe' : 'pessoas recebem'}</span>
        </div>
        <div>
          <strong>{preview.devices.toLocaleString('pt-BR')}</strong>
          <span className="muted small">{preview.devices === 1 ? 'aparelho' : 'aparelhos'}</span>
        </div>
        {audience !== 'ALL' ? (
          <div>
            <strong>{(preview.people - preview.withApp).toLocaleString('pt-BR')}</strong>
            <span className="muted small">sem o app nesses sistemas (não recebem)</span>
          </div>
        ) : null}
      </div>
      {audience === 'INACTIVE' && preview.control ? (
        <p className="notice">
          Dessas pessoas, cerca de {plural(preview.control, 'fica', 'ficam')} de fora e não {preview.control === 1 ? 'recebe' : 'recebem'}: são sorteadas ao confirmar e servem para comparar quem volta sem a notificação.
        </p>
      ) : null}
      {preview.truncated && audience === 'INACTIVE' ? <p className="notice notice--warn">Muita gente: pegamos as 20 mil pessoas que sumiram há menos tempo.</p> : null}
      {preview.truncated && audience !== 'INACTIVE' ? <p className="notice notice--warn">Área muito grande: lemos as primeiras 50 mil regiões salvas, então pode ter mais gente do que o número acima.</p> : null}
      {nobody ? <p className="notice notice--bad">Ninguém nesse público tem o app nos aparelhos escolhidos. Ajuste para quem vai ou os aparelhos.</p> : null}
      {preview.items.length > 0 ? (
        <div className="pushreview__list">
          <table className="table">
            <thead>
              <tr>
                <th>Pessoa</th>
                {audience === 'AREA' ? <th>Região</th> : null}
                {audience === 'INACTIVE' ? <th>Sumiu há</th> : null}
                <th>Aparelhos</th>
              </tr>
            </thead>
            <tbody>
              {preview.items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <PersonLink id={p.id} username={p.username} /> <span className="muted small">{p.displayName}</span>
                  </td>
                  {audience === 'AREA' ? <td>{p.place ?? <span className="muted">—</span>}</td> : null}
                  {audience === 'INACTIVE' ? <td>{p.lastActiveAt ? `${daysAgo(p.lastActiveAt)} dias` : <span className="muted">—</span>}</td> : null}
                  <td>{p.platforms.length > 0 ? p.platforms.map((x) => PLATFORM[x]).join(' e ') : <span className="muted">sem o app</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {preview.items.length < preview.people ? <p className="muted small">Mostrando {plural(preview.items.length, 'pessoa', 'pessoas')} de {preview.people.toLocaleString('pt-BR')}, primeiro quem tem o app.</p> : null}
      {audience === 'AREA' && when === 'later' ? <p className="muted small">A lista fica guardada agora: quem salvar a região na área depois de agendar não entra.</p> : null}
      {audience === 'INACTIVE' && when === 'later' ? <p className="muted small">A lista fica guardada agora: quem voltar ao app antes do envio ainda recebe, e quem sumir depois de agendar não entra.</p> : null}
      {error ? <p className="notice notice--bad">{error}</p> : null}
      <div className="pushreview__actions">
        <button type="button" className="btn" onClick={onBack} disabled={busy}>
          Voltar e ajustar
        </button>
        <button type="button" className="btn btn--primary" onClick={onConfirm} disabled={busy || nobody} aria-busy={busy}>
          <span>{when === 'now' ? `Confirmar e enviar para ${plural(preview.withApp, 'pessoa', 'pessoas')}` : `Confirmar agendamento (${plural(preview.withApp, 'pessoa', 'pessoas')})`}</span>
        </button>
      </div>
    </Modal>
  );
}

function NewPush({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dest, setDest] = useState<DestKey>('HOME');
  const [picked, setPicked] = useState<Picked | undefined>();
  const [otherUrl, setOtherUrl] = useState('/');
  const [audience, setAudience] = useState<PushAudience>('USERS');
  const [people, setPeople] = useState<Person[]>([]);
  const [areas, setAreas] = useState<PushArea[]>([]);
  const [inactive, setInactive] = useState<PushInactive>({ minDays: 7, maxDays: 60, controlPct: 10 });
  const [review, setReview] = useState<PushPreview | undefined>();
  const [platforms, setPlatforms] = useState<PushPlatform[]>(['IOS', 'ANDROID']);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | undefined>();
  const togglePlatform = (p: PushPlatform) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const url =
    dest === 'EVENT' ? (picked ? `/eventos/${picked.id}` : '') : dest === 'VENUE' ? (picked ? `/bares/${picked.id}` : '') : dest === 'OTHER' ? otherUrl.trim() : (DESTINATIONS.find((d) => d.key === dest)?.url ?? '/');
  const destLabel = DESTINATIONS.find((d) => d.key === dest)?.label ?? '';
  const everyone = audience === 'ALL';
  const missing =
    title.trim() === '' ? 'Escreva o título.' :
    body.trim() === '' ? 'Escreva o texto.' :
    url === '' ? (dest === 'EVENT' ? 'Escolha o evento que a notificação abre.' : dest === 'VENUE' ? 'Escolha o local que a notificação abre.' : 'Escreva o caminho que a notificação abre.') :
    audience === 'USERS' && people.length === 0 ? 'Escolha pelo menos uma pessoa.' :
    audience === 'AREA' && areas.length === 0 ? 'Escolha pelo menos uma cidade, estado ou raio.' :
    platforms.length === 0 ? 'Escolha iPhone, Android ou os dois.' :
    when === 'later' && sendAt === '' ? 'Escolha a data e a hora do envio.' :
    undefined;

  const target = {
    audience,
    userIds: audience === 'USERS' ? people.map((p) => p.id) : [],
    areas: audience === 'AREA' ? areas.map((a) => (a.kind === 'RADIUS' ? a : { kind: a.kind, code: a.code, label: a.label })) : [],
    platforms,
    ...(audience === 'INACTIVE' ? { inactive } : {}),
  };

  const failed = (failure: unknown, fallback: string) => {
    if (failure instanceof ApiError) {
      setError(failure.message);
      setProblems(failure.fields ?? {});
    } else setError(fallback);
  };

  const closeReview = useCallback(() => {
    setReview(undefined);
    setError(undefined);
  }, []);

  async function showPreview() {
    setBusy(true);
    setError(undefined);
    setProblems({});
    try {
      setReview(await api.previewPush(target));
    } catch (failure) {
      failed(failure, 'Não foi possível montar a prévia.');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(undefined);
    setProblems({});
    try {
      await api.schedulePush({ title, body, url, ...target, ...(when === 'later' && sendAt ? { sendAt: new Date(sendAt).toISOString() } : {}) });
      onDone();
    } catch (failure) {
      failed(failure, 'Não foi possível agendar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="pushform"
      onSubmit={(e) => {
        e.preventDefault();
        if (missing || busy) return;
        void showPreview();
      }}
    >
      <div className="pushform__main">
        <section className="pushform__step">
          <h3>1. Mensagem</h3>
          <label className="pushform__label" htmlFor="push-title">Título</label>
          <input id="push-title" className="pushform__input" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Tem show hoje perto de você" />
          <span className="muted small">{problems.title ?? `${title.length}/${TITLE_MAX}`}</span>
          <label className="pushform__label" htmlFor="push-body">Texto</label>
          <textarea id="push-body" className="pushform__input" rows={3} value={body} maxLength={BODY_MAX} onChange={(e) => setBody(e.target.value)} placeholder="Ex.: Abra o Explorar e veja o que rola hoje." />
          <span className="muted small">{problems.body ?? `${body.length}/${BODY_MAX}`}</span>
        </section>

        <section className="pushform__step">
          <h3>2. Ao tocar, abre</h3>
          <select
            className="pushform__input"
            value={dest}
            aria-label="Tela que a notificação abre"
            onChange={(e) => {
              setDest(e.target.value as DestKey);
              setPicked(undefined);
            }}
          >
            <optgroup label="Telas do app">
              {DESTINATIONS.filter((d) => d.url !== '').map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Algo específico">
              {DESTINATIONS.filter((d) => d.url === '').map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </optgroup>
          </select>
          {dest === 'EVENT' || dest === 'VENUE' ? <RecordPick key={dest} kind={dest} value={picked} onChange={setPicked} /> : null}
          {dest === 'OTHER' ? <input className="pushform__input" value={otherUrl} onChange={(e) => setOtherUrl(e.target.value)} placeholder="/conversas" aria-label="Caminho no app" /> : null}
          <span className="muted small">{problems.url ?? (url ? `Caminho: ${url}` : ' ')}</span>
        </section>

        <section className="pushform__step">
          <h3>3. Para quem</h3>
          <Choice label="Para quem" value={audience} onChange={setAudience} options={[{ value: 'USERS', label: 'Pessoas escolhidas' }, { value: 'AREA', label: 'Por localização' }, { value: 'INACTIVE', label: 'Quem sumiu' }, { value: 'ALL', label: 'Todo mundo com o app' }] as const} />
          {audience === 'USERS' ? (
            <PeoplePicker value={people} onChange={setPeople} />
          ) : audience === 'AREA' ? (
            <AreaPicker value={areas} onChange={setAreas} />
          ) : audience === 'INACTIVE' ? (
            <InactivePicker value={inactive} onChange={setInactive} />
          ) : (
            <p className="muted small">Vai para todas as pessoas com o app instalado e avisos ligados.</p>
          )}
          {problems.userIds || problems.areas || problems.inactive || problems.audience ? <span className="muted small">{problems.userIds ?? problems.areas ?? problems.inactive ?? problems.audience}</span> : null}
          <span className="pushform__label">Aparelhos</span>
          <div className="seg" role="group" aria-label="Aparelhos">
            {(['IOS', 'ANDROID'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={platforms.includes(p)} className={platforms.includes(p) ? 'btn btn--primary' : 'btn'} onClick={() => togglePlatform(p)}>
                {platforms.includes(p) ? '✓ ' : ''}
                {PLATFORM[p]}
              </button>
            ))}
          </div>
          {problems.platforms ? <span className="muted small">{problems.platforms}</span> : null}
        </section>

        <section className="pushform__step">
          <h3>4. Quando</h3>
          <Choice label="Quando" value={when} onChange={setWhen} options={[{ value: 'now', label: 'Enviar agora' }, { value: 'later', label: 'Agendar' }] as const} />
          {when === 'later' ? <input className="pushform__input pushform__date" type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} aria-label="Data e hora do envio" /> : null}
          {problems.sendAt ? <span className="muted small">{problems.sendAt}</span> : null}
          {audience === 'INACTIVE' ? <span className="muted small">Dica: agende para o horário de pico (Retenção mostra as horas com mais gente no app).</span> : null}
        </section>
      </div>

      <aside className="pushform__side">
        <span className="pushform__label">Prévia no celular</span>
        <div className="pushpreview">
          <span className="pushpreview__app">AskouT · agora</span>
          <strong>{title.trim() || 'Título da notificação'}</strong>
          <span>{body.trim() || 'Texto da notificação'}</span>
        </div>
        <ul className="pushform__summary">
          <li>Abre: {dest === 'EVENT' || dest === 'VENUE' ? (picked?.label ?? '—') : dest === 'OTHER' ? url || '—' : destLabel}</li>
          <li>
            Para:{' '}
            {everyone
              ? 'todo mundo'
              : audience === 'INACTIVE'
                ? `${inactiveLabel(inactive).toLowerCase()}${inactive.controlPct > 0 ? ` (${inactive.controlPct}% de fora)` : ''}`
              : audience === 'AREA'
                ? areas.length === 0
                  ? '—'
                  : areas.map((a) => (a.kind === 'RADIUS' ? `${String(a.radiusKm).replace('.', ',')} km de ${a.label}` : a.label)).join(' · ')
                : people.length === 0
                  ? '—'
                  : people.length === 1
                    ? `@${people[0]!.username}`
                    : `${people.length} pessoas`}
          </li>
          <li>Aparelhos: {platforms.length === 0 ? '—' : platforms.map((p) => PLATFORM[p]).join(' e ')}</li>
          <li>Quando: {when === 'now' ? 'agora' : sendAt ? formatDateTime(new Date(sendAt).toISOString()) : '—'}</li>
        </ul>
        {error && !review ? <p className="notice notice--bad">{error}</p> : null}
        {missing ? <p className="muted small">{missing}</p> : null}
        <button type="submit" className="btn btn--primary pushform__send" aria-busy={busy && !review} disabled={busy || missing !== undefined}>
          <span>Ver quem vai receber</span>
        </button>
        <span className="muted small">Antes de {when === 'now' ? 'enviar' : 'agendar'}, mostramos a lista de quem recebe para você confirmar.</span>
      </aside>
      {review ? (
        <PushReview
          preview={review}
          audience={audience}
          when={when}
          busy={busy}
          error={error}
          onBack={closeReview}
          onConfirm={() => void submit()}
        />
      ) : null}
    </form>
  );
}

/** Quem voltou ao app depois de uma notificação para quem sumiu, contra o grupo que ficou de fora. */
function Comeback({ c, sentAt }: { c: NonNullable<AdminPushDetail['comeback']>; sentAt: string | null }) {
  const lift = c.lift;
  return (
    <section className="pushcomeback">
      <h3>Quem voltou ao app</h3>
      <div className="pushreview__totals">
        <div>
          <strong>
            {c.sent.returned.toLocaleString('pt-BR')} <span className="muted small">de {c.sent.people.toLocaleString('pt-BR')}</span>
          </strong>
          <span className="muted small">voltaram ({pct(c.sent.rate)}) da lista de envio</span>
        </div>
        <div>
          <strong>{c.sent.viaPush.toLocaleString('pt-BR')}</strong>
          <span className="muted small">pelo toque na notificação</span>
        </div>
        <div>
          <strong>{c.sent.afterPush.toLocaleString('pt-BR')}</strong>
          <span className="muted small">depois, abrindo o app sozinhas</span>
        </div>
        {c.control ? (
          <div>
            <strong>
              {c.control.returned.toLocaleString('pt-BR')} <span className="muted small">de {c.control.people.toLocaleString('pt-BR')}</span>
            </strong>
            <span className="muted small">voltaram ({pct(c.control.rate)}) entre quem ficou de fora</span>
          </div>
        ) : null}
      </div>
      {lift !== null ? (
        <p className={lift > 0 ? 'notice notice--ok' : 'notice'}>
          {lift > 0
            ? `A notificação trouxe de volta ${Math.round(lift)} pontos percentuais a mais do que quem não recebeu.`
            : lift < 0
              ? `Quem não recebeu voltou ${Math.round(-lift)} pontos percentuais a mais: a notificação não ajudou desta vez.`
              : 'Quem recebeu e quem ficou de fora voltaram na mesma proporção.'}
          {c.control && c.control.people < 30 ? ' Com menos de 30 pessoas de fora, é só um palpite.' : ''}
        </p>
      ) : (
        <p className="muted small">Sem grupo de fora, não dá para separar quem voltou por causa da notificação de quem voltaria de qualquer jeito.</p>
      )}
      <p className="muted small">
        Conta quem tocou na notificação ou abriu o app depois do envio{sentAt ? ` (${formatDateTime(sentAt)})` : ''}. Das {c.sent.people.toLocaleString('pt-BR')} pessoas que receberiam, {c.sent.reached.toLocaleString('pt-BR')} tinham um aparelho que recebeu. A data mostrada é a última vez que a pessoa abriu o app.
      </p>
      {c.people.length > 0 ? (
        <div className="pushreview__list">
          <table className="table">
            <thead>
              <tr>
                <th>Pessoa</th>
                <th>Como voltou</th>
                <th>Última abertura</th>
              </tr>
            </thead>
            <tbody>
              {c.people.map((p, i) => (
                <tr key={p.user?.id ?? i}>
                  <td>{p.user ? <PersonLink id={p.user.id} username={p.user.username} /> : <span className="muted">conta apagada</span>}</td>
                  <td>{p.viaPush ? <Badge tone="ok">Tocou na notificação</Badge> : <Badge tone="info">Voltou depois</Badge>}</td>
                  <td>{formatDateTime(p.returnedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

export function PushDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const detail = useAsync(() => api.pushDetail(id), [id]);
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    try {
      await api.cancelPush(id);
      detail.reload();
      onChanged();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Notificação" onClose={onClose} wide>
      <Loadable state={detail} empty="" isEmpty={() => false}>
        {(d) => (
          <>
            <p>
              <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge> {d.platforms.map((p) => PLATFORM[p]).join(' e ')} · {d.audience === 'ALL' ? 'todo mundo' : `${d.recipients ?? d.users.length} ${(d.recipients ?? d.users.length) === 1 ? 'pessoa' : 'pessoas'}`}
              {d.audience === 'AREA' && d.areaLabel ? ` em ${d.areaLabel}` : ''}
              {d.inactive ? ` · ${inactiveLabel(d.inactive).toLowerCase()}${d.inactive.control > 0 ? ` · ${d.inactive.control} de fora para comparar` : ''}` : ''}
            </p>
            <h3>{d.title}</h3>
            <p>{d.body}</p>
            <p className="muted small">
              Abre {d.url} · {d.status === 'SENT' ? `enviada ${formatDateTime(d.sentAt)}` : `para ${formatDateTime(d.sendAt)}`}
            </p>
            {d.status === 'SCHEDULED' ? (
              <button type="button" className="btn btn--danger-quiet" aria-busy={busy} disabled={busy} onClick={() => void cancel()}>
                <span>Cancelar envio</span>
              </button>
            ) : null}
            {d.status === 'SENT' && d.comeback ? <Comeback c={d.comeback} sentAt={d.sentAt} /> : null}
            {d.status === 'SENT' ? (
              <>
                <h3>Entrega ({d.delivered} de {d.total} aparelhos)</h3>
                <p>
                  <strong>Abriram: {d.opened} {d.opened === 1 ? 'pessoa' : 'pessoas'}</strong>
                  {d.reached > 0 ? ` (${Math.round((d.opened / d.reached) * 100)}% de ${d.reached} ${d.reached === 1 ? 'pessoa que recebeu' : 'pessoas que receberam'})` : ''}
                </p>
                {d.deliveries.length === 0 ? (
                  <p className="muted">Nenhum aparelho com o app nos sistemas escolhidos.</p>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Pessoa</th>
                        <th>Aparelho</th>
                        <th>Sistema</th>
                        <th>Resultado</th>
                        <th>Hora</th>
                        <th>Abriu</th>
                        {d.comeback ? <th>Voltou</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {d.deliveries.map((x, i) => (
                        <tr key={i}>
                          <td>{x.user ? <PersonLink id={x.user.id} username={x.user.username} /> : <span className="muted">conta apagada</span>}</td>
                          <td>
                            {x.device ?? <span className="muted">sem nome</span>} <span className="muted small">…{x.tokenTail}</span>
                          </td>
                          <td>{PLATFORM[x.platform]}</td>
                          <td>
                            {x.openedAt && x.result === 'SENT' ? <Badge tone="info">Abriu</Badge> : <Badge tone={RESULT[x.result].tone}>{RESULT[x.result].label}</Badge>}
                          </td>
                          <td>{formatDateTime(x.at)}</td>
                          <td>{x.openedAt ? formatDateTime(x.openedAt) : <span className="muted">—</span>}</td>
                          {d.comeback ? <td>{x.returnedAt ? formatDateTime(x.returnedAt) : <span className="muted">—</span>}</td> : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="muted small">“Entregue ao aparelho” é o aceite da Apple/Google; se a pessoa desligou os avisos no sistema, o aparelho recebe mas não mostra. “Abriu” é o toque na notificação (com o app numa versão que avisa o toque); quem só viu e não tocou não conta.</p>
              </>
            ) : null}
          </>
        )}
      </Loadable>
    </Modal>
  );
}

/** Agendador de notificações: criar (agora ou numa hora marcada), para todos, para pessoas ou por localização, conferir a prévia de quem recebe, e ver a entrega por aparelho. */
export function PushesPage() {
  const list = useAsync(() => api.pushes(), []);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | undefined>();
  // Enquanto há agendada ou enviando, atualiza sozinho para mostrar quando sair.
  const pending = list.data?.some((p) => p.status === 'SCHEDULED' || p.status === 'SENDING') ?? false;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(list.reload, 20_000);
    return () => window.clearInterval(timer);
  }, [pending, list.reload]);
  return (
    <>
      <PageHead title="Notificações" hint="Manda um aviso no celular (iPhone e/ou Android) para uma pessoa, várias, por cidade, estado ou raio, para quem sumiu, ou todo mundo, agora ou numa hora marcada. Antes de mandar, mostra a lista de quem recebe. Depois do envio, veja para quem e em qual aparelho chegou, e, para quem sumiu, quem voltou ao app.">
        <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
          Nova notificação
        </button>
      </PageHead>
      <Loadable state={list} empty="Nenhuma notificação criada ainda." isEmpty={(d) => d.length === 0}>
        {(rows) => (
          <table className="table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Notificação</th>
                <th>Para</th>
                <th>Situação</th>
                <th>Entrega</th>
                <th>Abriram</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => setOpen(p.id)}>
                  <td>{formatDateTime(p.sentAt ?? p.sendAt)}</td>
                  <td>
                    <strong>{p.title}</strong>
                    <div className="muted small">{p.body}</div>
                  </td>
                  <td>
                    {p.audience === 'ALL' ? 'Todo mundo' : p.audience === 'INACTIVE' && p.inactive ? `${inactiveLabel(p.inactive)} (${p.recipients ?? 0} ${p.recipients === 1 ? 'pessoa' : 'pessoas'}${p.inactive.control > 0 ? ` + ${p.inactive.control} de fora` : ''})` : p.audience === 'AREA' ? `${p.areaLabel ?? 'Por localização'} (${p.recipients ?? 0} ${p.recipients === 1 ? 'pessoa' : 'pessoas'} na área)` : p.users.map((u) => `@${u.username}`).join(', ')}
                    <div className="muted small">{p.platforms.map((x) => PLATFORM[x]).join(' e ')}</div>
                  </td>
                  <td>
                    <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                  </td>
                  <td>{p.status === 'SENT' ? `${p.delivered}/${p.total}${p.failed > 0 ? ` · ${p.failed} falhas` : ''}` : '—'}</td>
                  <td>{p.status === 'SENT' ? p.opened : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loadable>
      {list.data ? <RecordCount count={list.data.length} /> : null}
      {creating ? (
        <Modal title="Nova notificação" onClose={() => setCreating(false)} wide>
          <NewPush
            onDone={() => {
              setCreating(false);
              list.reload();
            }}
          />
        </Modal>
      ) : null}
      {open ? <PushDetail id={open} onClose={() => setOpen(undefined)} onChanged={list.reload} /> : null}
    </>
  );
}
