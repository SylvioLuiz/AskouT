import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { Actor } from './types.ts';
import {
  ACCESS_LOG_RETENTION_DAYS, ACCESS_LOG_WINDOW_MS, JUDICIAL_SCOPES, JUDICIAL_SCOPE_LABEL, buildPackage, shapeDataset,
} from './judicial.ts';
import type { AccessSurface, JudicialCase, JudicialDataset, JudicialPackage, JudicialRepository, JudicialScope, LegalHoldRecord } from './judicial.ts';

const DAY = 86_400_000;
const MAX_WINDOW_ENTRIES = 50_000;

export interface JudicialOverview {
  legalHold: { since: Date; reason: string; by: string | null; byUsername: string | null } | null;
  accessLogs: { count: number; oldest: Date | null; newest: Date | null; retentionDays: number };
  accountDeleted: boolean;
  preservedMessages: number;
  scopes: { value: JudicialScope; label: string }[];
}

const text = (v: unknown, max: number, field: string, required: boolean, problems: Record<string, string>, msg: string): string | null => {
  if (typeof v !== 'string' || v.trim() === '') {
    if (required) problems[field] = msg;
    return null;
  }
  const t = v.trim();
  if (Array.from(t).length > max) {
    problems[field] = `Até ${max} caracteres`;
    return null;
  }
  return t;
};

