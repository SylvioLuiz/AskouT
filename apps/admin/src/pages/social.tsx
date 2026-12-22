import { useEffect, useState } from 'react';
import { api, ApiError, socialImageUrl } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { SOCIAL_IMAGE, resizeImage } from '../image.ts';
import { formatDate, formatDateTime } from '../labels.ts';
import type { SocialAccount, SocialNetwork, SocialPost, SocialPostInput, SocialPostStatus } from '../types.ts';
import { Badge, Loadable, PageHead } from '../ui.tsx';

const TEXT_MAX = 2200;
const NETWORKS: SocialNetwork[] = ['INSTAGRAM', 'LINKEDIN'];
const NAME: Record<SocialNetwork, string> = { INSTAGRAM: 'Instagram', LINKEDIN: 'LinkedIn' };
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
    <section className="social__account" aria-label={name}>
      <div className="social__accounthead">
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
            <button type="button" className="btn btn--primary" onClick={() => void connect()} disabled={busy}>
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
    when: p.status === 'SCHEDULED' ? 'later' : 'now',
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
        ...(action === 'SCHEDULE' && d.scheduledAt ? { scheduledAt: new Date(d.scheduledAt).toISOString() } : {}),
      };
      if (action === 'SCHEDULE' && !d.scheduledAt) {
        setFields({ scheduledAt: 'Escolha dia e hora' });
        return;
      }
      const post = await api.socialSave(d.id, input);
      const failed = post.networks.filter((n) => post.results[n]?.status === 'FAILED');
      onSaved(
        action === 'DRAFT' ? 'Rascunho salvo.' :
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
            {NETWORKS.map((n) => (
              <label key={n} className="check">
                <input type="checkbox" checked={d.networks.includes(n)} onChange={() => toggle(n)} /> {NAME[n]}
              </label>
            ))}
          </span>
          {fields['networks'] ? <span className="small alert">{fields['networks']}</span> : null}
          {notConnected.length > 0 ? <span className="muted small">{notConnected.map((n) => NAME[n]).join(' e ')} ainda não {notConnected.length > 1 ? 'estão conectados' : 'está conectado'}: dá para salvar rascunho, mas publicar e agendar pedem a conta conectada.</span> : null}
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
          {d.when === 'later' ? <input className="pushform__input pushform__date" type="datetime-local" value={d.scheduledAt} onChange={(e) => set('scheduledAt', e.target.value)} aria-label="Data e hora da publicação" /> : null}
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
        {d.id ? (
          <button type="button" className="btn btn--small" onClick={onCancel}>
            Cancelar edição
          </button>
        ) : null}
      </aside>
    </div>
  );
}

function PostList({ posts, onEdit, onChange, onMessage }: { posts: SocialPost[]; onEdit: (p: SocialPost) => void; onChange: () => void; onMessage: (m: { ok: boolean; text: string }) => void }) {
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
                  {p.status === 'SCHEDULED' ? `para ${formatDateTime(p.scheduledAt)}` : p.publishedAt ? formatDateTime(p.publishedAt) : `criado ${formatDateTime(p.createdAt)}`}
                </span>
              </div>
              <p className="social__text">{p.text}</p>
              <ul className="social__results">
                {p.networks.map((n) => {
                  const r = p.results[n];
                  return (
                    <li key={n} className="small">
                      <strong>{NAME[n]}</strong>:{' '}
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
                        <span className="muted">ainda não saiu</span>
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

export function SocialPage() {
  const accounts = useAsync(() => api.socialAccounts(), []);
  const posts = useAsync(() => api.socialPosts(), []);
  const [returned, clearReturned] = useReturnNotice();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Draft>(EMPTY);
  const notice = message ?? returned;

  return (
    <>
      <PageHead title="Redes sociais" hint="Conecte o Instagram e o LinkedIn do AskouT e publique as novidades nas duas redes de uma vez, na hora ou agendado." />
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
          <>
            <div className="social__accounts">
              {data.accounts.map((a) => (
                <AccountCard key={a.network} account={a} onChange={accounts.reload} />
              ))}
            </div>
            <h2 className="social__h2">{editing.id ? 'Editar post' : 'Novo post'}</h2>
            <Composer
              accounts={data.accounts}
              initial={editing}
              onCancel={() => setEditing({ ...EMPTY })}
              onSaved={(text) => {
                setMessage({ ok: !text.startsWith('Não saiu'), text });
                setEditing({ ...EMPTY });
                posts.reload();
                accounts.reload();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </>
        )}
      </Loadable>
      <h2 className="social__h2">Posts</h2>
      <Loadable state={posts} empty="Nenhum post ainda." isEmpty={(d) => d.posts.length === 0}>
        {(data) => (
          <PostList
            posts={data.posts}
            onEdit={(p) => {
              setEditing(draftFrom(p));
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onChange={() => {
              posts.reload();
              accounts.reload();
            }}
            onMessage={setMessage}
          />
        )}
      </Loadable>
    </>
  );
}
