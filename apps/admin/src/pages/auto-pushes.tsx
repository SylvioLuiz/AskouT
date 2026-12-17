import { useState } from 'react';
import { api } from '../api.ts';
import { useAsync, useDebounced } from '../hooks.ts';
import { NOTIFICATION_TYPE_LABEL, formatDateTime } from '../labels.ts';
import { Badge, Loadable, Modal, PageHead, Pager, SearchBox } from '../ui.tsx';
import { Mono, PersonLink, useReloadOnChange } from '../record.tsx';
import type { AutoPushFilter, AutoPushRow, AutoPushStatus } from '../types.ts';

const STATUS: Record<AutoPushStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' | 'info'; hint: string }> = {
  SENT: { label: 'Entregue', tone: 'ok', hint: 'Chegou a todos os aparelhos da pessoa' },
  PARTIAL: { label: 'Entregue em parte', tone: 'warn', hint: 'Chegou a alguns aparelhos; outros falharam ou não valem mais' },
  FAILED: { label: 'Falhou', tone: 'bad', hint: 'Não chegou a nenhum aparelho' },
  NO_DEVICE: { label: 'Sem aparelho', tone: 'neutral', hint: 'A pessoa não tem aparelho com os avisos ligados: ficou só no sino do app' },
  MUTED: { label: 'Silenciada', tone: 'info', hint: 'A pessoa silenciou esse tipo de aviso: ficou só no sino do app' },
};

const PLATFORM = { IOS: 'iPhone', ANDROID: 'Android', WEB: 'Navegador' } as const;
const RESULT = { SENT: { label: 'Entregue', tone: 'ok' }, GONE: { label: 'App desinstalado / token vencido', tone: 'warn' }, FAILED: { label: 'Falhou', tone: 'bad' } } as const;

const typeLabel = (t: string) => NOTIFICATION_TYPE_LABEL[t] ?? t;

const ENCRYPTED_HINT = 'O texto das conversas é privado: fica criptografado e não aparece na gestão.';

/** Aparelhos em uma linha: "iPhone ✓, Samsung SM-S918B ✗". */
function DevicesInline({ row }: { row: AutoPushRow }) {
  if (row.deliveries.length === 0) return <span className="muted">—</span>;
  return (
    <>
      {row.deliveries.map((d, i) => (
        <div key={i} className="small">
          {d.device ?? PLATFORM[d.platform]}{' '}
          <Badge tone={RESULT[d.result].tone}>{d.result === 'SENT' ? '✓' : d.result === 'GONE' ? 'vencido' : '✗'}</Badge>
        </div>
      ))}
    </>
  );
}