function parseDay(v: unknown, endOfDay: boolean): Date | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // Dia no horário de Brasília (UTC-3, sem horário de verão desde 2019).
  const d = new Date(`${v}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Proteção judicial: retenção legal por pessoa, registros de acesso (Marco Civil, art. 15) e o pacote de exportação para
 * atender ordem judicial. Só admin; tudo vai para a auditoria (quem, quando, processo, motivo e o SHA-256 do pacote).
 */
export class JudicialService {
  private readonly deps: CoreDeps;
  private readonly repo: JudicialRepository | undefined;
  private readonly lastSeen = new Map<string, number>();

  constructor(deps: CoreDeps) {
    this.deps = deps;
    this.repo = deps.judicial;
  }

  private need(): JudicialRepository {
    if (!this.repo) throw conflict('Proteção judicial indisponível neste ambiente');
    return this.repo;
  }

  private assertAdmin(actor: Actor): void {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
  }

  private validId(userId: unknown): string {
    if (typeof userId !== 'string' || userId.length === 0 || userId.length > 64) throw notFound('Usuário não encontrado');
    return userId;
  }

  private async label(userId: string): Promise<string | null> {
    const p = await this.deps.users.findProfileById(userId);
    return p ? `@${p.username}` : null;
  }

  // ---------- Registros de acesso ----------

  /**
   * Guarda data, hora, IP (e porta, quando houver) de uso da aplicação. Uma linha por pessoa, IP e superfície a cada
   * 10 minutos. Melhor esforço: nunca derruba a requisição.
   */
  async recordAccess(input: { userId: string; ip: string | undefined; port?: number | null; userAgent?: string | null; surface: AccessSurface }): Promise<void> {
    if (!this.repo || !input.ip) return;
    const now = this.deps.clock.now().getTime();
    const key = `${input.userId}|${input.ip}|${input.port ?? ''}|${input.surface}`;
    const last = this.lastSeen.get(key);
    if (last !== undefined && now - last < ACCESS_LOG_WINDOW_MS) return;
    if (this.lastSeen.size > MAX_WINDOW_ENTRIES) this.lastSeen.clear();
    this.lastSeen.set(key, now);
    try {
      await this.repo.addAccessLog({
        id: this.deps.ids.next(), userId: input.userId, ip: input.ip.slice(0, 64), port: input.port ?? null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null, surface: input.surface, at: new Date(now),
      });
    } catch {
      this.lastSeen.delete(key);
    }
  }

  /** Apaga registros de acesso com mais de ACCESS_LOG_RETENTION_DAYS dias, menos os de quem está sob retenção legal. */
  async purgeAccessLogs(): Promise<number> {
    if (!this.repo) return 0;
    return this.repo.purgeAccessLogs(new Date(this.deps.clock.now().getTime() - ACCESS_LOG_RETENTION_DAYS * DAY));
  }

  // ---------- Retenção legal ----------

  async overview(actor: Actor, userId: unknown): Promise<JudicialOverview> {
    this.assertAdmin(actor);
    const repo = this.need();
    const id = this.validId(userId);
    const user = await this.deps.users.findById(id);
    const preserved = await repo.listPreserved(id);
    const accountDeleted = !user && preserved.some((p) => p.kind === 'ACCOUNT_DELETED');
    if (!user && !accountDeleted) throw notFound('Usuário não encontrado');
    const hold = await repo.getHold(id);
    const summary = await repo.accessLogSummary(id);
    return {
      legalHold: hold ? { since: hold.since, reason: hold.reason, by: hold.by, byUsername: hold.by ? await this.label(hold.by) : null } : null,
      accessLogs: { ...summary, retentionDays: ACCESS_LOG_RETENTION_DAYS },
      accountDeleted,
      preservedMessages: preserved.filter((p) => p.kind !== 'ACCOUNT_DELETED').length,
      scopes: JUDICIAL_SCOPES.map((value) => ({ value, label: JUDICIAL_SCOPE_LABEL[value] })),
    };
  }

  /**
   * Liga ou desliga a retenção legal. Ligada: os registros de acesso não expiram, mensagens apagadas pela pessoa ou por quem
   * conversa com ela ficam guardadas e, se ela apagar a conta, uma cópia completa fica preservada para a Justiça.
   * A pessoa não é avisada.
   */
  async setLegalHold(actor: Actor, userId: unknown, input: { on?: unknown; reason?: unknown }): Promise<{ legalHold: boolean }> {
    this.assertAdmin(actor);
    const repo = this.need();
    const id = this.validId(userId);
    if (typeof input.on !== 'boolean') throw validationError('Dados inválidos', { on: 'Use verdadeiro ou falso' });
    const problems: Record<string, string> = {};
    const reason = text(input.reason, 400, 'reason', true, problems, 'Informe o processo ou o motivo');
    if (Object.keys(problems).length > 0) throw validationError('Dados inválidos', problems);
    const current = await repo.getHold(id);
    const user = await this.deps.users.findById(id);
    if (!user && !current) throw notFound('Usuário não encontrado');
    const label = (await this.label(id)) ?? current?.label ?? null;
    const now = this.deps.clock.now();
    if (input.on) {
      if (current) throw conflict('A retenção legal já está ligada nesta conta');
      const hold: LegalHoldRecord = { userId: id, label, reason: reason!, since: now, by: actor.userId };
      await repo.setHold(id, hold);
    } else {
      if (!current) throw conflict('A retenção legal já está desligada nesta conta');
      await repo.setHold(id, null);
    }
    await this.deps.admin.addAudit({
      id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action: input.on ? 'LEGAL_HOLD_ON' : 'LEGAL_HOLD_OFF', targetType: 'USER', targetId: id,
      targetLabel: label, note: reason, createdAt: now,
      changes: [{ field: 'retenção legal', before: current ? 'ligada' : 'desligada', after: input.on ? 'ligada' : 'desligada' }],
    });
    return { legalHold: input.on };
  }

  /**
   * Antes de apagar uma conta: se a pessoa está sob retenção, guarda tudo; se conversou com alguém sob retenção, guarda as
   * mensagens dela nessas conversas. Se não conseguir guardar, a exclusão não acontece.
   */
  async preserveBeforeAccountDeletion(userId: string): Promise<void> {
    const repo = this.repo;
    if (!repo) return;
    const now = this.deps.clock.now();
    const hold = await repo.getHold(userId);
    if (hold) {
      const data = await repo.collect(userId, new Date(0), now);
      await repo.preserve({ id: this.deps.ids.next(), userId, kind: 'ACCOUNT_DELETED', refId: userId, data: { label: (await this.label(userId)) ?? hold.label, dataset: data }, createdAt: now });
      await this.deps.admin.addAudit({
        id: this.deps.ids.next(), adminId: null, actorKind: 'SYSTEM', action: 'LEGAL_HOLD_PRESERVED', targetType: 'USER', targetId: userId,
        targetLabel: hold.label, note: 'A pessoa apagou a conta; uma cópia completa ficou preservada pela retenção legal', createdAt: now,
      });
    }
    for (const group of await repo.messagesToHeld(userId)) {
      if (group.messages.length === 0) continue;
      await repo.preserve({ id: this.deps.ids.next(), userId: group.heldUserId, kind: 'COUNTERPART_DELETED', refId: userId, data: { conversationId: group.conversationId, messages: group.messages }, createdAt: now });
    }
  }

  /** Antes de apagar uma mensagem para todos: guarda o texto original se alguém da conversa está sob retenção. */
  async preserveBeforeMessageDeletion(message: { id: string; conversationId: string; senderId: string; kind: string; body: string; createdAt: Date }): Promise<void> {
    const repo = this.repo;
    if (!repo) return;
    const held = await repo.heldParticipants(message.conversationId);
    const now = this.deps.clock.now();
    for (const userId of held) {
      await repo.preserve({
        id: this.deps.ids.next(), userId, kind: 'MESSAGE_DELETED', refId: message.id,
        data: { conversationId: message.conversationId, senderId: message.senderId, kind: message.kind, body: message.body, sentAt: message.createdAt.toISOString(), deletedAt: now.toISOString() },
        createdAt: now,
      });
    }
  }

  async preservedAccounts(actor: Actor): Promise<{ userId: string; label: string | null; deletedAt: Date; legalHold: boolean }[]> {
    this.assertAdmin(actor);
    const repo = this.need();
    const rows = await repo.listPreservedAccounts();
    const held = new Set(await repo.heldAmong(rows.map((r) => r.userId)));
    return rows.map((r) => ({ userId: r.userId, label: r.label, deletedAt: r.createdAt, legalHold: held.has(r.userId) }));
  }

  // ---------- Exportação judicial ----------

  async exportPackage(actor: Actor, userId: unknown, input: Record<string, unknown>): Promise<JudicialPackage> {
    this.assertAdmin(actor);
    const repo = this.need();
    const id = this.validId(userId);
    const problems: Record<string, string> = {};
    const caseNumber = text(input['caseNumber'], 80, 'caseNumber', true, problems, 'Informe o número do processo');
    const court = text(input['court'], 200, 'court', true, problems, 'Informe o juízo ou a vara');
    const authority = text(input['authority'], 200, 'authority', false, problems, '');
    const documentRef = text(input['documentRef'], 120, 'documentRef', false, problems, '');
    const legalBasis = text(input['legalBasis'], 300, 'legalBasis', false, problems, '');
    const reason = text(input['reason'], 400, 'reason', true, problems, 'Explique o que a ordem pede');
    const from = parseDay(input['from'], false);
    const to = parseDay(input['to'], true);
    if (!from) problems['from'] = 'Informe a data inicial';
    if (!to) problems['to'] = 'Informe a data final';
    if (from && to && from > to) problems['to'] = 'A data final vem antes da inicial';
    const rawScopes = Array.isArray(input['scopes']) ? input['scopes'] : [];
    const scopes = JUDICIAL_SCOPES.filter((s) => rawScopes.includes(s));
    if (scopes.length === 0) problems['scopes'] = 'Escolha ao menos um tipo de dado';
    if (Object.keys(problems).length > 0) throw validationError('Dados inválidos', problems);

    const user = await this.deps.users.findById(id);
    const preserved = await repo.listPreserved(id);
    const snapshot = preserved.find((p) => p.kind === 'ACCOUNT_DELETED');
    let base: JudicialDataset;
    let label: string | null;
    if (user) {
      base = await repo.collect(id, from!, to!);
      label = await this.label(id);
    } else if (snapshot) {
      const d = snapshot.data as { label?: string | null; dataset: JudicialDataset };
      base = d.dataset;
      // Registros de acesso continuam crescendo até a exclusão; os da cópia bastam, mas junta os que ficaram na tabela.
      const live = await repo.collect(id, from!, to!);
      const seen = new Set(base.accessLogs.map((a) => `${a.at}|${a.ip}`));
      base = { ...base, accessLogs: [...base.accessLogs, ...live.accessLogs.filter((a) => !seen.has(`${a.at}|${a.ip}`))] };
      label = d.label ?? null;
    } else {
      throw notFound('Usuário não encontrado');
    }
    const data = shapeDataset(base, preserved, scopes, from!, to!);
    const hold = await repo.getHold(id);
    const now = this.deps.clock.now();
    const kase: JudicialCase = { caseNumber: caseNumber!, court: court!, authority, documentRef, legalBasis, reason: reason!, from: from!, to: to!, scopes };
    const adminLabel = await this.label(actor.userId);
    const pkg = buildPackage(
      {
        packageId: this.deps.ids.next(), generatedAt: now,
        generatedBy: { id: actor.userId, username: adminLabel ? adminLabel.slice(1) : null },
        subject: { id, username: label ? label.replace(/^@/, '') : null, email: base.profile?.email ?? user?.email ?? null, accountDeleted: !user },
        legalHold: hold !== undefined,
      },
      kase, data,
    );
    // Sem registro na auditoria, sem pacote: aqui não é "melhor esforço".
    const messages = data.conversations.reduce((s, c) => s + c.messages.length, 0);
    await this.deps.admin.addAudit({
      id: this.deps.ids.next(), adminId: actor.userId, actorKind: 'ADMIN', action: 'JUDICIAL_EXPORT', targetType: 'USER', targetId: id, targetLabel: label,
      note: `Processo ${caseNumber} · ${court} · ${reason}`.slice(0, 400),
      changes: [
        { field: 'processo', before: null, after: caseNumber },
        { field: 'juízo', before: null, after: court },
        ...(authority ? [{ field: 'autoridade', before: null, after: authority }] : []),
        ...(documentRef ? [{ field: 'ofício', before: null, after: documentRef }] : []),
        { field: 'período', before: null, after: `${String(input['from'])} a ${String(input['to'])}` },
        { field: 'escopo', before: null, after: scopes.map((s) => JUDICIAL_SCOPE_LABEL[s]).join(', ') },
        { field: 'itens', before: null, after: `${messages} mensagens, ${data.accessLogs.length} acessos, ${data.content.length} publicações` },
        { field: 'arquivo', before: null, after: pkg.filename },
        { field: 'SHA-256 do pacote', before: null, after: pkg.sha256 },
      ],
      createdAt: now,
    });
    return pkg;
  }
}
