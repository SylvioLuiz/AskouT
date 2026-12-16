import { canManageVenue } from './venue-access.ts';
import { brl, recordAudit } from './audit.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { PaymentsSwitch } from './payments-switch.ts';
import type { CloakroomBagSize, CloakroomPaymentStatus, CloakroomPriceMode, CloakroomSettingRecord, CloakroomStatus, CloakroomTicketRecord, PlaceEventRecord, PublicProfile, VenueRecord } from './types.ts';

export const CLOAKROOM_DESCRIPTION_MAX = 80;
export const CLOAKROOM_NOTE_MAX = 200;
export const CLOAKROOM_ITEMS_MAX = 10;
/** Tickets abertos (emitidos ou guardados) que uma pessoa pode ter no mesmo evento. */
export const CLOAKROOM_OPEN_TICKETS_MAX = 3;
export const CLOAKROOM_PRICE_MAX_CENTS = 100_000;
export const CLOAKROOM_CAPACITY_MAX = 10_000;
export const CLOAKROOM_BAG_SIZES_MAX = 5;
export const CLOAKROOM_BAG_NAME_MAX = 20;
const PRICE_MODES: readonly CloakroomPriceMode[] = ['ITEM', 'PERSON', 'BAG'];

/** Quanto custa um ticket: por item (preço × itens), por pessoa (preço fixo) ou por saco (preço do tamanho × sacos). `null`: grátis/indefinido. */
export function cloakroomTicketPrice(setting: Pick<CloakroomSettingRecord, 'priceMode' | 'priceCents' | 'bagSizes'>, itemCount: number, bagSize: string | null): number | null {
  if (setting.priceMode === 'BAG') {
    const size = setting.bagSizes.find((b) => b.name === bagSize);
    return size && size.priceCents > 0 ? size.priceCents * itemCount : null;
  }
  if (setting.priceCents === null || setting.priceCents <= 0) return null;
  return setting.priceMode === 'PERSON' ? setting.priceCents : setting.priceCents * itemCount;
}

function parseBagSizes(value: unknown): CloakroomBagSize[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > CLOAKROOM_BAG_SIZES_MAX) throw validationError('Tamanhos de saco inválidos', { bagSizes: `Cadastre de 1 a ${CLOAKROOM_BAG_SIZES_MAX} tamanhos` });
  const out: CloakroomBagSize[] = [];
  for (const raw of value) {
    const r = (typeof raw === 'object' && raw !== null ? raw : {}) as { name?: unknown; priceCents?: unknown };
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (name === '' || name.length > CLOAKROOM_BAG_NAME_MAX) throw validationError('Nome do tamanho inválido', { bagSizes: `Dê um nome de 1 a ${CLOAKROOM_BAG_NAME_MAX} caracteres a cada tamanho` });
    if (out.some((b) => b.name.toLowerCase() === name.toLowerCase())) throw validationError('Tamanho repetido', { bagSizes: `"${name}" aparece mais de uma vez` });
    const price = r.priceCents;
    if (typeof price !== 'number' || !Number.isInteger(price) || price < 0 || price > CLOAKROOM_PRICE_MAX_CENTS) throw validationError('Preço do tamanho inválido', { bagSizes: `Preço de "${name}" inválido` });
    out.push({ name, priceCents: price });
  }
  return out;
}

export interface CloakroomTicketView {
  id: string;
  number: number;
  code: string;
  description: string;
  itemCount: number;
  bagSize: string | null;
  status: CloakroomStatus;
  createdAt: string;
  storedAt: string | null;
  returnedAt: string | null;
  /** NONE: paga na porta (ou é grátis). PENDING: aguardando o pagamento pelo app. PAID: já pago pelo app. */
  paymentStatus: CloakroomPaymentStatus;
  amountCents: number | null;
  paidAt: string | null;
}

/** Ticket da própria pessoa: inclui como pagar enquanto a cobrança está aberta. */
export interface CloakroomOwnTicketView extends CloakroomTicketView {
  payment: { pixCode: string | null; checkoutUrl: string | null } | null;
}

