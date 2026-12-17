import { useState } from 'react';
import { Button, ErrorState, Field, Loading, Notice, PageHead, PageHeadSkeleton } from '../components/ui.tsx';
import { api } from '../client.ts';
import { useAsync, useTitle } from '../hooks.ts';
import { toApiError } from '../lib/errors.ts';
import { parseLimitInput, parsePriceInput, staffPaymentLabel, ticketStatusLabel } from '../lib/cloakroom.ts';
import type { CloakroomPanel, CloakroomPriceMode, CloakroomStaffTicket } from '../lib/cloakroom.ts';
import { t } from '../lib/i18n/index.ts';
import { XIcon } from '../components/icons.tsx';

type BagRow = { name: string; price: string };
const DEFAULT_BAGS: BagRow[] = [{ name: 'P', price: '' }, { name: 'M', price: '' }, { name: 'G', price: '' }];
const MODES: { mode: CloakroomPriceMode; label: string }[] = [
  { mode: 'ITEM', label: t('Por item') },
  { mode: 'PERSON', label: t('Por pessoa') },
  { mode: 'BAG', label: t('Por tamanho de saco') },
];

function centsToInput(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2).replace('.', ',');
}

/** Painel de quem organiza: liga a chapelaria do evento, confere o código ao receber/devolver e acompanha os tickets. */
export function CloakroomPanelScreen({ venueId, eventId }: { venueId: string; eventId: string }) {
  useTitle(t('Chapelaria'));
  const loaded = useAsync<CloakroomPanel>(() => api.cloakroomPanel(venueId, eventId), [venueId, eventId]);
  const [price, setPrice] = useState<string | undefined>();
  const [limit, setLimit] = useState<string | undefined>();
  const [note, setNote] = useState<string | undefined>();
  const [payInApp, setPayInApp] = useState<boolean | undefined>();
  const [mode, setMode] = useState<CloakroomPriceMode | undefined>();
  const [bags, setBags] = useState<BagRow[] | undefined>();
  const [code, setCode] = useState('');
  const [found, setFound] = useState<CloakroomStaffTicket | undefined>();
  const [message, setMessage] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const panel = loaded.data;
  if (loaded.loading && !panel) return (<><PageHeadSkeleton title={t('Chapelaria')} subtitle back={`/bares/${encodeURIComponent(venueId)}/eventos`} /><Loading shape="form" rows={2} /><Loading shape="lines" rows={2} /></>);
  if (!panel) return <ErrorState message={loaded.error?.message ?? t('Não deu certo')} onRetry={loaded.reload} />;
  const setting = panel.setting;
  const priceMode = mode ?? setting.priceMode ?? 'ITEM';
  const savedBags = (setting.bagSizes ?? []).map((b) => ({ name: b.name, price: centsToInput(b.priceCents) }));
  const bagRows = bags ?? (savedBags.length > 0 ? savedBags : DEFAULT_BAGS);
  const editBag = (i: number, patch: Partial<BagRow>) => setBags(bagRows.map((b, j) => (j === i ? { ...b, ...patch } : b)));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await action();
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  function save(enabled: boolean) {
    const priceCents = parsePriceInput(price ?? centsToInput(setting.priceCents));
    const capacity = parseLimitInput(limit ?? (setting.capacity === null ? '' : String(setting.capacity)));
    if (priceCents === undefined) return setError(t('Preço inválido. Use, por exemplo, 5,00.'));
    if (capacity === undefined) return setError(t('Limite inválido. Use um número inteiro ou deixe em branco.'));
    let bagSizes: { name: string; priceCents: number }[] | undefined;
    if (priceMode === 'BAG') {
      const rows = bagRows.filter((b) => b.name.trim() !== '');
      if (rows.length === 0) return setError(t('Cadastre pelo menos um tamanho de saco.'));
      bagSizes = [];
      for (const b of rows) {
        const cents = parsePriceInput(b.price);
        if (cents === undefined) return setError(t('Preço inválido no tamanho {name}. Use, por exemplo, 5,00.', { name: b.name.trim() }));
        bagSizes.push({ name: b.name.trim(), priceCents: cents ?? 0 });
      }
    }
    void run(async () => {
      await api.saveCloakroom(venueId, eventId, { enabled, priceMode, ...(bagSizes ? { bagSizes } : {}), priceCents, capacity, note: (note ?? setting.note ?? '').trim() || null, payInApp: payInApp ?? setting.payInApp ?? false });
      setPayInApp(undefined);
      setMode(undefined);
      setBags(undefined);
      setPrice(undefined);
      setLimit(undefined);
      setNote(undefined);
      setMessage(enabled ? t('Chapelaria ligada.') : t('Chapelaria desligada.'));
      loaded.reload();
    });
  }

  function step(kind: 'lookup' | 'receive' | 'return') {
    void run(async () => {
      const ticket = kind === 'lookup' ? await api.cloakroomLookup(venueId, eventId, code) : kind === 'receive' ? await api.cloakroomReceive(venueId, eventId, code) : await api.cloakroomReturn(venueId, eventId, code);
      setFound(ticket);
      if (kind !== 'lookup') {
        setMessage(kind === 'receive' ? t('Itens guardados.') : t('Itens devolvidos.'));
        setCode('');
        loaded.reload();
      }
    });
  }

  return (
    <>
      <PageHead title={t('Chapelaria')} subtitle={panel.event.title} back={`/bares/${encodeURIComponent(venueId)}/eventos`} />
      <section className="cloak cloak--panel" aria-label={t('Configuração')}>
        <div className="cloak__modes" role="group" aria-label={t('Como cobrar')}>
          {MODES.map((m) => (
            <button key={m.mode} type="button" className="chip chip--small" aria-pressed={priceMode === m.mode} onClick={() => setMode(m.mode)}>
              {m.label}
            </button>
          ))}
        </div>
        {priceMode === 'BAG' ? (
          <>
            {bagRows.map((b, i) => (
              <div key={i} className="cloak__bag">
                <Field label={t('Tamanho')} value={b.name} onChange={(v) => editBag(i, { name: v })} maxLength={20} />
                <Field label={t('Preço (R$)')} value={b.price} onChange={(v) => editBag(i, { price: v })} inputMode="text" />
                <button type="button" className="iconbtn cloak__remove" aria-label={t('Remover tamanho {name}', { name: b.name || String(i + 1) })} disabled={bagRows.length <= 1} onClick={() => setBags(bagRows.filter((_, j) => j !== i))}>
                  <XIcon />
                </button>
              </div>
            ))}
            {bagRows.length < 5 ? (
              <Button small variant="secondary" onClick={() => setBags([...bagRows, { name: '', price: '' }])}>
                {t('Adicionar tamanho')}
              </Button>
            ) : null}
            <p className="muted cloak__hint">{t('Preço em branco é grátis. A cobrança é feita na porta.')}</p>
          </>
        ) : (
          <Field
            label={priceMode === 'PERSON' ? t('Preço por pessoa (R$)') : t('Preço por item (R$)')}
            value={price ?? centsToInput(setting.priceCents)}
            onChange={setPrice}
            inputMode="text"
            hint={t('Deixe em branco para grátis. A cobrança é feita na porta.')}
          />
        )}
        <Field label={t('Limite de itens')} value={limit ?? (setting.capacity === null ? '' : String(setting.capacity))} onChange={setLimit} inputMode="numeric" hint={t('Deixe em branco para sem limite.')} />
        <Field label={t('Aviso para o público')} value={note ?? setting.note ?? ''} onChange={setNote} maxLength={200} multiline />
        {setting.payInAppAvailable ? (
          <div className="cloak__check">
            <span>
              <span id="cloak-payinapp">{t('Aceitar pagamento pelo app')}</span>
              <small className="muted">{t('Opcional: a pessoa pode pagar o ticket antes, por Pix ou cartão. Quem não pagar continua pagando na porta.')}</small>
            </span>
            <button type="button" role="switch" className="switch" aria-labelledby="cloak-payinapp" aria-checked={payInApp ?? setting.payInApp ?? false} onClick={() => setPayInApp(!(payInApp ?? setting.payInApp ?? false))}>
              <span className="switch__thumb" />
            </button>
          </div>
        ) : (
          <p className="muted cloak__hint">{t('Pagamento pelo app: em breve.')}</p>
        )}
        <div className="cloak__actions">
          <Button loading={busy} onClick={() => save(true)}>
            {setting.enabled ? t('Salvar') : t('Ligar chapelaria')}
          </Button>
          {setting.enabled ? (
            <Button variant="secondary" disabled={busy} onClick={() => save(false)}>
              {t('Desligar')}
            </Button>
          ) : null}
        </div>
      </section>

      {setting.enabled ? (
        <>
          <section className="cloak cloak--panel" aria-label={t('Números')}>
            <p>{t('{stored} guardados · {waiting} aguardando entrega · {returned} retirados', { stored: panel.stats.stored, waiting: panel.stats.waiting, returned: panel.stats.returned })}</p>
            <p className="muted">{panel.stats.capacity === null ? t('{n} itens em uso', { n: panel.stats.itemsInUse }) : t('{n} de {max} itens em uso', { n: panel.stats.itemsInUse, max: panel.stats.capacity })}</p>
          </section>

          <section className="cloak cloak--panel" aria-label={t('Atendimento')}>
            <Field label={t('Código do ticket')} value={code} onChange={setCode} maxLength={16} autoComplete="off" />
            <div className="cloak__actions">
              <Button small variant="secondary" disabled={busy || code.trim() === ''} onClick={() => step('lookup')}>
                {t('Consultar')}
              </Button>
              <Button small disabled={busy || code.trim() === ''} onClick={() => step('receive')}>
                {t('Receber itens')}
              </Button>
              <Button small variant="secondary" disabled={busy || code.trim() === ''} onClick={() => step('return')}>
                {t('Devolver itens')}
              </Button>
            </div>
            {found ? (
              <p className="cloak__found">
                #{found.number} · {found.owner ? `@${found.owner.username}` : ''} · {found.description} ({found.bagSize ? t('{n} × saco {size}', { n: found.itemCount, size: found.bagSize }) : found.itemCount}) · <strong>{ticketStatusLabel(found.status)}</strong>
                {staffPaymentLabel(found, setting) ? <> · <strong className={`cloak__paid cloak__paid--${(found.paymentStatus ?? 'none').toLowerCase()}`}>{staffPaymentLabel(found, setting)}</strong></> : null}
              </p>
            ) : null}
          </section>

          <ul className="cloak__list cloak__list--panel" aria-label={t('Tickets')}>
            {panel.tickets.length === 0 ? <li className="muted">{t('Nenhum ticket ainda.')}</li> : null}
            {panel.tickets.map((ticket) => (
              <li key={ticket.id} className={`cloak__ticket cloak__ticket--${ticket.status.toLowerCase()}`}>
                <span className="cloak__code">{ticket.code}</span>
                <span className="cloak__what">
                  #{ticket.number} · {ticket.owner?.displayName ?? '—'} · {ticket.description} ({ticket.bagSize ? t('{n} × saco {size}', { n: ticket.itemCount, size: ticket.bagSize }) : ticket.itemCount})
                </span>
                <span className="cloak__status">
                  {ticketStatusLabel(ticket.status)}
                  {ticket.paymentStatus === 'PAID' ? <span className="cloak__paid cloak__paid--paid">{t('Pago pelo app')}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {message ? <Notice tone="ok">{message}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}
