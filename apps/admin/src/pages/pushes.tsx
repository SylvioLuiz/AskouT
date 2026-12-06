import { useEffect, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import { PersonLink } from '../record.tsx';
import type { AdminPushItem, PushPlatform, UserRow } from '../types.ts';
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
          ? api.placeEvents({ q: term, offset: 0 }).then((page) => page.items.slice(0, 8).map((e) => ({ id: e.id, label: e.title, sub: `${e.venue.name} · ${formatDateTime(e.startsAt)}` })))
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

function NewPush({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dest, setDest] = useState<DestKey>('HOME');
  const [picked, setPicked] = useState<Picked | undefined>();
  const [otherUrl, setOtherUrl] = useState('/');
  const [audience, setAudience] = useState<'ALL' | 'USERS'>('USERS');
  const [people, setPeople] = useState<Person[]>([]);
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
    platforms.length === 0 ? 'Escolha iPhone, Android ou os dois.' :
    when === 'later' && sendAt === '' ? 'Escolha a data e a hora do envio.' :
    undefined;

  async function submit() {
    setBusy(true);
    setError(undefined);
    setProblems({});
    try {
      await api.schedulePush({ title, body, url, audience, userIds: audience === 'USERS' ? people.map((p) => p.id) : [], platforms, ...(when === 'later' && sendAt ? { sendAt: new Date(sendAt).toISOString() } : {}) });
      onDone();
    } catch (failure) {
      if (failure instanceof ApiError) {
        setError(failure.message);
        setProblems(failure.fields ?? {});
      } else setError('Não foi possível agendar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="pushform"
      onSubmit={(e) => {
        e.preventDefault();
        if (missing) return;
        if (everyone && !window.confirm('Mandar para todo mundo que tem o app nos aparelhos escolhidos?')) return;
        void submit();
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
          <Choice label="Para quem" value={audience} onChange={setAudience} options={[{ value: 'USERS', label: 'Pessoas escolhidas' }, { value: 'ALL', label: 'Todo mundo com o app' }] as const} />
          {audience === 'USERS' ? <PeoplePicker value={people} onChange={setPeople} /> : <p className="muted small">Vai para todas as pessoas com o app instalado e avisos ligados.</p>}
          {problems.userIds || problems.audience ? <span className="muted small">{problems.userIds ?? problems.audience}</span> : null}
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
          <li>Para: {everyone ? 'todo mundo' : people.length === 0 ? '—' : people.length === 1 ? `@${people[0]!.username}` : `${people.length} pessoas`}</li>
          <li>Aparelhos: {platforms.length === 0 ? '—' : platforms.map((p) => PLATFORM[p]).join(' e ')}</li>
          <li>Quando: {when === 'now' ? 'agora' : sendAt ? formatDateTime(new Date(sendAt).toISOString()) : '—'}</li>
        </ul>
        {error ? <p className="notice notice--bad">{error}</p> : null}
        {missing ? <p className="muted small">{missing}</p> : null}
        <button type="submit" className="btn btn--primary pushform__send" aria-busy={busy} disabled={busy || missing !== undefined}>
          <span>{when === 'now' ? 'Enviar agora' : 'Agendar'}</span>
        </button>
      </aside>
    </form>
  );
}

function PushDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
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
              <Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge> {d.platforms.map((p) => PLATFORM[p]).join(' e ')} · {d.audience === 'ALL' ? 'todo mundo' : `${d.users.length} ${d.users.length === 1 ? 'pessoa' : 'pessoas'}`}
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
            {d.status === 'SENT' ? (
              <>
                <h3>Entrega ({d.delivered} de {d.total} aparelhos)</h3>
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
                            <Badge tone={RESULT[x.result].tone}>{RESULT[x.result].label}</Badge>
                          </td>
                          <td>{formatDateTime(x.at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="muted small">“Entregue ao aparelho” é o aceite da Apple/Google; se a pessoa desligou os avisos no sistema, o aparelho recebe mas não mostra.</p>
              </>
            ) : null}
          </>
        )}
      </Loadable>
    </Modal>
  );
}

/** Agendador de notificações: criar (agora ou numa hora marcada), para todos ou para pessoas, e ver a entrega por aparelho. */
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
      <PageHead title="Notificações" hint="Manda um aviso no celular (iPhone e/ou Android) para uma pessoa, várias ou todo mundo, agora ou numa hora marcada. Depois do envio, veja para quem e em qual aparelho chegou.">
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
                    {p.audience === 'ALL' ? 'Todo mundo' : p.users.map((u) => `@${u.username}`).join(', ')}
                    <div className="muted small">{p.platforms.map((x) => PLATFORM[x]).join(' e ')}</div>
                  </td>
                  <td>
                    <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                  </td>
                  <td>{p.status === 'SENT' ? `${p.delivered}/${p.total}${p.failed > 0 ? ` · ${p.failed} falhas` : ''}` : '—'}</td>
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