export interface CloakroomSettingView {
  enabled: boolean;
  priceMode: CloakroomPriceMode;
  bagSizes: CloakroomBagSize[];
  priceCents: number | null;
  capacity: number | null;
  note: string | null;
  payInApp: boolean;
  /** Dá para cobrar pelo app agora (há provedor e a gestão ligou os pagamentos). Sem isso, `payInApp` fica "em breve". */
  payInAppAvailable: boolean;
}

export interface CloakroomStats {
  /** Tickets emitidos que ainda não entregaram os itens. */
  waiting: number;
  /** Tickets com itens guardados agora. */
  stored: number;
  returned: number;
  /** Itens ocupando a chapelaria (emitidos + guardados). */
  itemsInUse: number;
  capacity: number | null;
}

/** O que o participante vê na página do evento. */
export interface CloakroomPublicView {
  enabled: boolean;
  priceMode: CloakroomPriceMode;
  bagSizes: CloakroomBagSize[];
  priceCents: number | null;
  capacity: number | null;
  note: string | null;
  /** Lotada: não cabem mais itens. */
  full: boolean;
  /** Vagas restantes (itens), se houver limite. */
  spotsLeft: number | null;
  /** Ainda dá para pedir ticket (ligada, não lotada, evento não terminou). */
  canRequest: boolean;
  /** Dá para pagar o ticket pelo app (opcional: quem não paga, paga na porta). */
  canPayInApp: boolean;
  /** Ambiente de teste do pagamento: aparece "simular pagamento". */
  sandbox: boolean;
  mine: CloakroomOwnTicketView[];
}

export interface CloakroomStaffTicket extends CloakroomTicketView {
  owner: Pick<PublicProfile, 'userId' | 'username' | 'displayName' | 'avatarUrl'> | null;
}

/** Painel de quem organiza. */
export interface CloakroomPanel {
  event: { id: string; title: string; startsAt: string; endsAt: string };
  setting: CloakroomSettingView;
  stats: CloakroomStats;
  tickets: CloakroomStaffTicket[];
}

export interface CloakroomSettingInput {
  enabled?: unknown;
  priceMode?: unknown;
  bagSizes?: unknown;
  priceCents?: unknown;
  capacity?: unknown;
  note?: unknown;
  payInApp?: unknown;
}

const OPEN: readonly CloakroomStatus[] = ['ISSUED', 'STORED'];

function optionalInt(value: unknown, field: string, label: string, max: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw validationError(`${label} inválido`, { [field]: `Use um número inteiro de 0 a ${max}` });
  return value;
}

function normalizeCode(value: unknown): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  if (code === '' || code.length > 16) throw validationError('Informe o código do ticket', { code: 'Código inválido' });
  return code;
}

/**
 * Chapelaria (guarda-volumes) de evento. Quem organiza (responsável pelo local) liga no evento, a pessoa pede um ticket
 * com o código, a equipe confere o código ao receber e ao devolver os itens. O bloco é antes de tudo informativo:
 * o preço é cobrado na porta. Se quem organiza aceitar, a pessoa pode também pagar o ticket pelo app (Pix/cartão,
 * pelo mesmo provedor do impulsionamento), como um ingresso; a equipe vê no painel quem já pagou.
 */
export class CloakroomService {
  private readonly deps: CoreDeps;
  private readonly paymentsSwitch: PaymentsSwitch;

  constructor(deps: CoreDeps, paymentsSwitch: PaymentsSwitch) {
    this.deps = deps;
    this.paymentsSwitch = paymentsSwitch;
  }

  // ---------------------------------------------------------------- organização

  async panel(userId: string, venueId: unknown, eventId: unknown): Promise<CloakroomPanel> {
    const event = await this.ownedEvent(userId, venueId, eventId);
    return this.buildPanel(event);
  }

