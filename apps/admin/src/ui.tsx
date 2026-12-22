import { PAGE_SIZES, pageWindow, setPageSize, usePageSize } from './page-size.ts';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ApiError } from './api.ts';
import type { Async } from './hooks.ts';
import type { Sort } from './sort.ts';

/** Avisa o menu lateral para atualizar os contadores depois de uma decisão. */
export const CHANGED_EVENT = 'askout-admin-changed';

export function PageHead({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <header className="pagehead">
      <div>
        <h1>{title}</h1>
        {hint ? <p className="muted">{hint}</p> : null}
      </div>
      {children ? <div className="pagehead__actions">{children}</div> : null}
    </header>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'admin'; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <input className="search" type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} maxLength={80} />
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number; quiet?: boolean }[] }) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'tab tab--on' : 'tab'} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && o.count > 0 ? <span className={o.quiet ? 'tab__count tab__count--quiet' : 'tab__count'}>{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * Rodapé das tabelas paginadas: "Mostrando X–Y de N registros", escolha de quantos registros por página (vale para todas as
 * tabelas) e os botões de página. O tamanho fica guardado no navegador (ver page-size.ts).
 */
export function Pager({ offset, limit, hasMore, total, onChange }: { offset: number; limit: number; hasMore: boolean; total?: number; onChange: (offset: number) => void }) {
  const size = usePageSize();
  const first = offset + 1;
  const last = total === undefined ? offset + limit : Math.min(offset + limit, total);
  return (
    <div className="pager">
      <span className="muted pager__count" aria-live="polite">
        {total === undefined ? `${first}–${last}` : total === 0 ? 'Nenhum registro' : `Mostrando ${first}–${last} de ${total} ${total === 1 ? 'registro' : 'registros'}`}
      </span>
      <label className="pager__size">
        <span className="muted">Registros por página</span>
        <select
          value={size}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            onChange(0);
          }}
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {offset === 0 && !hasMore ? null : total === undefined ? (
        <span className="pager__nav">
          <button type="button" className="btn" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
            Anteriores
          </button>
          <button type="button" className="btn" disabled={!hasMore} onClick={() => onChange(offset + limit)}>
            Próximos
          </button>
        </span>
      ) : (
        <PageNumbers current={Math.floor(offset / limit) + 1} pages={Math.max(1, Math.ceil(total / limit))} onGo={(page) => onChange((page - 1) * limit)} />
      )}
    </div>
  );
}

/** Navegação por páginas: início, anterior, números clicáveis, próxima e fim. Serve de 1 a centenas de páginas. */
export function PageNumbers({ current, pages, onGo }: { current: number; pages: number; onGo: (page: number) => void }) {
  return (
    <nav className="pager__nav pager__pages" aria-label="Páginas">
      <button type="button" className="btn" disabled={current === 1} onClick={() => onGo(1)} aria-label="Primeira página" title="Primeira página">
        «
      </button>
      <button type="button" className="btn" disabled={current === 1} onClick={() => onGo(current - 1)} aria-label="Página anterior" title="Página anterior">
        ‹
      </button>
      {pageWindow(current, pages).map((p, i) =>
        p === '…' ? (
          <span key={`gap${i}`} className="muted pager__gap" aria-hidden="true">
            …
          </span>
        ) : (
          <button key={p} type="button" className={p === current ? 'btn btn--primary pager__current' : 'btn'} aria-current={p === current ? 'page' : undefined} aria-label={`Página ${p}`} onClick={() => onGo(p)}>
            {p}
          </button>
        ),
      )}
      <button type="button" className="btn" disabled={current === pages} onClick={() => onGo(current + 1)} aria-label="Próxima página" title="Próxima página">
        ›
      </button>
      <button type="button" className="btn" disabled={current === pages} onClick={() => onGo(pages)} aria-label="Última página" title="Última página">
        »
      </button>
    </nav>
  );
}

/** Rodapé das tabelas que mostram tudo de uma vez (sem páginas): só o total. */
export function RecordCount({ count }: { count: number }) {
  return (
    <p className="muted pager__count recordcount" aria-live="polite">
      {count === 0 ? 'Nenhum registro' : `Total: ${count} ${count === 1 ? 'registro' : 'registros'}`}
    </p>
  );
}

