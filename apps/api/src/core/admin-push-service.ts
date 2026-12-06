import { conflict, forbidden, notFound, validationError } from './errors.ts';
import { FCM_ENDPOINT_PREFIX, NATIVE_ENDPOINT_PREFIX } from './notification-service.ts';
import type { Actor, PushSubscriptionRecord } from './types.ts';
import type { AdminPushDeliveryRecord, AdminPushPlatform, AdminPushRecord, AdminPushRepository, CoreDeps, PushSender, PushSubscriptionRepository } from './ports.ts';

const TITLE_MAX = 80;
const BODY_MAX = 240;
const USERS_MAX = 500;
const LIST_LIMIT = 100;
const PAGE = 500;
const PLATFORM_PREFIX: Record<AdminPushPlatform, string> = { IOS: NATIVE_ENDPOINT_PREFIX, ANDROID: FCM_ENDPOINT_PREFIX };

export interface AdminPushView {
  id: string;
  title: string;
  body: string;
  url: string;
  audience: 'ALL' | 'USERS';
  users: { id: string; username: string; displayName: string }[];
  platforms: AdminPushPlatform[];
  sendAt: string;
  status: AdminPushRecord['status'];
  createdAt: string;
  sentAt: string | null;
  total: number;
  delivered: number;
  failed: number;
}

export interface AdminPushDetail extends AdminPushView {
  deliveries: { user: { id: string; username: string; displayName: string } | null; platform: AdminPushPlatform; device: string | null; tokenTail: string; result: AdminPushDeliveryRecord['result']; at: string }[];
}

type Deps = Pick<CoreDeps, 'adminPushes' | 'users' | 'clock' | 'ids'> & { pushSubscriptions: PushSubscriptionRepository; push: PushSender };

function platformOf(endpoint: string): AdminPushPlatform | undefined {
  if (endpoint.startsWith(NATIVE_ENDPOINT_PREFIX)) return 'IOS';
  if (endpoint.startsWith(FCM_ENDPOINT_PREFIX)) return 'ANDROID';
  return undefined;
}

/**
 * Agendador de notificações da gestão: título, texto e link, para todo mundo com o app ou para pessoas escolhidas, no
 * iPhone e/ou no Android, na hora marcada (ou já). Cada envio guarda para quem e em qual aparelho foi.
 */
export class AdminPushService {
  private readonly deps: Deps;

  constructor(deps: Deps) {
    this.deps = deps;
  }

  private repo(actor: Actor): AdminPushRepository {
    if (actor.role !== 'ADMIN') throw forbidden('Acesso restrito a administradores');
    if (!this.deps.adminPushes) throw conflict('O agendador de notificações não está disponível neste servidor');
    return this.deps.adminPushes;
  }

  async schedule(actor: Actor, input: { title?: unknown; body?: unknown; url?: unknown; audience?: unknown; userIds?: unknown; platforms?: unknown; sendAt?: unknown }): Promise<AdminPushView> {
    const repo = this.repo(actor);
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    const url = typeof input.url === 'string' && input.url.trim() !== '' ? input.url.trim() : '/';
    const problems: Record<string, string> = {};
    if (title === '' || title.length > TITLE_MAX) problems.title = `Informe o título (até ${TITLE_MAX} caracteres)`;
    if (body === '' || body.length > BODY_MAX) problems.body = `Informe o texto (até ${BODY_MAX} caracteres)`;
    if (!url.startsWith('/') || url.startsWith('//') || url.length > 300) problems.url = 'Use um caminho do app, começando com / (ex.: /explorar)';
    const audience = input.audience === 'USERS' ? 'USERS' : input.audience === 'ALL' ? 'ALL' : undefined;
    if (!audience) problems.audience = 'Escolha para quem vai';
    const userIds = Array.isArray(input.userIds) ? [...new Set(input.userIds.filter((v): v is string => typeof v === 'string' && v.length <= 64))] : [];
    if (audience === 'USERS' && (userIds.length === 0 || userIds.length > USERS_MAX)) problems.userIds = `Escolha de 1 a ${USERS_MAX} pessoas`;
    const platforms = Array.isArray(input.platforms) ? (['IOS', 'ANDROID'] as const).filter((p) => (input.platforms as unknown[]).includes(p)) : [];
    if (platforms.length === 0) problems.platforms = 'Escolha iPhone, Android ou os dois';
    const now = this.deps.clock.now();
    const sendAt = input.sendAt === undefined || input.sendAt === null || input.sendAt === '' ? now : new Date(String(input.sendAt));
    if (Number.isNaN(sendAt.getTime())) problems.sendAt = 'Data inválida';
    else if (sendAt.getTime() < now.getTime() - 60_000) problems.sendAt = 'A hora de envio já passou';
    if (Object.keys(problems).length > 0) throw validationError('Confira os campos', problems);
    if (audience === 'USERS') {
      const found = await this.deps.users.findProfilesByIds(userIds);
      if (found.length !== userIds.length) throw validationError('Confira os campos', { userIds: 'Alguma pessoa escolhida não existe mais' });
    }
    const record: AdminPushRecord = {
      id: this.deps.ids.next(), title, body, url, audience: audience!, userIds: audience === 'USERS' ? userIds : [], platforms: [...platforms], sendAt, status: 'SCHEDULED',
      createdById: actor.userId, createdAt: now, sentAt: null, total: 0, delivered: 0, failed: 0,
    };
    await repo.create(record);
    return (await this.views([record]))[0]!;
  }

