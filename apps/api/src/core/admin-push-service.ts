import { conflict, forbidden, notFound, validationError } from './errors.ts';
import { boundingBox, distanceMeters } from './geo.ts';
import { FCM_ENDPOINT_PREFIX, NATIVE_ENDPOINT_PREFIX } from './notification-service.ts';
import type { Actor, PushSubscriptionRecord } from './types.ts';
import type { AdminPushDeliveryRecord, AdminPushPlatform, AdminPushRecord, AdminPushRepository, CoreDeps, PushSender, PushSubscriptionRepository } from './ports.ts';

const TITLE_MAX = 80;
const BODY_MAX = 240;
const USERS_MAX = 500;
const LIST_LIMIT = 100;
const PAGE = 500;
const PLATFORM_PREFIX: Record<AdminPushPlatform, string> = { IOS: NATIVE_ENDPOINT_PREFIX, ANDROID: FCM_ENDPOINT_PREFIX };
const AREAS_MAX = 20;
const RADIUS_MIN_KM = 0.5;
const RADIUS_MAX_KM = 300;
/** Teto de regiões lidas por área (um estado grande pode ter muita gente). */
const REGION_SCAN = 50_000;
const PREVIEW_LIST = 300;
const CHUNK = 500;
/** Parâmetro que vai no link da notificação: o app avisa o toque e tira ele da URL (ver apps/web/src/lib/push-opened.ts). */
export const PUSH_OPENED_PARAM = 'pn';

/** Link enviado ao aparelho: o caminho escolhido com o id da notificação, para contar quem tocou. */
export function markedPushUrl(url: string, pushId: string): string {
  const hash = url.indexOf('#');
  const path = hash === -1 ? url : url.slice(0, hash);
  const rest = hash === -1 ? '' : url.slice(hash);
  return `${path}${path.includes('?') ? '&' : '?'}${PUSH_OPENED_PARAM}=${encodeURIComponent(pushId)}${rest}`;
}

type Audience = 'ALL' | 'USERS' | 'AREA';
/** Uma área já entendida: o retângulo para buscar no banco e a conta exata de "está dentro". */
interface ResolvedArea {
  label: string;
  box: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  contains(lat: number, lng: number): boolean;
}

export interface AdminPushPreview {
  audience: Audience;
  /** Pessoas no público (em ALL, só quem tem o app). */
  people: number;
  /** Pessoas com pelo menos um aparelho nos sistemas escolhidos (as que de fato recebem). */
  withApp: number;
  /** Aparelhos que vão receber. */
  devices: number;
  /** Alguma área passou do teto de leitura: a contagem pode estar abaixo do real. */
  truncated: boolean;
  /** Até 300 pessoas, primeiro as que têm o app. */
  items: { id: string; username: string; displayName: string; platforms: AdminPushPlatform[]; place: string | null }[];
}

export interface AdminPushView {
  id: string;
  title: string;
  body: string;
  url: string;
  audience: Audience;
  /** Só em USERS (em AREA a lista pode ser grande: veja `recipients`). */
  users: { id: string; username: string; displayName: string }[];
  /** Quantas pessoas na lista (USERS e AREA); null em ALL. */
  recipients: number | null;
  areaLabel: string | null;
  platforms: AdminPushPlatform[];
  sendAt: string;
  status: AdminPushRecord['status'];
  createdAt: string;
  sentAt: string | null;
  total: number;
  delivered: number;
  failed: number;
  /** Pessoas que tocaram na notificação (cada uma conta uma vez). */
  opened: number;
}

export interface AdminPushDetail extends AdminPushView {
  /** Pessoas com pelo menos um aparelho que recebeu (base da taxa de abertura). */
  reached: number;
  deliveries: { user: { id: string; username: string; displayName: string } | null; platform: AdminPushPlatform; device: string | null; tokenTail: string; result: AdminPushDeliveryRecord['result']; at: string; openedAt: string | null }[];
}

type Deps = Pick<CoreDeps, 'adminPushes' | 'users' | 'regions' | 'areas' | 'clock' | 'ids'> & { pushSubscriptions: PushSubscriptionRepository; push: PushSender };

function platformOf(endpoint: string): AdminPushPlatform | undefined {
  if (endpoint.startsWith(NATIVE_ENDPOINT_PREFIX)) return 'IOS';
  if (endpoint.startsWith(FCM_ENDPOINT_PREFIX)) return 'ANDROID';
  return undefined;
}

