import { useEffect, useMemo, useState } from 'react';
import { api, ApiError, socialImageUrl } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { SOCIAL_IMAGE, resizeImage } from '../image.ts';
import { formatDate, formatDateTime } from '../labels.ts';
import { WEEKDAYS, dayKey, dayLabel, monthGrid, monthLabel, moveToDay, postDate, sameDay, shiftMonth, startOfDay, suggestedTime, timeLabel } from '../social-calendar.ts';
import type { SocialAccount, SocialNetwork, SocialPost, SocialPostInput, SocialPostStatus } from '../types.ts';
import { Badge, Loadable, Modal, PageHead } from '../ui.tsx';
import { NetworkLabel, NetworkMark } from './social-brand.tsx';

const TEXT_MAX = 2200;
const NETWORKS: SocialNetwork[] = ['INSTAGRAM', 'LINKEDIN'];
const NAME: Record<SocialNetwork, string> = { INSTAGRAM: 'Instagram', LINKEDIN: 'LinkedIn' };
/** Sigla da rede nos cartões da agenda. */
/** Variáveis do servidor que ligam cada rede (para o aviso "não configurado"). */
const ENV_HINT: Record<SocialNetwork, string> = { INSTAGRAM: 'INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET', LINKEDIN: 'LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET' };

const POST_STATUS: Record<SocialPostStatus, { label: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' }> = {
  DRAFT: { label: 'Rascunho', tone: 'neutral' },
  SCHEDULED: { label: 'Agendado', tone: 'info' },
  PUBLISHING: { label: 'Saindo agora', tone: 'info' },
  PUBLISHED: { label: 'Publicado', tone: 'ok' },
  PARTIAL: { label: 'Saiu em parte', tone: 'warn' },
  FAILED: { label: 'Falhou', tone: 'bad' },
};

/** "2026-12-21T19:30" para o campo de data e hora, no fuso do navegador. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Aviso que volta do login da rede (`?social=ok|erro&rede=...&motivo=...`); some da barra de endereço depois de lido. */
function useReturnNotice(): [{ ok: boolean; text: string } | null, () => void] {
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(() => {
    const q = new URLSearchParams(window.location.search);
    const status = q.get('social');
    if (!status) return null;
    const rede = q.get('rede') === 'linkedin' ? 'LinkedIn' : 'Instagram';
    return status === 'ok' ? { ok: true, text: `${rede} conectado.` } : { ok: false, text: `Não deu para conectar o ${rede}: ${q.get('motivo') || 'tente de novo.'}` };
  });
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return [notice, () => setNotice(null)];
}

function AccountCard({ account, onChange }: { account: SocialAccount; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const name = NAME[account.network];

  async function connect() {
    setBusy(true);
    setError(undefined);
    try {
      const { url } = await api.socialConnect(account.network);
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não deu para abrir o login da rede.');
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!window.confirm(`Desconectar o ${name}? Posts agendados para ele vão falhar até conectar de novo.`)) return;
    setBusy(true);
    try {
      await api.socialDisconnect(account.network);
      onChange();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não deu para desconectar.');
    } finally {
      setBusy(false);
    }
  }

  const badge =
    account.status === 'CONNECTED' ? <Badge tone="ok">Conectado</Badge> :
    account.status === 'EXPIRED' ? <Badge tone="bad">Desconectado pela rede</Badge> :
    account.status === 'DISCONNECTED' ? <Badge tone="warn">Desconectado</Badge> :
    <Badge>Não configurado</Badge>;

  return (
    <section className={`social__account social__account--${account.network.toLowerCase()}`} aria-label={name}>
      <div className="social__accounthead">
        <span className="social__accountlogo">
          <NetworkMark network={account.network} size={36} />
        </span>
        <h3>{name}</h3>
        {badge}
      </div>
      {account.status === 'CONNECTED' || account.status === 'EXPIRED' ? (
        <p className="social__who">
          {account.profileUrl ? (
            <a href={account.profileUrl} target="_blank" rel="noreferrer">
              {account.handle ?? account.name}
            </a>
          ) : (
            (account.handle ?? account.name)
          )}
          {account.handle && account.name && account.handle !== account.name ? <span className="muted"> · {account.name}</span> : null}
        </p>
      ) : null}
      {account.status === 'CONNECTED' && account.expiresAt ? <p className="muted small">Acesso válido até {formatDate(account.expiresAt)}{account.network === 'INSTAGRAM' ? ' (renova sozinho)' : ''}.</p> : null}
      {account.warning ? <p className="notice notice--warn small">{account.warning}</p> : null}
      {account.status === 'NOT_CONFIGURED' ? (
        <p className="muted small">Falta configurar o app do {name} no servidor ({ENV_HINT[account.network]}). Depois disso, o botão de conectar aparece aqui.</p>
      ) : (
        <div className="social__actions">
          {account.status === 'CONNECTED' ? (
            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => void disconnect()} disabled={busy}>
              Desconectar
            </button>
          ) : (
            <button type="button" className={`btn social__connect social__connect--${account.network.toLowerCase()}`} onClick={() => void connect()} disabled={busy}>
              {busy ? 'Abrindo…' : account.status === 'EXPIRED' ? `Conectar o ${name} de novo` : `Conectar o ${name}`}
            </button>
          )}
        </div>
      )}
      {error ? <p className="small alert">{error}</p> : null}
    </section>
  );
}

