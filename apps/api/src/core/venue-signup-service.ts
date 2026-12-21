import { conflict, forbidden, notFound, rateLimited, validationError } from './errors.ts';
import type { CoreDeps, VenueSignupRecord } from './ports.ts';
import type { Actor, AuditAction, ClaimStatus } from './types.ts';

/** Envios aceitos da mesma rede por hora (um bar manda um; folga para quem errou e reenviou). */
export const SIGNUP_PER_NETWORK_PER_HOUR = 5;
const HOUR = 3_600_000;
const NAME_MAX = 120;
const CITY_MAX = 80;
const ADDRESS_MAX = 200;
const EMAIL_MAX = 160;
const MESSAGE_MAX = 1000;

/** O que a gestão vê de cada inscrição (sem o hash da rede). */
export type VenueSignupView = Omit<VenueSignupRecord, 'networkKey'>;

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max + 1) : '';
}

/** "@bar.do.ze", "bar.do.ze" ou o link do perfil viram "bar.do.ze". */
export function instagramHandle(v: unknown): string | null {
  const raw = text(v, 200);
  if (!raw) return null;
  const fromUrl = /instagram\.com\/([A-Za-z0-9._]+)/i.exec(raw)?.[1];
  const handle = (fromUrl ?? raw).replace(/^@+/, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? handle.toLowerCase() : null;
}

/** Só os dígitos; aceita com ou sem +55. Celular ou fixo do Brasil com DDD. */
export function brazilPhone(v: unknown): string | null {
  let d = typeof v === 'string' ? v.replace(/\D/g, '') : '';
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
}

function view(r: VenueSignupRecord): VenueSignupView {
  const { networkKey: _hidden, ...rest } = r;
  return rest;
}

/**
 * Formulário "Cadastre seu bar" do site. Qualquer pessoa envia, sem conta; a inscrição cai na gestão
 * (Inscrições de bares) para aprovar ou recusar. Aprovar não cria o local sozinho: a equipe entra em contato
 * e cadastra ou passa o local para a pessoa.
 */
export class VenueSignupService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  private repo() {
    if (!this.deps.venueSignups) throw conflict('Inscrições pelo site estão indisponíveis no momento');
    return this.deps.venueSignups;
  }

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  /** Envio público. `website` é um campo escondido no formulário: se vier preenchido, é robô (fingimos que deu certo). */
  async submit(networkKey: string, body: Record<string, unknown>): Promise<{ ok: true }> {
    const repo = this.repo();
    if (typeof body.website === 'string' && body.website.trim() !== '') return { ok: true };

    const venueName = text(body.venueName, NAME_MAX);
    const city = text(body.city, CITY_MAX);
    const address = text(body.address, ADDRESS_MAX) || null;
    const contactName = text(body.contactName, NAME_MAX);
    const email = text(body.email, EMAIL_MAX).toLowerCase();
    const phone = brazilPhone(body.phone);
    const instagramRaw = text(body.instagram, 200);
    const instagram = instagramHandle(instagramRaw);
    const message = text(body.message, MESSAGE_MAX) || null;

    const errors: Record<string, string> = {};
    if (venueName.length < 2) errors.venueName = 'Informe o nome do local';
    else if (venueName.length > NAME_MAX) errors.venueName = `Até ${NAME_MAX} caracteres`;
    if (city.length < 2) errors.city = 'Informe a cidade';
    else if (city.length > CITY_MAX) errors.city = `Até ${CITY_MAX} caracteres`;
    if (address && address.length > ADDRESS_MAX) errors.address = `Até ${ADDRESS_MAX} caracteres`;
    if (contactName.length < 2) errors.contactName = 'Informe o seu nome';
    else if (contactName.length > NAME_MAX) errors.contactName = `Até ${NAME_MAX} caracteres`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > EMAIL_MAX) errors.email = 'E-mail inválido';
    if (!phone) errors.phone = 'Telefone com DDD';
    if (instagramRaw && !instagram) errors.instagram = 'Instagram inválido';
    if (message && message.length > MESSAGE_MAX) errors.message = `Até ${MESSAGE_MAX} caracteres`;
    if (body.consent !== true) errors.consent = 'É preciso concordar para a equipe entrar em contato';
    if (Object.keys(errors).length > 0) throw validationError('Confira os campos do formulário', errors);

    const now = this.deps.clock.now();
    if (networkKey && (await repo.countByNetworkSince(networkKey, new Date(now.getTime() - HOUR))) >= SIGNUP_PER_NETWORK_PER_HOUR) {
      throw rateLimited('Recebemos vários envios daqui. Tente de novo mais tarde.', 3600);
    }
    // Mesmo local e mesmo e-mail ainda em análise: não duplica a fila, só confirma.
    if (await repo.findPendingDuplicate(email, venueName)) return { ok: true };

    await repo.create({
      id: this.deps.ids.next(), venueName, city, address, instagram, contactName, email, phone: phone as string, message, networkKey,
      status: 'PENDING', reviewNote: null, reviewedBy: null, reviewedAt: null, createdAt: now,
    });
    return { ok: true };
  }

  async list(actor: Actor, query: { status?: unknown; limit?: unknown }): Promise<VenueSignupView[]> {
    this.assertAdmin(actor);
    const status: ClaimStatus = query.status === 'APPROVED' || query.status === 'REJECTED' ? query.status : 'PENDING';
    const n = Number(query.limit);
    const limit = Number.isInteger(n) && n > 0 && n <= 200 ? n : 100;
    return (await this.repo().listByStatus(status, limit)).map(view);
  }

  async countPending(): Promise<number> {
    return this.deps.venueSignups ? this.deps.venueSignups.countByStatus('PENDING') : 0;
  }

  async review(actor: Actor, id: unknown, decision: unknown, note: unknown): Promise<VenueSignupView> {
    this.assertAdmin(actor);
    if (decision !== 'APPROVED' && decision !== 'REJECTED') throw validationError('Decisão inválida', { decision: 'Use APPROVED ou REJECTED' });
    const reviewNote = text(note, MESSAGE_MAX) || null;
    if (reviewNote && reviewNote.length > MESSAGE_MAX) throw validationError('Nota longa demais', { note: `Até ${MESSAGE_MAX} caracteres` });
    const repo = this.repo();
    const found = typeof id === 'string' && id.length <= 64 ? await repo.findById(id) : undefined;
    if (!found) throw notFound('Inscrição não encontrada');
    const now = this.deps.clock.now();
    if (!(await repo.review(found.id, decision, actor.userId, reviewNote, now))) throw conflict('Esta inscrição já foi decidida');
    const action: AuditAction = decision === 'APPROVED' ? 'VENUE_SIGNUP_APPROVED' : 'VENUE_SIGNUP_REJECTED';
    await this.deps.admin.addAudit({
      id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action, targetType: 'VENUE_SIGNUP', targetId: found.id, note: reviewNote,
      createdAt: now, targetLabel: found.venueName, changes: [{ field: 'situação', before: 'em análise', after: decision === 'APPROVED' ? 'aprovada' : 'recusada' }],
    });
    return view({ ...found, status: decision, reviewNote, reviewedBy: actor.userId, reviewedAt: now });
  }
}