/** Estado de uma lista: carregando, erro (com tentar de novo) ou vazio. Mostra os filhos quando há dados. */
export function Loadable<T>({ state, empty, isEmpty, children }: { state: Async<T>; empty: string; isEmpty: (data: T) => boolean; children: (data: T) => ReactNode }) {
  if (state.data === undefined) {
    if (state.error) {
      return (
        <div className="state" role="alert">
          <p>{state.error}</p>
          <button type="button" className="btn" onClick={state.reload}>
            Tentar de novo
          </button>
        </div>
      );
    }
    return <div className="state muted">Carregando…</div>;
  }
  return (
    <div className={state.loading ? 'is-loading' : undefined}>
      {state.error ? (
        <p className="notice notice--bad" role="alert">
          {state.error}
        </p>
      ) : null}
      {isEmpty(state.data) ? <div className="state muted">{empty}</div> : children(state.data)}
    </div>
  );
}

/**
 * Celular: arrastar a folha para baixo pelo topo (tracinho e título) fecha a janela, como nos apps.
 * Só vale com a folha no começo da rolagem, para não brigar com a rolagem do conteúdo.
 */
function useSwipeToClose(box: RefObject<HTMLDivElement | null>, onClose: () => void) {
  useEffect(() => {
    const el = box.current;
    if (!el || !window.matchMedia('(max-width: 899px)').matches) return;
    let startY = 0;
    let dy = 0;
    let dragging = false;
    const start = (e: TouchEvent) => {
      const top = el.getBoundingClientRect().top;
      const touch = e.touches[0];
      if (el.scrollTop > 0 || e.touches.length !== 1 || !touch || touch.clientY - top > 64) return;
      if ((e.target as HTMLElement).closest('input, textarea, select, button, a')) return;
      dragging = true;
      startY = touch.clientY;
      dy = 0;
      el.style.transition = 'none';
    };
    const move = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!dragging || !touch) return;
      dy = Math.max(0, touch.clientY - startY);
      el.style.transform = dy ? `translateY(${dy}px)` : '';
      if (dy > 0) e.preventDefault();
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      el.style.transition = '';
      el.style.transform = '';
      if (dy > 110) onClose();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [box, onClose]);
}

/** Modais abertos, do mais antigo ao mais novo: o Esc fecha só o de cima (o detalhe abre a confirmação por cima dele). */
const openModals: symbol[] = [];

/** `bare`: o título fica só para leitores de tela (o conteúdo tem o próprio cabeçalho, como no RecordView). */
export function Modal({ title, onClose, children, wide, bare }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; bare?: boolean }) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const me = Symbol('modal');
    openModals.push(me);
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openModals[openModals.length - 1] === me) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(me), 1);
      previous?.focus?.();
    };
  }, [onClose]);
  useSwipeToClose(box, onClose);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? 'modal modal--wide' : 'modal'} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={box}>
        {/* No celular a janela vira folha que sobe de baixo: o tracinho indica isso (arrastar para baixo fecha) e o X fecha sem precisar achar o Cancelar. */}
        <span className="modal__grabber" aria-hidden="true" />
        <button type="button" className="iconbtn modal__close" aria-label="Fechar" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <h2 id={titleId} className={bare ? 'visually-hidden' : 'modal__title'}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

export interface ActionSpec {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  noteLabel?: string;
  noteRequired?: boolean;
  /** Pede também uma data (AAAA-MM-DD), com valor inicial opcional. */
  dateLabel?: string;
  dateInitial?: string;
  /** Pede para escolher uma opção (ex.: o local que fica); a escolha chega como terceiro argumento de `run`. */
  choiceLabel?: string;
  choices?: { value: string; label: string }[];
  /** @usuário de quem denunciou: mostra o campo da resposta que vai para o app dessa pessoa (chega como quarto argumento de `run`). */
  replyTo?: string;
  /** Respostas prontas para escolher (a primeira já vem preenchida). */
  replyTemplates?: { label: string; text: string }[];
  /** Pede um texto curto (ex.: @usuário); chega como quinto argumento de `run`. Obrigatório quando presente. */
  textLabel?: string;
  textPlaceholder?: string;
  textHint?: string;
  run: (note: string, date: string, choice: string, reply: string, text: string) => Promise<unknown>;
}

