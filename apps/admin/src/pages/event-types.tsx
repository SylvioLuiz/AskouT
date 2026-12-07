import { useState } from 'react';
import { api, ApiError } from '../api.ts';
import { useAsync } from '../hooks.ts';
import type { EventType, EventTypeInput } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal, PageHead, RecordCount } from '../ui.tsx';
import { Mono, RecordView, TextInput, useRecordEditor } from '../record.tsx';
import type { RecordSection } from '../record.tsx';
import type { ActionSpec } from '../ui.tsx';
import { setEventKinds } from '../event-kinds.ts';
// Os desenhos são os mesmos do app (um arquivo só, para os dois mostrarem igual).
import { EVENT_TYPE_ICON_LABELS, eventTypeIconPaths } from '../../../web/src/lib/event-type-icons.ts';

const LABEL_MAX = 30;
/** Tipo de reserva: eventos sem tipo ficam nele, então não se desativa. */
const FALLBACK = 'OTHER';

export function EventTypeIcon({ icon, size = 22 }: { icon: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {eventTypeIconPaths(icon).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

type TypeDraft = { label: string; icon: string; active: boolean };

/** Um tipo de evento no padrão de detalhe: ver, editar (ou cadastrar um novo) com o mesmo salvar e cancelar. */
function TypeForm({ icons, initial, onClose, onSaved }: { icons: string[]; initial: EventType | null; onClose: () => void; onSaved: () => void }) {
  const editor = useRecordEditor<TypeDraft>({
    initial: { label: initial?.label ?? '', icon: initial?.icon ?? 'party', active: initial?.active ?? true },
    noteRequired: false,
    startEditing: initial === null,
    check: (d) => (d.label.trim() === '' ? { label: 'Informe o nome' } : {}),
    save: async (_changes, _note, d) => {
      const input: EventTypeInput = { label: d.label.trim(), icon: d.icon, active: d.active };
      const r = initial ? await api.updateEventType(initial.id, input) : await api.createEventType(input);
      setEventKinds(r.items);
    },
    onSaved: () => {
      onSaved();
      if (!initial) onClose();
    },
  });
  const d = editor.draft;
  const isFallback = initial?.id === FALLBACK;
  const sections: RecordSection[] = [
    {
      title: 'Tipo de evento',
      fields: [
        { label: 'Nome', value: <strong>{initial?.label}</strong>, input: <TextInput editor={editor} k="label" maxLength={LABEL_MAX} placeholder="Ex.: Festa" />, problem: editor.problems.label, hint: `${d.label.trim().length}/${LABEL_MAX}` },
        {
          label: 'Situação',
          value: initial ? <Badge tone={initial.active ? 'ok' : 'neutral'}>{initial.active ? 'Ativo' : 'Desativado'}</Badge> : null,
          input: (
            <span className="record__checks">
              <label className="check">
                <input type="checkbox" checked={d.active} disabled={isFallback} onChange={() => editor.set('active', !d.active)} /> Ativo{' '}
                <span className="muted small">{isFallback ? '(Outros fica sempre ativo: é o tipo dos eventos sem tipo)' : '(desativado some da criação e do filtro; quem já usa continua igual)'}</span>
              </label>
            </span>
          ),
          wide: true,
        },
        {
          label: 'Ícone',
          value: initial ? (
            <span className="extras__cellicon">
              <EventTypeIcon icon={initial.icon} /> {EVENT_TYPE_ICON_LABELS[initial.icon] ?? initial.icon}
            </span>
          ) : null,
          input: (
            <div className="extras__icons" role="radiogroup" aria-label="Ícone">
              {icons.map((key) => (
                <button key={key} type="button" role="radio" aria-checked={d.icon === key} className={`extras__iconbtn${d.icon === key ? ' extras__iconbtn--on' : ''}`} onClick={() => editor.set('icon', key)} title={EVENT_TYPE_ICON_LABELS[key] ?? key} aria-label={EVENT_TYPE_ICON_LABELS[key] ?? key}>
                  <EventTypeIcon icon={key} />
                </button>
              ))}
            </div>
          ),
          wide: true,
        },
        {
          label: 'No app',
          value: null,
          input: (
            <span className="extras__previewrow">
              <EventTypeIcon icon={d.icon} size={20} />
              <span>{d.label.trim() || 'Nome do tipo'}</span>
            </span>
          ),
          wide: true,
          hidden: !editor.editing,
        },
        { label: 'ID', value: initial ? <Mono>{initial.id}</Mono> : null, hidden: !initial },
      ],
    },
  ];
  return (
    <Modal title={initial ? initial.label : 'Novo tipo de evento'} onClose={onClose} wide bare>
      <RecordView title={initial ? initial.label : 'Novo tipo de evento'} subtitle="Tipo de evento" sections={sections} editor={editor} isNew={!initial} onClose={onClose} />
    </Modal>
  );
}

export function EventTypesPage() {
  const state = useAsync(() => api.eventTypes(), []);
  const [editing, setEditing] = useState<EventType | null | undefined>();
  const [action, setAction] = useState<ActionSpec>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  async function run(id: string, call: () => Promise<{ items: EventType[] }>) {
    setBusy(id);
    setError(undefined);
    try {
      setEventKinds((await call()).items);
      state.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setBusy(undefined);
    }
  }

  function toggle(x: EventType) {
    if (x.active) {
      setAction({
        title: `Desativar “${x.label}”`,
        description: <p>Some da criação, da edição e do filtro do Explorar. Os eventos que já são “{x.label}” continuam com o nome e o ícone. Dá para ativar de novo quando quiser.</p>,
        confirmLabel: 'Desativar',
        run: async () => setEventKinds((await api.updateEventType(x.id, { label: x.label, icon: x.icon, active: false })).items),
      });
    } else {
      void run(x.id, () => api.updateEventType(x.id, { label: x.label, icon: x.icon, active: true }));
    }
  }

  return (
    <>
      <PageHead title="Tipos de evento" hint="Os tipos que quem cria um evento escolhe (Show, Festa, Gastronomia...). O ícone aparece na capa do evento sem foto, e a ordem é a da lista no app e no filtro do Explorar.">
        <button type="button" className="btn btn--primary" onClick={() => setEditing(null)} disabled={!state.data}>
          Novo tipo
        </button>
      </PageHead>
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <Loadable state={state} empty="Nenhum tipo cadastrado." isEmpty={(d) => d.items.length === 0}>
        {(d) => (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Ordem</th>
                <th scope="col">Ícone</th>
                <th scope="col">Nome</th>
                <th scope="col">Situação</th>
                <th scope="col">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((x, i) => (
                <tr key={x.id} className={x.active ? undefined : 'muted'}>
                  <td className="nowrap">
                    <button type="button" className="btn btn--small" aria-label={`Subir ${x.label}`} disabled={i === 0 || busy !== undefined} onClick={() => void run(x.id, () => api.moveEventType(x.id, 'up'))}>
                      ↑
                    </button>{' '}
                    <button type="button" className="btn btn--small" aria-label={`Descer ${x.label}`} disabled={i === d.items.length - 1 || busy !== undefined} onClick={() => void run(x.id, () => api.moveEventType(x.id, 'down'))}>
                      ↓
                    </button>
                  </td>
                  <td>
                    <span className="extras__cellicon" title={EVENT_TYPE_ICON_LABELS[x.icon] ?? x.icon}>
                      <EventTypeIcon icon={x.icon} />
                    </span>
                  </td>
                  <td>
                    <strong>{x.label}</strong> <span className="muted small">{x.id}</span>
                  </td>
                  <td>
                    <Badge tone={x.active ? 'ok' : 'neutral'}>{x.active ? 'Ativo' : 'Desativado'}</Badge>
                  </td>
                  <td className="nowrap" style={{ textAlign: 'right' }}>
                    <button type="button" className="btn btn--small" onClick={() => setEditing(x)}>
                      Detalhes
                    </button>{' '}
                    {x.id === FALLBACK ? null : (
                      <button type="button" className={`btn btn--small${x.active ? ' btn--danger-quiet' : ''}`} disabled={busy !== undefined} onClick={() => toggle(x)}>
                        {x.active ? 'Desativar' : 'Ativar'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loadable>
      {state.data ? <RecordCount count={state.data.items.length} /> : null}
      <p className="muted small">Tipo não se apaga, só se desativa: os eventos guardam o tipo. Renomear ou trocar o ícone vale também para os eventos já criados. Cada mudança fica na Auditoria.</p>
      {editing !== undefined && state.data ? <TypeForm icons={state.data.icons} initial={editing} onClose={() => setEditing(undefined)} onSaved={state.reload} /> : null}
      {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={state.reload} /> : null}
    </>
  );
}
