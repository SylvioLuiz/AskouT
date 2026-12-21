import { useState } from 'react';
import { api } from '../api.ts';
import { useAsync } from '../hooks.ts';
import { CLAIM_LABEL, formatDateTime } from '../labels.ts';
import type { ClaimStatus, VenueSignup } from '../types.ts';
import { Badge, Loadable, Modal, PageHead, RecordCount, SortTh, Tabs } from '../ui.tsx';
import { Mono, RecordView } from '../record.tsx';
import type { RecordSection } from '../record.tsx';
import { sortRows, useSort } from '../sort.ts';

const tone = (s: ClaimStatus) => (s === 'APPROVED' ? 'ok' : s === 'REJECTED' ? 'bad' : 'warn');
const phoneLabel = (d: string) => (d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d);

function SignupDetail({ signup, onClose, onChanged }: { signup: VenueSignup; onClose: () => void; onChanged: () => void }) {
  const pending = signup.status === 'PENDING';
  const sections: RecordSection[] = [
    {
      title: 'Local',
      fields: [
        { label: 'Nome', value: signup.venueName },
        { label: 'Cidade', value: signup.city },
        { label: 'Endereço', value: signup.address },
        { label: 'Instagram', value: signup.instagram ? <a href={`https://instagram.com/${signup.instagram}`} target="_blank" rel="noopener noreferrer">@{signup.instagram}</a> : null },
      ],
    },
    {
      title: 'Contato',
      fields: [
        { label: 'Nome', value: signup.contactName },
        { label: 'E-mail', value: <a href={`mailto:${signup.email}`}>{signup.email}</a> },
        { label: 'Telefone', value: <a href={`https://wa.me/55${signup.phone}`} target="_blank" rel="noopener noreferrer">{phoneLabel(signup.phone)}</a> },
        { label: 'Mensagem', value: signup.message ? <span className="pre">{signup.message}</span> : null, wide: true },
      ],
    },
    {
      title: 'Inscrição',
      fields: [
        { label: 'Situação', value: <Badge tone={tone(signup.status)}>{CLAIM_LABEL[signup.status]}</Badge> },
        { label: 'Enviada em', value: formatDateTime(signup.createdAt) },
        { label: 'Decidida em', value: signup.reviewedAt ? formatDateTime(signup.reviewedAt) : null },
        { label: 'Nota da decisão', value: signup.reviewNote ? <span className="pre">{signup.reviewNote}</span> : null, wide: true },
        { label: 'ID', value: <Mono>{signup.id}</Mono> },
      ],
    },
  ];
  return (
    <Modal title={`Inscrição de ${signup.venueName}`} onClose={onClose} wide bare>
      <RecordView
        title={signup.venueName}
        subtitle={`${signup.city} · enviada pelo site em ${formatDateTime(signup.createdAt)}`}
        status={<Badge tone={tone(signup.status)}>{CLAIM_LABEL[signup.status]}</Badge>}
        sections={sections}
        actions={[
          {
            label: 'Recusar',
            danger: true,
            hidden: !pending,
            confirm: {
              title: 'Recusar inscrição',
              description: <p>A inscrição de {signup.venueName} sai da fila. A pessoa não recebe aviso automático.</p>,
              confirmLabel: 'Recusar',
              danger: true,
              noteLabel: 'Motivo (fica só na gestão)',
              noteRequired: true,
              run: (note) => api.reviewVenueSignup(signup.id, 'REJECTED', note),
            },
          },
          {
            label: 'Aprovar',
            hidden: !pending,
            confirm: {
              title: 'Aprovar inscrição',
              description: <p>Marca {signup.venueName} como aprovado. Depois, entre em contato com {signup.contactName} e cadastre o local em Locais (ou peça para a pessoa reivindicar pelo app).</p>,
              confirmLabel: 'Aprovar',
              noteLabel: 'Nota',
              run: (note) => api.reviewVenueSignup(signup.id, 'APPROVED', note),
            },
          },
        ]}
        onClose={onClose}
        onChanged={() => {
          onChanged();
          onClose();
        }}
      />
    </Modal>
  );
}

export function VenueSignupsPage() {
  const [status, setStatus] = useState<ClaimStatus>('PENDING');
  const [open, setOpen] = useState<VenueSignup>();
  const list = useAsync(() => api.venueSignups(status), [status]);
  const { sort, toggle } = useSort<'venue' | 'city' | 'createdAt'>();
  const counts = useAsync(() => api.stats().then((s) => ({ pending: s.pendingVenueSignups ?? 0 })), []);
  return (
    <>
      <PageHead title="Inscrições de bares" hint="Bares e casas que se inscreveram pelo formulário do site. Fale com o contato antes de aprovar." />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          { value: 'PENDING', label: 'Em análise', count: counts.data?.pending },
          { value: 'APPROVED', label: 'Aprovadas' },
          { value: 'REJECTED', label: 'Recusadas' },
        ]}
      />
      <Loadable state={list} empty={status === 'PENDING' ? 'Nenhuma inscrição em análise. 🎉' : 'Nada por aqui.'} isEmpty={(d) => d.length === 0}>
        {(rows) => (
          <table className="table">
            <thead>
              <tr>
                <SortTh label="Local" column="venue" sort={sort} onSort={toggle} />
                <SortTh label="Cidade" column="city" sort={sort} onSort={toggle} />
                <th>Contato</th>
                <SortTh label="Enviada em" column="createdAt" sort={sort} onSort={toggle} first="desc" />
                <th>Situação</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {sortRows(rows, sort, { venue: (r) => r.venueName, city: (r) => r.city, createdAt: (r) => Date.parse(r.createdAt) }).map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.venueName}</strong>
                    {r.instagram ? <div className="muted small">@{r.instagram}</div> : null}
                  </td>
                  <td>{r.city}</td>
                  <td>
                    {r.contactName}
                    <div className="muted small">{r.email} · {phoneLabel(r.phone)}</div>
                  </td>
                  <td>{formatDateTime(r.createdAt)}</td>
                  <td>
                    <Badge tone={tone(r.status)}>{CLAIM_LABEL[r.status]}</Badge>
                  </td>
                  <td className="right">
                    <button type="button" className="btn btn--small" onClick={() => setOpen(r)}>
                      {r.status === 'PENDING' ? 'Analisar' : 'Ver'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loadable>
      {list.data ? <RecordCount count={list.data.length} /> : null}
      {open ? <SignupDetail signup={open} onClose={() => setOpen(undefined)} onChanged={() => { list.reload(); counts.reload(); }} /> : null}
    </>
  );
}