/**
 * Agendador de notificações da gestão: título, texto e link, para todo mundo com o app, para pessoas escolhidas ou por
 * localização (municípios, estados ou um raio em volta de um ponto, sobre a "Minha região" de cada pessoa), no iPhone
 * e/ou no Android, na hora marcada (ou já). Antes, a prévia mostra para quem vai. Cada envio guarda para quem e em qual aparelho foi.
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

  async schedule(actor: Actor, input: { title?: unknown; body?: unknown; url?: unknown; audience?: unknown; userIds?: unknown; areas?: unknown; platforms?: unknown; sendAt?: unknown }): Promise<AdminPushView> {
    const repo = this.repo(actor);
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    const url = typeof input.url === 'string' && input.url.trim() !== '' ? input.url.trim() : '/';
    const problems: Record<string, string> = {};
    if (title === '' || title.length > TITLE_MAX) problems.title = `Informe o título (até ${TITLE_MAX} caracteres)`;
    if (body === '' || body.length > BODY_MAX) problems.body = `Informe o texto (até ${BODY_MAX} caracteres)`;
    if (!url.startsWith('/') || url.startsWith('//') || url.length > 300) problems.url = 'Use um caminho do app, começando com / (ex.: /explorar)';
    const target = this.target(input, problems);
    const now = this.deps.clock.now();
    const sendAt = input.sendAt === undefined || input.sendAt === null || input.sendAt === '' ? now : new Date(String(input.sendAt));
    if (Number.isNaN(sendAt.getTime())) problems.sendAt = 'Data inválida';
    else if (sendAt.getTime() < now.getTime() - 60_000) problems.sendAt = 'A hora de envio já passou';
    if (Object.keys(problems).length > 0) throw validationError('Confira os campos', problems);
    const { audience, platforms, areas } = target;
    let userIds = target.userIds;
    if (audience === 'USERS') {
      const found = await this.deps.users.findProfilesByIds(userIds);
      if (found.length !== userIds.length) throw validationError('Confira os campos', { userIds: 'Alguma pessoa escolhida não existe mais' });
    }
    if (audience === 'AREA') {
      // A lista sai congelada aqui: é a mesma gente que a prévia mostrou, mesmo que a notificação seja agendada.
      userIds = [...(await this.areaPeople(areas)).regions.keys()];
      if (userIds.length === 0) throw validationError('Confira os campos', { areas: 'Ninguém salvou a região dentro dessas áreas' });
    }
    const record: AdminPushRecord = {
      id: this.deps.ids.next(), title, body, url, audience, userIds: audience === 'ALL' ? [] : userIds, areaLabel: audience === 'AREA' ? areas.map((a) => a.label).join(' · ').slice(0, 500) : null,
      platforms, sendAt, status: 'SCHEDULED', createdById: actor.userId, createdAt: now, sentAt: null, total: 0, delivered: 0, failed: 0, opened: 0,
    };
    await repo.create(record);
    return (await this.views([record]))[0]!;
  }

  /** Lista de áreas (municípios e estados) para escolher pelo nome. */
  async areaSearch(actor: Actor, query: unknown): Promise<{ items: { kind: 'CITY' | 'STATE'; code: string; label: string }[] }> {
    this.repo(actor);
    if (!this.deps.areas || typeof query !== 'string') return { items: [] };
    return { items: this.deps.areas.search(query.slice(0, 80), 12) };
  }

  /** Para quem vai, antes de enviar: quantas pessoas, quantas têm o app nos sistemas escolhidos, e a lista. */
  async preview(actor: Actor, input: { audience?: unknown; userIds?: unknown; areas?: unknown; platforms?: unknown }): Promise<AdminPushPreview> {
    this.repo(actor);
    const problems: Record<string, string> = {};
    const { audience, userIds, areas, platforms } = this.target(input, problems);
    if (Object.keys(problems).length > 0) throw validationError('Confira os campos', problems);
    const wanted = new Set(platforms);
    let ids: string[];
    let truncated = false;
    let regions = new Map<string, { lat: number; lng: number }>();
    const devices = new Map<string, Set<AdminPushPlatform>>();
    let deviceCount = 0;
    const count = (subs: PushSubscriptionRecord[]) => {
      for (const sub of subs) {
        const platform = platformOf(sub.endpoint);
        if (!platform || !wanted.has(platform)) continue;
        deviceCount += 1;
        devices.set(sub.userId, (devices.get(sub.userId) ?? new Set()).add(platform));
      }
    };
    if (audience === 'ALL') {
      await this.eachPrefixPage(platforms, async (page) => count(page));
      ids = [...devices.keys()];
    } else {
      if (audience === 'AREA') {
        const found = await this.areaPeople(areas);
        regions = found.regions;
        truncated = found.truncated;
        ids = [...regions.keys()];
      } else ids = userIds;
      for (let i = 0; i < ids.length; i += CHUNK) count(await this.subsFor(ids.slice(i, i + CHUNK)));
    }
    const ordered = [...ids].sort((a, b) => Number(devices.has(b)) - Number(devices.has(a)));
    const shown = ordered.slice(0, PREVIEW_LIST);
    const profiles = new Map((await this.deps.users.findProfilesByIds(shown)).map((p) => [p.userId, p]));
    const areasCatalog = this.deps.areas;
    const placeOf = (id: string) => {
      const at = regions.get(id);
      return at && areasCatalog ? (areasCatalog.locate(at.lat, at.lng) ?? null) : null;
    };
    const places = new Map(shown.map((id) => [id, placeOf(id)]));
    // Quem tem o app primeiro; depois por cidade e @, para ler a lista com calma.
    shown.sort((a, b) => Number(devices.has(b)) - Number(devices.has(a)) || (places.get(a) ?? '').localeCompare(places.get(b) ?? '') || (profiles.get(a)?.username ?? '').localeCompare(profiles.get(b)?.username ?? ''));
    return {
      audience, people: ids.length, withApp: ids.filter((id) => devices.has(id)).length, devices: deviceCount, truncated,
      items: shown.flatMap((id) => {
        const p = profiles.get(id);
        if (!p) return [];
        return [{ id, username: p.username, displayName: p.displayName, platforms: (['IOS', 'ANDROID'] as const).filter((x) => devices.get(id)?.has(x)), place: places.get(id) ?? null }];
      }),
    };
  }

  /** Lê e confere o público (para quem, áreas e aparelhos), juntando os problemas em `problems`. */
  private target(input: { audience?: unknown; userIds?: unknown; areas?: unknown; platforms?: unknown }, problems: Record<string, string>): { audience: Audience; userIds: string[]; areas: ResolvedArea[]; platforms: AdminPushPlatform[] } {
    const audience: Audience | undefined = input.audience === 'USERS' || input.audience === 'ALL' || input.audience === 'AREA' ? input.audience : undefined;
    if (!audience) problems.audience = 'Escolha para quem vai';
    const userIds = Array.isArray(input.userIds) ? [...new Set(input.userIds.filter((v): v is string => typeof v === 'string' && v.length <= 64))] : [];
    if (audience === 'USERS' && (userIds.length === 0 || userIds.length > USERS_MAX)) problems.userIds = `Escolha de 1 a ${USERS_MAX} pessoas`;
    let areas: ResolvedArea[] = [];
    if (audience === 'AREA') {
      const parsed = this.parseAreas(input.areas);
      if (typeof parsed === 'string') problems.areas = parsed;
      else areas = parsed;
    }
    const platforms = Array.isArray(input.platforms) ? (['IOS', 'ANDROID'] as const).filter((p) => (input.platforms as unknown[]).includes(p)) : [];
    if (platforms.length === 0) problems.platforms = 'Escolha iPhone, Android ou os dois';
    return { audience: audience ?? 'ALL', userIds, areas, platforms: [...platforms] };
  }

  /** Município, estado ou círculo (centro + raio em km). Devolve o problema em texto se algo não fecha. */
  private parseAreas(raw: unknown): ResolvedArea[] | string {
    if (!Array.isArray(raw) || raw.length === 0) return 'Escolha pelo menos uma cidade, estado ou raio';
    if (raw.length > AREAS_MAX) return `Escolha até ${AREAS_MAX} áreas`;
    const out: ResolvedArea[] = [];
    for (const item of raw as unknown[]) {
      const a = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
      if (a.kind === 'CITY' || a.kind === 'STATE') {
        const shape = typeof a.code === 'string' && a.code.length <= 10 ? this.deps.areas?.find(a.kind, a.code) : undefined;
        if (!shape) return 'Alguma cidade ou estado não foi encontrado';
        out.push(shape);
      } else if (a.kind === 'RADIUS') {
        const { lat, lng, radiusKm } = a;
        if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return 'Escolha o centro do raio';
        if (typeof radiusKm !== 'number' || !Number.isFinite(radiusKm) || radiusKm < RADIUS_MIN_KM || radiusKm > RADIUS_MAX_KM) return `O raio vai de ${RADIUS_MIN_KM} a ${RADIUS_MAX_KM} km`;
        const center = { lat, lng };
        const where = typeof a.label === 'string' && a.label.trim() !== '' ? a.label.trim().slice(0, 120) : `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        out.push({ label: `${String(radiusKm).replace('.', ',')} km de ${where}`, box: boundingBox(center, radiusKm * 1000), contains: (pLat, pLng) => distanceMeters(center, { lat: pLat, lng: pLng }) <= radiusKm * 1000 });
      } else return 'Área inválida';
    }
    return out;
  }

  /** Quem salvou "Minha região" dentro de alguma das áreas (sem repetir). */
  private async areaPeople(areas: ResolvedArea[]): Promise<{ regions: Map<string, { lat: number; lng: number }>; truncated: boolean }> {
    const regions = new Map<string, { lat: number; lng: number }>();
    let truncated = false;
    for (const area of areas) {
      const rows = await this.deps.regions.listInBox(area.box, REGION_SCAN + 1);
      if (rows.length > REGION_SCAN) truncated = true;
      for (const r of rows.slice(0, REGION_SCAN)) if (!regions.has(r.userId) && area.contains(r.lat, r.lng)) regions.set(r.userId, { lat: r.lat, lng: r.lng });
    }
    return { regions, truncated };
  }

  private async subsFor(userIds: string[]): Promise<PushSubscriptionRecord[]> {
    const { pushSubscriptions } = this.deps;
    if (pushSubscriptions.listForUsers) return pushSubscriptions.listForUsers(userIds);
    return (await Promise.all(userIds.map((id) => pushSubscriptions.listForUser(id)))).flat();
  }

  private async eachPrefixPage(platforms: AdminPushPlatform[], visit: (page: PushSubscriptionRecord[]) => Promise<void>): Promise<void> {
    const { pushSubscriptions } = this.deps;
    if (!pushSubscriptions.listByPrefixes) return;
    const prefixes = platforms.map((p) => PLATFORM_PREFIX[p]);
    let after: string | null = null;
    for (;;) {
      const page: PushSubscriptionRecord[] = await pushSubscriptions.listByPrefixes(prefixes, after, PAGE);
      if (page.length === 0) break;
      await visit(page);
      after = page[page.length - 1]!.endpoint;
      if (page.length < PAGE) break;
    }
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
      reached: new Set(deliveries.filter((d) => d.result === 'SENT').map((d) => d.userId)).size,
      deliveries: deliveries.map((d) => ({ user: people.get(d.userId) ?? null, platform: d.platform, device: d.device, tokenTail: d.tokenTail, result: d.result, at: d.at.toISOString(), openedAt: d.openedAt?.toISOString() ?? null })),
    };
  }

  /**
   * A pessoa tocou na notificação (o app manda o `pn` do link). Conta uma vez por pessoa e só para quem recebeu
   * esta notificação; id estranho ou repetido não faz nada. Não é preciso ser da gestão.
   */
  async opened(actor: Actor, id: unknown): Promise<void> {
    const repo = this.deps.adminPushes;
    if (!repo || typeof id !== 'string' || id.length > 64) return;
    await repo.markOpened(id, actor.userId, this.deps.clock.now());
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
    const message = { title: record.title, body: record.body, url: markedPushUrl(record.url, record.id), tag: `admin-push:${record.id}` };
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
    if (record.audience === 'ALL') await this.eachPrefixPage(record.platforms, deliverTo);
    else for (let i = 0; i < record.userIds.length; i += CHUNK) await deliverTo(await this.subsFor(record.userIds.slice(i, i + CHUNK)));
    await repo.finish(record.id, clock.now(), { total, delivered, failed });
  }

  private async people(userIds: string[]): Promise<Map<string, { id: string; username: string; displayName: string }>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const profiles = await this.deps.users.findProfilesByIds(unique);
    return new Map(profiles.map((p) => [p.userId, { id: p.userId, username: p.username, displayName: p.displayName }]));
  }

  private async views(records: AdminPushRecord[]): Promise<AdminPushView[]> {
    const people = await this.people(records.flatMap((r) => (r.audience === 'USERS' ? r.userIds : [])));
    return records.map((r) => ({
      id: r.id, title: r.title, body: r.body, url: r.url, audience: r.audience,
      users: r.audience === 'USERS' ? r.userIds.flatMap((id) => people.get(id) ?? []) : [],
      recipients: r.audience === 'ALL' ? null : r.userIds.length, areaLabel: r.areaLabel,
      platforms: r.platforms, sendAt: r.sendAt.toISOString(), status: r.status, createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null, total: r.total, delivered: r.delivered, failed: r.failed, opened: r.opened,
    }));
  }
}
