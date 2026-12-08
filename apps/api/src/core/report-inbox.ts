import { validationError } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { PostReportReason, ReportResolution } from './types.ts';

/** De que tabela vem a denúncia. */
export const REPORT_TYPES = ['POST', 'EVENT_STORY', 'VENUE_STORY', 'CONVERSATION', 'USER', 'FEED'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

/** O que foi denunciado (EVENT: post de evento, com o nome dele), para o app escrever "Post de @ana", "Conversa com @bia", "Flash do Bar X"... */
export type ReportSubjectKind = 'POST' | 'EVENT' | 'EVENT_STORY' | 'VENUE_STORY' | 'CONVERSATION' | 'GROUP' | 'MESSAGE' | 'PROFILE' | 'COMMENT' | 'FEED_POST' | 'FEED_COMMENT';

/** Uma denúncia feita pela pessoa, do jeito que ela vê (sem as notas internas da gestão). */
export interface ReportSnapshot {
  type: ReportType;
  id: string;
  reporterId: string;
  reason: PostReportReason;
  subjectKind: ReportSubjectKind;
  /** @usuário (sem @) ou nome do local/evento; nulo quando não se sabe mais. */
  subjectName: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  resolution: ReportResolution | null;
}

/** Resposta da gestão, com o retrato da denúncia (sobrevive ao conteúdo apagado). */
export interface ReportReplyRecord {
  id: string;
  reportType: ReportType;
  reportId: string;
  reporterId: string;
  reason: PostReportReason;
  subjectKind: ReportSubjectKind;
  subjectName: string | null;
  reportedAt: Date;
  resolution: ReportResolution;
  message: string;
  createdAt: Date;
  seenAt: Date | null;
}

export interface ReportInboxRepository {
  /** A denúncia, se ainda existir. */
  findReport(type: ReportType, id: string): Promise<ReportSnapshot | undefined>;
  /** Grava a resposta; se a denúncia já tinha uma, troca o texto e volta a contar como não vista. */
  saveReply(reply: ReportReplyRecord): Promise<void>;
  /** Denúncias feitas pela pessoa, mais novas primeiro. Fica de fora o aviso automático de quando ela bloqueia alguém. */
  listMade(reporterId: string, limit: number): Promise<ReportSnapshot[]>;
  /** Respostas que a pessoa recebeu, mais novas primeiro. */
  listReplies(reporterId: string, limit: number): Promise<ReportReplyRecord[]>;
  /** Marca como vistas (todas, ou só as desses ids). */
  markSeen(reporterId: string, ids: string[] | undefined, at: Date): Promise<void>;
}

export const REPORT_REPLY_MAX = 1000;
const LIST_LIMIT = 200;

export type MyReportStatus = 'OPEN' | ReportResolution;

export interface MyReportView {
  /** `${type}:${id}`: único entre as tabelas. */
  key: string;
  type: ReportType;
  reason: PostReportReason;
  subject: { kind: ReportSubjectKind; name: string | null };
  createdAt: string;
  status: MyReportStatus;
  resolvedAt: string | null;
  reply: { id: string; message: string; createdAt: string; seen: boolean } | null;
}

/** Texto da resposta: opcional, até `REPORT_REPLY_MAX` caracteres. */
export function replyText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validationError('Dados inválidos', { reply: 'Resposta inválida' });
  const text = value.trim();
  if (text === '') return null;
  if (Array.from(text).length > REPORT_REPLY_MAX) throw validationError('Dados inválidos', { reply: `A resposta pode ter até ${REPORT_REPLY_MAX} caracteres` });
  return text;
}

function preview(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return Array.from(flat).length > max ? `${Array.from(flat).slice(0, max - 1).join('')}…` : flat;
}

function replyView(r: ReportReplyRecord): NonNullable<MyReportView['reply']> {
  return { id: r.id, message: r.message, createdAt: r.createdAt.toISOString(), seen: r.seenAt !== null };
}