interface Draft {
  id: string | null;
  text: string;
  link: string;
  altText: string;
  /** data URL nova; `null` = sem imagem; `undefined` = mantém a que o post já tem. */
  image: string | null | undefined;
  existingImage: string | null;
  networks: SocialNetwork[];
  when: 'now' | 'later';
  scheduledAt: string;
}

const EMPTY: Draft = { id: null, text: '', link: '', altText: '', image: null, existingImage: null, networks: ['INSTAGRAM', 'LINKEDIN'], when: 'now', scheduledAt: '' };

function draftFrom(p: SocialPost): Draft {
  return {
    id: p.id,
    text: p.text,
    link: p.link ?? '',
    altText: p.altText ?? '',
    image: undefined,
    existingImage: p.imagePath ? socialImageUrl(p.imagePath, p.updatedAt) : null,
    networks: p.networks,
    when: p.scheduledAt ? 'later' : 'now',
    scheduledAt: toLocalInput(p.scheduledAt),
  };
}

function Composer({ accounts, initial, onSaved, onCancel }: { accounts: SocialAccount[]; initial: Draft; onSaved: (msg: string) => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  useEffect(() => setD(initial), [initial]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const preview = d.image === undefined ? d.existingImage : d.image;
  const statusOf = (n: SocialNetwork) => accounts.find((a) => a.network === n)?.status;
  const notConnected = d.networks.filter((n) => statusOf(n) !== 'CONNECTED');
  // Só as redes conectadas viram opção; uma rede que o post já tinha e foi desconectada continua aparecendo, para não sumir nada.
  const options = NETWORKS.filter((n) => statusOf(n) === 'CONNECTED' || initial.networks.includes(n));

  async function pickImage(file: File | undefined) {
    if (!file) return;
    setFields((f) => ({ ...f, image: '' }));
    try {
      set('image', await resizeImage(file, SOCIAL_IMAGE));
    } catch (e) {
      setFields((f) => ({ ...f, image: e instanceof Error ? e.message : 'Imagem inválida' }));
    }
  }

  function toggle(n: SocialNetwork) {
    set('networks', d.networks.includes(n) ? d.networks.filter((x) => x !== n) : NETWORKS.filter((x) => x === n || d.networks.includes(x)));
  }

  async function save(action: SocialPostInput['action']) {
    setBusy(action);
    setError(undefined);
    setFields({});
    try {
      const input: SocialPostInput = {
        text: d.text,
        link: d.link,
        altText: d.altText,
        networks: d.networks,
        action,
        ...(d.image !== undefined ? { image: d.image } : {}),
        // Rascunho com dia e hora fica marcado na agenda, mas não sai sozinho.
        ...((action === 'SCHEDULE' || (action === 'DRAFT' && d.when === 'later')) && d.scheduledAt ? { scheduledAt: new Date(d.scheduledAt).toISOString() } : {}),
      };
      if (action === 'SCHEDULE' && !d.scheduledAt) {
        setFields({ scheduledAt: 'Escolha dia e hora' });
        return;
      }
      const post = await api.socialSave(d.id, input);
      const failed = post.networks.filter((n) => post.results[n]?.status === 'FAILED');
      onSaved(
        action === 'DRAFT' ? (post.scheduledAt ? `Rascunho salvo e marcado na agenda para ${formatDateTime(post.scheduledAt)}. Ele só sai quando você agendar.` : 'Rascunho salvo.') :
        action === 'SCHEDULE' ? `Agendado para ${formatDateTime(post.scheduledAt)}.` :
        failed.length === 0 ? `Publicado no ${post.networks.map((n) => NAME[n]).join(' e no ')}.` :
        `Não saiu no ${failed.map((n) => NAME[n]).join(' nem no ')}: ${failed.map((n) => post.results[n]?.error).join(' · ')}`,
      );
    } catch (e) {
      if (e instanceof ApiError) {
        setFields(e.fields ?? {});
        setError(e.fields ? undefined : e.message);
      } else setError('Algo deu errado. Tente de novo.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="pushform">
      <div className="pushform__main">
        <section className="pushform__step">
          <h3>1. Onde publicar</h3>
          <span className="record__checks">
            {options.map((n) => (
              <label key={n} className="check">
                <input type="checkbox" checked={d.networks.includes(n)} onChange={() => toggle(n)} /> <NetworkLabel network={n} name={NAME[n]} />
                {statusOf(n) !== 'CONNECTED' ? <span className="muted small"> (desconectado)</span> : null}
              </label>
            ))}
          </span>
          {fields['networks'] ? <span className="small alert">{fields['networks']}</span> : null}
          {notConnected.length > 0 ? <span className="muted small">{notConnected.map((n) => NAME[n]).join(' e ')} {notConnected.length > 1 ? 'estão desconectados' : 'está desconectado'}: dá para salvar rascunho, mas publicar e agendar pedem a conta conectada. Conecte de novo ou desmarque.</span> : null}
        </section>
        <section className="pushform__step">
          <h3>2. Texto</h3>
          <textarea id="social-text" className="pushform__input" rows={6} value={d.text} maxLength={TEXT_MAX} onChange={(e) => set('text', e.target.value)} placeholder="Conte a novidade. #hashtags funcionam nas duas redes." aria-label="Texto do post" />
          <span className="muted small">{d.text.length}/{TEXT_MAX}</span>
          {fields['text'] ? <span className="small alert">{fields['text']}</span> : null}
          <label className="pushform__label" htmlFor="social-link">Link (opcional)</label>
          <input id="social-link" className="pushform__input" type="url" value={d.link} onChange={(e) => set('link', e.target.value)} placeholder="https://askout.com.br/..." />
          <span className="muted small">Vai no fim do texto. No Instagram o link não fica clicável na legenda.</span>
          {fields['link'] ? <span className="small alert">{fields['link']}</span> : null}
        </section>
        <section className="pushform__step">
          <h3>3. Imagem {d.networks.includes('INSTAGRAM') ? '(obrigatória no Instagram)' : '(opcional)'}</h3>
          {preview ? <img className="social__img" src={preview} alt="" /> : null}
          <span className="social__actions">
            <label className="btn btn--small">
              {preview ? 'Trocar imagem' : 'Escolher imagem'}
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
            </label>
            {preview ? (
              <button type="button" className="btn btn--small" onClick={() => set('image', null)}>
                Tirar imagem
              </button>
            ) : null}
          </span>
          <span className="muted small">Vira JPEG e, se for muito alta ou muito larga, é cortada no centro para caber no Instagram (de 4:5 em pé a 1,91:1 deitada).</span>
          {fields['image'] ? <span className="small alert">{fields['image']}</span> : null}
          <label className="pushform__label" htmlFor="social-alt">Descrição da imagem (opcional)</label>
          <input id="social-alt" className="pushform__input" value={d.altText} maxLength={1000} onChange={(e) => set('altText', e.target.value)} placeholder="Para quem usa leitor de tela" />
        </section>
        <section className="pushform__step">
          <h3>4. Quando</h3>
          <div className="seg" role="radiogroup" aria-label="Quando">
            {(
              [
                ['now', 'Publicar agora'],
                ['later', 'Agendar'],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={d.when === v} className={d.when === v ? 'btn btn--primary' : 'btn'} onClick={() => set('when', v)}>
                {label}
              </button>
            ))}
          </div>
          {d.when === 'later' ? (
            <>
              <input className="pushform__input pushform__date" type="datetime-local" value={d.scheduledAt} onChange={(e) => set('scheduledAt', e.target.value)} aria-label="Data e hora da publicação" />
              <span className="muted small">Agendar faz o post sair sozinho nessa hora. Salvar rascunho só marca o dia na agenda, para planejar.</span>
            </>
          ) : null}
          {fields['scheduledAt'] ? <span className="small alert">{fields['scheduledAt']}</span> : null}
        </section>
      </div>
      <aside className="pushform__side">
        <div className="social__preview" aria-label="Prévia">
          {preview ? <img src={preview} alt="" /> : <div className="social__noimg muted small">sem imagem</div>}
          <p>{d.text || <span className="muted">O texto aparece aqui.</span>}</p>
          {d.link ? <p className="small social__link">{d.link}</p> : null}
        </div>
        {error ? <p className="notice notice--bad small" role="alert">{error}</p> : null}
        {d.when === 'now' ? (
          <button type="button" className="btn btn--primary pushform__send" disabled={busy !== undefined} onClick={() => void save('PUBLISH')}>
            {busy === 'PUBLISH' ? 'Publicando…' : 'Publicar agora'}
          </button>
        ) : (
          <button type="button" className="btn btn--primary pushform__send" disabled={busy !== undefined} onClick={() => void save('SCHEDULE')}>
            {busy === 'SCHEDULE' ? 'Agendando…' : 'Agendar'}
          </button>
        )}
        <button type="button" className="btn pushform__send" disabled={busy !== undefined} onClick={() => void save('DRAFT')}>
          {busy === 'DRAFT' ? 'Salvando…' : 'Salvar rascunho'}
        </button>
        <button type="button" className="btn btn--small" onClick={onCancel}>
          Cancelar
        </button>
      </aside>
    </div>
  );
}

function PostList({ posts, connected, onEdit, onChange, onMessage }: { posts: SocialPost[]; connected: SocialNetwork[]; onEdit: (p: SocialPost) => void; onChange: () => void; onMessage: (m: { ok: boolean; text: string }) => void }) {
  const [busy, setBusy] = useState<string>();

  async function publish(p: SocialPost) {
    setBusy(p.id);
    try {
      const out = await api.socialPublish(p.id);
      const failed = out.networks.filter((n) => out.results[n]?.status === 'FAILED');
      onMessage(failed.length === 0 ? { ok: true, text: 'Publicado.' } : { ok: false, text: failed.map((n) => `${NAME[n]}: ${out.results[n]?.error}`).join(' · ') });
    } catch (e) {
      onMessage({ ok: false, text: e instanceof ApiError ? e.message : 'Não deu para publicar.' });
    } finally {
      setBusy(undefined);
      onChange();
    }
  }

  async function remove(p: SocialPost) {
    const published = p.status === 'PUBLISHED' || p.status === 'PARTIAL';
    if (!window.confirm(published ? 'Tirar este post da lista? Ele continua publicado nas redes (apague por lá, se quiser).' : 'Apagar este post?')) return;
    setBusy(p.id);
    try {
      await api.socialDelete(p.id);
    } catch (e) {
      onMessage({ ok: false, text: e instanceof ApiError ? e.message : 'Não deu para apagar.' });
    } finally {
      setBusy(undefined);
      onChange();
    }
  }

  return (
    <ul className="social__posts">
      {posts.map((p) => {
        const s = POST_STATUS[p.status];
        const editable = p.status === 'DRAFT' || p.status === 'SCHEDULED';
        const retry = p.status === 'FAILED' || p.status === 'PARTIAL';
        return (
          <li key={p.id} className="social__post">
            {p.imagePath ? <img src={socialImageUrl(p.imagePath, p.updatedAt)} alt="" /> : <div className="social__noimg muted small">sem imagem</div>}
            <div className="social__postbody">
              <div className="social__postmeta">
                <Badge tone={s.tone}>{s.label}</Badge>
                <span className="muted small">
                  {p.status === 'SCHEDULED' ? `para ${formatDateTime(p.scheduledAt)}` : p.status === 'DRAFT' && p.scheduledAt ? `marcado para ${formatDateTime(p.scheduledAt)} (só sai se agendar)` : p.publishedAt ? formatDateTime(p.publishedAt) : `criado ${formatDateTime(p.createdAt)}`}
                </span>
              </div>
              <p className="social__text">{p.text}</p>
              <ul className="social__results">
                {p.networks.map((n) => {
                  const r = p.results[n];
                  return (
                    <li key={n} className="small">
                      <strong><NetworkLabel network={n} name={NAME[n]} size={14} /></strong>:{' '}
                      {r?.status === 'PUBLISHED' ? (
                        r.url ? (
                          <a href={r.url} target="_blank" rel="noreferrer">
                            ver post
                          </a>
                        ) : (
                          'publicado'
                        )
                      ) : r?.status === 'FAILED' ? (
                        <span className="alert">{r.error}</span>
                      ) : (
                        connected.includes(n) ? <span className="muted">ainda não saiu</span> : <span className="alert">rede desconectada; conecte de novo para sair</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="social__actions">
                {editable ? (
                  <button type="button" className="btn btn--small" onClick={() => onEdit(p)} disabled={busy === p.id}>
                    Editar
                  </button>
                ) : null}
                {editable || retry ? (
                  <button type="button" className="btn btn--small btn--primary" onClick={() => void publish(p)} disabled={busy === p.id}>
                    {busy === p.id ? 'Publicando…' : retry ? 'Tentar de novo' : 'Publicar agora'}
                  </button>
                ) : null}
                {p.status !== 'PUBLISHING' ? (
                  <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => void remove(p)} disabled={busy === p.id}>
                    {p.status === 'PUBLISHED' || p.status === 'PARTIAL' ? 'Tirar da lista' : 'Apagar'}
                  </button>
                ) : null}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const MAX_CHIPS = 3;

/** Agenda do mês: posts no dia em que saíram ou estão marcados. Arrastar um rascunho ou agendado muda o dia (mantém a hora). */
function SocialCalendar({ month, posts, loading, selected, onMonth, onSelect, onMove }: {
  month: Date;
  posts: SocialPost[];
  loading: boolean;
  selected: Date;
  onMonth: (m: Date) => void;
  onSelect: (d: Date) => void;
  onMove: (p: SocialPost, day: Date) => void;
}) {
  const grid = useMemo(() => monthGrid(month), [month]);
  const byDay = useMemo(() => {
    const m = new Map<string, SocialPost[]>();
    for (const p of posts) {
      const d = postDate(p);
      if (!d) continue;
      const k = dayKey(d);
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    for (const list of m.values()) list.sort((a, b) => postDate(a)!.getTime() - postDate(b)!.getTime());
    return m;
  }, [posts]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const today = new Date();

  return (
    <section className="socialcal" aria-label="Agenda de posts">
      <div className="socialcal__head">
        <button type="button" className="btn btn--small" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Mês anterior">‹</button>
        <h3 className="socialcal__title">{monthLabel(month)}</h3>
        <button type="button" className="btn btn--small" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Próximo mês">›</button>
        <button type="button" className="btn btn--small" onClick={() => { onMonth(shiftMonth(today, 0)); onSelect(startOfDay(today)); }}>Hoje</button>
        {loading ? <span className="muted small">Carregando…</span> : null}
        <span className="socialcal__legend small muted">
          <span className="socialcal__dot socialcal__dot--SCHEDULED" /> agendado
          <span className="socialcal__dot socialcal__dot--DRAFT" /> rascunho
          <span className="socialcal__dot socialcal__dot--PUBLISHED" /> publicado
          <span className="socialcal__dot socialcal__dot--FAILED" /> falhou
        </span>
      </div>
      <div className="socialcal__grid" role="grid">
        {WEEKDAYS.map((w) => (
          <div key={w} className="socialcal__wd" role="columnheader">{w}</div>
        ))}
        {grid.days.map((day) => {
          const k = dayKey(day);
          const list = byDay.get(k) ?? [];
          const outside = day.getMonth() !== month.getMonth();
          const past = startOfDay(day).getTime() < startOfDay(today).getTime();
          const cls = ['socialcal__day', outside ? 'is-outside' : '', past ? 'is-past' : '', sameDay(day, today) ? 'is-today' : '', sameDay(day, selected) ? 'is-selected' : '', over === k ? 'is-over' : ''].filter(Boolean).join(' ');
          return (
            <div
              key={k}
              role="gridcell"
              aria-selected={sameDay(day, selected)}
              className={cls}
              onClick={() => onSelect(day)}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(k);
              }}
              onDragLeave={() => setOver((o) => (o === k ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const p = posts.find((x) => x.id === dragging);
                setDragging(null);
                if (p) onMove(p, day);
              }}
            >
              <button type="button" className="socialcal__num" onClick={(e) => { e.stopPropagation(); onSelect(day); }} aria-label={`${dayLabel(day)}${list.length ? `, ${list.length} post${list.length > 1 ? 's' : ''}` : ''}`}>
                {day.getDate()}
              </button>
              <ul className="socialcal__chips">
                {list.slice(0, MAX_CHIPS).map((p) => {
                  const movable = p.status === 'DRAFT' || p.status === 'SCHEDULED';
                  const status = p.status === 'PARTIAL' ? 'FAILED' : p.status === 'PUBLISHING' ? 'SCHEDULED' : p.status;
                  return (
                    <li
                      key={p.id}
                      className={`socialcal__chip socialcal__chip--${status}`}
                      draggable={movable}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', p.id);
                        setDragging(p.id);
                      }}
                      onDragEnd={() => { setDragging(null); setOver(null); }}
                      title={`${POST_STATUS[p.status].label} · ${p.networks.map((n) => NAME[n]).join(' e ')}${movable ? ' · arraste para outro dia' : ''}\n${p.text}`}
                    >
                      <span className="socialcal__time">{timeLabel(postDate(p)!)}</span>
                      <span className="socialcal__nets">{p.networks.map((n) => <NetworkMark key={n} network={n} size={12} />)}</span>
                      <span className="socialcal__snip">{p.text}</span>
                    </li>
                  );
                })}
                {list.length > MAX_CHIPS ? <li className="socialcal__more small muted">+{list.length - MAX_CHIPS}</li> : null}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="muted small">Toque num dia para ver os posts e criar um novo. Arraste um rascunho ou agendado para outro dia: a hora fica a mesma.</p>
    </section>
  );
}

export function SocialPage() {
  const accounts = useAsync(() => api.socialAccounts(), []);
  const [view, setView] = useState<'agenda' | 'list'>('agenda');
  const [month, setMonth] = useState(() => shiftMonth(new Date(), 0));
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const grid = useMemo(() => monthGrid(month), [month]);
  const calendar = useAsync(() => api.socialPosts({ from: grid.from, to: grid.to }), [grid.from.getTime()]);
  const posts = useAsync(() => api.socialPosts(), []);
  const [returned, clearReturned] = useReturnNotice();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Post aberto no modal de criar ou editar; null = modal fechado. */
  const [editing, setEditing] = useState<Draft | null>(null);
  const notice = message ?? returned;

  const reloadAll = () => {
    posts.reload();
    calendar.reload();
    accounts.reload();
  };
  const edit = (p: SocialPost) => setEditing(draftFrom(p));
  const connected = (accounts.data?.accounts ?? []).filter((a) => a.status === 'CONNECTED').map((a) => a.network);
  const canCreate = connected.length > 0;
  /** Post novo já marcado nas redes conectadas. */
  const fresh = (): Draft => ({ ...EMPTY, networks: [...connected] });

  function selectDay(d: Date) {
    setSelected(startOfDay(d));
    if (d.getMonth() !== month.getMonth()) setMonth(shiftMonth(d, 0));
  }

  function newOn(day: Date) {
    const at = suggestedTime(day, new Date());
    if (!at || !canCreate) return;
    setEditing({ ...fresh(), when: 'later', scheduledAt: toLocalInput(at.toISOString()) });
  }

  async function move(p: SocialPost, day: Date) {
    const from = postDate(p);
    if (!from || sameDay(from, day)) return;
    const at = moveToDay(from, day);
    if (p.status === 'SCHEDULED' && at.getTime() <= Date.now() + 60_000) {
      setMessage({ ok: false, text: 'Um post agendado só vai para um dia e hora no futuro.' });
      return;
    }
    try {
      await api.socialSave(p.id, { text: p.text, link: p.link ?? '', altText: p.altText ?? '', networks: p.networks, action: p.status === 'SCHEDULED' ? 'SCHEDULE' : 'DRAFT', scheduledAt: at.toISOString() });
      setMessage({ ok: true, text: `${p.status === 'SCHEDULED' ? 'Agendado' : 'Rascunho marcado'} para ${formatDateTime(at.toISOString())}.` });
      setSelected(startOfDay(day));
    } catch (e) {
      setMessage({ ok: false, text: e instanceof ApiError ? (e.fields ? Object.values(e.fields).join(' · ') : e.message) : 'Não deu para mudar o dia.' });
    } finally {
      reloadAll();
    }
  }

  const dayPosts = (calendar.data?.posts ?? []).filter((p) => { const d = postDate(p); return d !== null && sameDay(d, selected); }).sort((a, b) => postDate(a)!.getTime() - postDate(b)!.getTime());
  const undated = (posts.data?.posts ?? []).filter((p) => p.status === 'DRAFT' && !p.scheduledAt);
  const canCreateOnSelected = suggestedTime(selected, new Date()) !== null;

  return (
    <>
      <PageHead title="Redes sociais" hint="Planeje os posts do Instagram e do LinkedIn do AskouT na agenda. Os agendados saem sozinhos na hora marcada." />
      {notice ? (
        <p className={`notice ${notice.ok ? 'notice--ok' : 'notice--bad'}`} role="status">
          {notice.text}{' '}
          <button type="button" className="btn btn--small" onClick={() => { setMessage(null); clearReturned(); }}>
            Fechar
          </button>
        </p>
      ) : null}
      <Loadable state={accounts} empty="" isEmpty={() => false}>
        {(data) => (
          <div className="social__accounts">
            {data.accounts.map((a) => (
              <AccountCard key={a.network} account={a} onChange={accounts.reload} />
            ))}
          </div>
        )}
      </Loadable>

      <div className="social__viewhead">
        <h2 className="social__h2">Posts</h2>
        <div className="social__viewtools">
          <div className="seg" role="tablist" aria-label="Como ver os posts">
            {([['agenda', 'Agenda'], ['list', 'Lista']] as const).map(([v, label]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'btn btn--small btn--primary' : 'btn btn--small'} onClick={() => setView(v)}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn--primary" onClick={() => setEditing(fresh())} disabled={!canCreate} title={canCreate ? undefined : 'Conecte uma rede para criar posts'}>
            Novo post
          </button>
        </div>
      </div>
      {accounts.data && !canCreate ? <p className="notice notice--warn small">Conecte o Instagram ou o LinkedIn acima para criar posts. Os posts que já existem continuam aqui.</p> : null}

      {view === 'agenda' ? (
        <>
          {calendar.error ? <p className="notice notice--bad small">{calendar.error}</p> : null}
          <SocialCalendar month={month} posts={calendar.data?.posts ?? []} loading={calendar.loading} selected={selected} onMonth={setMonth} onSelect={selectDay} onMove={(p, d) => void move(p, d)} />
          <section className="socialcal__daypanel" aria-label={dayLabel(selected)}>
            <div className="social__viewhead">
              <h3 className="socialcal__daytitle">{dayLabel(selected)}</h3>
              {canCreateOnSelected ? (
                <button type="button" className="btn btn--small btn--primary" onClick={() => newOn(selected)} disabled={!canCreate} title={canCreate ? undefined : 'Conecte uma rede para criar posts'}>
                  Novo post neste dia
                </button>
              ) : null}
            </div>
            {dayPosts.length > 0 ? (
              <PostList connected={accounts.data ? connected : NETWORKS} posts={dayPosts} onEdit={edit} onChange={reloadAll} onMessage={setMessage} />
            ) : (
              <p className="muted small">{canCreateOnSelected ? 'Nada marcado para este dia.' : 'Nada saiu neste dia.'}</p>
            )}
          </section>
          {undated.length > 0 ? (
            <details className="socialcal__undated">
              <summary>Rascunhos sem data ({undated.length})</summary>
              <p className="muted small">Edite e escolha dia e hora para eles aparecerem na agenda.</p>
              <PostList connected={accounts.data ? connected : NETWORKS} posts={undated} onEdit={edit} onChange={reloadAll} onMessage={setMessage} />
            </details>
          ) : null}
        </>
      ) : (
        <Loadable state={posts} empty="Nenhum post ainda." isEmpty={(d) => d.posts.length === 0}>
          {(data) => <PostList connected={accounts.data ? connected : NETWORKS} posts={data.posts} onEdit={edit} onChange={reloadAll} onMessage={setMessage} />}
        </Loadable>
      )}

      {editing && accounts.data ? (
        <Modal title={editing.id ? 'Editar post' : 'Novo post'} onClose={() => setEditing(null)} wide>
          <Composer
            accounts={accounts.data.accounts}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSaved={(text) => {
              setMessage({ ok: !text.startsWith('Não saiu'), text });
              setEditing(null);
              reloadAll();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </Modal>
      ) : null}
    </>
  );
}
