import { createHash } from 'node:crypto';
import { ALBUM_CAPTION_MAX, ALBUM_LIMITS, ALBUM_PHOTO_VISIBILITIES, effectiveVisibility, eventRefId } from './album.ts';
import { contentWatchFor } from './content-watch.ts';
import type { AlbumLimit, AlbumPhotoMeta, AlbumPhotoTag, AlbumPhotoVisibility, AlbumRecord, TagSpot } from './album.ts';
import { DEFAULT_TIME_ZONE } from './availability-service.ts';
import { forbidden, notFound, validationError } from './errors.ts';
import { parseReportInput } from './report-input.ts';
import { decodeImageDataUrl } from './image.ts';
import type { CoreDeps } from './ports.ts';
import { POST_IMAGE_MAX_BYTES } from './post-service.ts';
import type { PostService, PostView } from './post-service.ts';
import type { EventPageService } from './event-page-service.ts';
import type { EventRef, FlashInviteRecord, PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';

/** Os álbuns ficam na lista por este tempo depois que o encontro começou. */
export const ALBUM_LIST_DAYS = 30;
/** Na Home, o rolê em que a pessoa foi continua aparecendo por este tempo depois de começar (fotos para subir e curtir). */
export const ALBUM_RECAP_DAYS = 3;
/** No máximo tantos rolês recentes na Home. */
const RECAP_MAX = 5;
/** Cada pessoa põe até tantas fotos num álbum. */
export const ALBUM_PHOTOS_PER_USER = 30;
/** Versão em HD de cada foto (o app manda em WebP ou JPEG, maior lado até 2048 px). */
export const ALBUM_HD_MAX_BYTES = 800 * 1024;
/** O aviso do dia seguinte sai a partir desta hora (no fuso de São Paulo). */
export const ALBUM_SUMMARY_HOUR = 10;
/** Só olha eventos e álbuns que começaram nas últimas horas: depois disso o aviso perde a graça. */
const RECENT_HOURS = 48;
const BATCH = 200;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface AlbumSummaryView {
  id: string;
  kind: 'FLASH' | 'EVENT';
  title: string | null;
  /** Encontro do NOW: o nome da outra pessoa ("Encontro com Fulana"). Evento: null. */
  otherName: string | null;
  placeName: string | null;
  startedAt: string;
  /** Quem foi, sem contar quem tem bloqueio com você nem você. */
  friendCount: number;
  photoCount: number;
  /** A capa: a foto que quem organiza escolheu (se você a vê) ou, sem escolha, a primeira. */
  coverPhotoId: string | null;
  /** A capa foi escolhida por quem organiza (não é só a primeira foto). */
  coverChosen: boolean;
  /** Álbum de evento: o id da página do evento (`/eventos/:id`). Encontro do NOW: null. */
  eventId: string | null;
  /**
   * Você pode apagar o álbum para todos (no NOW, qualquer um dos dois; no evento, quem organiza). Sem isso, "excluir"
   * só tira o álbum da sua lista. Só vem na lista de álbuns.
   */
  canDelete?: boolean;
}

export interface AlbumPhotoView {
  id: string;
  author: PublicProfile;
  createdAt: string;
  mine: boolean;
  /** Aparece também nas fotos do local (foto pública de álbum de evento de local). */
  isPublic: boolean;
  /** Quem vê de verdade (o que quem postou escolheu, apertado pelo limite do evento). Quem postou e os marcados sempre veem. */
  visibility: AlbumPhotoVisibility;
  /** Nas suas fotos: o limite do evento está apertando a sua escolha (que fica guardada em `chosenVisibility`). */
  limitedByEvent: boolean;
  /** Nas suas fotos: o que você escolheu (vale de novo se o limite afrouxar). */
  chosenVisibility: AlbumPhotoVisibility | null;
  /** Com `GROUP`, nas suas fotos: o grupo que vê. Para os outros, null. */
  group: { id: string; name: string } | null;
  /** Quem está marcado (só dentro do álbum; não vai para o perfil de ninguém). */
  tags: PublicProfile[];
  /** Quem pediu para ser marcado e espera aprovação. Só quem postou vê; para os outros, vazio. */
  tagRequests: PublicProfile[];
  /** Você nesta foto: marcado, pediu, ou nada. */
  myTag: 'TAGGED' | 'REQUESTED' | null;
  /** Onde cada marcado está na foto (só os que têm ponto). */
  tagSpots: { userId: string; x: number; y: number }[];
  likeCount: number;
  liked: boolean;
  /** Tem versão em HD (`?hd=1` na rota da foto). */
  hd: boolean;
  /** Legenda de quem postou. */
  caption: string | null;
  /** Veio de uma publicação no feed do evento. */
  fromFeed: boolean;
}

/**
 * Rolê recente na Home: um evento (ou encontro do NOW) em que a pessoa foi, que começou há pouco e ainda tem o que
 * fazer: pôr as próprias fotos ou curtir as dos outros. As contagens só olham as fotos que ela vê (as regras de quem
 * vê cada foto e o limite do evento valem aqui também).
 */
export interface AlbumRecapView extends AlbumSummaryView {
  /** Fotos que você pôs. */
  myPhotoCount: number;
  /** Fotos dos outros que você vê. */
  othersPhotoCount: number;
  /** Dessas, as que você ainda não curtiu. */
  toLikeCount: number;
  /** Primeira foto dos outros que você ainda não curtiu: o cartão abre nela. */
  toLikePhotoId: string | null;
  /** Até 3 fotos dos outros para a prévia (as não curtidas primeiro). */
  previewPhotoIds: string[];
  /** Ainda cabe foto sua no álbum. */
  canAdd: boolean;
  /** Você já abriu este rolê pelo cartão da Home. Com todos abertos, a seção aparece recolhida. */
  opened: boolean;
}

/** O álbum visto de dentro da página do evento. */
export type EventAlbumView = { state: 'SOON'; startsAt: string | null; limit: AlbumLimit; canSetLimit: boolean } | { state: 'OPEN'; album: AlbumView } | { state: 'DELETED' };

export interface AlbumView extends AlbumSummaryView {
  /** Álbum de evento de um local: as fotos podem ir também para as fotos do local. */
  photosCanBePublic: boolean;
  /** Você está no álbum (foi ao evento ou ao encontro) e pode pôr fotos. Fora dele, só vê as fotos que deixam você ver. */
  canAdd: boolean;
  /** Limite de quem vê, escolhido por quem organiza. */
  limit: AlbumLimit;
  /** Você organiza o evento e pode mudar o limite. */
  canSetLimit: boolean;
  /** Você escolhe a capa do álbum (quem organiza o evento; no NOW, qualquer um dos dois). */
  canSetCover: boolean;
  /** Grupos do evento em que você está: dá para pôr uma foto só para um deles. */
  groups: { id: string; name: string }[];
  /** Quem foi (você incluído), sem quem tem bloqueio com você. */
  members: PublicProfile[];
  photos: AlbumPhotoView[];
}

/** Ponto da marcação (0 a 1); sem os dois números, sem ponto. */
function parseSpot(x: unknown, y: unknown): TagSpot | undefined {
  if (x === undefined && y === undefined) return undefined;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
    throw validationError('Ponto inválido', { spot: 'Toque num ponto da foto' });
  }
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

/** Só álbum de evento de um local tem para onde ir: as fotos do local. Encontro do NOW e evento de pessoa ficam privados. */
function canBePublic(album: AlbumRecord): boolean {
  return album.kind === 'EVENT' && album.refId.startsWith('PLACE:');
}

/** Id da página do evento de um álbum de evento (`PLACE:<id>` ou `USER:<id>`). */
function eventIdOf(album: AlbumRecord): string {
  return album.refId.slice(album.refId.indexOf(':') + 1);
}

/** O que já se sabe sobre o visitante para decidir quais fotos ele vê (amigos e grupos, buscados uma vez só). */
interface SeeContext {
  viewerId: string;
  /** Está no álbum (foi). */
  member: boolean;
  /** Limite do álbum (quem organiza): aperta o que quem postou escolheu. */
  limit: AlbumLimit | undefined;
  friends?: Set<string>;
  groups: Map<string, boolean>;
}

/** Data (AAAA-MM-DD) e hora local no fuso do app. */
function localParts(date: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

/**
 * Álbum do encontro do NOW: só nasce se quem encerra o encontro disser que quer (por padrão, não tem álbum). Começa na
 * hora em que o convite foi aceito, e os dois entram.
 */
export async function openFlashAlbum(deps: CoreDeps, invite: FlashInviteRecord, startedAt: Date, memberIds?: readonly string[]): Promise<string | null> {
  const { albums, ids, clock } = deps;
  const album = await albums.ensure({ id: ids.next(), kind: 'FLASH', refId: invite.id, title: null, placeName: invite.destination?.name ?? null, startedAt, createdAt: clock.now() });
  if (album.deletedAt) return null;
  // No encontro em grupo, entra todo mundo que participou.
  await albums.addMembers(album.id, memberIds && memberIds.length > 0 ? [...memberIds] : [invite.fromUserId, invite.toUserId], clock.now());
  return album.id;
}

/** Álbum do encontro: fotos só de quem foi (no NOW, quem participou; no evento, quem confirmou presença). */
export class AlbumService {
  private readonly deps: CoreDeps;
  private readonly posts: PostService;
  private readonly eventPages: EventPageService | undefined;

  constructor(deps: CoreDeps, posts: PostService, eventPages?: EventPageService) {
    this.deps = deps;
    this.posts = posts;
    this.eventPages = eventPages;
  }

  /**
   * Aba "Álbum" da página do evento. Abre quando o evento começa; quem confirmou presença (ou criou o evento) entra no
   * álbum e pode pôr fotos (entra na hora, sem esperar o job de syncEvents). Quem não foi vê só as fotos que deixam
   * (públicas, as em que está marcado, as do grupo dele). Quem não pode ver o evento recebe o mesmo "não encontrado" da página.
   */
  async forEvent(viewerId: string, eventId: unknown): Promise<EventAlbumView> {
    if (!this.eventPages) throw notFound('Álbum não encontrado');
    const page = await this.eventPages.get(viewerId, eventId);
    // Data ainda em votação: o álbum espera a data ser definida.
    if (!page.startsAt) return { state: 'SOON', startsAt: null, limit: 'ANY', canSetLimit: false };
    const startedAt = new Date(page.startsAt);
    const { albums, ids, clock } = this.deps;
    const organizer = page.isOwner || page.isAdmin;
    if (startedAt > clock.now()) {
      // Antes de começar, só quem organiza já pode deixar o limite pronto (o álbum nasce com a data marcada).
      const existing = await this.eventAlbumIfAny(page.source, page.id);
      return { state: 'SOON', startsAt: page.startsAt, limit: existing?.limit ?? 'ANY', canSetLimit: organizer };
    }
    const album = await albums.ensure({ id: ids.next(), kind: 'EVENT', refId: eventRefId({ source: page.source, id: page.id }), title: page.title, placeName: page.venue.name || null, startedAt, createdAt: clock.now() });
    // Quem organiza apagou o álbum: não volta.
    if (album.deletedAt) return { state: 'DELETED' };
    if (page.going || page.isOwner) await albums.addMembers(album.id, [viewerId], clock.now());
    return { state: 'OPEN', album: await this.view(viewerId, album, await albums.isMember(album.id, viewerId), organizer) };
  }

  /** Álbum do evento, se já existe (antes de começar, só existe se quem organiza já escolheu o limite). */
  private async eventAlbumIfAny(source: 'PLACE' | 'USER', id: string): Promise<AlbumRecord | undefined> {
    return this.deps.albums.findByRef('EVENT', eventRefId({ source, id }));
  }

  /**
   * Quem organiza o evento escolhe o limite do álbum: sem limite, nada público ou só marcados. Nenhuma foto fica mais
   * aberta que isso (a escolha de cada um fica guardada e volta a valer se o limite afrouxar).
   */
  async setEventLimit(viewerId: string, eventId: unknown, limit: unknown): Promise<{ limit: AlbumLimit }> {
    if (!this.eventPages) throw notFound('Álbum não encontrado');
    if (typeof limit !== 'string' || !(ALBUM_LIMITS as readonly string[]).includes(limit)) throw validationError('Dados inválidos', { limit: 'Escolha: sem limite, nada público ou só marcados' });
    const page = await this.eventPages.get(viewerId, eventId);
    if (!page.isOwner && !page.isAdmin) throw forbidden('Só quem organiza o evento muda o limite do álbum');
    if (!page.startsAt) throw validationError('Defina a data primeiro', { limit: 'O álbum nasce quando o evento tem data' });
    const { albums, ids, clock } = this.deps;
    const album = await albums.ensure({ id: ids.next(), kind: 'EVENT', refId: eventRefId({ source: page.source, id: page.id }), title: page.title, placeName: page.venue.name || null, startedAt: new Date(page.startsAt), createdAt: clock.now() });
    if (album.deletedAt) throw notFound('O álbum deste evento foi apagado');
    await albums.setLimit(album.id, limit as AlbumLimit, limit === 'ANY' && canBePublic(album));
    return { limit: limit as AlbumLimit };
  }

  /** Álbuns do visitante: os dos últimos 30 dias, o mais recente primeiro. */
  async list(viewerId: string): Promise<AlbumSummaryView[]> {
    const { albums, clock } = this.deps;
    const since = new Date(clock.now().getTime() - ALBUM_LIST_DAYS * DAY);
    const rows = (await albums.listForUser(viewerId, since, 100)).filter((a) => a.startedAt <= clock.now());
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const out: AlbumSummaryView[] = [];
    for (const album of rows) {
      const summary = await this.summary(album, viewerId, blocked, await this.visiblePhotos(album, { viewerId, member: true, groups: new Map(), limit: album.limit }, blocked));
      out.push({ ...summary, canDelete: album.kind === 'FLASH' || (await this.isOrganizer(viewerId, album)) });
    }
    return out;
  }

  /**
   * "Excluir" (arrastar o álbum para a esquerda na lista). Quem pode apaga para todos: no NOW, qualquer um dos dois;
   * no evento, quem organiza. As fotos somem e o álbum não volta. Para os outros que foram ao evento, só tira o álbum
   * da lista (e da Home); as fotos continuam na página do evento. Com `onlyMine`, quem pode apagar também só tira da lista.
   */
  async remove(viewerId: string, albumId: string, onlyMine = false): Promise<{ removed: 'ALL' | 'MINE' }> {
    const { albums, clock } = this.deps;
    const album = typeof albumId === 'string' && albumId !== '' && albumId.length <= 64 ? await albums.find(albumId) : undefined;
    if (!album) throw notFound('Álbum não encontrado');
    const member = await albums.isMember(album.id, viewerId);
    // `onlyMine`: quem pode apagar para todos também pode escolher tirar só da própria lista.
    if (!onlyMine && (album.kind === 'FLASH' ? member : await this.isOrganizer(viewerId, album))) {
      await albums.deleteAlbum(album.id, clock.now());
      return { removed: 'ALL' };
    }
    if (!member || !(await albums.hideForUser(album.id, viewerId, clock.now()))) throw notFound('Álbum não encontrado');
    return { removed: 'MINE' };
  }

  /**
   * Home: eventos dos últimos dias (encontros do NOW não) em que a pessoa foi e que ainda têm o que fazer (pôr fotos, curtir as dos outros).
   * Fica de fora o evento excluído, o evento em que ela disse "Não fui" e o rolê em que ela já pôs fotos e curtiu tudo. Mais recente primeiro.
   */
  async recap(viewerId: string): Promise<AlbumRecapView[]> {
    const { albums, clock, eventRoom } = this.deps;
    const now = clock.now();
    const since = new Date(now.getTime() - ALBUM_RECAP_DAYS * DAY);
    // Só eventos: os encontros do NOW ficam fora desta seção.
    const rows = (await albums.listForUser(viewerId, since, 20)).filter((a) => a.kind === 'EVENT' && a.startedAt <= now && a.startedAt >= since);
    if (rows.length === 0) return [];
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const out: AlbumRecapView[] = [];
    for (const album of rows) {
      if (out.length >= RECAP_MAX) break;
      if (album.kind === 'EVENT') {
        const [source, id] = album.refId.split(':');
        if ((source === 'PLACE' || source === 'USER') && id && (await eventRoom.isMissed({ source, id }, viewerId))) continue;
        // Evento excluído: o álbum fica no banco, mas o rolê não aparece mais na Home.
        if (!(await this.eventExists(album.refId))) continue;
      }
      const visible = await this.visiblePhotos(album, { viewerId, member: true, groups: new Map(), limit: album.limit }, blocked);
      const mine = visible.filter((p) => p.authorId === viewerId);
      const others = visible.filter((p) => p.authorId !== viewerId);
      const liked = new Set((await albums.listLikes(others.map((p) => p.id))).filter((l) => l.userId === viewerId).map((l) => l.photoId));
      // Mais novas primeiro: quem abre quer ver o que acabou de chegar.
      const toLike = others.filter((p) => !liked.has(p.id)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const canAdd = mine.length < ALBUM_PHOTOS_PER_USER;
      if (!(canAdd && mine.length === 0) && toLike.length === 0) continue;
      const rest = others.filter((p) => liked.has(p.id)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      out.push({
        ...(await this.summary(album, viewerId, blocked, visible)),
        myPhotoCount: mine.length,
        othersPhotoCount: others.length,
        toLikeCount: toLike.length,
        toLikePhotoId: toLike[0]?.id ?? null,
        previewPhotoIds: [...toLike, ...rest].slice(0, 3).map((p) => p.id),
        canAdd,
        opened: false,
      });
    }
    if (out.length === 0) return out;
    const opened = new Set(await albums.listRecapOpened(viewerId, out.map((r) => r.id)));
    return out.map((r) => ({ ...r, opened: opened.has(r.id) }));
  }

  /** A pessoa abriu o rolê pelo cartão "Seus últimos rolês" da Home (evento, fotos ou o próprio cartão). */
  async markRecapOpened(viewerId: string, albumId: string): Promise<{ ok: true }> {
    const { albums, clock } = this.deps;
    const album = typeof albumId === 'string' && albumId !== '' && albumId.length <= 64 ? await albums.find(albumId) : undefined;
    if (!album || !(await albums.markRecapOpened(album.id, viewerId, clock.now()))) throw notFound('Álbum não encontrado');
    return { ok: true };
  }

  async get(viewerId: string, albumId: string): Promise<AlbumView> {
    const { album, member } = await this.access(viewerId, albumId);
    return this.view(viewerId, album, member, await this.isOrganizer(viewerId, album));
  }

  /** Quem organiza o evento do álbum (dono do evento de pessoa ou admin do evento). */
  private async isOrganizer(viewerId: string, album: AlbumRecord): Promise<boolean> {
    if (album.kind !== 'EVENT' || !this.eventPages) return false;
    try {
      const page = await this.eventPages.get(viewerId, eventIdOf(album));
      return page.isOwner || page.isAdmin;
    } catch {
      return false;
    }
  }

  private async view(viewerId: string, album: AlbumRecord, member: boolean, organizer: boolean): Promise<AlbumView> {
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const memberIds = (await this.deps.albums.listMembers(album.id)).filter((id) => id === viewerId || !blocked.has(id));
    const profiles = await this.deps.users.findProfilesByIds(memberIds);
    const byId = new Map(profiles.map((p) => [p.userId, toPublicProfile(p)]));
    const visible = await this.visiblePhotos(album, { viewerId, member, groups: new Map(), limit: album.limit }, blocked);
    const photos = visible.filter((p) => byId.has(p.authorId));
    const groups = member ? await this.groupsFor(viewerId, album) : [];
    return {
      ...(await this.summary(album, viewerId, blocked, visible)),
      photosCanBePublic: canBePublic(album),
      canAdd: member,
      limit: album.limit ?? 'ANY',
      canSetLimit: organizer,
      canSetCover: organizer || (album.kind === 'FLASH' && member),
      groups,
      members: memberIds.flatMap((id) => byId.get(id) ?? []),
      photos: await this.photoViews(viewerId, photos, byId, blocked, new Map(groups.map((g) => [g.id, g.name])), album.limit),
    };
  }

  /** Grupos do evento do álbum em que a pessoa está (encontro do NOW não tem). */
  private async groupsFor(viewerId: string, album: AlbumRecord): Promise<{ id: string; name: string }[]> {
    if (album.kind !== 'EVENT' || !this.eventPages) return [];
    const [source, id] = album.refId.split(':');
    if ((source !== 'PLACE' && source !== 'USER') || !id) return [];
    return (await this.eventPages.groupsOf(viewerId, { source, id })).map((g) => ({ id: g.conversationId, name: g.name || 'Grupo' }));
  }

  /**
   * A pessoa vê esta foto? Quem postou e quem está marcado sempre veem. Fora isso, vale o que quem postou escolheu:
   * pública (todos que abrem o evento), só marcados, só amigos que foram, ou só um grupo do evento.
   */
  private async canSee(ctx: SeeContext, photo: AlbumPhotoMeta, tags: AlbumPhotoTag[]): Promise<boolean> {
    if (photo.authorId === ctx.viewerId) return true;
    if (tags.some((t) => t.photoId === photo.id && t.userId === ctx.viewerId && t.status === 'TAGGED')) return true;
    switch (effectiveVisibility(photo.visibility, ctx.limit)) {
      case 'PUBLIC':
        return true;
      case 'TAGGED':
        return false;
      case 'FRIENDS':
        if (!ctx.member) return false;
        ctx.friends ??= new Set(await this.deps.follows.listFriendIds(ctx.viewerId));
        return ctx.friends.has(photo.authorId);
      case 'GROUP': {
        const groupId = photo.visibleGroupId;
        if (!groupId) return false;
        if (!ctx.groups.has(groupId)) ctx.groups.set(groupId, ((await this.deps.conversations.participantIds(groupId)) ?? []).includes(ctx.viewerId));
        return ctx.groups.get(groupId) === true;
      }
      default:
        return false;
    }
  }

  /** Fotos do álbum que a pessoa vê, sem as de quem tem bloqueio com ela. */
  private async visiblePhotos(album: AlbumRecord, ctx: SeeContext, blocked: Set<string>): Promise<AlbumPhotoMeta[]> {
    const all = (await this.deps.albums.listPhotos(album.id)).filter((p) => !blocked.has(p.authorId));
    const tags = await this.deps.albums.listTags(all.map((p) => p.id));
    const out: AlbumPhotoMeta[] = [];
    for (const p of all) if (await this.canSee(ctx, p, tags)) out.push(p);
    return withoutRepeats(out);
  }

  /**
   * Álbum que a pessoa pode abrir: de que faz parte (foi) ou, num álbum de evento já começado, de um evento que ela
   * pode ver (aí só vê as fotos que deixam). Fora isso, o mesmo "não encontrado" de um álbum que não existe.
   */
  private async access(viewerId: string, albumId: string): Promise<{ album: AlbumRecord; member: boolean }> {
    const { albums, clock } = this.deps;
    const album = typeof albumId === 'string' && albumId !== '' && albumId.length <= 64 ? await albums.find(albumId) : undefined;
    if (!album || album.startedAt > clock.now()) throw notFound('Álbum não encontrado');
    if (await albums.isMember(album.id, viewerId)) return { album, member: true };
    if (album.kind !== 'EVENT' || !this.eventPages) throw notFound('Álbum não encontrado');
    try {
      await this.eventPages.get(viewerId, eventIdOf(album));
    } catch {
      throw notFound('Álbum não encontrado');
    }
    return { album, member: false };
  }

  /** Lê e confere quem vê: `visibility` (sem: o padrão antigo, pública se `isPublic`) e, com GROUP, um grupo do evento em que você está. */
  private async parseVisibility(viewerId: string, album: AlbumRecord, visibility: unknown, groupId: unknown, isPublic: unknown): Promise<{ visibility: AlbumPhotoVisibility; groupId: string | null }> {
    if (visibility === undefined) return { visibility: effectiveVisibility(isPublic === true ? 'PUBLIC' : 'FRIENDS', album.limit), groupId: null };
    if (typeof visibility !== 'string' || !(ALBUM_PHOTO_VISIBILITIES as readonly string[]).includes(visibility)) {
      throw validationError('Dados inválidos', { visibility: 'Escolha quem vê: pública, só marcados, só amigos ou um grupo' });
    }
    if (effectiveVisibility(visibility as AlbumPhotoVisibility, album.limit) !== visibility) {
      throw validationError('Quem organiza limitou o álbum', { visibility: album.limit === 'TAGGED_ONLY' ? 'Neste evento, as fotos são só para quem está marcado' : 'Neste evento, nenhuma foto fica pública' });
    }
    if (visibility !== 'GROUP') return { visibility: visibility as AlbumPhotoVisibility, groupId: null };
    const groups = await this.groupsFor(viewerId, album);
    if (typeof groupId !== 'string' || !groups.some((g) => g.id === groupId)) throw validationError('Dados inválidos', { groupId: 'Escolha um grupo do evento em que você está' });
    return { visibility: 'GROUP', groupId };
  }

  /** Marcações e curtidas de cada foto, sem quem tem bloqueio com você. */
  private async photoViews(viewerId: string, photos: AlbumPhotoMeta[], byId: Map<string, PublicProfile>, blocked: Set<string>, groupNames: Map<string, string>, limit: AlbumLimit | undefined): Promise<AlbumPhotoView[]> {
    const ids = photos.map((p) => p.id);
    const tags = await this.deps.albums.listTags(ids);
    const likes = (await this.deps.albums.listLikes(ids)).filter((l) => !blocked.has(l.userId));
    const tagsOf = new Map<string, AlbumPhotoTag[]>();
    for (const tag of tags) tagsOf.set(tag.photoId, [...(tagsOf.get(tag.photoId) ?? []), tag]);
    return photos.map((p) => {
      const mine = p.authorId === viewerId;
      const list = tagsOf.get(p.id) ?? [];
      const shown = (status: 'TAGGED' | 'REQUESTED') => list.filter((t) => t.status === status && (t.userId === viewerId || !blocked.has(t.userId))).flatMap((t) => byId.get(t.userId) ?? []);
      const photoLikes = likes.filter((l) => l.photoId === p.id);
      return {
        id: p.id,
        author: byId.get(p.authorId) as PublicProfile,
        createdAt: p.createdAt.toISOString(),
        mine,
        isPublic: p.isPublic === true,
        visibility: effectiveVisibility(p.visibility, limit),
        limitedByEvent: mine && effectiveVisibility(p.visibility, limit) !== (p.visibility ?? 'FRIENDS'),
        chosenVisibility: mine ? (p.visibility ?? 'FRIENDS') : null,
        group: mine && p.visibility === 'GROUP' && p.visibleGroupId ? { id: p.visibleGroupId, name: groupNames.get(p.visibleGroupId) ?? 'Grupo' } : null,
        tags: shown('TAGGED'),
        tagRequests: mine ? shown('REQUESTED') : [],
        myTag: list.find((t) => t.userId === viewerId)?.status ?? null,
        tagSpots: list.flatMap((t) => (t.status === 'TAGGED' && t.x !== null && t.y !== null && (t.userId === viewerId || !blocked.has(t.userId)) && byId.has(t.userId) ? [{ userId: t.userId, x: t.x, y: t.y }] : [])),
        likeCount: photoLikes.length,
        liked: photoLikes.some((l) => l.userId === viewerId),
        hd: p.hd === true,
        caption: p.caption ?? null,
        fromFeed: Boolean(p.sourceFeedPostId),
      };
    });
  }

  /** Uma foto que você vê (de alguém sem bloqueio com você e que deixa você ver). Quem não vê recebe "não encontrada". */
  private async visiblePhoto(viewerId: string, albumId: string, photoId: string): Promise<{ album: AlbumRecord; photo: AlbumPhotoMeta; blocked: Set<string>; member: boolean }> {
    const { album, member } = await this.access(viewerId, albumId);
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const photo = typeof photoId === 'string' ? (await this.deps.albums.listPhotos(album.id)).find((p) => p.id === photoId) : undefined;
    if (!photo || blocked.has(photo.authorId)) throw notFound('Foto não encontrada');
    if (!(await this.canSee({ viewerId, member, groups: new Map(), limit: album.limit }, photo, await this.deps.albums.listTags([photo.id])))) throw notFound('Foto não encontrada');
    return { album, photo, blocked, member };
  }

  private albumUrl(album: AlbumRecord, photoId?: string): string {
    const foto = photoId ? `foto=${encodeURIComponent(photoId)}` : '';
    if (album.kind === 'EVENT') return `/eventos/${album.refId.slice(album.refId.indexOf(':') + 1)}?aba=album${foto ? `&${foto}` : ''}`;
    return `/albuns/${album.id}${foto ? `?${foto}` : ''}`;
  }

  private albumPlace(album: AlbumRecord): string {
    return album.placeName ?? album.title ?? (album.kind === 'FLASH' ? 'o encontro do NOW' : 'o evento');
  }

  private async nameOf(userId: string): Promise<string> {
    const p = (await this.deps.users.findProfilesByIds([userId]))[0];
    return p ? p.displayName || `@${p.username}` : 'Alguém';
  }

  /**
   * Quem postou marca alguém que foi (ou aprova o pedido dessa pessoa). A marcação fica só no álbum: ajuda a pessoa
   * a achar a foto e os outros a irem ao perfil dela.
   */
  async tagPhoto(viewerId: string, albumId: string, photoId: string, userId: unknown, x?: unknown, y?: unknown): Promise<AlbumPhotoView> {
    const { album, photo, blocked } = await this.visiblePhoto(viewerId, albumId, photoId);
    if (photo.authorId !== viewerId) throw forbidden('Só quem postou a foto marca pessoas nela');
    if (userId === viewerId) throw validationError('Não dá para marcar', { userId: 'Você não se marca na sua própria foto' });
    const spot = parseSpot(x, y);
    if (typeof userId !== 'string' || blocked.has(userId) || !(await this.deps.albums.isMember(album.id, userId))) {
      throw validationError('Não dá para marcar', { userId: 'Só dá para marcar quem também foi' });
    }
    const before = (await this.deps.albums.listTags([photo.id])).find((t) => t.userId === userId);
    if (before?.status === 'TAGGED') {
      // Já marcada: só muda o ponto.
      if (spot) await this.deps.albums.setTag(photo.id, userId, 'TAGGED', this.deps.clock.now(), spot);
    } else {
      await this.deps.albums.setTag(photo.id, userId, 'TAGGED', this.deps.clock.now(), spot);
      const who = await this.nameOf(viewerId);
      await this.deps.notifier.notify({
        userId,
        type: 'POST_TAG',
        actorId: viewerId,
        title: before?.status === 'REQUESTED' ? `${who} aprovou sua marcação` : `${who} marcou você numa foto`,
        body: `No álbum de ${this.albumPlace(album)}`,
        url: this.albumUrl(album, photo.id),
        dedupeKey: `album-tag:${photo.id}`,
      });
    }
    return this.onePhoto(viewerId, album, photo.id);
  }

  /** Tira a marcação: quem postou tira qualquer uma (ou recusa um pedido); a pessoa tira a própria (ou desiste do pedido). */
  async untagPhoto(viewerId: string, albumId: string, photoId: string, userId: unknown): Promise<AlbumPhotoView> {
    const { album, photo } = await this.visiblePhoto(viewerId, albumId, photoId);
    if (typeof userId !== 'string' || (photo.authorId !== viewerId && userId !== viewerId)) throw forbidden('Você não pode tirar esta marcação');
    await this.deps.albums.removeTag(photo.id, userId);
    return this.onePhoto(viewerId, album, photo.id);
  }

  /** "Me marca": a pessoa pede para ser marcada numa foto de outra; quem postou aprova ou recusa. */
  async requestTag(viewerId: string, albumId: string, photoId: string, x?: unknown, y?: unknown): Promise<AlbumPhotoView> {
    const { album, photo, member } = await this.visiblePhoto(viewerId, albumId, photoId);
    if (photo.authorId === viewerId) throw validationError('Não dá para marcar', { userId: 'Você não se marca na sua própria foto' });
    if (!member) throw forbidden('Só quem foi pede para ser marcado');
    const spot = parseSpot(x, y);
    const before = (await this.deps.albums.listTags([photo.id])).find((t) => t.userId === viewerId);
    if (before && spot && before.status === 'REQUESTED') await this.deps.albums.setTag(photo.id, viewerId, 'REQUESTED', this.deps.clock.now(), spot);
    if (!before) {
      await this.deps.albums.setTag(photo.id, viewerId, 'REQUESTED', this.deps.clock.now(), spot);
      await this.deps.notifier.notify({
        userId: photo.authorId,
        type: 'POST_TAG',
        actorId: viewerId,
        title: `${await this.nameOf(viewerId)} pediu para ser marcado(a) na sua foto`,
        body: `No álbum de ${this.albumPlace(album)}. Toque para aprovar ou recusar.`,
        url: this.albumUrl(album, photo.id),
        dedupeKey: `album-tag-request:${photo.id}:${viewerId}`,
      });
    }
    return this.onePhoto(viewerId, album, photo.id);
  }

  async likePhoto(viewerId: string, albumId: string, photoId: string, liked: unknown): Promise<AlbumPhotoView> {
    if (typeof liked !== 'boolean') throw validationError('Dados inválidos', { liked: 'Use true ou false' });
    const { album, photo } = await this.visiblePhoto(viewerId, albumId, photoId);
    const changed = await this.deps.albums.setLike(photo.id, viewerId, liked, this.deps.clock.now());
    if (changed && liked && photo.authorId !== viewerId) {
      await this.deps.notifier.notify({
        userId: photo.authorId,
        type: 'POST_LIKE',
        actorId: viewerId,
        title: `${await this.nameOf(viewerId)} curtiu sua foto`,
        body: `No álbum de ${this.albumPlace(album)}`,
        url: this.albumUrl(album, photo.id),
        dedupeKey: `album-like:${photo.id}`,
      });
    }
    return this.onePhoto(viewerId, album, photo.id);
  }

  /** Quem curtiu, mais recente primeiro (sem quem tem bloqueio com você). */
  async photoLikes(viewerId: string, albumId: string, photoId: string): Promise<PublicProfile[]> {
    const { photo, blocked } = await this.visiblePhoto(viewerId, albumId, photoId);
    const ids = (await this.deps.albums.listLikes([photo.id])).map((l) => l.userId).filter((id) => !blocked.has(id));
    const byId = new Map((await this.deps.users.findProfilesByIds(ids)).map((p) => [p.userId, toPublicProfile(p)]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Denunciar uma foto do álbum: vai para a equipe como denúncia de quem postou, com o id da foto para achar. */
  async reportPhoto(viewerId: string, albumId: string, photoId: string, reason: unknown, details?: unknown): Promise<{ reported: true }> {
    const { album, photo } = await this.visiblePhoto(viewerId, albumId, photoId);
    if (photo.authorId === viewerId) throw forbidden('Você não pode denunciar a sua própria foto');
    const input = parseReportInput(reason, details);
    const author = (await this.deps.users.findProfilesByIds([photo.authorId]))[0];
    const evidence = `Foto do álbum de ${this.albumPlace(album)} enviada por ${author ? `${author.displayName} (@${author.username})` : 'alguém'} — álbum ${album.id}, foto ${photo.id}`.slice(0, 600);
    await this.deps.users.addReport({ id: this.deps.ids.next(), kind: 'PROFILE', variant: `album-photo:${photo.id}`, reporterId: viewerId, reportedUserId: photo.authorId, commentId: null, evidence, reason: input.reason, details: input.details, createdAt: this.deps.clock.now() });
    return { reported: true };
  }

  private async onePhoto(viewerId: string, album: AlbumRecord, photoId: string): Promise<AlbumPhotoView> {
    const view = await this.get(viewerId, album.id);
    const found = view.photos.find((p) => p.id === photoId);
    if (!found) throw notFound('Foto não encontrada');
    return found;
  }

  /**
   * Foto do álbum: a versão leve (reduzida pelo app, até 100 KB, como no post) vai no mosaico; a versão em HD
   * (opcional, até 800 KB) só é baixada quando a foto abre em tela cheia ou é baixada.
   */
  async addPhoto(viewerId: string, albumId: string, image: unknown, isPublic: unknown = false, hdImage?: unknown, visibility?: unknown, groupId?: unknown, look?: unknown, caption?: unknown): Promise<AlbumPhotoView> {
    const album = await this.memberAlbum(viewerId, albumId);
    const text = await this.parseCaption(viewerId, caption);
    const { albums, ids, clock } = this.deps;
    const decoded = decodeImageDataUrl(image, POST_IMAGE_MAX_BYTES, '100 KB');
    const hd = hdImage === undefined || hdImage === null ? undefined : decodeImageDataUrl(hdImage, ALBUM_HD_MAX_BYTES, '800 KB');
    const contentHash = createHash('sha256').update(decoded.bytes).digest('hex');
    const seen = parseLook(look);
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    // A mesma foto já está no álbum (os mesmos bytes, ou a mesma imagem em outra resolução/compressão): não grava outra
    // cópia. Se a nova tem mais qualidade, troca a imagem da que já existe; curtidas, marcações, autor e quem vê ficam.
    // Só compara com as que você vê: uma foto que deixaram de fora para você não aparece nem se revela assim.
    const same = (await this.visiblePhotos(album, { viewerId, member: true, groups: new Map(), limit: album.limit }, blocked)).find((p) => !p.reel && (p.contentHash === contentHash || samePicture(p, seen)));
    if (same) {
      if (seen && betterThan(seen, hd !== undefined, same)) {
        await albums.replacePhotoImage(album.id, same.id, { mime: decoded.mime, data: new Uint8Array(decoded.bytes), contentHash, perceptualHash: seen.phash, width: seen.width, height: seen.height, hdMime: hd?.mime ?? null, hdData: hd ? new Uint8Array(hd.bytes) : null });
      }
      return this.onePhoto(viewerId, album, same.id);
    }
    if ((await albums.countPhotos(album.id, viewerId)) >= ALBUM_PHOTOS_PER_USER) {
      throw validationError('Álbum cheio', { image: `Cada pessoa pode enviar até ${ALBUM_PHOTOS_PER_USER} fotos por álbum` });
    }
    // Quem postou escolhe quem vê. Pública em evento de local aparece também nas fotos do local.
    const chosen = await this.parseVisibility(viewerId, album, visibility, groupId, isPublic);
    const shown = chosen.visibility === 'PUBLIC' && canBePublic(album);
    const photo = { id: ids.next(), albumId: album.id, authorId: viewerId, mime: decoded.mime, data: new Uint8Array(decoded.bytes), contentHash, ...(seen ? { perceptualHash: seen.phash, width: seen.width, height: seen.height } : {}), ...(hd ? { hdMime: hd.mime, hdData: new Uint8Array(hd.bytes) } : {}), isPublic: shown, visibility: chosen.visibility, visibleGroupId: chosen.groupId, caption: text, createdAt: clock.now() };
    await albums.addPhoto(photo);
    const me = (await this.deps.users.findProfilesByIds([viewerId]))[0];
    if (!me) throw notFound('Álbum não encontrado');
    await this.notifyNewPhotos(viewerId, album, me.displayName || `@${me.username}`, chosen.visibility, chosen.groupId);
    const group = chosen.groupId ? { id: chosen.groupId, name: (await this.groupsFor(viewerId, album)).find((g) => g.id === chosen.groupId)?.name ?? 'Grupo' } : null;
    return { id: photo.id, author: toPublicProfile(me), createdAt: photo.createdAt.toISOString(), mine: true, isPublic: shown, visibility: chosen.visibility, limitedByEvent: false, chosenVisibility: chosen.visibility, group, tags: [], tagRequests: [], myTag: null, tagSpots: [], likeCount: 0, liked: false, hd: hd !== undefined, caption: photo.caption, fromFeed: false };
  }

  /**
   * Amigos que foram junto ficam sabendo das fotos novas. Várias fotos de uma vez viram um aviso só (enquanto o
   * anterior não foi lido, não repete).
   */
  private async notifyNewPhotos(authorId: string, album: AlbumRecord, authorName: string, visibility: AlbumPhotoVisibility, groupId: string | null): Promise<void> {
    // Só marcados: ninguém mais vê, o aviso vai quando alguém é marcado. Grupo: só quem está no grupo.
    if (visibility === 'TAGGED') return;
    const inGroup = visibility === 'GROUP' && groupId ? new Set((await this.deps.conversations.participantIds(groupId)) ?? []) : undefined;
    const friends = new Set(await this.deps.follows.listFriendIds(authorId));
    const blocked = new Set(await this.deps.blocks.listRelatedIds(authorId));
    const members = (await this.deps.albums.listMembers(album.id)).filter((id) => id !== authorId && friends.has(id) && !blocked.has(id) && (!inGroup || inGroup.has(id)));
    for (const userId of members) {
      await this.deps.notifier.notify({
        userId,
        type: 'ALBUM_SUMMARY',
        actorId: authorId,
        title: `${authorName} colocou fotos no álbum`,
        body: `De ${this.albumPlace(album)}, que vocês foram juntos`,
        url: this.albumUrl(album),
        dedupeKey: `album-photos:${album.id}:${authorId}`,
      });
    }
  }

  /** Quem postou troca quem vê a foto. */
  async setPhotoVisibility(viewerId: string, albumId: string, photoId: string, visibility: unknown, groupId?: unknown): Promise<AlbumPhotoView> {
    const album = await this.memberAlbum(viewerId, albumId);
    if (visibility === undefined) throw validationError('Dados inválidos', { visibility: 'Escolha quem vê' });
    const chosen = await this.parseVisibility(viewerId, album, visibility, groupId, false);
    const shown = chosen.visibility === 'PUBLIC' && canBePublic(album);
    if (!(await this.deps.albums.setPhotoVisibility(album.id, typeof photoId === 'string' ? photoId : '', viewerId, chosen.visibility, chosen.groupId, shown))) throw notFound('Foto não encontrada');
    return this.onePhoto(viewerId, album, photoId);
  }

  /** Versão antiga do app: pública (aparece nas fotos do local) ou só amigos que foram. */
  async setPhotoPublic(viewerId: string, albumId: string, photoId: string, value: unknown): Promise<{ isPublic: boolean }> {
    const album = await this.memberAlbum(viewerId, albumId);
    if (typeof value !== 'boolean') throw validationError('Dados inválidos', { public: 'Use true ou false' });
    if (value && !canBePublic(album)) throw validationError('Dados inválidos', { public: 'Só fotos de evento de um local podem ficar públicas' });
    if (value && (album.limit ?? 'ANY') !== 'ANY') throw validationError('Quem organiza limitou o álbum', { public: 'Neste evento, nenhuma foto fica pública' });
    if (!(await this.deps.albums.setPhotoVisibility(album.id, typeof photoId === 'string' ? photoId : '', viewerId, value ? 'PUBLIC' : 'FRIENDS', null, value))) throw notFound('Foto não encontrada');
    return { isPublic: value };
  }

  /** Bytes de uma foto pública, para as fotos do local (sem login, como as fotos de post). */
  async publicPhotoMedia(photoId: unknown): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (typeof photoId !== 'string') return undefined;
    const photo = await this.deps.albums.findPublicPhoto(photoId);
    if (!photo) return undefined;
    const album = await this.deps.albums.find(photo.albumId);
    return album && canBePublic(album) ? { mime: photo.mime, data: photo.data } : undefined;
  }

  /** Bytes da foto (com `hd`, a versão em HD quando existe; senão, a leve). Só quem vê a foto (pela escolha de quem postou) baixa; quem tem bloqueio com o autor não vê. */
  async photoMedia(viewerId: string, albumId: string, photoId: string, hd = false): Promise<{ mime: string; data: Uint8Array }> {
    const { album, member } = await this.access(viewerId, albumId);
    const id = typeof photoId === 'string' ? photoId : '';
    const meta = (await this.deps.albums.listPhotos(album.id)).find((p) => p.id === id);
    if (!meta || (meta.authorId !== viewerId && (await this.deps.blocks.existsEitherWay(viewerId, meta.authorId)))) throw notFound('Foto não encontrada');
    if (!(await this.canSee({ viewerId, member, groups: new Map(), limit: album.limit }, meta, await this.deps.albums.listTags([meta.id])))) throw notFound('Foto não encontrada');
    const big = hd ? await this.deps.albums.findPhotoHd(album.id, id) : undefined;
    const photo = big ?? (await this.deps.albums.findPhoto(album.id, id));
    if (!photo) throw notFound('Foto não encontrada');
    return { mime: photo.mime, data: photo.data };
  }

  /** Só quem enviou apaga. */
  async deletePhoto(viewerId: string, albumId: string, photoId: string): Promise<void> {
    const album = await this.memberAlbum(viewerId, albumId);
    if (!(await this.deps.albums.deletePhoto(album.id, typeof photoId === 'string' ? photoId : '', viewerId))) throw notFound('Foto não encontrada');
  }

  /** Legenda: texto livre de até 500 caracteres; vazio tira. Palavras bloqueadas pela gestão não passam. */
  private async parseCaption(viewerId: string, caption: unknown): Promise<string | null> {
    if (caption === undefined || caption === null) return null;
    if (typeof caption !== 'string') throw validationError('Dados inválidos', { caption: 'Legenda inválida' });
    const text = caption.trim();
    if (text === '') return null;
    if (text.length > ALBUM_CAPTION_MAX) throw validationError('Legenda longa demais', { caption: `Até ${ALBUM_CAPTION_MAX} caracteres` });
    await contentWatchFor(this.deps).screen(viewerId, 'POST', [text], 'caption');
    return text;
  }

  /** Quem postou escreve, troca ou tira (vazio) a legenda da foto. */
  async setPhotoCaption(viewerId: string, albumId: string, photoId: string, caption: unknown): Promise<AlbumPhotoView> {
    const album = await this.memberAlbum(viewerId, albumId);
    const text = await this.parseCaption(viewerId, caption);
    if (!(await this.deps.albums.setPhotoCaption(album.id, typeof photoId === 'string' ? photoId : '', viewerId, text))) throw notFound('Foto não encontrada');
    return this.onePhoto(viewerId, album, photoId);
  }

  /**
   * Quem organiza o evento escolhe a foto da capa do álbum (no NOW, qualquer um dos dois). `null` volta para a primeira.
   * Quem não vê a foto escolhida continua vendo a primeira que vê.
   */
  async setCover(viewerId: string, albumId: string, photoId: unknown): Promise<AlbumView> {
    const { album, member } = await this.access(viewerId, albumId);
    const organizer = await this.isOrganizer(viewerId, album);
    if (!organizer && !(album.kind === 'FLASH' && member)) throw forbidden('Só quem organiza o evento escolhe a capa do álbum');
    if (photoId === null || photoId === undefined || photoId === '') {
      await this.deps.albums.setCover(album.id, null);
    } else {
      if (typeof photoId !== 'string') throw validationError('Dados inválidos', { photoId: 'Escolha uma foto do álbum' });
      await this.visiblePhoto(viewerId, album.id, photoId);
      await this.deps.albums.setCover(album.id, photoId);
    }
    return this.get(viewerId, album.id);
  }

  /**
   * Foto publicada no feed do evento vai junto para o álbum (se o evento tem data e o álbum não foi apagado; antes de
   * começar, fica guardada e aparece quando o álbum abre): quem
   * publicou entra no álbum, a foto fica visível para quem abre o evento (como no feed, apertada pelo limite de quem
   * organiza) e o texto da publicação vira a legenda. A mesma foto não entra duas vezes e o limite de fotos por pessoa
   * vale. Nunca derruba a publicação: devolve quantas fotos entraram.
   */
  async addFromEventPost(input: { authorId: string; ref: EventRef; feedPostId: string; body: string | null; isPublic: boolean; images: { mime: string; data: Uint8Array }[] }): Promise<number> {
    if (!this.eventPages || input.images.length === 0) return 0;
    const { albums, ids, clock } = this.deps;
    let page: Awaited<ReturnType<EventPageService['get']>>;
    try {
      page = await this.eventPages.get(input.authorId, input.ref.id);
    } catch {
      return 0;
    }
    // Data ainda em votação: não há álbum. Antes de começar, a foto já fica guardada e aparece quando o álbum abrir.
    if (!page.startsAt) return 0;
    const album = await albums.ensure({ id: ids.next(), kind: 'EVENT', refId: eventRefId({ source: page.source, id: page.id }), title: page.title, placeName: page.venue.name || null, startedAt: new Date(page.startsAt), createdAt: clock.now() });
    if (album.deletedAt) return 0;
    await albums.addMembers(album.id, [input.authorId], clock.now());
    const existing = await albums.listPhotos(album.id);
    const hashes = new Set(existing.flatMap((p) => (p.contentHash ? [p.contentHash] : [])));
    let mine = existing.filter((p) => p.authorId === input.authorId).length;
    const visibility = effectiveVisibility('PUBLIC', album.limit);
    const shown = input.isPublic && visibility === 'PUBLIC' && canBePublic(album);
    const caption = input.body ? input.body.slice(0, ALBUM_CAPTION_MAX) : null;
    let added = 0;
    for (const image of input.images) {
      if (mine >= ALBUM_PHOTOS_PER_USER) break;
      const contentHash = createHash('sha256').update(image.data).digest('hex');
      if (hashes.has(contentHash)) continue;
      hashes.add(contentHash);
      await albums.addPhoto({ id: ids.next(), albumId: album.id, authorId: input.authorId, mime: image.mime, data: image.data, contentHash, isPublic: shown, visibility, visibleGroupId: null, caption, sourceFeedPostId: input.feedPostId, createdAt: clock.now() });
      mine += 1;
      added += 1;
    }
    return added;
  }

  /** A publicação do feed foi apagada: as fotos que ela trouxe saem do álbum. */
  async removeFromEventPost(feedPostId: string): Promise<number> {
    return this.deps.albums.deletePhotosFromFeedPost(feedPostId);
  }

  /** Publica no perfil de quem pede uma foto que a própria pessoa enviou ao álbum. */
  async postToProfile(viewerId: string, albumId: string, photoId: string, caption: unknown): Promise<PostView> {
    const album = await this.memberAlbum(viewerId, albumId);
    const photo = await this.deps.albums.findPhoto(album.id, typeof photoId === 'string' ? photoId : '');
    if (!photo || photo.authorId !== viewerId) throw notFound('Foto não encontrada');
    const dataUrl = `data:${photo.mime};base64,${Buffer.from(photo.data).toString('base64')}`;
    return this.posts.create(viewerId, { caption, images: [dataUrl], ...(album.placeName ? { placeName: album.placeName } : {}) });
  }

  /**
   * Abre o álbum dos eventos que começaram nas últimas 48 h e põe nele quem confirmou presença (e o dono de evento de pessoa).
   * Quem confirma depois que o evento começou também entra. Roda num job; devolve quantos álbuns tocou.
   */
  async syncEvents(): Promise<number> {
    const { places, posts, eventRoom, albums, ids, clock } = this.deps;
    const now = clock.now();
    const from = new Date(now.getTime() - RECENT_HOURS * HOUR);
    const events: { ref: EventRef; title: string; startsAt: Date; where: string | null; ownerId: string | null }[] = [];
    for (const { event, venue } of await places.searchEvents({ from, to: now, limit: BATCH })) {
      // Adiado sem nova data: a data guardada é a antiga, o álbum espera a nova.
      if (event.postponedAt && !event.postponedFrom) continue;
      // Cancelado não ganha álbum.
      if (event.cancelledAt) continue;
      if (event.startsAt > from && event.startsAt <= now) events.push({ ref: { source: 'PLACE', id: event.id }, title: event.title, startsAt: event.startsAt, where: venue.name, ownerId: null });
    }
    for (const { post } of await posts.listEventsStartingBetween(from, now, BATCH)) {
      if (post.eventTitle === null || post.eventStartsAt === null || post.eventStartsAt <= from) continue;
      if (post.eventPostponedAt && !post.eventPostponedFrom) continue;
      if (post.eventCancelledAt) continue;
      events.push({ ref: { source: 'USER', id: post.id }, title: post.eventTitle, startsAt: post.eventStartsAt, where: post.placeName, ownerId: post.authorId });
    }
    let touched = 0;
    for (const e of events) {
      const people = new Set((await eventRoom.listGoing(e.ref)).map((g) => g.userId));
      if (e.ownerId) people.add(e.ownerId);
      if (people.size === 0) continue;
      const album = await albums.ensure({ id: ids.next(), kind: 'EVENT', refId: eventRefId(e.ref), title: e.title, placeName: e.where, startedAt: e.startsAt, createdAt: now });
      if (album.deletedAt) continue;
      // Álbum aberto na data antiga de um evento que mudou de data (ou foi adiado): passa a valer a nova.
      if (album.startedAt.getTime() !== e.startsAt.getTime()) await albums.setStartedAt(album.id, e.startsAt);
      await albums.addMembers(album.id, [...people], now);
      touched += 1;
    }
    return touched;
  }

  /**
   * "Ontem em Bar X com 4 amigos": no dia seguinte ao encontro, a partir das 10 h (horário de São Paulo), cada pessoa
   * que foi recebe um aviso, uma vez só. Amigos = os outros que foram, sem quem tem bloqueio com ela.
   * Só eventos: o encontro do NOW já pergunta do álbum na hora de encerrar, então não ganha o aviso.
   * Devolve quantos avisos mandou.
   */
  async sendSummaries(): Promise<number> {
    const { albums, notifier, blocks, clock } = this.deps;
    const now = clock.now();
    const local = localParts(now);
    if (local.hour < ALBUM_SUMMARY_HOUR) return 0;
    const due = (await albums.listStartedBetween(new Date(now.getTime() - RECENT_HOURS * HOUR), now, BATCH)).filter((a) => a.kind === 'EVENT' && localParts(a.startedAt).day < local.day);
    let sent = 0;
    for (const album of due) {
      // Evento que mudou de data ou foi adiado depois que o álbum abriu: o aviso sai no dia seguinte à nova data, não à antiga.
      if (album.kind === 'EVENT') {
        const start = await this.eventStart(album.refId);
        if (start === null) continue;
        if (start && start.getTime() !== album.startedAt.getTime()) {
          await albums.setStartedAt(album.id, start);
          if (start > now || localParts(start).day >= local.day) continue;
        }
      }
      const members = await albums.listMembers(album.id);
      const where = album.placeName ?? album.title ?? 'um evento';
      for (const userId of members) {
        const blocked = new Set(await blocks.listRelatedIds(userId));
        const friends = members.filter((id) => id !== userId && !blocked.has(id)).length;
        // Marca antes de avisar: com duas instâncias rodando juntas, o pior caso é não avisar, nunca avisar em dobro.
        if (!(await albums.markSummarized(album.id, userId, now))) continue;
        // Evento: pergunta se a pessoa foi; a página do evento abre no álbum com a pergunta (Fui / Não fui).
        const eventId = album.kind === 'EVENT' ? album.refId.split(':')[1] : undefined;
        await notifier.notify({
          userId,
          type: 'ALBUM_SUMMARY',
          title: eventId ? `Você foi em ${where} ontem?` : friends === 0 ? `Ontem: ${where}` : `Ontem: ${where} com ${friends} ${friends === 1 ? 'amigo' : 'amigos'}`,
          body: eventId ? (friends === 0 ? 'Se foi, guarde as fotos do rolê no álbum' : `Se foi, coloque suas fotos para ${friends === 1 ? 'o amigo que também foi ver' : `os ${friends} amigos que também foram verem`}`) : 'Veja o álbum e adicione suas fotos',
          url: eventId ? `/eventos/${eventId}?aba=album&foi=1` : `/albuns/${album.id}`,
          dedupeKey: `album:${album.id}:summary`,
        });
        sent += 1;
      }
    }
    return sent;
  }

  /**
   * Início atual do evento do álbum. `null`: adiado sem nova data (espera). `undefined`: não achou o evento (vale o do álbum).
   */
  private async eventStart(refId: string): Promise<Date | null | undefined> {
    const [source, id] = refId.split(':');
    if (!id) return undefined;
    if (source === 'PLACE') {
      const event = (await this.deps.places.findEvent(id))?.event;
      if (!event) return undefined;
      return event.postponedAt && !event.postponedFrom ? null : event.startsAt;
    }
    const post = (await this.deps.posts.findById(id))?.post;
    if (!post || !post.eventStartsAt) return undefined;
    return post.eventPostponedAt && !post.eventPostponedFrom ? null : post.eventStartsAt;
  }

  /** O evento do álbum ainda existe? (Excluir o evento apaga a linha dele; o álbum continua.) */
  private async eventExists(refId: string): Promise<boolean> {
    const [source, id] = refId.split(':');
    if (!id) return false;
    if (source === 'PLACE') return (await this.deps.places.findEvent(id)) !== undefined;
    if (source === 'USER') return Boolean((await this.deps.posts.findById(id))?.post.eventTitle);
    return false;
  }

  private async memberAlbum(viewerId: string, albumId: string): Promise<AlbumRecord> {
    const { albums, clock } = this.deps;
    const album = typeof albumId === 'string' && albumId !== '' && albumId.length <= 64 ? await albums.find(albumId) : undefined;
    // Quem não foi recebe o mesmo "não encontrado" de um álbum que não existe.
    if (!album || album.startedAt > clock.now() || !(await albums.isMember(album.id, viewerId))) throw notFound('Álbum não encontrado');
    return album;
  }

  /** `photos`: as fotos que a pessoa vê (a contagem e a capa nunca mostram uma foto que ela não vê). */
  /** Encontro do NOW: o nome da outra pessoa (para cada um, o do outro), para o título "Encontro com Fulana". */
  private async otherName(viewerId: string, members: string[], blocked: Set<string>): Promise<string | null> {
    const otherId = members.find((id) => id !== viewerId && !blocked.has(id));
    if (!otherId) return null;
    const other = (await this.deps.users.findProfilesByIds([otherId]))[0];
    return other ? other.displayName || `@${other.username}` : null;
  }

  private async summary(album: AlbumRecord, viewerId: string, blocked: Set<string>, photos: AlbumPhotoMeta[]): Promise<AlbumSummaryView> {
    const { albums } = this.deps;
    const members = await albums.listMembers(album.id);
    return {
      id: album.id,
      kind: album.kind,
      title: album.title,
      otherName: album.kind === 'FLASH' ? await this.otherName(viewerId, members, blocked) : null,
      placeName: album.placeName,
      startedAt: album.startedAt.toISOString(),
      friendCount: members.filter((id) => id !== viewerId && !blocked.has(id)).length,
      photoCount: photos.length,
      coverPhotoId: (album.coverPhotoId && photos.some((p) => p.id === album.coverPhotoId) ? album.coverPhotoId : photos[0]?.id) ?? null,
      coverChosen: Boolean(album.coverPhotoId && photos.some((p) => p.id === album.coverPhotoId)),
      eventId: album.kind === 'EVENT' ? album.refId.slice(album.refId.indexOf(':') + 1) : null,
    };
  }
}

/** A mesma imagem (mesmos bytes) só aparece uma vez: fica a mais antiga. Reels nunca se juntam. */
export function withoutRepeats<T extends AlbumPhotoMeta>(photos: T[]): T[] {
  const seen = new Set<string>();
  return photos.filter((p) => {
    if (!p.contentHash || p.reel) return true;
    if (seen.has(p.contentHash)) return false;
    seen.add(p.contentHash);
    return true;
  });
}

/** Impressão visual e tamanho que o app manda com a foto (`look`). */
interface PhotoLook {
  phash: string;
  width: number;
  height: number;
}

/** Até tantos bits diferentes (de 256) ainda é a mesma foto (outra resolução ou compressão); fotos em sequência passam disso. */
export const SAME_PICTURE_MAX_BITS = 12;
const MAX_SIDE = 20_000;

function parseLook(value: unknown): PhotoLook | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { phash, width, height } = value as Record<string, unknown>;
  const side = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_SIDE;
  if (typeof phash !== 'string' || !/^[0-9a-f]{64}$/.test(phash) || !side(width) || !side(height)) return undefined;
  return { phash, width: width as number, height: height as number };
}

function bitsApart(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i] as string, 16) ^ parseInt(b[i] as string, 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
}

/** A mesma imagem em outra resolução: impressões visuais quase iguais e a mesma proporção (recorte não conta). */
export function samePicture(photo: AlbumPhotoMeta, look: PhotoLook | undefined): boolean {
  if (!look || !photo.perceptualHash || photo.perceptualHash.length !== look.phash.length) return false;
  if (photo.width && photo.height && Math.abs(photo.width / photo.height - look.width / look.height) > 0.02 * (look.width / look.height)) return false;
  return bitsApart(photo.perceptualHash, look.phash) <= SAME_PICTURE_MAX_BITS;
}

/** A nova cópia tem mais qualidade: bem mais pixels, ou vem em HD e a que existe não tem. */
function betterThan(look: PhotoLook, newHasHd: boolean, photo: AlbumPhotoMeta): boolean {
  if (photo.width && photo.height) return look.width * look.height > photo.width * photo.height * 1.1;
  return newHasHd && photo.hd !== true;
}
