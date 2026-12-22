import { useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime, plural } from '../labels.ts';
import type { FeedPollRow, FeedPollsState } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal, PageHead, UserLink } from '../ui.tsx';
import type { ActionSpec } from '../ui.tsx';

const QUESTION_MAX = 90;
const OPTION_MAX = 30;
const OPTIONS_MAX = 5;

/** "AAAA-MM-DD" vira "sex., 26/12". O meio-dia evita trocar de dia pelo fuso. */
function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function PollForm({ initial, onClose, onSaved }: { initial: FeedPollRow | null; onClose: () => void; onSaved: (s: FeedPollsState) => void }) {
  const [question, setQuestion] = useState(initial?.question ?? '');
  const [options, setOptions] = useState<string[]>(initial ? initial.options.map((o) => o.label) : ['', '', '']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const filled = options.map((o) => o.trim()).filter((o) => o !== '');

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      const input = { question: question.trim(), options: filled };
      onSaved(initial ? await api.updateFeedPoll(initial.id, input) : await api.createFeedPoll(input));
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');
      setBusy(false);
    }
  }

  return (
    <Modal title={initial ? 'Editar enquete' : 'Nova enquete'} onClose={onClose}>
      <div className="pushform__main">
        <div>
          <label className="pushform__label" htmlFor="poll-question">Pergunta</label>
          <input id="poll-question" className="pushform__input" value={question} maxLength={QUESTION_MAX} placeholder="Ex.: Hoje é bar, show ou sofá?" onChange={(e) => setQuestion(e.target.value)} />
        </div>
        <div className="pushform__main">
          <span className="pushform__label">Opções (de 2 a {OPTIONS_MAX})</span>
          {options.map((o, i) => (
            <input key={i} className="pushform__input" value={o} maxLength={OPTION_MAX} aria-label={`Opção ${i + 1}`} placeholder={`Opção ${i + 1}`} onChange={(e) => setOptions((all) => all.map((x, k) => (k === i ? e.target.value : x)))} />
          ))}
          {options.length < OPTIONS_MAX ? <button type="button" className="btn btn--small" onClick={() => setOptions((all) => [...all, ''])}>Mais uma opção</button> : null}
        </div>
        {error ? <p className="notice notice--bad" role="alert">{error}</p> : null}
        <button type="button" className="btn btn--primary btn--block" disabled={busy || question.trim().length < 5 || filled.length < 2} onClick={() => void save()}>
          {busy ? 'Salvando…' : initial ? 'Salvar' : 'Colocar na fila'}
        </button>
      </div>
    </Modal>
  );
}

function Votes({ poll }: { poll: FeedPollRow }) {
  return (
    <>
      <strong>{poll.votes}</strong>
      <span className="muted small"> · {poll.options.map((o) => `${o.label} ${o.votes}`).join(', ')}</span>
    </>
  );
}