  async configure(userId: string, venueId: unknown, eventId: unknown, input: CloakroomSettingInput): Promise<CloakroomPanel> {
    const event = await this.ownedEvent(userId, venueId, eventId);
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw validationError('Dados inválidos');
    if (typeof input.enabled !== 'boolean') throw validationError('Informe se a chapelaria fica ligada', { enabled: 'Use true ou false' });
    const priceCents = optionalInt(input.priceCents, 'priceCents', 'Preço', CLOAKROOM_PRICE_MAX_CENTS);
    const capacity = optionalInt(input.capacity, 'capacity', 'Limite', CLOAKROOM_CAPACITY_MAX);
    if (capacity === 0) throw validationError('Limite inválido', { capacity: 'O limite precisa ser de pelo menos 1 item' });
    let note: string | null = null;
    if (input.note !== undefined && input.note !== null) {
      if (typeof input.note !== 'string') throw validationError('Aviso inválido', { note: 'Texto inválido' });
      note = input.note.trim() || null;
      if (note && note.length > CLOAKROOM_NOTE_MAX) throw validationError('Aviso muito longo', { note: `Até ${CLOAKROOM_NOTE_MAX} caracteres` });
    }
    if (input.payInApp !== undefined && typeof input.payInApp !== 'boolean') throw validationError('Informe se aceita pagamento pelo app', { payInApp: 'Use true ou false' });
    const previous = await this.deps.cloakroom.findSetting(event.id);
    if (input.priceMode !== undefined && !PRICE_MODES.includes(input.priceMode as CloakroomPriceMode)) throw validationError('Forma de cobrança inválida', { priceMode: 'Use ITEM, PERSON ou BAG' });
    const priceMode = (input.priceMode as CloakroomPriceMode | undefined) ?? previous?.priceMode ?? 'ITEM';
    // Os tamanhos ficam guardados mesmo fora do modo saco, para não se perderem ao trocar de modo.
    const bagSizes = input.bagSizes !== undefined && input.bagSizes !== null ? parseBagSizes(input.bagSizes) : (previous?.bagSizes ?? []);
    if (priceMode === 'BAG' && bagSizes.length === 0) throw validationError('Cadastre os tamanhos de saco', { bagSizes: 'Informe pelo menos um tamanho com o preço' });
    const payInApp = typeof input.payInApp === 'boolean' ? input.payInApp : (previous?.payInApp ?? false);
    await this.deps.cloakroom.saveSetting({ placeEventId: event.id, enabled: input.enabled, priceMode, bagSizes, priceCents: priceCents === 0 ? null : priceCents, capacity, note, payInApp });
    return this.buildPanel(event);
  }

  /** Equipe confere o código e marca que os itens foram entregues e estão guardados. */
  async receive(userId: string, venueId: unknown, eventId: unknown, code: unknown): Promise<CloakroomStaffTicket> {
    const event = await this.ownedEvent(userId, venueId, eventId);
    const ticket = await this.ticketByCode(event.id, code);
    if (ticket.status === 'STORED') throw conflict('Estes itens já estão guardados');
    if (ticket.status !== 'ISSUED') throw conflict(ticket.status === 'RETURNED' ? 'Estes itens já foram retirados' : 'Este ticket foi cancelado');
    const next: CloakroomTicketRecord = { ...ticket, status: 'STORED', storedAt: this.deps.clock.now() };
    await this.deps.cloakroom.updateTicket(next);
    return this.staffView(next);
  }

  /** Equipe confere o código e marca a retirada dos itens. */
  async giveBack(userId: string, venueId: unknown, eventId: unknown, code: unknown): Promise<CloakroomStaffTicket> {
    const event = await this.ownedEvent(userId, venueId, eventId);
    const ticket = await this.ticketByCode(event.id, code);
    if (ticket.status === 'RETURNED') throw conflict('Estes itens já foram retirados');
    if (ticket.status !== 'STORED') throw conflict(ticket.status === 'ISSUED' ? 'Os itens deste ticket ainda não foram entregues' : 'Este ticket foi cancelado');
    const next: CloakroomTicketRecord = { ...ticket, status: 'RETURNED', returnedAt: this.deps.clock.now() };
    await this.deps.cloakroom.updateTicket(next);
    return this.staffView(next);
  }

  /** Consulta um código sem mudar nada (a equipe vê quem é e o que guardou). */
  async lookup(userId: string, venueId: unknown, eventId: unknown, code: unknown): Promise<CloakroomStaffTicket> {
    const event = await this.ownedEvent(userId, venueId, eventId);
    return this.staffView(await this.ticketByCode(event.id, code));
  }

  // ---------------------------------------------------------------- participante

