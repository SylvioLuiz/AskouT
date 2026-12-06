import { useId, useState } from 'react';
import { ApiError, api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { formatDateTime } from '../labels.ts';
import type { JudicialExportInput, JudicialExportResult, JudicialOverview, JudicialScope } from '../types.ts';
import { ActionDialog, Badge, Loadable, Modal } from '../ui.tsx';
import type { ActionSpec } from '../ui.tsx';
import { AuditTrail } from './audit.tsx';

/** Baixa o .zip que a API devolveu em base64. */
function download(result: JudicialExportResult): void {
  const bin = atob(result.zipBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function legalHoldAction(userId: string, label: string, on: boolean): ActionSpec {
  return on
    ? {
        title: `Ligar retenção legal de ${label}`,
        description: (
          <>
            <p>Enquanto estiver ligada, nada desta conta se perde: os registros de acesso não expiram, mensagens apagadas (por ela ou por quem conversa com ela) ficam guardadas e, se a pessoa apagar a conta, uma cópia completa fica preservada para a Justiça.</p>
            <p>A pessoa não é avisada. Use só com ordem ou pedido formal (Marco Civil, art. 15, §2º, ou ordem judicial).</p>
          </>
        ),
        confirmLabel: 'Ligar retenção',
        danger: true,
        noteLabel: 'Processo, ofício ou motivo',
        noteRequired: true,
        run: (note) => api.setLegalHold(userId, true, note),
      }
    : {
        title: `Desligar retenção legal de ${label}`,
        description: <p>Os dados voltam a seguir os prazos normais (registros de acesso expiram depois do prazo, conta apagada some de vez). Cópias já preservadas continuam guardadas.</p>,
        confirmLabel: 'Desligar retenção',
        noteLabel: 'Motivo (ex.: processo encerrado)',
        noteRequired: true,
        run: (note) => api.setLegalHold(userId, false, note),
      };
}

/** Seção "Proteção judicial" no detalhe da pessoa. */
export function JudicialSection({ userId, label }: { userId: string; label: string }) {
  const state = useAsync(() => api.judicial(userId), [userId]);
  const [exporting, setExporting] = useState<JudicialOverview>();
  const [action, setAction] = useState<ActionSpec>();
  return (
    <Loadable state={state} empty="" isEmpty={() => false}>
      {(o) => (
        <div className="judicial">
          <dl className="record__grid">
            <div className="record__field">
              <dt>Retenção legal</dt>
              <dd>
                {o.legalHold ? (
                  <>
                    <Badge tone="bad">Ligada</Badge> desde {formatDateTime(o.legalHold.since)}
                    {o.legalHold.byUsername ? ` por ${o.legalHold.byUsername}` : ''}
                    <div className="muted small">{o.legalHold.reason}</div>
                  </>
                ) : (
                  <Badge>Desligada</Badge>
                )}
              </dd>
            </div>
            <div className="record__field">
              <dt>Registros de acesso (IP, data e hora)</dt>
              <dd>
                {o.accessLogs.count === 0 ? 'Nenhum ainda' : `${o.accessLogs.count} · de ${formatDateTime(o.accessLogs.oldest!)} a ${formatDateTime(o.accessLogs.newest!)}`}
                <div className="muted small">Guardados por {o.accessLogs.retentionDays} dias (Marco Civil, art. 15: mínimo de 6 meses); com retenção legal, não expiram.</div>
              </dd>
            </div>
            {o.preservedMessages > 0 ? (
              <div className="record__field">
                <dt>Cópias preservadas</dt>
                <dd>{o.preservedMessages} (mensagens apagadas ou de contas apagadas)</dd>
              </div>
            ) : null}
          </dl>
          <p>
            <button type="button" className="btn btn--primary" onClick={() => setExporting(o)}>
              Exportação judicial
            </button>{' '}
            <button type="button" className={o.legalHold ? 'btn' : 'btn btn--danger-quiet'} onClick={() => setAction(legalHoldAction(userId, label, !o.legalHold))}>
              {o.legalHold ? 'Desligar retenção legal' : 'Ligar retenção legal'}
            </button>
          </p>
          <p className="muted small">Só administradores. Cada exportação fica na auditoria com quem gerou, o processo, o motivo e o SHA-256 do pacote. Antes de enviar, confira com o jurídico.</p>
          <h4>Exportações e retenções desta conta</h4>
          <AuditTrail filter={{ targetId: userId, action: 'JUDICIAL_EXPORT' }} empty="Nenhuma exportação judicial." />
          {exporting ? <JudicialExportDialog userId={userId} label={label} overview={exporting} onClose={() => setExporting(undefined)} onDone={state.reload} /> : null}
          {action ? <ActionDialog spec={action} onClose={() => setAction(undefined)} onDone={state.reload} /> : null}
        </div>
      )}
    </Loadable>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

export function JudicialExportDialog({ userId, label, overview, onClose, onDone }: { userId: string; label: string; overview: Pick<JudicialOverview, 'scopes' | 'accountDeleted'>; onClose: () => void; onDone?: () => void }) {
  const base = useId();
  const [form, setForm] = useState<JudicialExportInput>({ caseNumber: '', court: '', authority: '', documentRef: '', legalBasis: '', reason: '', from: '', to: today(), scopes: overview.scopes.map((s) => s.value) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [result, setResult] = useState<JudicialExportResult>();
  const set = <K extends keyof JudicialExportInput>(k: K, v: JudicialExportInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (s: JudicialScope) => set('scopes', form.scopes.includes(s) ? form.scopes.filter((x) => x !== s) : [...form.scopes, s]);
  const missing = !form.caseNumber.trim() || !form.court.trim() || !form.reason.trim() || !form.from || !form.to || form.scopes.length === 0;

  async function run() {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      const r = await api.judicialExport(userId, form);
      download(r);
      setResult(r);
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não deu para gerar o pacote.');
      if (e instanceof ApiError && e.fields) setFields(e.fields);
    } finally {
      setBusy(false);
    }
  }

  const text = (k: 'caseNumber' | 'court' | 'authority' | 'documentRef' | 'legalBasis', labelText: string, placeholder: string, required = false, max = 200) => (
    <div className="field">
      <label htmlFor={`${base}-${k}`}>
        {labelText}
        {required ? '' : ' (opcional)'}
      </label>
      <input id={`${base}-${k}`} value={form[k] ?? ''} maxLength={max} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
      {fields[k] ? <span className="alert small">{fields[k]}</span> : null}
    </div>
  );

  if (result) {
    return (
      <Modal title={`Pacote gerado: ${label}`} onClose={onClose} wide>
        <div className="modal__body">
          <p>
            O download de <strong>{result.filename}</strong> começou ({Math.max(1, Math.round(result.bytes / 1024))} KB). A exportação ficou registrada na auditoria.
          </p>
          <p>
            SHA-256 do pacote: <code className="mono">{result.sha256}</code>
          </p>
          <p className="muted small">Informe esse código no ofício de resposta: qualquer um pode recalcular o SHA-256 do .zip e conferir que não foi alterado.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {result.files.map((f) => (
                <tr key={f.name}>
                  <td>{f.name}</td>
                  <td>
                    <code className="mono small">{f.sha256}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="modal__actions">
          <button type="button" className="btn" onClick={() => download(result)}>
            Baixar de novo
          </button>
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Concluir
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Exportação judicial: ${label}`} onClose={onClose} wide>
      <div className="modal__body">
        <p>Gera um .zip com relatório em PDF, os dados em JSON e CSV e um manifesto com o SHA-256 de cada arquivo. Exporte só o que a ordem pede (período e tipo de dado).</p>
        {overview.accountDeleted ? <p className="notice">A pessoa apagou a conta; os dados vêm da cópia preservada pela retenção legal.</p> : null}
      </div>
      {text('caseNumber', 'Número do processo', '0000000-00.0000.0.00.0000', true, 80)}
      {text('court', 'Juízo / vara', 'Ex.: 1ª Vara Criminal da Comarca de São Paulo', true)}
      {text('authority', 'Autoridade requisitante', 'Ex.: Juiz(a) de Direito, Delegado(a), Ministério Público')}
      {text('documentRef', 'Ofício ou mandado', 'Ex.: Ofício nº 123/2026', false, 120)}
      {text('legalBasis', 'Fundamento legal citado na ordem', 'Ex.: Lei 12.965/2014, arts. 10, 15 e 22', false, 300)}
      <div className="field">
        <span className="field__label"><strong>Período solicitado (horário de Brasília)</strong></span>
        <span>
          <input aria-label="De" type="date" value={form.from} max={form.to || today()} onChange={(e) => set('from', e.target.value)} /> até{' '}
          <input aria-label="Até" type="date" value={form.to} max={today()} onChange={(e) => set('to', e.target.value)} />
        </span>
        {fields['from'] || fields['to'] ? <span className="alert small">{fields['from'] ?? fields['to']}</span> : null}
      </div>
      <fieldset className="field">
        <legend>O que a ordem pede</legend>
        {overview.scopes.map((s) => (
          <label key={s.value} className="check">
            <input type="checkbox" checked={form.scopes.includes(s.value)} onChange={() => toggle(s.value)} /> {s.label}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${base}-reason`}>O que a ordem determina (fica na auditoria)</label>
        <textarea id={`${base}-reason`} rows={3} maxLength={400} value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder="Ex.: Fornecer conversas e registros de acesso da conta entre março e maio." />
      </div>
      {error ? (
        <p className="notice notice--bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="modal__actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className="btn btn--primary" onClick={run} disabled={missing || busy} aria-busy={busy || undefined}>
          {busy ? 'Gerando…' : 'Gerar e baixar pacote'}
        </button>
      </div>
    </Modal>
  );
}

/** Contas apagadas pela própria pessoa que ficaram guardadas pela retenção legal (não aparecem mais na lista de pessoas). */
export function PreservedAccountsDialog({ onClose }: { onClose: () => void }) {
  const list = useAsync(() => api.preservedAccounts(), []);
  const [exporting, setExporting] = useState<{ userId: string; label: string }>();
  const scopes = useAsync(() => (exporting ? api.judicial(exporting.userId) : Promise.resolve(undefined)), [exporting?.userId]);
  return (
    <Modal title="Contas apagadas preservadas" onClose={onClose} wide>
      <div className="modal__body">
        <p className="muted">Pessoas sob retenção legal que apagaram a conta. Os dados ficaram guardados e continuam exportáveis para a Justiça.</p>
      </div>
      <Loadable state={list} empty="Nenhuma conta preservada." isEmpty={(d) => d.length === 0}>
        {(rows) => (
          <table className="table">
            <thead>
              <tr>
                <th>Conta</th>
                <th>Apagada em</th>
                <th>Retenção</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td>
                    <strong>{r.label ?? r.userId}</strong> <span className="muted small mono">{r.userId}</span>
                  </td>
                  <td>{formatDateTime(r.deletedAt)}</td>
                  <td>{r.legalHold ? <Badge tone="bad">Ligada</Badge> : <Badge>Desligada</Badge>}</td>
                  <td className="right">
                    <button type="button" className="btn btn--small" onClick={() => setExporting({ userId: r.userId, label: r.label ?? r.userId })}>
                      Exportação judicial
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loadable>
      <div className="modal__actions">
        <button type="button" className="btn" onClick={onClose}>
          Fechar
        </button>
      </div>
      {exporting && scopes.data ? <JudicialExportDialog userId={exporting.userId} label={exporting.label} overview={scopes.data} onClose={() => setExporting(undefined)} /> : null}
    </Modal>
  );
}
