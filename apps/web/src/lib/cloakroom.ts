import { t } from './i18n/index.ts';
import { formatBrl } from './boost.ts';

export type CloakroomStatus = 'ISSUED' | 'STORED' | 'RETURNED' | 'CANCELED';
/** NONE: paga na porta (ou grátis). PENDING: aguardando o pagamento pelo app. PAID: pago pelo app. */
export type CloakroomPaymentStatus = 'NONE' | 'PENDING' | 'PAID';

export interface CloakroomTicket {
  id: string;
  number: number;
  code: string;
  description: string;
  itemCount: number;
  status: CloakroomStatus;
  createdAt: string;
  storedAt: string | null;
  returnedAt: string | null;
  /** Respostas antigas do servidor não trazem: vale como NONE. */
  paymentStatus?: CloakroomPaymentStatus;
  amountCents?: number | null;
  paidAt?: string | null;
}

/** Ticket da própria pessoa: como pagar enquanto a cobrança está aberta. */
export interface CloakroomOwnTicket extends CloakroomTicket {
  payment?: { pixCode: string | null; checkoutUrl: string | null } | null;
}

export interface CloakroomStaffTicket extends CloakroomTicket {
  owner: { userId: string; username: string; displayName: string; avatarUrl: string | null } | null;
}

export interface CloakroomPublic {
  enabled: boolean;
  priceCents: number | null;
  capacity: number | null;
  note: string | null;
  full: boolean;
  spotsLeft: number | null;
  canRequest: boolean;
  /** Dá para pagar o ticket pelo app (opcional; senão paga na porta). */
  canPayInApp?: boolean;
  sandbox?: boolean;
  mine: CloakroomOwnTicket[];
}

export interface CloakroomSetting {
  enabled: boolean;
  priceCents: number | null;
  capacity: number | null;
  note: string | null;
  payInApp?: boolean;
  /** O servidor tem como cobrar pelo app. */
  payInAppAvailable?: boolean;
}

export interface CloakroomPanel {
  event: { id: string; title: string; startsAt: string; endsAt: string };
  setting: CloakroomSetting;
  stats: { waiting: number; stored: number; returned: number; itemsInUse: number; capacity: number | null };
  tickets: CloakroomStaffTicket[];
}

export interface CloakroomSettingBody {
  enabled: boolean;
  priceCents: number | null;
  capacity: number | null;
  note: string | null;
  payInApp?: boolean;
}

export function ticketStatusLabel(status: CloakroomStatus): string {
  switch (status) {
    case 'ISSUED':
      return t('Aguardando entrega');
    case 'STORED':
      return t('Guardado');
    case 'RETURNED':
      return t('Retirado');
    case 'CANCELED':
      return t('Cancelado');
  }
}

/** Rótulo do pagamento do ticket, ou `null` quando é na porta (não há o que mostrar). */
export function paymentLabel(status: CloakroomPaymentStatus | undefined): string | null {
  if (status === 'PAID') return t('Pago pelo app');
  if (status === 'PENDING') return t('Aguardando pagamento');
  return null;
}

/** Na equipe: o que fazer na porta com este ticket. */
export function staffPaymentLabel(ticket: Pick<CloakroomTicket, 'paymentStatus'>, priceCents: number | null): string | null {
  if (ticket.paymentStatus === 'PAID') return t('Pago pelo app');
  return priceCents === null ? null : t('Cobrar na porta');
}

/** Total do ticket: preço por item × itens. */
export function ticketTotalCents(priceCents: number | null, itemCount: number): number | null {
  if (priceCents === null || !Number.isFinite(itemCount) || itemCount < 1) return null;
  return priceCents * Math.floor(itemCount);
}

export function priceLabel(cents: number | null): string {
  return cents === null ? t('Grátis') : t('{price} por item', { price: formatBrl(cents) });
}

/** "12,50" ou "12.5" digitado pela pessoa → centavos; vazio vira `null` (grátis); texto inválido vira `undefined`. */
export function parsePriceInput(text: string): number | null | undefined {
  const s = text.trim().replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return undefined;
  const cents = Math.round(Number(s) * 100);
  return cents === 0 ? null : cents;
}

/** Número inteiro positivo digitado; vazio vira `null` (sem limite); inválido vira `undefined`. */
export function parseLimitInput(text: string): number | null | undefined {
  const s = text.trim();
  if (s === '') return null;
  if (!/^\d{1,5}$/.test(s) || Number(s) < 1) return undefined;
  return Number(s);
}