  async publicView(userId: string, eventId: unknown): Promise<CloakroomPublicView> {
    const found = await this.eventOrThrow(eventId);
    const setting = await this.deps.cloakroom.findSetting(found.id);
    const sandbox = this.deps.payments.sandbox;
    if (!setting || !setting.enabled) return { enabled: false, priceMode: 'ITEM', bagSizes: [], priceCents: null, capacity: null, note: null, full: false, spotsLeft: null, canRequest: false, canPayInApp: false, sandbox, mine: [] };
    const used = this.itemsInUse(await this.deps.cloakroom.listByEvent(found.id));
    const spotsLeft = setting.capacity === null ? null : Math.max(0, setting.capacity - used);
    const full = spotsLeft === 0;
    const over = found.endsAt.getTime() <= this.deps.clock.now().getTime();
    const mine = await this.deps.cloakroom.listByUser(userId, found.id);
    const canPayInApp = !over && (await this.payable(setting));
    return { enabled: true, priceMode: setting.priceMode, bagSizes: setting.priceMode === 'BAG' ? setting.bagSizes : [], priceCents: setting.priceCents, capacity: setting.capacity, note: setting.note, full, spotsLeft, canRequest: !full && !over, canPayInApp, sandbox, mine: mine.map((t) => this.ownView(t)) };
  }

  /**
   * `{description, itemCount, bagSize?, pay?}`: pede o ticket da chapelaria. O código aparece para mostrar à equipe.
   * Com `pay: true` (e o organizador aceitando), já cria a cobrança pelo app; sem ela, paga na porta como sempre.
   */
  async request(userId: string, eventId: unknown, input: { description?: unknown; itemCount?: unknown; bagSize?: unknown; pay?: unknown }): Promise<CloakroomOwnTicketView> {
    const found = await this.eventOrThrow(eventId);
    const setting = await this.deps.cloakroom.findSetting(found.id);
    if (!setting || !setting.enabled) throw notFound('Este evento não tem chapelaria');
    if (found.endsAt.getTime() <= this.deps.clock.now().getTime()) throw conflict('O evento já terminou');
    if (typeof input !== 'object' || input === null) throw validationError('Dados inválidos');
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    if (description === '' || description.length > CLOAKROOM_DESCRIPTION_MAX) throw validationError('Descreva o que vai guardar', { description: `Informe de 1 a ${CLOAKROOM_DESCRIPTION_MAX} caracteres` });
    const itemCount = input.itemCount === undefined ? 1 : input.itemCount;
    if (typeof itemCount !== 'number' || !Number.isInteger(itemCount) || itemCount < 1 || itemCount > CLOAKROOM_ITEMS_MAX) throw validationError('Quantidade inválida', { itemCount: `Use de 1 a ${CLOAKROOM_ITEMS_MAX} itens` });
    let bagSize: string | null = null;
    if (setting.priceMode === 'BAG') {
      const chosen = setting.bagSizes.find((b) => typeof input.bagSize === 'string' && b.name.toLowerCase() === input.bagSize.trim().toLowerCase());
      if (!chosen) throw validationError('Escolha o tamanho do saco', { bagSize: `Use ${setting.bagSizes.map((b) => b.name).join(', ')}` });
      bagSize = chosen.name;
    }
    const all = await this.deps.cloakroom.listByEvent(found.id);
    if (all.filter((t) => t.userId === userId && OPEN.includes(t.status)).length >= CLOAKROOM_OPEN_TICKETS_MAX) throw conflict(`Você já tem ${CLOAKROOM_OPEN_TICKETS_MAX} tickets abertos neste evento`);
    if (setting.capacity !== null && this.itemsInUse(all) + itemCount > setting.capacity) throw conflict('A chapelaria está lotada');
    if (input.pay !== undefined && typeof input.pay !== 'boolean') throw validationError('Dados inválidos', { pay: 'Use true ou false' });
    if (input.pay === true && !(await this.payable(setting, itemCount, bagSize))) throw conflict('Esta chapelaria não aceita pagamento pelo app. O pagamento é na porta.');
    const taken = new Set(all.map((t) => t.code));
    let code = this.newCode();
    while (taken.has(code)) code = this.newCode();
    const id = this.deps.ids.next();
    const unpaid = { paymentStatus: 'NONE' as const, amountCents: null, chargeId: null, payCode: null, payUrl: null, paidAt: null };
    // A cobrança vem antes do ticket: se o provedor falhar, nada fica pela metade.
    const payment = input.pay === true ? await this.charge(id, found, cloakroomTicketPrice(setting, itemCount, bagSize)!, itemCount, bagSize) : unpaid;
    const ticket = await this.deps.cloakroom.createTicket({ id, placeEventId: found.id, userId, code, description, itemCount, bagSize, status: 'ISSUED', createdAt: this.deps.clock.now(), storedAt: null, returnedAt: null, ...payment });
    return this.ownView(ticket);
  }

