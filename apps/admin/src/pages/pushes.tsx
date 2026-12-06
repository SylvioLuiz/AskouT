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
        <ul className="pushpick__hits">
          {hits.map((u) => (
            <li key={u.id}>
              <button type="button" className="btn btn--small" disabled={chosen.has(u.id)} onClick={() => onChange([...value, { id: u.id, username: u.username, displayName: u.displayName }])}>
                {chosen.has(u.id) ? '✓ ' : '+ '}@{u.username} <span className="muted">{u.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function NewPush({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('/');
  const [audience, setAudience] = useState<'ALL' | 'USERS'>('USERS');
  const [people, setPeople] = useState<Person[]>([]);
  const [platforms, setPlatforms] = useState<PushPlatform[]>(['IOS', 'ANDROID']);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | undefined>();
  const togglePlatform = (p: PushPlatform) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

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

  const everyone = audience === 'ALL';
  return (
    <form
      className="pushform"
      onSubmit={(e) => {
        e.preventDefault();
        if (everyone && !window.confirm('Mandar para todo mundo que tem o app nos aparelhos escolhidos?')) return;
        void submit();
      }}
    >
      <div className="field">
        <label htmlFor="push-title">Título</label>
        <input id="push-title" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Tem show hoje perto de você" />
        <span className="muted small">{problems.title ?? `${title.length}/${TITLE_MAX}`}</span>
      </div>
      <div className="field">
        <label htmlFor="push-body">Texto</label>
        <textarea id="push-body" rows={3} value={body} maxLength={BODY_MAX} onChange={(e) => setBody(e.target.value)} />
        <span className="muted small">{problems.body ?? `${body.length}/${BODY_MAX}`}</span>
      </div>
      <div className="field">
        <label htmlFor="push-url">Abre no app</label>
        <input id="push-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="/explorar" />
        <span className="muted small">{problems.url ?? 'Caminho dentro do app: /explorar, /now, /eventos/<id>, /bares/<id>...'}</span>
      </div>
      <fieldset className="field">
        <legend>Para quem</legend>
        <label><input type="radio" checked={audience === 'USERS'} onChange={() => setAudience('USERS')} /> Pessoas escolhidas</label>
        <label><input type="radio" checked={everyone} onChange={() => setAudience('ALL')} /> Todo mundo com o app</label>
        {audience === 'USERS' ? <PeoplePicker value={people} onChange={setPeople} /> : null}
        {problems.userIds || problems.audience ? <span className="muted small">{problems.userIds ?? problems.audience}</span> : null}
      </fieldset>
      <fieldset className="field">
        <legend>Aparelhos</legend>
        <label><input type="checkbox" checked={platforms.includes('IOS')} onChange={() => togglePlatform('IOS')} /> iPhone</label>
        <label><input type="checkbox" checked={platforms.includes('ANDROID')} onChange={() => togglePlatform('ANDROID')} /> Android</label>
        {problems.platforms ? <span className="muted small">{problems.platforms}</span> : null}
      </fieldset>
      <fieldset className="field">
        <legend>Quando</legend>
        <label><input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} /> Agora</label>
        <label><input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} /> Agendar</label>
        {when === 'later' ? <input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} aria-label="Data e hora do envio" /> : null}
        {problems.sendAt ? <span className="muted small">{problems.sendAt}</span> : null}
      </fieldset>
      {error ? <p className="notice notice--bad">{error}</p> : null}
      <button type="submit" className="btn btn--primary" aria-busy={busy} disabled={busy}>
        <span>{when === 'now' ? 'Enviar agora' : 'Agendar'}</span>
      </button>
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
        <Modal title="Nova notificação" onClose={() => setCreating(false)}>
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