/**
 * Denúncias do ponto de vista de quem denunciou: a lista em Configurações > Suas denúncias, o aviso com a resposta da gestão
 * ao abrir o app e o envio da resposta (chamado pela gestão ao decidir a denúncia).
 */
export class ReportInboxService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  /** Tudo o que a pessoa denunciou, com a situação e a resposta da gestão, quando houver. */
  async mine(userId: string): Promise<{ items: MyReportView[] }> {
    const [made, replies] = await Promise.all([this.deps.reportInbox.listMade(userId, LIST_LIMIT), this.deps.reportInbox.listReplies(userId, LIST_LIMIT)]);
    const byKey = new Map(replies.map((r) => [`${r.reportType}:${r.reportId}`, r]));
    const items: MyReportView[] = made.map((m) => {
      const key = `${m.type}:${m.id}`;
      const reply = byKey.get(key);
      byKey.delete(key);
      return {
        key, type: m.type, reason: m.reason, subject: { kind: m.subjectKind, name: m.subjectName }, createdAt: m.createdAt.toISOString(),
        status: m.resolution ?? (reply ? reply.resolution : 'OPEN'), resolvedAt: (m.resolvedAt ?? reply?.createdAt ?? null)?.toISOString() ?? null,
        reply: reply ? replyView(reply) : null,
      };
    });
    // Conteúdo apagado leva a denúncia junto; a resposta guardada continua mostrando o que foi denunciado.
    for (const r of byKey.values()) {
      items.push({
        key: `${r.reportType}:${r.reportId}`, type: r.reportType, reason: r.reason, subject: { kind: r.subjectKind, name: r.subjectName }, createdAt: r.reportedAt.toISOString(),
        status: r.resolution, resolvedAt: r.createdAt.toISOString(), reply: replyView(r),
      });
    }
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items };
  }

  /** Respostas que a pessoa ainda não viu: o app mostra num aviso ao abrir. */
  async unseen(userId: string): Promise<{ items: MyReportView[] }> {
    const replies = (await this.deps.reportInbox.listReplies(userId, 20)).filter((r) => r.seenAt === null);
    return {
      items: replies.map((r) => ({
        key: `${r.reportType}:${r.reportId}`, type: r.reportType, reason: r.reason, subject: { kind: r.subjectKind, name: r.subjectName }, createdAt: r.reportedAt.toISOString(),
        status: r.resolution, resolvedAt: r.createdAt.toISOString(), reply: replyView(r),
      })),
    };
  }

  /** `ids` ausente: marca todas. */
  async markSeen(userId: string, ids: unknown): Promise<{ ok: true }> {
    let list: string[] | undefined;
    if (ids !== undefined && ids !== null) {
      if (!Array.isArray(ids) || ids.length > 50 || ids.some((id) => typeof id !== 'string' || id.length > 64)) throw validationError('Dados inválidos', { ids: 'Lista inválida' });
      list = ids as string[];
    }
    await this.deps.reportInbox.markSeen(userId, list, this.deps.clock.now());
    return { ok: true };
  }

  /**
   * Manda a resposta da gestão para quem denunciou (aviso no sino e push). Sem a denúncia (já apagada), não faz nada.
   * Devolve se enviou.
   */
  async reply(type: ReportType, reportId: string, resolution: ReportResolution, message: string): Promise<boolean> {
    const report = await this.deps.reportInbox.findReport(type, reportId);
    if (!report) return false;
    const now = this.deps.clock.now();
    await this.deps.reportInbox.saveReply({
      id: this.deps.ids.next(), reportType: type, reportId: report.id, reporterId: report.reporterId, reason: report.reason,
      subjectKind: report.subjectKind, subjectName: report.subjectName, reportedAt: report.createdAt, resolution, message, createdAt: now, seenAt: null,
    });
    await this.deps.notifier.notify({
      userId: report.reporterId, type: 'REPORT_REPLY', title: 'A equipe do AskouT respondeu sua denúncia', body: preview(message), url: '/configuracao/denuncias', dedupeKey: `report-reply:${type}:${report.id}`,
    });
    return true;
  }
}