  async list(actor: Actor): Promise<AdminPushView[]> {
    return this.views(await this.repo(actor).list(LIST_LIMIT));
  }

  async detail(actor: Actor, id: unknown): Promise<AdminPushDetail> {
    const repo = this.repo(actor);
    const record = typeof id === 'string' && id.length <= 64 ? await repo.find(id) : undefined;
    if (!record) throw notFound('Notificação não encontrada');
    const deliveries = await repo.listDeliveries(record.id);
    const people = await this.people(deliveries.map((d) => d.userId));
    return {
      ...(await this.views([record]))[0]!,
      deliveries: deliveries.map((d) => ({ user: people.get(d.userId) ?? null, platform: d.platform, device: d.device, tokenTail: d.tokenTail, result: d.result, at: d.at.toISOString() })),
    };
  }

  async cancel(actor: Actor, id: unknown): Promise<AdminPushView> {
    const repo = this.repo(actor);
    if (typeof id !== 'string' || !(await repo.cancel(id))) throw conflict('Só dá para cancelar o que ainda está agendado');
    const record = await repo.find(id);
    return (await this.views([record!]))[0]!;
  }

  /** Manda as agendadas com hora vencida. Chamado a cada minuto. Devolve quantas notificações saíram. */
  async sendDue(): Promise<number> {
    const repo = this.deps.adminPushes;
    if (!repo) return 0;
    const now = this.deps.clock.now();
    const due = await repo.claimDue(now, 5);
    for (const record of due) await this.send(repo, record);
    return due.length;
  }

  private async send(repo: AdminPushRepository, record: AdminPushRecord): Promise<void> {
    const { push, pushSubscriptions, clock, ids } = this.deps;
    const wanted = new Set(record.platforms);
    const message = { title: record.title, body: record.body, url: record.url, tag: `admin-push:${record.id}` };
    let total = 0;
    let delivered = 0;
    let failed = 0;
    const deliverTo = async (subs: PushSubscriptionRecord[]) => {
      const rows: AdminPushDeliveryRecord[] = [];
      await Promise.all(
        subs.map(async (sub) => {
          const platform = platformOf(sub.endpoint);
          if (!platform || !wanted.has(platform)) return;
          let result: AdminPushDeliveryRecord['result'];
          try {
            result = await push.send(sub, message);
          } catch {
            result = 'FAILED';
          }
          if (result === 'GONE') await pushSubscriptions.remove(sub.endpoint);
          total += 1;
          if (result === 'SENT') delivered += 1;
          else failed += 1;
          rows.push({ id: ids.next(), pushId: record.id, userId: sub.userId, platform, device: sub.device ?? null, tokenTail: sub.endpoint.slice(-6), result, at: clock.now() });
        }),
      );
      if (rows.length > 0) await repo.addDeliveries(rows);
    };
    if (record.audience === 'USERS') {
      for (const userId of record.userIds) await deliverTo(await pushSubscriptions.listForUser(userId));
    } else if (pushSubscriptions.listByPrefixes) {
      const prefixes = record.platforms.map((p) => PLATFORM_PREFIX[p]);
      let after: string | null = null;
      for (;;) {
        const page: PushSubscriptionRecord[] = await pushSubscriptions.listByPrefixes(prefixes, after, PAGE);
        if (page.length === 0) break;
        await deliverTo(page);
        after = page[page.length - 1]!.endpoint;
        if (page.length < PAGE) break;
      }
    }
    await repo.finish(record.id, clock.now(), { total, delivered, failed });
  }

  private async people(userIds: string[]): Promise<Map<string, { id: string; username: string; displayName: string }>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const profiles = await this.deps.users.findProfilesByIds(unique);
    return new Map(profiles.map((p) => [p.userId, { id: p.userId, username: p.username, displayName: p.displayName }]));
  }

  private async views(records: AdminPushRecord[]): Promise<AdminPushView[]> {
    const people = await this.people(records.flatMap((r) => r.userIds));
    return records.map((r) => ({
      id: r.id, title: r.title, body: r.body, url: r.url, audience: r.audience,
      users: r.userIds.flatMap((id) => people.get(id) ?? []),
      platforms: r.platforms, sendAt: r.sendAt.toISOString(), status: r.status, createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null, total: r.total, delivered: r.delivered, failed: r.failed,
    }));
  }
}