  /**
   * Paga pelo app um ticket que já existe (pedido para pagar na porta, ou cobrança que a pessoa fechou sem pagar).
   * Com cobrança aberta, devolve a mesma em vez de criar outra.
   */
  async pay(userId: string, ticketId: unknown): Promise<CloakroomOwnTicketView> {
    const ticket = await this.ownTicket(userId, ticketId);
    if (ticket.paymentStatus === 'PAID') return this.ownView(ticket);
    if (ticket.status !== 'ISSUED' && ticket.status !== 'STORED') throw conflict(ticket.status === 'RETURNED' ? 'Estes itens já foram retirados' : 'Este ticket foi cancelado');
    if (ticket.paymentStatus === 'PENDING' && ticket.chargeId) return this.ownView(ticket);
    const found = await this.eventOrThrow(ticket.placeEventId);
    if (found.endsAt.getTime() <= this.deps.clock.now().getTime()) throw conflict('O evento já terminou');
    const setting = await this.deps.cloakroom.findSetting(found.id);
    if (!setting || !setting.enabled || !(await this.payable(setting, ticket.itemCount, ticket.bagSize))) throw conflict('Esta chapelaria não aceita pagamento pelo app. O pagamento é na porta.');
    const next: CloakroomTicketRecord = { ...ticket, ...(await this.charge(ticket.id, found, cloakroomTicketPrice(setting, ticket.itemCount, ticket.bagSize)!, ticket.itemCount, ticket.bagSize)) };
    await this.deps.cloakroom.updateTicket(next);
    return this.ownView(next);
  }

  /** Confirma o pagamento avisado pelo provedor. Repetir o aviso não paga duas vezes; valor diferente não libera. */
  async confirmCharge(chargeId: string, receivedCents?: number): Promise<{ confirmed: boolean; found: boolean }> {
    const ticket = await this.deps.cloakroom.findTicketByChargeId(chargeId);
    if (!ticket) return { confirmed: false, found: false };
    const label = await this.ticketLabel(ticket);
    if (receivedCents !== undefined && receivedCents !== ticket.amountCents) {
      await recordAudit(this.deps, {
        actorId: null, actorKind: 'SYSTEM', action: 'CLOAKROOM_PAYMENT_REFUSED', targetType: 'PLACE_EVENT', targetId: ticket.placeEventId, targetLabel: label,
        note: `Ticket #${ticket.number}: aviso de pagamento com valor diferente do pedido, não liberado`, changes: [{ field: 'valor', before: ticket.amountCents === null ? null : brl(ticket.amountCents), after: brl(receivedCents) }],
      });
      return { confirmed: false, found: true };
    }
    const confirmed = await this.deps.cloakroom.markPaid(ticket.id, this.deps.clock.now());
    if (confirmed) {
      await recordAudit(this.deps, {
        actorId: null, actorKind: 'SYSTEM', action: 'CLOAKROOM_PAID', targetType: 'PLACE_EVENT', targetId: ticket.placeEventId, targetLabel: label,
        note: `Ticket #${ticket.number}, ${ticket.itemCount} item(ns), ${ticket.amountCents === null ? '' : brl(ticket.amountCents)}${ticket.status === 'CANCELED' ? ' (ticket já cancelado: avaliar reembolso)' : ''}`,
        changes: [{ field: 'pagamento', before: 'aguardando', after: 'pago pelo app' }],
      });
    }
    return { confirmed, found: true };
  }

  /** Só no ambiente de teste: marca o ticket como pago, para experimentar o fluxo sem dinheiro. */
  async simulatePayment(userId: string, ticketId: unknown): Promise<CloakroomOwnTicketView> {
    if (!this.deps.payments.sandbox) throw forbidden('Simular pagamento só existe no ambiente de teste');
    const ticket = await this.ownTicket(userId, ticketId);
    if (ticket.paymentStatus === 'PENDING' && ticket.chargeId) await this.confirmCharge(ticket.chargeId);
    return this.ownView((await this.deps.cloakroom.findTicket(ticket.id)) ?? ticket);
  }