export function FeedPollsPage() {
  const state = useAsync(() => api.feedPolls(), []);
  const [fresh, setFresh] = useState<FeedPollsState>();
  const [editing, setEditing] = useState<FeedPollRow | 'new'>();
  const [dialog, setDialog] = useState<ActionSpec>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const data = fresh ?? state.data;

  async function move(id: string, direction: 'up' | 'down') {
    setBusy(true);
    setError(undefined);
    try {
      setFresh(await api.moveFeedPoll(id, direction));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Enquetes" hint="Três por dia no feed, misturadas aos posts. Quem vota igual e é da mesma região recebe a sugestão de amizade.">
        <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>Nova enquete</button>
      </PageHead>
      {error ? <p className="notice notice--bad" role="alert">{error}</p> : null}
      <Loadable state={data ? { ...state, data } : state} empty="" isEmpty={() => false}>
        {(d) => {
          const queue = d.polls.filter((p) => p.status === 'QUEUED');
          const published = d.polls.filter((p) => p.status !== 'QUEUED');
          return (
            <>
              <div className="metrics">
                <div className="metric"><span className="metric__label">Amizades que surgiram</span><strong className="metric__value">{d.friendships.total}</strong><span className="metric__sub">{d.friendships.last7Days} nos últimos 7 dias</span></div>
                <div className="metric"><span className="metric__label">Votos</span><strong className="metric__value">{published.reduce((n, p) => n + p.votes, 0)}</strong><span className="metric__sub">em {plural(published.length, 'enquete publicada', 'enquetes publicadas')}</span></div>
                <div className="metric"><span className="metric__label">Na fila</span><strong className="metric__value">{queue.length}</strong><span className="metric__sub">{queue.length > 0 ? `até ${dayLabel(queue[queue.length - 1]!.day)}` : 'crie outra para não faltar'}</span></div>
              </div>

              <h2 className="section">Publicadas</h2>
              {published.length === 0 ? (
                <p className="muted">Nenhuma ainda. A primeira da fila sai quando alguém abrir o app.</p>
              ) : (
                <table className="table">
                  <thead><tr><th scope="col">Dia</th><th scope="col">Pergunta</th><th scope="col">Votos</th><th scope="col">Seguiram</th><th scope="col">Amizades</th></tr></thead>
                  <tbody>
                    {published.map((p) => (
                      <tr key={p.id}>
                        <td>{dayLabel(p.day)} {p.status === 'TODAY' ? <Badge tone="ok">Hoje</Badge> : null}</td>
                        <td>{p.question}</td>
                        <td><Votes poll={p} /></td>
                        <td>{p.follows}</td>
                        <td><strong>{p.friendships}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <h2 className="section">Na fila</h2>
              {queue.length === 0 ? (
                <p className="muted">A fila acabou: sem enquete nova, o feed fica sem enquete.</p>
              ) : (
                <table className="table">
                  <thead><tr><th scope="col">Previsão</th><th scope="col">Pergunta</th><th scope="col">Opções</th><th scope="col">Ações</th></tr></thead>
                  <tbody>
                    {queue.map((p, i) => (
                      <tr key={p.id}>
                        <td>{dayLabel(p.day)}</td>
                        <td>{p.question}</td>
                        <td>{p.options.map((o) => o.label).join(', ')}</td>
                        <td>
                          <button type="button" className="btn btn--small" disabled={busy || i === 0} aria-label={`Subir “${p.question}”`} onClick={() => void move(p.id, 'up')}>↑</button>{' '}
                          <button type="button" className="btn btn--small" disabled={busy || i === queue.length - 1} aria-label={`Descer “${p.question}”`} onClick={() => void move(p.id, 'down')}>↓</button>{' '}
                          <button type="button" className="btn btn--small" onClick={() => setEditing(p)}>Editar</button>{' '}
                          <button type="button" className="btn btn--small btn--danger-quiet" onClick={() => setDialog({ title: 'Apagar enquete', description: `“${p.question}” sai da fila.`, confirmLabel: 'Apagar', danger: true, run: async () => setFresh(await api.deleteFeedPoll(p.id)) })}>Apagar</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <h2 className="section">Amizades que surgiram</h2>
              <p className="muted small">Pares que apareceram um para o outro numa enquete e passaram a se seguir em até 14 dias.</p>
              {d.friendships.recent.length === 0 ? (
                <p className="muted">Nenhuma ainda.</p>
              ) : (
                <table className="table">
                  <thead><tr><th scope="col">Quando</th><th scope="col">Pessoas</th><th scope="col">Enquete</th></tr></thead>
                  <tbody>
                    {d.friendships.recent.map((f) => (
                      <tr key={`${f.pollId}-${f.people.join('-')}`}>
                        <td>{formatDateTime(f.at)}</td>
                        <td><UserLink username={f.people[0]} /> e <UserLink username={f.people[1]} /></td>
                        <td>{f.question}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          );
        }}
      </Loadable>
      {editing ? <PollForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(undefined)} onSaved={setFresh} /> : null}
      {dialog ? <ActionDialog spec={dialog} onClose={() => setDialog(undefined)} onDone={() => undefined} /> : null}
    </>
  );
}
