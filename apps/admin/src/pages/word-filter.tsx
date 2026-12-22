import { useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import { usePageSize } from '../page-size.ts';
import type { AlertWord, AlertWordMode, ContentAlert, ContentAlertKind } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal, PageHead, Pager, RecordCount, Tabs } from '../ui.tsx';
import type { ActionSpec } from '../ui.tsx';
import { PostDetail } from './posts.tsx';

const TERM_MAX = 60;

const MODE_LABEL: Record<AlertWordMode, string> = { BLOCK: 'Bloquear', ALERT: 'Só alertar' };
const MODE_HINT: Record<AlertWordMode, string> = {
  BLOCK: 'Não deixa publicar. A pessoa vê que o texto tem termo não permitido, e a gestão recebe o alerta.',
  ALERT: 'Publica normalmente, mas a gestão recebe o alerta por e-mail e nesta tela.',
};

const KIND_LABEL: Record<ContentAlertKind, string> = {
  POST: 'Post',
  POST_COMMENT: 'Comentário de post',
  FEED_POST: 'Publicação do feed',
  FEED_COMMENT: 'Comentário do feed',
};

function errorText(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.';
}

function ModePicker({ value, onChange, name }: { value: AlertWordMode; onChange: (m: AlertWordMode) => void; name: string }) {
  return (
    <span className="record__checks" role="radiogroup" aria-label="Ação">
      {(['ALERT', 'BLOCK'] as const).map((m) => (
        <label key={m} className="check" title={MODE_HINT[m]} style={{ whiteSpace: 'nowrap' }}>
          <input type="radio" name={name} checked={value === m} onChange={() => onChange(m)} /> {MODE_LABEL[m]}
        </label>
      ))}
    </span>
  );
}

function AddWordDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<AlertWordMode>('ALERT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function add() {
    if (term.trim() === '' || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.createAlertWord(term.trim(), mode);
      onAdded();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="Adicionar palavra ao filtro" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="field">
          <span>Palavra ou expressão</span>
          <input value={term} maxLength={TERM_MAX} onChange={(e) => setTerm(e.target.value)} placeholder="Ex.: golpe, vou te matar, estupr*" autoFocus />
        </label>
        <div className="field">
          <span>Ação</span>
          <ModePicker value={mode} onChange={setMode} name="new-mode" />
        </div>
        <p className="muted small">{MODE_HINT[mode]}</p>
        {error ? (
          <p className="notice notice--bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="modal__actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || term.trim() === ''}>
            {busy ? 'Adicionando…' : 'Adicionar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function WordsTab() {
  const state = useAsync(() => api.alertWords(), []);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<{ id: string; term: string; mode: AlertWordMode }>();
  const [action, setAction] = useState<ActionSpec>();
  const [filter, setFilter] = useState('');

  async function save() {
    if (!editing || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.updateAlertWord(editing.id, editing.term.trim(), editing.mode);
      setEditing(undefined);
      state.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function quickMode(w: AlertWord, m: AlertWordMode) {
    setError(undefined);
    try {
      await api.updateAlertWord(w.id, w.term, m);
      state.reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  function remove(w: AlertWord) {
    setAction({
      title: `Tirar “${w.term}” do filtro`,
      description: <p>Os textos com essa palavra deixam de ser {w.mode === 'BLOCK' ? 'bloqueados' : 'alertados'}. Os alertas que já chegaram continuam na outra aba.</p>,
      confirmLabel: 'Tirar do filtro',
      danger: true,
      run: () => api.deleteAlertWord(w.id),
    });
  }

  const norm = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  return (
    <>
      <div className="filters">
        <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
          Adicionar palavra
        </button>
      </div>
      <p className="muted small">
        Vale para posts, eventos, comentários e publicações do feed. Sem diferença de acento ou maiúscula, e pega troca de letra por número (l1x0 = lixo). A palavra casa inteira (“bar” não pega “barco”); com asterisco, “estupr*”, casa tudo que começa assim.
        Várias palavras juntas (“vou te matar”) valem nessa ordem. {MODE_HINT.BLOCK} {MODE_HINT.ALERT}
      </p>
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <Loadable state={state} empty="Nenhuma palavra no filtro ainda." isEmpty={(d) => d.items.length === 0}>
        {(d) => {
          const rows = d.items.filter((w) => filter.trim() === '' || norm(w.term).includes(norm(filter.trim())));
          return (
            <>
              {d.items.length > 10 ? (
                <label className="field">
                  <span>Procurar na lista</span>
                  <input value={filter} onChange={(e) => setFilter(e.target.value)} />
                </label>
              ) : null}
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Palavra</th>
                    <th scope="col">Ação</th>
                    <th scope="col">Cadastrada em</th>
                    <th scope="col">
                      <span className="visually-hidden">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((w) =>
                    editing?.id === w.id ? (
                      <tr key={w.id}>
                        <td>
                          <input aria-label="Palavra" value={editing.term} maxLength={TERM_MAX} onChange={(e) => setEditing({ ...editing, term: e.target.value })} autoFocus />
                        </td>
                        <td>
                          <ModePicker value={editing.mode} onChange={(m) => setEditing({ ...editing, mode: m })} name={`mode-${w.id}`} />
                        </td>
                        <td className="small muted">{formatDateTime(w.createdAt || null)}</td>
                        <td className="nowrap" style={{ textAlign: 'right' }}>
                          <button type="button" className="btn btn--small btn--primary" onClick={() => void save()} disabled={busy || editing.term.trim() === ''}>
                            Salvar
                          </button>{' '}
                          <button type="button" className="btn btn--small" onClick={() => setEditing(undefined)}>
                            Cancelar
                          </button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={w.id}>
                        <td>
                          <strong>{w.term}</strong>
                        </td>
                        <td>
                          <select aria-label={`Ação para ${w.term}`} value={w.mode} onChange={(e) => void quickMode(w, e.target.value as AlertWordMode)}>
                            <option value="ALERT">{MODE_LABEL.ALERT}</option>
                            <option value="BLOCK">{MODE_LABEL.BLOCK}</option>
                          </select>
                        </td>
                        <td className="small muted">{formatDateTime(w.createdAt || null)}</td>
                        <td className="nowrap" style={{ textAlign: 'right' }}>
                          <button type="button" className="btn btn--small" onClick={() => setEditing({ id: w.id, term: w.term, mode: w.mode })}>
                            Editar
                          </button>{' '}
                          <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => remove(w)}>
                            Apagar
                          </button>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
              <RecordCount count={d.items.length} />
            </>
          );
        }}
      </Loadable>
      <p className="muted small">Mudanças valem em até 1 minuto no app. Cada alteração fica na Auditoria.</p>
      {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={state.reload} /> : null}
      {adding ? <AddWordDialog onClose={() => setAdding(false)} onAdded={state.reload} /> : null}
    </>
  );
}

function deleteAction(a: ContentAlert): ActionSpec | undefined {
  if (!a.contentExists || !a.contentId) return undefined;
  const who = a.authorUsername ? ` de @${a.authorUsername}` : '';
  const id = a.contentId;
  const base = { danger: true, noteLabel: 'Motivo', noteRequired: true } as const;
  switch (a.kind) {
    case 'POST':
      return { ...base, title: 'Apagar post', description: <p>O post{who} some do feed, do perfil e das denúncias. Isso não pode ser desfeito.</p>, confirmLabel: 'Apagar post', run: (note) => api.deletePost(id, note) };
    case 'POST_COMMENT':
      return { ...base, title: 'Apagar comentário', description: <p>O comentário{who} sai do post. Isso não pode ser desfeito.</p>, confirmLabel: 'Apagar comentário', run: (note) => api.deleteComment(id, note) };
    case 'FEED_POST':
      return { ...base, title: 'Apagar publicação', description: <p>A publicação{who} sai do feed, com fotos e comentários. Isso não pode ser desfeito.</p>, confirmLabel: 'Apagar publicação', run: (note) => api.deleteFeedPost(id, note) };
    case 'FEED_COMMENT':
      return { ...base, title: 'Apagar comentário', description: <p>O comentário{who} sai da publicação. Isso não pode ser desfeito.</p>, confirmLabel: 'Apagar comentário', run: (note) => api.deleteFeedComment(id, note) };
  }
}

function AlertsTab({ focus }: { focus: string | null }) {
  const [status, setStatus] = useState<'open' | 'reviewed' | 'all'>('open');
  const [offset, setOffset] = useState(0);
  const limit = usePageSize();
  const state = useAsync(() => api.contentAlerts(status, limit, offset), [status, limit, offset]);
  const [action, setAction] = useState<ActionSpec>();
  const [viewing, setViewing] = useState<string>();
  const [error, setError] = useState<string>();

  async function review(a: ContentAlert, reviewed: boolean) {
    setError(undefined);
    try {
      await api.reviewContentAlert(a.id, reviewed);
      state.reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <>
      <Tabs
        value={status}
        onChange={(v) => {
          setStatus(v);
          setOffset(0);
        }}
        options={[
          { value: 'open', label: 'A revisar', count: state.data?.open },
          { value: 'reviewed', label: 'Revistos' },
          { value: 'all', label: 'Todos' },
        ]}
      />
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <Loadable state={state} empty={status === 'open' ? 'Nenhum alerta para revisar.' : 'Nenhum alerta.'} isEmpty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">O quê</th>
                  <th scope="col">Quem</th>
                  <th scope="col">Texto</th>
                  <th scope="col">Palavras</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((a) => {
                  const del = deleteAction(a);
                  return (
                    <tr key={a.id} className={focus === a.id ? 'row--focus' : undefined} style={focus === a.id ? { outline: '2px solid var(--pink, #f06)' } : undefined}>
                      <td className="small nowrap">{formatDateTime(a.createdAt)}</td>
                      <td className="small">
                        {KIND_LABEL[a.kind]}
                        <div>{a.blocked ? <Badge tone="bad">Bloqueado</Badge> : a.contentExists ? <Badge tone="warn">Publicado</Badge> : <Badge>Apagado</Badge>}</div>
                      </td>
                      <td className="small">{a.authorUsername ? `@${a.authorUsername}` : <span className="muted">conta apagada</span>}</td>
                      <td className="small" style={{ whiteSpace: 'pre-wrap', maxWidth: 420 }}>
                        {a.text.length > 400 ? `${a.text.slice(0, 400)}…` : a.text}
                      </td>
                      <td className="small">{a.terms.join(', ')}</td>
                      <td className="nowrap" style={{ textAlign: 'right' }}>
                        {(a.kind === 'POST' || a.kind === 'POST_COMMENT') && a.postId ? (
                          <>
                            <button type="button" className="btn btn--small" onClick={() => setViewing(a.postId!)}>
                              Ver post
                            </button>{' '}
                          </>
                        ) : null}
                        {del ? (
                          <>
                            <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setAction(del)}>
                              Apagar
                            </button>{' '}
                          </>
                        ) : null}
                        {a.reviewedAt ? (
                          <button type="button" className="btn btn--small" onClick={() => void review(a, false)} title={`Revisto por ${a.reviewedByUsername ? `@${a.reviewedByUsername}` : 'alguém'} em ${formatDateTime(a.reviewedAt)}`}>
                            Reabrir
                          </button>
                        ) : (
                          <button type="button" className="btn btn--small btn--primary" onClick={() => void review(a, true)}>
                            Marcar revisto
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pager offset={offset} limit={limit} hasMore={offset + d.items.length < d.total} total={d.total} onChange={setOffset} />
          </>
        )}
      </Loadable>
      {viewing ? <PostDetail id={viewing} onClose={() => setViewing(undefined)} /> : null}
      {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={state.reload} /> : null}
    </>
  );
}

/** Gestão > Filtro de palavras: a lista (bloquear ou só alertar) e os posts e comentários que caíram no filtro. */
export function WordFilterPage() {
  const params = new URLSearchParams(window.location.search);
  const focus = params.get('alerta');
  const [tab, setTab] = useState<'words' | 'alerts'>(focus || params.get('aba') === 'alertas' ? 'alerts' : 'words');
  return (
    <>
      <PageHead
        title="Filtro de palavras"
        hint="Palavras que bloqueiam ou geram alerta em posts, comentários e no feed. Cada alerta manda um e-mail para os admins (os mesmos que recebem as denúncias)."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'words', label: 'Palavras' },
          { value: 'alerts', label: 'Alertas automáticos' },
        ]}
      />
      {tab === 'words' ? <WordsTab /> : <AlertsTab focus={focus} />}
    </>
  );
}