  /** A pessoa desiste do ticket enquanto os itens ainda não foram entregues. */
  async cancel(userId: string, ticketId: unknown): Promise<CloakroomOwnTicketView> {
    const ticket = await this.ownTicket(userId, ticketId);
    if (ticket.paymentStatus === 'PAID') throw conflict('Este ticket já foi pago pelo app: fale com a equipe da chapelaria');
    if (ticket.status !== 'ISSUED') throw conflict(ticket.status === 'STORED' ? 'Os itens já foram entregues: peça a retirada à equipe' : 'Este ticket não pode ser cancelado');
    const next: CloakroomTicketRecord = { ...ticket, status: 'CANCELED' };
    await this.deps.cloakroom.updateTicket(next);
    return this.ownView(next);
  }

  /** Todos os tickets da pessoa (mais novos primeiro), com o nome do evento. */
  async mine(userId: string): Promise<(CloakroomTicketView & { event: { id: string; title: string } })[]> {
    const tickets = await this.deps.cloakroom.listByUser(userId);
    const out: (CloakroomTicketView & { event: { id: string; title: string } })[] = [];
    for (const t of tickets) {
      const found = await this.deps.places.findEvent(t.placeEventId);
      if (found) out.push({ ...this.view(t), event: { id: found.event.id, title: found.event.title } });
    }
    return out;
  }

  // ---------------------------------------------------------------- internos

  /** Cobrar pelo app agora: há provedor e a gestão ligou os pagamentos (senão é "em breve"). */
  private async paymentsOn(): Promise<boolean> {
    return this.deps.payments.provider !== 'none' && (await this.paymentsSwitch.isEnabled());
  }

  /**
   * Pagar pelo app: organizador aceitou, os pagamentos estão ligados e há algo a cobrar.
   * Sem ticket (itemCount indefinido), basta haver algum preço maior que zero.
   */
  private async payable(setting: CloakroomSettingRecord, itemCount?: number, bagSize?: string | null): Promise<boolean> {
    if (!setting.payInApp) return false;
    const priced = itemCount === undefined
      ? (setting.priceMode === 'BAG' ? setting.bagSizes.some((b) => b.priceCents > 0) : setting.priceCents !== null && setting.priceCents > 0)
      : cloakroomTicketPrice(setting, itemCount, bagSize ?? null) !== null;
    return priced && (await this.paymentsOn());
  }

  private async charge(ticketId: string, event: PlaceEventRecord, amountCents: number, itemCount: number, bagSize: string | null): Promise<Pick<CloakroomTicketRecord, 'paymentStatus' | 'amountCents' | 'chargeId' | 'payCode' | 'payUrl' | 'paidAt'>> {
    const what = bagSize ? `${itemCount} saco${itemCount === 1 ? '' : 's'} ${bagSize}` : `${itemCount} ${itemCount === 1 ? 'item' : 'itens'}`;
    const charge = await this.deps.payments.createCharge({
      reference: ticketId,
      amountCents,
      description: `Chapelaria: ${event.title} (${what})`,
      returnPath: `/eventos/${encodeURIComponent(event.id)}`,
    });
    return { paymentStatus: 'PENDING', amountCents, chargeId: charge.chargeId, payCode: charge.pixCode, payUrl: charge.checkoutUrl, paidAt: null };
  }

  private async ownTicket(userId: string, ticketId: unknown): Promise<CloakroomTicketRecord> {
    const ticket = typeof ticketId === 'string' && ticketId.length <= 64 ? await this.deps.cloakroom.findTicket(ticketId) : undefined;
    if (!ticket || ticket.userId !== userId) throw notFound('Ticket não encontrado');
    return ticket;
  }

  private async ticketLabel(ticket: CloakroomTicketRecord): Promise<string> {
    const found = await this.deps.places.findEvent(ticket.placeEventId);
    return found ? `Chapelaria · ${found.event.title}` : 'Chapelaria';
  }

