import { t } from './i18n/index.ts';
import { formatBrl } from './boost.ts';

export type CloakroomStatus = 'ISSUED' | 'STORED' | 'RETURNED' | 'CANCELED';
/** ITEM: preço × itens. PERSON: preço fixo por pessoa. BAG: preço do tamanho de saco × sacos. */
export type CloakroomPriceMode = 'ITEM' | 'PERSON' | 'BAG';
export interface CloakroomBagSize {
  name: string;
  priceCents: number;
}

/** NONE: paga na porta (ou grátis). PENDING: aguardando o pagamento pelo app. PAID: pago pelo app. */
export type CloakroomPaymentStatus = 'NONE' | 'PENDING' | 'PAID';

export interface CloakroomTicket {
  id: string;
  number: number;
  code: string;
  description: string;
  itemCount: number;
  bagSize?: string | null;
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
  priceMode?: CloakroomPriceMode;
  bagSizes?: CloakroomBagSize[];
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
  priceMode?: CloakroomPriceMode;
  bagSizes?: CloakroomBagSize[];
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
  priceMode?: CloakroomPriceMode;
  bagSizes?: CloakroomBagSize[];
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
export function staffPaymentLabel(ticket: Pick<CloakroomTicket, 'paymentStatus' | 'itemCount' | 'bagSize'>, rule: PriceRule): string | null {
  if (ticket.paymentStatus === 'PAID') return t('Pago pelo app');
  const total = ticketTotalCents(rule, ticket.itemCount, ticket.bagSize);
  return total === null ? null : t('Cobrar {price} na porta', { price: formatBrl(total) });
}

type PriceRule = { priceMode?: CloakroomPriceMode; priceCents: number | null; bagSizes?: CloakroomBagSize[] };

/** Total do ticket: por item (preço × itens), por pessoa (preço fixo) ou por saco (preço do tamanho × sacos). `null`: grátis. */
export function ticketTotalCents(rule: PriceRule, itemCount: number, bagSize?: string | null): number | null {
  if (!Number.isFinite(itemCount) || itemCount < 1) return null;
  const count = Math.floor(itemCount);
  if (rule.priceMode === 'BAG') {
    const size = rule.bagSizes?.find((b) => b.name === bagSize);
    return size && size.priceCents > 0 ? size.priceCents * count : null;
  }
  if (rule.priceCents === null || rule.priceCents <= 0) return null;
  return rule.priceMode === 'PERSON' ? rule.priceCents : rule.priceCents * count;
}

/** O preço como o público lê: "R$ 5,00 por item", "R$ 10,00 por pessoa" ou "Saco P R$ 5,00 · G R$ 8,00". */
export function priceLabel(rule: PriceRule | number | null): string {
  const r: PriceRule = typeof rule === 'object' && rule !== null ? rule : { priceCents: rule };
  if (r.priceMode === 'BAG') {
    const sizes = r.bagSizes ?? [];
    if (sizes.length === 0) return t('Grátis');
    return t('Por saco: {sizes}', { sizes: sizes.map((b) => `${b.name} ${b.priceCents > 0 ? formatBrl(b.priceCents) : t('grátis')}`).join(' · ') });
  }
  if (r.priceCents === null) return t('Grátis');
  return r.priceMode === 'PERSON' ? t('{price} por pessoa', { price: formatBrl(r.priceCents) }) : t('{price} por item', { price: formatBrl(r.priceCents) });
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