function AutoPushDetail({ row, onClose, onPerson }: { row: AutoPushRow; onClose: () => void; onPerson: (userId: string) => void }) {
  const s = STATUS[row.status];
  return (
    <Modal title="Notificação automática" onClose={onClose} wide>
      <p>
        <Badge tone={s.tone}>{s.label}</Badge> {typeLabel(row.type)} · {formatDateTime(row.createdAt)}
      </p>
      <p className="muted small">{s.hint}</p>
      {row.encrypted ? (
        <>
          <h3>🔒 Mensagem de conversa</h3>
          <p className="muted">{ENCRYPTED_HINT}</p>
        </>
      ) : (
        <>
          <h3>{row.title}</h3>
          <p>{row.body}</p>
        </>
      )}
      <p className="muted small">
        Abre {row.url} · para {row.user ? <PersonLink id={row.user.id} username={row.user.username} /> : 'conta apagada'}
        {row.user ? (
          <>
            {' '}
            · <button type="button" className="linkbtn small" onClick={() => onPerson(row.user!.id)}>Todas desta pessoa</button>
          </>
        ) : null}
      </p>
      <h3>Aparelhos ({row.deliveries.filter((d) => d.result === 'SENT').length} de {row.deliveries.length} entregues)</h3>
      {row.deliveries.length === 0 ? (
        <p className="muted">Nenhum aparelho recebeu o push.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Aparelho</th>
              <th>Sistema</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {row.deliveries.map((d, i) => (
              <tr key={i}>
                <td>
                  {d.device ?? <span className="muted">sem nome</span>} <span className="muted small">…{d.tokenTail}</span>
                </td>
                <td>{PLATFORM[d.platform]}</td>
                <td>
                  <Badge tone={RESULT[d.result].tone}>{RESULT[d.result].label}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">
        “Entregue” é o aceite da Apple/Google/navegador; se a pessoa desligou os avisos no sistema, o aparelho recebe mas não mostra. ID <Mono>{row.id}</Mono>
      </p>
    </Modal>
  );
}

const EMPTY: AutoPushFilter = {};

/**
 * Notificações automáticas: tudo o que o próprio sistema mandou (mensagens, convites, lembretes, curtidas…), para
 * quem, a situação do envio e quais aparelhos receberam. Só leitura; fica guardado por 90 dias.
 */
export function AutoPushesPage() {
  const [offset, setOffset] = useState(0);
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<AutoPushFilter>(EMPTY);
  const [open, setOpen] = useState<AutoPushRow>();
  const q = useDebounced(text.trim());
  const full: AutoPushFilter = { ...filter, ...(q ? { q } : {}) };
  const list = useAsync(() => api.autoPushes(offset, full), [offset, JSON.stringify(full)]);
  useReloadOnChange(list.reload);
  const change = (patch: AutoPushFilter) => {
    setFilter((f) => ({ ...f, ...patch }));
    setOffset(0);
  };
  const filtered = q !== '' || Object.values(filter).some((v) => v !== undefined && v !== '');
  return (
    <>
      <PageHead title="Notificações automáticas" hint="O que o próprio sistema mandou (mensagens, convites, lembretes, curtidas…): para quem, a situação do envio e quais aparelhos receberam. O texto das conversas fica criptografado e não aparece aqui. Fica guardado por 90 dias.">
        <SearchBox value={text} onChange={(v) => { setText(v); setOffset(0); }} placeholder="Buscar texto ou @pessoa…" label="Buscar notificação" />
      </PageHead>
      <div className="audit-filters">
        <select className="select" aria-label="Situação" value={filter.status ?? ''} onChange={(e) => change({ status: (e.target.value || undefined) as AutoPushStatus | undefined })}>
          <option value="">Qualquer situação</option>
          {(Object.keys(STATUS) as AutoPushStatus[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
        </select>
        <select className="select" aria-label="Tipo" value={filter.type ?? ''} onChange={(e) => change({ type: e.target.value || undefined })}>
          <option value="">Qualquer tipo</option>
          {Object.entries(NOTIFICATION_TYPE_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <label className="audit-date">
          <span className="muted small">De</span>
          <input className="select" type="date" value={filter.from ?? ''} max={filter.to} onChange={(e) => change({ from: e.target.value || undefined })} />
        </label>
        <label className="audit-date">
          <span className="muted small">Até</span>
          <input className="select" type="date" value={filter.to ?? ''} min={filter.from} onChange={(e) => change({ to: e.target.value || undefined })} />
        </label>
        {filter.userId ? <Badge tone="info">Pessoa: <Mono>{filter.userId.slice(0, 8)}</Mono></Badge> : null}
        {filtered ? (
          <button type="button" className="linkbtn small" onClick={() => { setFilter(EMPTY); setText(''); setOffset(0); }}>Limpar filtros</button>
        ) : null}
      </div>
      <Loadable state={list} empty={filtered ? 'Nada encontrado com esses filtros.' : 'Nenhuma notificação automática registrada ainda.'} isEmpty={(d) => d.items.length === 0}>
        {(page) => (
          <>
            <table className="table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Para quem</th>
                  <th>Tipo</th>
                  <th>Notificação</th>
                  <th>Situação</th>
                  <th>Aparelhos</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button type="button" className="linkbtn" onClick={() => setOpen(r)} aria-label="Ver a notificação">
                        {formatDateTime(r.createdAt)}
                      </button>
                    </td>
                    <td>{r.user ? <PersonLink id={r.user.id} username={r.user.username} /> : <span className="muted">conta apagada</span>}</td>
                    <td>{typeLabel(r.type)}</td>
                    <td>
                      {r.encrypted ? (
                        <span className="muted" title={ENCRYPTED_HINT}>🔒 Mensagem criptografada</span>
                      ) : (
                        <>
                          <strong>{r.title}</strong>
                          <div className="muted small clip">{r.body}</div>
                        </>
                      )}
                    </td>
                    <td>
                      <span title={STATUS[r.status].hint}>
                        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                      </span>
                    </td>
                    <td>
                      <DevicesInline row={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager offset={page.offset} limit={page.limit} hasMore={page.hasMore} total={page.total} onChange={setOffset} />
          </>
        )}
      </Loadable>
      {open ? (
        <AutoPushDetail
          row={open}
          onClose={() => setOpen(undefined)}
          onPerson={(userId) => {
            setFilter({ userId });
            setText('');
            setOffset(0);
            setOpen(undefined);
          }}
        />
      ) : null}
    </>
  );
}