  private ownView(t: CloakroomTicketRecord): CloakroomOwnTicketView {
    const open = t.paymentStatus === 'PENDING' && (t.status === 'ISSUED' || t.status === 'STORED');
    return { ...this.view(t), payment: open ? { pixCode: t.payCode, checkoutUrl: t.payUrl } : null };
  }

  private newCode(): string {
    return this.deps.ids.next().replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase().padStart(6, '0');
  }

  private itemsInUse(tickets: CloakroomTicketRecord[]): number {
    return tickets.filter((t) => OPEN.includes(t.status)).reduce((sum, t) => sum + t.itemCount, 0);
  }

  private view(t: CloakroomTicketRecord): CloakroomTicketView {
    return { id: t.id, number: t.number, code: t.code, description: t.description, itemCount: t.itemCount, bagSize: t.bagSize, status: t.status, createdAt: t.createdAt.toISOString(), storedAt: t.storedAt?.toISOString() ?? null, returnedAt: t.returnedAt?.toISOString() ?? null, paymentStatus: t.paymentStatus, amountCents: t.amountCents, paidAt: t.paidAt?.toISOString() ?? null };
  }

  private async staffView(t: CloakroomTicketRecord): Promise<CloakroomStaffTicket> {
    const [profile] = await this.deps.users.findProfilesByIds([t.userId]);
    return { ...this.view(t), owner: profile ? { userId: profile.userId, username: profile.username, displayName: profile.displayName, avatarUrl: profile.avatarUrl } : null };
  }

  private async buildPanel(event: PlaceEventRecord): Promise<CloakroomPanel> {
    const setting = (await this.deps.cloakroom.findSetting(event.id)) ?? { placeEventId: event.id, enabled: false, priceMode: 'ITEM' as const, bagSizes: [], priceCents: null, capacity: null, note: null, payInApp: false };
    const all = await this.deps.cloakroom.listByEvent(event.id);
    const profiles = new Map((await this.deps.users.findProfilesByIds([...new Set(all.map((t) => t.userId))])).map((p) => [p.userId, p]));
    const tickets = all.map((t): CloakroomStaffTicket => {
      const p = profiles.get(t.userId);
      return { ...this.view(t), owner: p ? { userId: p.userId, username: p.username, displayName: p.displayName, avatarUrl: p.avatarUrl } : null };
    });
    return {
      event: { id: event.id, title: event.title, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() },
      setting: await this.settingView(setting),
      stats: {
        waiting: all.filter((t) => t.status === 'ISSUED').length,
        stored: all.filter((t) => t.status === 'STORED').length,
        returned: all.filter((t) => t.status === 'RETURNED').length,
        itemsInUse: this.itemsInUse(all),
        capacity: setting.capacity,
      },
      tickets,
    };
  }

  private async settingView(s: CloakroomSettingRecord): Promise<CloakroomSettingView> {
    return { enabled: s.enabled, priceMode: s.priceMode, bagSizes: s.bagSizes, priceCents: s.priceCents, capacity: s.capacity, note: s.note, payInApp: s.payInApp, payInAppAvailable: await this.paymentsOn() };
  }

  private async eventOrThrow(eventId: unknown): Promise<PlaceEventRecord> {
    const found = typeof eventId === 'string' && eventId !== '' && eventId.length <= 64 ? await this.deps.places.findEvent(eventId) : undefined;
    if (!found) throw notFound('Evento não encontrado');
    return found.event;
  }

  /** Quem não é responsável pelo local recebe "não encontrado", como no painel do local. */
  private async ownedEvent(userId: string, venueId: unknown, eventId: unknown): Promise<PlaceEventRecord> {
    const venue: VenueRecord | undefined = typeof venueId === 'string' && venueId !== '' && venueId.length <= 64 ? await this.deps.places.findVenue(venueId) : undefined;
    if (!venue || !(await canManageVenue(this.deps.places, userId, venue))) throw notFound('Local não encontrado');
    const event = await this.eventOrThrow(eventId);
    if (event.venueId !== venue.id) throw notFound('Evento não encontrado');
    return event;
  }

  private async ticketByCode(placeEventId: string, code: unknown): Promise<CloakroomTicketRecord> {
    const ticket = await this.deps.cloakroom.findTicketByCode(placeEventId, normalizeCode(code));
    if (!ticket) throw notFound('Ticket não encontrado');
    return ticket;
  }
}