/** Confirma uma ação da gestão, com motivo opcional ou obrigatório. Os motivos ficam na auditoria. */
export function ActionDialog({ spec, onClose, onDone }: { spec: ActionSpec; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [reply, setReply] = useState(spec.replyTemplates?.[0]?.text ?? '');
  const replyId = useId();
  const [date, setDate] = useState(spec.dateInitial ?? '');
  const [choice, setChoice] = useState('');
  const choiceId = useId();
  const [text, setText] = useState('');
  const textId = useId();
  const dateId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const noteId = useId();
  const missing = (spec.noteRequired === true && note.trim() === '') || (spec.dateLabel !== undefined && date === '') || (spec.choiceLabel !== undefined && choice === '') || (spec.textLabel !== undefined && text.trim() === '');

  async function confirm() {
    if (missing || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await spec.run(note.trim(), date, choice, reply.trim(), text.trim());
      window.dispatchEvent(new Event(CHANGED_EVENT));
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');
      setBusy(false);
    }
  }

  return (
    <Modal title={spec.title} onClose={onClose}>
      {spec.description ? <div className="modal__body">{spec.description}</div> : null}
      {spec.choiceLabel ? (
        <div className="field">
          <label htmlFor={choiceId}>{spec.choiceLabel}</label>
          {spec.choices && spec.choices.length > 0 ? (
            <select id={choiceId} value={choice} onChange={(e) => setChoice(e.target.value)} autoFocus>
              <option value="">Escolha…</option>
              {spec.choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          ) : (
            <p className="muted small">Nenhum outro local na lista. Busque pelo nome para o outro aparecer junto e tente de novo.</p>
          )}
        </div>
      ) : null}
      {spec.textLabel ? (
        <div className="field">
          <label htmlFor={textId}>{spec.textLabel}</label>
          <input id={textId} type="text" maxLength={60} value={text} placeholder={spec.textPlaceholder} onChange={(e) => setText(e.target.value)} autoFocus autoComplete="off" />
          {spec.textHint ? <span className="muted small">{spec.textHint}</span> : null}
        </div>
      ) : null}
      {spec.dateLabel ? (
        <div className="field">
          <label htmlFor={dateId}>{spec.dateLabel}</label>
          <input id={dateId} type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} autoFocus />
        </div>
      ) : null}
      {spec.noteLabel ? (
        <div className="field">
          <label htmlFor={noteId}>
            {spec.noteLabel}
            {spec.noteRequired ? '' : ' (opcional)'}
          </label>
          <textarea id={noteId} rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          <span className="muted small">{note.length}/300 · fica registrado na auditoria</span>
        </div>
      ) : null}
      {spec.replyTo !== undefined ? (
        <div className="field">
          <label htmlFor={replyId}>Resposta para @{spec.replyTo} (opcional)</label>
          {spec.replyTemplates && spec.replyTemplates.length > 0 ? (
            <div className="chips" role="group" aria-label="Respostas prontas">
              {spec.replyTemplates.map((tpl) => (
                <button key={tpl.label} type="button" className={reply === tpl.text ? 'btn btn--small btn--primary' : 'btn btn--small'} onClick={() => setReply(tpl.text)}>
                  {tpl.label}
                </button>
              ))}
              <button type="button" className="btn btn--small" onClick={() => setReply('')}>
                Sem resposta
              </button>
            </div>
          ) : null}
          <textarea id={replyId} rows={3} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Ex.: Obrigado por avisar! Analisamos e removemos o conteúdo." />
          <span className="muted small">{reply.length}/1000 · aparece no app de quem denunciou (aviso e Suas denúncias). A nota acima continua interna.</span>
        </div>
      ) : null}
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="modal__actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className={spec.danger ? 'btn btn--danger' : 'btn btn--primary'} onClick={confirm} disabled={missing || busy} aria-busy={busy || undefined}>
          {busy ? 'Aguarde…' : spec.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function UserLink({ username }: { username: string }) {
  return <span className="handle">@{username}</span>;
}

/**
 * Cabeçalho de coluna que ordena a tabela: clicar alterna entre crescente, decrescente e a ordem de sempre.
 * `first` é a direção do primeiro clique (datas e números começam do maior).
 */
export function SortTh<K extends string>({ label, column, sort, onSort, first = 'asc', className }: {
  label: string;
  column: K;
  sort: Sort<K> | undefined;
  onSort: (column: K, first: 'asc' | 'desc') => void;
  first?: 'asc' | 'desc';
  className?: string;
}) {
  const on = sort?.key === column ? sort.dir : undefined;
  const next = on === undefined ? first : on === first ? (first === 'asc' ? 'desc' : 'asc') : undefined;
  const hint = next === undefined ? 'voltar à ordem padrão' : next === 'asc' ? 'ordenar em ordem crescente' : 'ordenar em ordem decrescente';
  return (
    <th scope="col" className={className} aria-sort={on === 'asc' ? 'ascending' : on === 'desc' ? 'descending' : undefined}>
      <button type="button" className={on ? 'sortbtn sortbtn--on' : 'sortbtn'} onClick={() => onSort(column, first)} title={`${label}: ${hint}`}>
        {label}
        <span className="sortbtn__icon" aria-hidden="true">{on === 'asc' ? '▲' : on === 'desc' ? '▼' : '↕'}</span>
      </button>
    </th>
  );
}
