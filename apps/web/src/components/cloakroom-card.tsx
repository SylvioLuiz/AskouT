import { Stepper } from './stepper.tsx';
import { useEffect, useRef, useState } from 'react';
import { haptic } from '../lib/haptics.ts';
import { api } from '../client.ts';
import { useAsync } from '../hooks.ts';
import { formatBrl } from '../lib/boost.ts';
import { toApiError } from '../lib/errors.ts';
import { paymentLabel, priceLabel, ticketStatusLabel, ticketTotalCents } from '../lib/cloakroom.ts';
import type { CloakroomOwnTicket, CloakroomPublic } from '../lib/cloakroom.ts';
import { t } from '../lib/i18n/index.ts';
import { safePaymentUrl } from '../lib/purchase.ts';
import { Button, Field, Notice } from './ui.tsx';

/**
 * Chapelaria na página do evento: antes de tudo informativa (preço, vagas, aviso do local). A pessoa pede o ticket
 * e acompanha o estado dos itens. Se o local aceitar, também dá para pagar o ticket pelo app, como um ingresso;
 * isso é opcional e fica em segundo plano: quem não paga pelo app paga na porta.
 */
export function CloakroomCard({ eventId }: { eventId: string }) {
  const loaded = useAsync<CloakroomPublic>(() => api.cloakroom(eventId), [eventId]);
  const [description, setDescription] = useState('');
  const [items, setItems] = useState('1');
  const [bag, setBag] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const view = loaded.data;
  // Ticket que mudou de estado desde a última vez (ex.: ficou pronto para retirar): salta e a faixa de status gira.
  const lastStatus = useRef(new Map<string, string>());
  const changed = new Set<string>();
  for (const ticket of view?.mine ?? []) {
    const before = lastStatus.current.get(ticket.id);
    if (before !== undefined && before !== ticket.status) changed.add(ticket.id);
  }
  const changedKey = [...changed].join(',');
  useEffect(() => {
    lastStatus.current = new Map((view?.mine ?? []).map((x) => [x.id, x.status]));
    if (changedKey) haptic('success');
  }, [view, changedKey]);

  // Pagamento aberto: o aviso do provedor pode levar alguns instantes (o Pix, alguns minutos), então confere de tempos em tempos.
  const waiting = view?.mine.some((x) => x.paymentStatus === 'PENDING' && (x.status === 'ISSUED' || x.status === 'STORED')) ?? false;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setInterval(() => loaded.reload(), 8000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  if (!view || !view.enabled) return null;
  const canPay = view.canPayInApp === true;
  const itemCount = Number(items) || 1;
  const byBag = view.priceMode === 'BAG';
  const sizes = view.bagSizes ?? [];
  const bagSize = byBag ? (bag && sizes.some((b) => b.name === bag) ? bag : sizes[0]?.name) : undefined;
  const total = ticketTotalCents(view, itemCount, bagSize);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (failure) {
      setError(toApiError(failure).message);
    } finally {
      setBusy(false);
      loaded.reload();
    }
  }

  /** Leva para a página de pagamento (Pix ou cartão). Sem link (ambiente de teste), o Pix aparece no ticket. */
  function goPay(ticket: CloakroomOwnTicket) {
    const url = safePaymentUrl(ticket.payment?.checkoutUrl);
    if (url) window.location.assign(url);
  }

  function request(pay: boolean) {
    void run(async () => {
      const base = bagSize ? { description, itemCount, bagSize } : { description, itemCount };
      const ticket = await api.requestCloakroomTicket(eventId, pay ? { ...base, pay: true } : base);
      setDescription('');
      setItems('1');
      if (pay) goPay(ticket);
    });
  }

  async function copy(ticket: CloakroomOwnTicket) {
    const code = ticket.payment?.pixCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(ticket.id);
    } catch {
      setError(t('Não consegui copiar. Selecione o código e copie manualmente.'));
    }
  }

  function payment(ticket: CloakroomOwnTicket) {
    const open = ticket.status === 'ISSUED' || ticket.status === 'STORED';
    if (!open || ticket.paymentStatus === 'PAID') return null;
    if (ticket.paymentStatus === 'PENDING' && ticket.payment) {
      const url = safePaymentUrl(ticket.payment.checkoutUrl);
      return (
        <div className="cloak__pay">
          {url ? <a className="btn btn--secondary btn--small" href={url}>{t('Abrir pagamento')}</a> : null}
          {ticket.payment.pixCode ? (
            <>
              <textarea className="boost__code" aria-label={t('Pix copia e cola')} readOnly rows={2} value={ticket.payment.pixCode} onFocus={(e) => e.currentTarget.select()} />
              <Button small variant="secondary" onClick={() => copy(ticket)}>{copied === ticket.id ? t('Copiado') : t('Copiar código')}</Button>
            </>
          ) : null}
          {view?.sandbox ? <Button small variant="quiet" disabled={busy} onClick={() => run(async () => { await api.simulateCloakroomPayment(ticket.id); })}>{t('Simular pagamento')}</Button> : null}
        </div>
      );
    }
    if (!canPay) return null;
    const amount = view ? ticketTotalCents(view, ticket.itemCount, ticket.bagSize) : null;
    return (
      <div className="cloak__pay">
        <Button small variant="quiet" disabled={busy} onClick={() => run(async () => goPay(await api.payCloakroomTicket(ticket.id)))}>
          {amount === null ? t('Pagar pelo app') : t('Pagar pelo app · {price}', { price: formatBrl(amount) })}
        </Button>
      </div>
    );
  }

  return (
    <div className="evinfo__block cloak" aria-label={t('Chapelaria')}>
      <h2 className="evinfo__title">{t('Chapelaria')}</h2>
      <p className="muted">
        {priceLabel(view)}
        {view.spotsLeft !== null ? ` · ${t('{n} vagas', { n: view.spotsLeft })}` : ''}
      </p>
      {view.note ? <p className="muted">{view.note}</p> : null}
      {view.mine.length > 0 ? (
        <ul className="cloak__list">
          {view.mine.map((ticket) => {
            const paid = paymentLabel(ticket.paymentStatus);
            return (
              <li key={ticket.id} className={`cloak__ticket cloak__ticket--${ticket.status.toLowerCase()}${changed.has(ticket.id) ? ' cloak__ticket--changed' : ''}`}>
                <span className="cloak__code" aria-label={t('Código do ticket')}>{ticket.code}</span>
                <span className="cloak__what">
                  #{ticket.number} · {ticket.description} ({ticket.bagSize ? t('{n} × saco {size}', { n: ticket.itemCount, size: ticket.bagSize }) : ticket.itemCount})
                </span>
                <span key={ticket.status} className="cloak__status">
                  {ticketStatusLabel(ticket.status)}
                  {paid ? <span className={`cloak__paid cloak__paid--${ticket.paymentStatus?.toLowerCase()}`}>{paid}</span> : null}
                </span>
                {ticket.status === 'ISSUED' && ticket.paymentStatus !== 'PAID' ? (
                  <Button small variant="quiet" disabled={busy} onClick={() => run(async () => { await api.cancelCloakroomTicket(ticket.id); })}>
                    {t('Cancelar')}
                  </Button>
                ) : null}
                {payment(ticket)}
              </li>
            );
          })}
        </ul>
      ) : null}
      {view.mine.some((x) => x.status === 'ISSUED') ? <p className="muted">{t('Mostre o código à equipe da chapelaria ao entregar seus itens.')}</p> : null}
      {view.full ? <Notice>{t('A chapelaria está lotada.')}</Notice> : null}
      {view.canRequest ? (
        <form
          className="cloak__form"
          onSubmit={(event) => {
            event.preventDefault();
            request(false);
          }}
        >
          <Field label={t('O que você vai guardar')} value={description} onChange={setDescription} maxLength={80} />
          {byBag ? (
            <div className="cloak__sizes" role="group" aria-label={t('Tamanho do saco')}>
              {sizes.map((b) => (
                <button key={b.name} type="button" aria-pressed={b.name === bagSize} className="chip chip--small" onClick={() => setBag(b.name)}>
                  {b.name} · {b.priceCents > 0 ? formatBrl(b.priceCents) : t('grátis')}
                </button>
              ))}
            </div>
          ) : null}
          <Stepper label={byBag ? t('Quantidade de sacos') : t('Quantidade de itens')} value={itemCount} min={1} max={10} onChange={(n) => setItems(String(n))} disabled={busy} />
          <Button type="submit" full loading={busy} disabled={description.trim() === ''}>
            {t('Pedir ticket')}
          </Button>
          {canPay && total !== null ? (
            <>
              <Button full variant="quiet" disabled={busy || description.trim() === ''} onClick={() => request(true)}>
                {t('Pedir e já pagar pelo app · {price}', { price: formatBrl(total) })}
              </Button>
              <p className="muted cloak__hint">{t('Opcional: pague agora por Pix ou cartão e só entregue os itens na porta. Se preferir, pague lá.')}</p>
            </>
          ) : null}
        </form>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}
