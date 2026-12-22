import { communityForEvent, shareGroupEvent } from './community-service.ts';
import { canOpenByInvite } from './event-invites.ts';
import { EVENT_ADMINS_MAX, canManageEvent } from './event-admins.ts';
import { decidePostponed, notifyEventChange, samePostponed, type EventChange, type PostponedState } from './event-changes.ts';
import { canManageVenue, managedVenueIds } from './venue-access.ts';
import { decodeImageDataUrl } from './image.ts';
import { POST_VIDEO_MAX_BYTES, parseChatMedia } from './media.ts';
import { extractMentions } from './mentions.ts';
import { commentEvidence, gifOf, parseCommentGif } from './gif.ts';
import type { CommentGif } from './gif.ts';
import { conflict, forbidden, notFound, validationError } from './errors.ts';
import type { CoreDeps, PlaceRepository } from './ports.ts';
import { FEED_RANK_WINDOW, quantizeNow, rankFeed } from './feed-ranking.ts';
import type { FeedCandidate } from './feed-ranking.ts';
import { seriesKey } from './event-series.ts';
import type { EventDateRef } from './event-series.ts';
import { fold } from './explore-match.ts';
import { hashtagsOf } from './recommendation-service.ts';
import type { ProfileService } from './profile-service.ts';
import type { PollRecord, PostCommentRecord, PostPatch, PostReportReason, PostKindFilter, PostImageRecord, PostRecord, PostTagSpot, PostTagStatus, PostWithImages, PublicProfile } from './types.ts';
import type { EventKind } from './types.ts';
import { parseReportInput } from './report-input.ts';
import { contentWatchFor } from './content-watch.ts';
import { buildEventCards } from './event-card.ts';
import type { EventCardView } from './event-card.ts';
import { assertEventKind, isEventKindKey } from './event-types.ts';
import { POST_REPORT_REASONS, toPublicProfile } from './types.ts';
import { loadEventExtras, parseEventExtraAnswers } from './event-extras.ts';
import type { EventExtraAnswer } from './event-extras.ts';
import { parseEventPlaylistUrl } from './event-playlist.ts';
import { parseTicketUrl } from './venue-service.ts';
import { keptEntryUntil, parseEventEntryUntil } from './event-entry.ts';
import { afterEventDeleted, goingBeforeDelete } from './event-deletion.ts';

export const POST_IMAGES_MAX = 5;
export const POST_CAPTION_MAX = 500;
/** Cada foto enviada chega já reduzida pelo app: até 100 KB. */
export const POST_IMAGE_MAX_BYTES = 100 * 1024;
export const POST_TAGS_MAX = 10;
export const POST_COMMENT_MAX = 500;
export const POST_REPORT_DETAILS_MAX = 300;
/** Duração máxima de um evento: festivais e viagens passam de 24 h. */
export const POST_EVENT_MAX_DAYS = 30;
export const POST_PAGE_DEFAULT = 12;
export const POST_PAGE_MAX = 30;

/** Uma foto do post. Enviada: data URL. Do lugar: referência da foto (já conferida pela borda HTTP). */
export type PostImageInput = string | { placePhotoRef: string; placePhotoAuthor?: string | null };

export interface PostInput {
  caption?: unknown;
  images?: unknown;
  placeName?: unknown;
  placeAddress?: unknown;
  /** Local do AskouT escolhido como rolê (o nome no post leva à página dele). */
  placeVenueId?: unknown;
  /** Evento ao qual o post fica vinculado (de um local ou criado por alguém). Post comum precisa de um evento ou de um rolê. */
  linkedEventId?: unknown;
  /** Amigos marcados (até 10). Cada um precisa aceitar para o post entrar no feed e no perfil dele. */
  tagUserIds?: unknown;
  /** Evento criado pela pessoa: `{title, startsAt, endsAt?}` (ISO), ou `{title, dateByPoll: true}` sem data (decidida numa votação). O lugar é opcional. */
  event?: unknown;
  /** Votação de datas concluída da qual este evento é consequência (só quem organizou a votação). */
  datePollId?: unknown;
  /** Evento criado dentro de um grupo de amigos (id da conversa do grupo): nasce privado e o convite vai para todos do grupo. */
  groupId?: unknown;
}

export interface PostImageView {
  id: string;
  kind: 'UPLOAD' | 'PLACE';
  /** O item é um vídeo (a imagem de capa continua valendo como foto). */
  video: boolean;
  /** Só em foto do lugar: referência para montar o endereço assinado. */
  photoRef: string | null;
  photoAuthor: string | null;
  /** Quem enviou a foto, quando não foi o autor do post (ex.: outro organizador trocou a capa). */
  uploadedBy?: PublicProfile | null;
}

/** Evento ao qual um post comum está vinculado: o nome leva à página do evento. */
export interface PostLinkedEventView {
  id: string;
  source: 'PLACE' | 'USER';
  title: string;
  startsAt: string | null;
}

/** Evento lido do pedido: sem início nem fim enquanto a data espera a votação. */
type ParsedEvent = { title: string; startsAt: Date | null; endsAt: Date | null; kind: EventKind };

export interface PostEventView {
  title: string;
  kind: EventKind;
  /** Nulos quando a data ainda vai ser decidida numa votação. */
  startsAt: string | null;
  endsAt: string | null;
  /** Evento privado: só o dono e quem recebeu o cartão numa conversa. */
  private: boolean;
  /** Respostas às configurações de evento (para preencher a edição). */
  extras: EventExtraAnswer[];
  /** Link da playlist (para preencher a edição). */
  playlistUrl: string | null;
  /** Link de compra de ingresso (para preencher a edição). */
  ticketUrl: string | null;
  /** Horário máximo para entrar (ISO), ou nulo. */
  entryUntil: string | null;
  /** Depois que acaba ainda dá para entrar (convite de quem organiza ou Eu fui). */
  lateJoin: boolean;
  /** Adiado. Sem `postponedFrom`, a nova data ainda vai ser definida (a data guardada é a antiga). */
  postponed: boolean;
  /** Adiado com nova data: o início de antes. */
  postponedFrom: string | null;
  /** Cancelado por quem criou: a página continua no ar, marcada como cancelada. */
  cancelled: boolean;
  /** Usernames dos admins do evento (sem o dono). O perfil marca "Admin" nos eventos que a pessoa administra. */
  admins: string[];
}

export interface PostTagView {
  user: PublicProfile;
  status: 'PENDING' | 'ACCEPTED';
  /** Onde a pessoa está numa das fotos (0 a 1), como no álbum. Null: marcada só no post. */
  spot: PostTagSpot | null;
}

/** Estabelecimento em nome de quem o post foi publicado. */
export interface PostVenueView {
  id: string;
  name: string;
  /** https ou caminho da logo enviada. */
  logoUrl: string | null;
  /** Quem vê já segue o local (botão "Seguir" ao lado do nome no feed). Só vem nos posts. */
  following?: boolean;
}

export interface PostView {
  id: string;
  author: PublicProfile;
  /** Preenchido quando o post é de um estabelecimento: a tela mostra o local no lugar do autor. */
  venue: PostVenueView | null;
  caption: string | null;
  placeName: string | null;
  /** Página do local quando o nome digitado bate, sem diferença de maiúscula, com um único local do AskouT; senão null. */
  placeVenueId: string | null;
  placeAddress: string | null;
  /** Preenchido quando o post é um evento. */
  event: PostEventView | null;
  /** Evento ao qual o post está vinculado (null se não há, se sumiu ou se quem vê não tem acesso). */
  linkedEvent: PostLinkedEventView | null;
  createdAt: string;
  images: PostImageView[];
  mine: boolean;
  /** Marcados: todos veem os que aceitaram; o autor e o próprio marcado também veem os pendentes. */
  tags: PostTagView[];
  /** A marcação do visitante neste post, se houver. */
  myTag: PostTagStatus | null;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  /** Só a própria pessoa vê posts arquivados. */
  archived: boolean;
  edited: boolean;
  /** Só no Início: o evento entrou porque alguém que você segue (ou você) repostou. Mostra quem repostou e quando. */
  repostedBy?: PublicProfile;
  repostedAt?: string;
  /** Só no Início: as próximas datas do mesmo evento, que não aparecem como outros itens. */
  otherDates?: EventDateRef[];
  /** Só com datas juntadas: quando a mais recente delas entrou no Início (o item fica nessa posição). */
  feedAt?: string;
}

/** Evento de local (bar) que alguém que você segue (ou você) postou no perfil, como item do Início. */
export interface PlaceEventFeedItem {
  type: 'PLACE_EVENT';
  /** O id do evento (não colide com ids de post). */
  id: string;
  event: EventCardView;
  repostedBy: PublicProfile;
  repostedAt: string;
  /** As próximas datas do mesmo evento no mesmo local. */
  otherDates?: EventDateRef[];
  feedAt?: string;
}

/** Item do Início: um post (com ou sem repost) ou um evento de local repostado. */
export type HomeFeedItem = PostView | PlaceEventFeedItem;

/** Eventos de local já lidos nesta consulta do Início. */
type PlaceEventCache = Map<string, Awaited<ReturnType<PlaceRepository['findEvent']>>>;

export interface HomeFeedPage extends Omit<PostsPage, 'items'> {
  items: HomeFeedItem[];
  /** Data do post mais antigo do Início (só na primeira página), para a régua de datas. */
  oldestAt?: string | null;
}

export interface PostCommentView {
  id: string;
  author: PublicProfile;
  /** Preenchido quando o comentário é do estabelecimento: a tela mostra o local no lugar do autor. */
  venue: PostVenueView | null;
  body: string;
  /** GIF anexado (Giphy), se houver. */
  gif: CommentGif | null;
  createdAt: string;
  mine: boolean;
  /** Quem escreveu e o dono do post podem apagar. */
  canDelete: boolean;
  likeCount: number;
  likedByMe: boolean;
  /** Nomes de usuário marcados com @ que existem (a tela só faz link para estes). */
  mentions: string[];
  /** Resposta: o comentário de cima da conversa. */
  parentId: string | null;
}

/** Quem curtiu, com a sua relação com cada pessoa (para o botão Seguir da lista). */
export interface PostLiker extends PublicProfile {
  /** Você segue a pessoa? PENDING = pedido esperando aprovação. */
  following: 'NONE' | 'PENDING' | 'ACCEPTED';
  isSelf: boolean;
}

export interface PostLikersPage {
  items: PostLiker[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface PostCommentsPage {
  items: PostCommentView[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

/** Edição: só o que vier (diferente de `undefined`) muda. `event: null` tira os dados de evento. */
export interface PostEditInput {
  caption?: unknown;
  placeName?: unknown;
  placeAddress?: unknown;
  /** Local do AskouT do rolê; `null` desvincula. Mudar só o nome também desvincula. */
  placeVenueId?: unknown;
  /** Evento vinculado; `null` desvincula (desde que fique um rolê). */
  linkedEventId?: unknown;
  event?: unknown;
  /** Amigos para convidar agora (só evento). Quem já foi convidado fica como está; os novos recebem o convite como na criação. */
  inviteUserIds?: unknown;
}

export interface PostsPage {
  items: PostView[];
  total: number | null;
  limit: number;
  offset: number;
  hasMore: boolean;
}

function parsePage(raw: { limit?: unknown; offset?: unknown }): { limit: number; offset: number } {
  const num = (v: unknown, def: number, min: number, max: number, field: string) => {
    if (v === undefined || v === null || v === '') return def;
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : Number.NaN;
    if (!Number.isInteger(n) || n < min || n > max) throw validationError('Valor inválido', { [field]: `Use um inteiro entre ${min} e ${max}` });
    return n;
  };
  return { limit: num(raw.limit, POST_PAGE_DEFAULT, 1, POST_PAGE_MAX, 'limit'), offset: num(raw.offset, 0, 0, 1_000_000, 'offset') };
}

/** `kind` da lista do perfil: `event` (só eventos) ou `post` (só posts comuns); vazio traz tudo. */
function parseKind(v: unknown): PostKindFilter | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (v === 'event') return 'EVENT';
  if (v === 'post') return 'POST';
  throw validationError('Valor inválido', { kind: 'Use event ou post' });
}

function optionalText(value: unknown, max: number, field: string, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validationError('Dados inválidos', { [field]: `${label} inválido` });
  const text = value.trim().replace(/\r\n/g, '\n');
  if (text === '') return null;
  if (Array.from(text).length > max) throw validationError('Dados inválidos', { [field]: `${label} pode ter até ${max} caracteres` });
  return text;
}

/** Posts com fotos: criar, ver, listar por perfil, feed dos amigos e apagar. */
export class PostService {
  private readonly deps: CoreDeps;
  private readonly profiles: ProfileService;

  constructor(deps: CoreDeps, profiles: ProfileService) {
    this.deps = deps;
    this.profiles = profiles;
  }

  /** Post em nome de um estabelecimento: só quem administra o local. Sem marcações nem evento próprio (eventos têm o painel do local). */
  async createForVenue(actorId: string, venueId: unknown, input: PostInput): Promise<PostView> {
    const venue = typeof venueId === 'string' && venueId !== '' && venueId.length <= 64 ? await this.deps.places.findVenue(venueId) : undefined;
    if (!venue || !(await canManageVenue(this.deps.places, actorId, venue))) throw notFound('Local não encontrado');
    if (!Array.isArray(input.images) || input.images.some((i) => typeof i !== 'string')) throw validationError('Fotos inválidas', { images: 'Envie fotos do aparelho' });
    return this.create(actorId, { caption: input.caption, images: input.images }, venue);
  }

  async create(actorId: string, input: PostInput, venue?: { id: string; name: string; address: string | null }): Promise<PostView> {
    const { posts, ids, clock } = this.deps;
    const caption = optionalText(input.caption, POST_CAPTION_MAX, 'caption', 'Legenda');
    const placeVenue = venue ? undefined : await this.placeVenue(input.placeVenueId);
    const placeName = venue ? venue.name : (optionalText(input.placeName, 120, 'placeName', 'Nome do local') ?? placeVenue?.name.slice(0, 120) ?? null);
    const placeAddress = venue ? venue.address : (optionalText(input.placeAddress, 200, 'placeAddress', 'Endereço') ?? placeVenue?.address?.slice(0, 200) ?? null);
    const event = this.parseEvent(input.event, placeName);
    if (event) await assertEventKind(this.deps, event.kind);
    // Evento no grupo de amigos: só quem está no grupo cria, e nasce privado (dá para abrir ao público depois, editando).
    const community = input.groupId === undefined || input.groupId === null || input.groupId === '' ? undefined : await communityForEvent(this.deps, actorId, input.groupId);
    if (community && (event === null || venue)) throw validationError('Só eventos são criados no grupo', { groupId: 'Crie um evento para o grupo' });
    const eventPrivate = event !== null && (community !== undefined || this.parsePrivate(input.event));
    const eventExtras = event !== null ? await this.parseExtras(input.event) : [];
    const eventPlaylistUrl = event !== null && input.event !== null && typeof input.event === 'object' ? parseEventPlaylistUrl((input.event as { playlistUrl?: unknown }).playlistUrl) : null;
    const eventTicketUrl = event !== null && input.event !== null && typeof input.event === 'object' ? parseTicketUrl((input.event as { ticketUrl?: unknown }).ticketUrl, null) : null;
    const eventEntryUntil = event !== null && input.event !== null && typeof input.event === 'object' ? parseEventEntryUntil((input.event as { entryUntil?: unknown }).entryUntil, event.startsAt, event.endsAt) : null;
    const eventLateJoin = event !== null && this.parseLateJoin(input.event) === true;
    const poll = event !== null && input.datePollId !== undefined && input.datePollId !== null ? await this.pollToLink(actorId, input.datePollId) : undefined;
    // Evento criado pela pessoa já é o próprio evento; post de local já tem o local. Os demais vinculam um evento ou um rolê.
    const linkedEvent = event === null && !venue ? await this.linkableEvent(actorId, input.linkedEventId) : undefined;
    if (event === null && !venue && !linkedEvent && !placeName) {
      throw validationError('Escolha um evento ou um local', { place: 'Todo post precisa de um evento ou de um local vinculado' });
    }
    const raw = input.images === undefined || input.images === null ? [] : input.images;
    // Post comum e evento podem ficar sem foto (o evento usa a capa padrão do tipo); post de local continua com pelo menos uma.
    const minImages = venue ? 1 : 0;
    if (!Array.isArray(raw) || raw.length < minImages || raw.length > POST_IMAGES_MAX) {
      throw validationError('Fotos inválidas', { images: minImages === 0 ? `Envie até ${POST_IMAGES_MAX} fotos` : `Envie de 1 a ${POST_IMAGES_MAX} fotos` });
    }
    if (raw.length === 0 && !caption && event === null) throw validationError('Post vazio', { caption: 'Escreva algo ou escolha uma foto ou um vídeo' });
    const postId = ids.next();
    let placePhotos = 0;
    const images: PostImageRecord[] = raw.map((item: unknown, position) => {
      const id = ids.next();
      if (typeof item === 'string') {
        const decoded = decodeImageDataUrl(item, POST_IMAGE_MAX_BYTES, '100 KB');
        return { id, postId, position, mime: decoded.mime, data: new Uint8Array(decoded.bytes), placePhotoRef: null, placePhotoAuthor: null };
      }
      const place = item as { placePhotoRef?: unknown; placePhotoAuthor?: unknown } | null;
      if (!place || typeof place !== 'object' || typeof place.placePhotoRef !== 'string' || place.placePhotoRef === '' || place.placePhotoRef.length > 512) {
        throw validationError('Fotos inválidas', { images: 'Foto inválida' });
      }
      placePhotos += 1;
      const author = optionalText(place.placePhotoAuthor, 100, 'images', 'Autor da foto');
      return { id, postId, position, mime: null, data: null, placePhotoRef: place.placePhotoRef, placePhotoAuthor: author };
    });
    if (placePhotos > 1) throw validationError('Fotos inválidas', { images: 'Use só uma foto do local por post' });
    const tagIds = await this.validTags(actorId, input.tagUserIds);
    const watch = contentWatchFor(this.deps);
    const screening = await watch.screen(actorId, 'POST', [event?.title, caption], 'caption');
    await posts.create({ id: postId, authorId: actorId, caption, placeName, placeAddress, eventTitle: event?.title ?? null, eventStartsAt: event?.startsAt ?? null, eventEndsAt: event?.endsAt ?? null, eventKind: event?.kind ?? 'OTHER', eventPrivate, eventExtras, eventPlaylistUrl, eventTicketUrl, eventEntryUntil, eventLateJoin, archivedAt: null, editedAt: null, createdAt: clock.now(), venueId: venue?.id ?? null, placeVenueId: placeVenue?.id ?? null, linkedEventId: linkedEvent?.id ?? null, originGroupId: community?.id ?? null }, images);
    await watch.record(screening, { contentId: postId, postId });
    if (tagIds.length > 0) {
      await posts.createTags(postId, tagIds, clock.now());
      // Marcar alguém no evento já é convidar: aparece como convidado e abre o evento (mesmo privado).
      if (event) await posts.addInvites(postId, tagIds, actorId, clock.now());
      // Quem ligou as marcações automáticas já entra aceito (no evento, com presença, como quem aceitou o convite).
      const auto = await this.autoTagFriends(actorId, tagIds);
      for (const userId of auto) await this.acceptTag(postId, userId, event !== null && event !== undefined);
      await this.notifyTagged(actorId, postId, event?.title ?? null, tagIds, auto);
    }
    if (poll && event) await this.linkPoll(poll, postId, event.title, actorId);
    if (community && event) await shareGroupEvent(this.deps, actorId, community, { id: postId, title: event.title });
    const created = await posts.findById(postId);
    if (!created) throw notFound('Post não encontrado');
    return (await this.views(actorId, [created]))[0] as PostView;
  }

  /** A votação concluída (data definida) de quem organiza, ainda sem evento. */
  private async pollToLink(actorId: string, id: unknown): Promise<PollRecord> {
    const poll = typeof id === 'string' && id !== '' && id.length <= 64 ? await this.deps.scheduling.find(id) : undefined;
    if (!poll || poll.organizerId !== actorId) throw notFound('Votação não encontrada');
    if (poll.status !== 'FINALIZED') throw conflict('A votação ainda não tem data definida');
    if (poll.eventPostId) throw conflict('Esta votação já virou evento');
    return poll;
  }

  /** Vincula o evento à votação: mesmo nome, e quem confirmou na votação já vai confirmado no evento. */
  private async linkPoll(poll: PollRecord, postId: string, title: string, actorId: string): Promise<void> {
    const { scheduling, meetups, eventRoom, clock } = this.deps;
    await scheduling.updatePoll(poll.id, { eventPostId: postId, title });
    const meetup = poll.meetupId ? await meetups.find(poll.meetupId) : undefined;
    if (meetup) {
      await meetups.update(meetup.id, { title, eventPostId: postId });
      const going = new Set([actorId, ...meetup.participants.filter((p) => p.status === 'CONFIRMED').map((p) => p.userId)]);
      // Quem organiza conta como confirmado com o evento na aba Eventos; presença do dono fora do perfil significa que ele tirou o evento de lá.
      for (const userId of going) await eventRoom.addGoing({ source: 'USER', id: postId }, userId, clock.now(), userId === actorId);
    } else {
      await eventRoom.addGoing({ source: 'USER', id: postId }, actorId, clock.now(), true);
    }
  }

  /** O nome do evento é o nome da votação (e do encontro dela). */
  private async syncPollTitle(postId: string, title: string): Promise<void> {
    const { scheduling } = this.deps;
    const poll = await scheduling.findByEventPost(postId);
    if (!poll) return;
    if (poll.title !== title) await scheduling.updatePoll(poll.id, { title });
  }

  async get(viewerId: string, postId: unknown): Promise<PostView> {
    if (typeof postId !== 'string' || postId === '' || postId.length > 64) throw notFound('Post não encontrado');
    const found = await this.deps.posts.findById(postId);
    if (!found) throw notFound('Post não encontrado');
    if (found.post.archivedAt !== null && found.post.authorId !== viewerId) throw notFound('Post não encontrado');
    if (found.post.venueId === null || found.post.venueId === undefined) {
      const open = !found.post.eventPrivate && (await this.canSee(viewerId, found.post.authorId));
      if (!open && found.post.authorId !== viewerId && !(await this.openedByCard(viewerId, found.post))) throw notFound('Post não encontrado');
    }
    return (await this.views(viewerId, [found]))[0] as PostView;
  }

  /** O post, se existe e `viewerId` pode ver. Senão 404, igual a "não existe". */
  private async seeable(viewerId: string, postId: unknown): Promise<PostWithImages> {
    if (typeof postId !== 'string' || postId === '' || postId.length > 64) throw notFound('Post não encontrado');
    const found = await this.deps.posts.findById(postId);
    if (!found || (found.post.archivedAt !== null && found.post.authorId !== viewerId) || (!found.post.venueId && !(!found.post.eventPrivate && (await this.canSee(viewerId, found.post.authorId))) && found.post.authorId !== viewerId && !(await this.openedByCard(viewerId, found.post)))) throw notFound('Post não encontrado');
    return found;
  }

  async like(viewerId: string, postId: unknown): Promise<{ liked: true; likeCount: number }> {
    const { post } = await this.seeable(viewerId, postId);
    await this.deps.posts.like(post.id, viewerId, this.deps.clock.now());
    if (post.authorId !== viewerId) {
      const me = await this.deps.users.findProfileById(viewerId);
      await this.deps.notifier.notify({ userId: post.authorId, type: 'POST_LIKE', title: `${me?.username ?? 'Alguém'} curtiu seu post`, body: post.caption ? post.caption.slice(0, 80) : 'Toque para ver', url: `/posts/${post.id}?curtidas=1`, dedupeKey: `post-like:${post.id}:${viewerId}`, actorId: viewerId });
    }
    const stats = (await this.deps.posts.likeStats([post.id], viewerId))[0];
    return { liked: true, likeCount: stats?.count ?? 0 };
  }

  async unlike(viewerId: string, postId: unknown): Promise<{ liked: false; likeCount: number }> {
    const { post } = await this.seeable(viewerId, postId);
    await this.deps.posts.unlike(post.id, viewerId);
    const stats = (await this.deps.posts.likeStats([post.id], viewerId))[0];
    return { liked: false, likeCount: stats?.count ?? 0 };
  }

  /** Quem curtiu o post (mais recente primeiro), como no Instagram. Some quem tem bloqueio com você. */
  async likers(viewerId: string, postId: unknown, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostLikersPage> {
    const { post } = await this.seeable(viewerId, postId);
    const page = parsePage({ limit: query.limit ?? 30, offset: query.offset });
    const ids = await this.deps.posts.listLikers(post.id, { limit: page.limit + 1, offset: page.offset });
    const hasMore = ids.length > page.limit;
    const blocked = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const shown = ids.slice(0, page.limit).filter((id) => !blocked.has(id));
    const byId = new Map((await this.deps.users.findProfilesByIds(shown)).map((p) => [p.userId, toPublicProfile(p)]));
    const items: PostLiker[] = [];
    for (const id of shown) {
      const profile = byId.get(id);
      if (!profile) continue;
      const follow = id === viewerId ? undefined : await this.deps.follows.get(viewerId, id);
      items.push({ ...profile, following: follow?.status ?? 'NONE', isSelf: id === viewerId });
    }
    return { items, ...page, hasMore };
  }

  async comments(viewerId: string, postId: unknown, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostCommentsPage> {
    const { post } = await this.seeable(viewerId, postId);
    const page = parsePage({ limit: query.limit ?? 20, offset: query.offset });
    const rows = await this.deps.posts.listComments(post.id, { limit: page.limit + 1, offset: page.offset });
    const hasMore = rows.length > page.limit;
    return { items: await this.commentViews(viewerId, post.authorId, rows.slice(0, page.limit)), ...page, hasMore };
  }

  /** `replyTo`: o comentário respondido. A resposta fica sempre debaixo do comentário de cima da conversa. */
  async addComment(viewerId: string, postId: unknown, body: unknown, rawGif?: unknown, replyTo?: unknown): Promise<PostCommentView> {
    const { post } = await this.seeable(viewerId, postId);
    const text = optionalText(body, POST_COMMENT_MAX, 'body', 'Comentário') ?? '';
    const gif = parseCommentGif(rawGif);
    if (!text && !gif) throw validationError('Comentário vazio', { body: 'Escreva algo para comentar' });
    let replied: PostCommentRecord | undefined;
    if (replyTo !== undefined && replyTo !== null) {
      replied = typeof replyTo === 'string' && replyTo.length <= 64 ? await this.deps.posts.findComment(replyTo) : undefined;
      if (!replied || replied.postId !== post.id || (replied.authorId !== viewerId && (await this.deps.blocks.existsEitherWay(viewerId, replied.authorId)))) throw notFound('Comentário não encontrado');
    }
    // Quem administra o bar e comenta num post do próprio bar comenta como o bar.
    let asVenue: string | null = null;
    if (post.venueId) {
      const venue = await this.deps.places.findVenue(post.venueId);
      if (venue && (await canManageVenue(this.deps.places, viewerId, venue))) asVenue = venue.id;
    }
    const watch = contentWatchFor(this.deps);
    const screening = await watch.screen(viewerId, 'POST_COMMENT', [text], 'body');
    const record: PostCommentRecord = { id: this.deps.ids.next(), postId: post.id, authorId: viewerId, body: text, createdAt: this.deps.clock.now(), venueId: asVenue, gifId: gif?.id ?? null, gifUrl: gif?.url ?? null, parentId: replied ? (replied.parentId ?? replied.id) : null };
    await this.deps.posts.addComment(record);
    await watch.record(screening, { contentId: record.id, postId: post.id });
    const me = await this.deps.users.findProfileById(viewerId);
    const mentioned = await this.notifyMentions(viewerId, me?.username ?? 'Alguém', post, record.id, text);
    if (replied && replied.authorId !== viewerId && !mentioned.has(replied.authorId)) {
      await this.deps.notifier.notify({ userId: replied.authorId, type: 'POST_COMMENT', title: `${me?.username ?? 'Alguém'} respondeu seu comentário`, body: text.slice(0, 80) || 'GIF', url: `/posts/${post.id}`, dedupeKey: `comment-reply:${record.id}`, actorId: viewerId });
      mentioned.add(replied.authorId);
    }
    if (post.authorId !== viewerId && !mentioned.has(post.authorId)) {
      await this.deps.notifier.notify({ userId: post.authorId, type: 'POST_COMMENT', title: `${me?.username ?? 'Alguém'} comentou no seu post`, body: text.slice(0, 80) || 'GIF', url: `/posts/${post.id}?comentarios=1`, dedupeKey: `post-comment:${record.id}`, actorId: viewerId });
    }
    return (await this.commentViews(viewerId, post.authorId, [record]))[0] as PostCommentView;
  }

  /** Avisa quem foi marcado com @, só se a pessoa pode ver o post e não há bloqueio. Devolve quem foi avisado. */
  private async notifyMentions(viewerId: string, viewerName: string, post: PostRecord, commentId: string, text: string): Promise<Set<string>> {
    const notified = new Set<string>();
    for (const username of extractMentions(text)) {
      const target = await this.deps.users.findProfileByUsername(username);
      if (!target || target.userId === viewerId) continue;
      if (await this.deps.blocks.existsEitherWay(viewerId, target.userId)) continue;
      const canOpen = post.venueId !== null && post.venueId !== undefined ? true : target.userId === post.authorId || (!post.eventPrivate && (await this.canSee(target.userId, post.authorId)));
      if (!canOpen) continue;
      await this.deps.notifier.notify({ userId: target.userId, type: 'POST_COMMENT', title: `${viewerName} mencionou você num comentário`, body: text.slice(0, 80), url: `/posts/${post.id}?comentarios=1`, dedupeKey: `comment-mention:${commentId}:${target.userId}`, actorId: viewerId });
      notified.add(target.userId);
    }
    return notified;
  }

  /** Curtir (ou, com `liked: false`, tirar a curtida de) um comentário. Curtir de novo não duplica. */
  async likeComment(viewerId: string, postId: unknown, commentId: unknown, liked = true): Promise<{ liked: boolean; likeCount: number }> {
    const { post } = await this.seeable(viewerId, postId);
    const comment = typeof commentId === 'string' && commentId.length <= 64 ? await this.deps.posts.findComment(commentId) : undefined;
    if (!comment || comment.postId !== post.id) throw notFound('Comentário não encontrado');
    if (liked) {
      await this.deps.posts.likeComment(comment.id, viewerId, this.deps.clock.now());
      if (comment.authorId !== viewerId) {
        const me = await this.deps.users.findProfileById(viewerId);
        await this.deps.notifier.notify({ userId: comment.authorId, type: 'POST_LIKE', title: `${me?.username ?? 'Alguém'} curtiu seu comentário`, body: comment.body.slice(0, 80) || 'GIF', url: `/posts/${post.id}?comentarios=1`, dedupeKey: `comment-like:${comment.id}:${viewerId}`, actorId: viewerId });
      }
    } else {
      await this.deps.posts.unlikeComment(comment.id, viewerId);
    }
    const [stat] = await this.deps.posts.commentLikeStats([comment.id], viewerId);
    return { liked: stat?.liked ?? false, likeCount: stat?.count ?? 0 };
  }

  async deleteComment(viewerId: string, postId: unknown, commentId: unknown): Promise<{ deleted: true }> {
    const { post } = await this.seeable(viewerId, postId);
    const comment = typeof commentId === 'string' && commentId.length <= 64 ? await this.deps.posts.findComment(commentId) : undefined;
    if (!comment || comment.postId !== post.id) throw notFound('Comentário não encontrado');
    if (comment.authorId !== viewerId && post.authorId !== viewerId) throw forbidden('Só quem escreveu ou o dono do post apaga o comentário');
    await this.deps.posts.deleteComment(comment.id);
    return { deleted: true };
  }

  private async commentViews(viewerId: string, postAuthorId: string, rows: PostCommentRecord[]): Promise<PostCommentView[]> {
    const profiles = await this.deps.users.findProfilesByIds([...new Set(rows.map((r) => r.authorId))]);
    const byId = new Map(profiles.map((p) => [p.userId, toPublicProfile(p)]));
    const memo = new Map<string, boolean>();
    const out: PostCommentView[] = [];
    const stats = new Map((await this.deps.posts.commentLikeStats(rows.map((r) => r.id), viewerId)).map((s) => [s.commentId, s] as const));
    const known = new Map<string, boolean>();
    const mentionsOf = async (text: string): Promise<string[]> => {
      const valid: string[] = [];
      for (const name of extractMentions(text)) {
        if (!known.has(name)) known.set(name, (await this.deps.users.findProfileByUsername(name)) !== undefined);
        if (known.get(name)) valid.push(name);
      }
      return valid;
    };
    const extra = async (row: PostCommentRecord) => ({ likeCount: stats.get(row.id)?.count ?? 0, likedByMe: stats.get(row.id)?.liked ?? false, mentions: await mentionsOf(row.body), parentId: row.parentId ?? null });
    const venueIds = [...new Set(rows.flatMap((r) => (r.venueId ? [r.venueId] : [])))];
    const venues = new Map((await Promise.all(venueIds.map((id) => this.deps.places.findVenue(id)))).flatMap((v) => (v ? [[v.id, { id: v.id, name: v.name, logoUrl: v.logoUrl ?? null }] as const] : [])));
    for (const row of rows) {
      const author = byId.get(row.authorId);
      if (!author) continue;
      const venue = (row.venueId ? venues.get(row.venueId) : undefined) ?? null;
      if (venue) {
        out.push({ id: row.id, author, venue, body: row.body, gif: gifOf(row), createdAt: row.createdAt.toISOString(), mine: row.authorId === viewerId, canDelete: row.authorId === viewerId || postAuthorId === viewerId, ...(await extra(row)) });
        continue;
      }
      if (!memo.has(row.authorId)) memo.set(row.authorId, row.authorId === viewerId || (await this.canSee(viewerId, row.authorId)));
      if (!memo.get(row.authorId)) continue;
      out.push({ id: row.id, author, venue: null, body: row.body, gif: gifOf(row), createdAt: row.createdAt.toISOString(), mine: row.authorId === viewerId, canDelete: row.authorId === viewerId || postAuthorId === viewerId, ...(await extra(row)) });
    }
    return out;
  }

  /** Denunciar um post de outra pessoa. Quem denuncia também deixa de ver o post. */
  async report(viewerId: string, postId: unknown, reason: unknown, details?: unknown): Promise<{ reported: true }> {
    const { post } = await this.seeable(viewerId, postId);
    if (post.authorId === viewerId) throw forbidden('Você não pode denunciar o seu próprio post');
    if (typeof reason !== 'string' || !(POST_REPORT_REASONS as readonly string[]).includes(reason)) throw validationError('Motivo inválido', { reason: 'Escolha um motivo da lista' });
    const text = optionalText(details, POST_REPORT_DETAILS_MAX, 'details', 'Detalhes');
    await this.deps.posts.report({ id: this.deps.ids.next(), postId: post.id, reporterId: viewerId, reason: reason as PostReportReason, details: text, createdAt: this.deps.clock.now() });
    await this.deps.posts.hide(post.id, viewerId);
    return { reported: true };
  }

  /** Denunciar um comentário de outra pessoa. A equipe recebe o texto como estava. */
  async reportComment(viewerId: string, postId: unknown, commentId: unknown, reason: unknown, details?: unknown): Promise<{ reported: true }> {
    const { post } = await this.seeable(viewerId, postId);
    const comment = typeof commentId === 'string' && commentId.length <= 64 ? await this.deps.posts.findComment(commentId) : undefined;
    if (!comment || comment.postId !== post.id) throw notFound('Comentário não encontrado');
    if (comment.authorId === viewerId) throw forbidden('Você não pode denunciar o seu próprio comentário');
    const input = parseReportInput(reason, details);
    await this.deps.users.addReport({ id: this.deps.ids.next(), kind: 'COMMENT', reporterId: viewerId, reportedUserId: comment.authorId, commentId: comment.id, evidence: commentEvidence(comment.body, comment.gifUrl), reason: input.reason, details: input.details, createdAt: this.deps.clock.now() });
    return { reported: true };
  }

  /** "Não tenho interesse": o post some do feed de quem pediu. */
  async notInterested(viewerId: string, postId: unknown): Promise<{ hidden: true }> {
    const { post } = await this.seeable(viewerId, postId);
    if (post.authorId === viewerId) throw forbidden('Esse é o seu post');
    await this.deps.posts.hide(post.id, viewerId);
    return { hidden: true };
  }

  async update(actorId: string, postId: unknown, input: PostEditInput): Promise<PostView> {
    const { post, images } = await this.seeable(actorId, postId);
    // Admin do evento edita o evento (não um post comum) e não muda quem vê.
    const asAdmin = post.authorId !== actorId && post.eventTitle !== null && (await this.deps.posts.isEventAdmin(post.id, actorId));
    if (post.authorId !== actorId && !asAdmin) throw forbidden('Só quem publicou edita o post');
    if (asAdmin && input.event === null) throw forbidden('Só quem criou o evento pode transformá-lo em post');
    const caption = input.caption === undefined ? post.caption : optionalText(input.caption, POST_CAPTION_MAX, 'caption', 'Legenda');
    const placeName = input.placeName === undefined ? post.placeName : optionalText(input.placeName, 120, 'placeName', 'Nome do local');
    const placeAddress = input.placeAddress === undefined ? post.placeAddress : optionalText(input.placeAddress, 200, 'placeAddress', 'Endereço');
    // Escolheu outro local do AskouT: vincula. Digitou outro nome sem escolher: o vínculo antigo não vale mais.
    const placeVenueId =
      input.placeVenueId !== undefined ? ((await this.placeVenue(input.placeVenueId))?.id ?? null) : placeName === post.placeName ? (post.placeVenueId ?? null) : null;
    let event: ParsedEvent | null;
    if (input.event === undefined) {
      event = post.eventTitle ? { title: post.eventTitle, startsAt: post.eventStartsAt, endsAt: post.eventEndsAt, kind: post.eventKind } : null;
    } else {
      // Evento que ainda espera a votação continua sem data se a edição não trouxer uma.
      event = this.parseEvent(input.event, placeName, post.eventStartsAt, post.eventKind, post.eventTitle !== null && post.eventStartsAt === null);
      if (event) await assertEventKind(this.deps, event.kind, post.eventKind);
    }
    // `event.extras` ausente mantém as respostas; virar post comum apaga.
    const rawExtras = input.event !== undefined && input.event !== null ? (input.event as { extras?: unknown }).extras : undefined;
    const eventExtras = event === null ? [] : rawExtras === undefined ? (post.eventExtras ?? []) : await this.parseExtras(input.event);
    // `event.playlistUrl` ausente mantém o link; vazio ou nulo tira; virar post comum apaga.
    const rawPlaylist = input.event !== undefined && input.event !== null ? (input.event as { playlistUrl?: unknown }).playlistUrl : undefined;
    const eventPlaylistUrl = event === null ? null : rawPlaylist === undefined ? (post.eventPlaylistUrl ?? null) : parseEventPlaylistUrl(rawPlaylist);
    // `event.ticketUrl` ausente mantém o link de ingresso; vazio ou nulo tira; virar post comum apaga.
    const rawTicket = input.event !== undefined && input.event !== null ? (input.event as { ticketUrl?: unknown }).ticketUrl : undefined;
    const eventTicketUrl = event === null ? null : parseTicketUrl(rawTicket, post.eventTicketUrl ?? null);
    // `event.entryUntil` ausente mantém (se ainda couber na data nova); vazio ou nulo tira.
    const rawEntry = input.event !== undefined && input.event !== null ? (input.event as { entryUntil?: unknown }).entryUntil : undefined;
    const eventEntryUntil = event === null ? null : rawEntry === undefined ? keptEntryUntil(post.eventEntryUntil, event.startsAt, event.endsAt) : parseEventEntryUntil(rawEntry, event.startsAt, event.endsAt);
    // `event.lateJoin` ausente mantém; virar post comum desliga.
    const rawLateJoin = this.parseLateJoin(input.event);
    const eventLateJoin = event === null ? false : rawLateJoin === undefined ? undefined : rawLateJoin;
    // Evento vinculado: só em post comum. `null` desvincula; ausente mantém.
    let linkedEventId: string | null = event === null ? (post.linkedEventId ?? null) : null;
    if (event === null && input.linkedEventId !== undefined) linkedEventId = input.linkedEventId === null || input.linkedEventId === '' ? null : ((await this.linkableEvent(actorId, input.linkedEventId))?.id ?? null);
    // Quem já tinha evento ou rolê não pode ficar sem nenhum (posts antigos, de antes da regra, seguem editáveis).
    const hadLink = Boolean(post.placeName || post.linkedEventId);
    if (event === null && !post.venueId && hadLink && !placeName && !linkedEventId) {
      throw validationError('Escolha um evento ou um local', { place: 'Todo post precisa de um evento ou de um local vinculado' });
    }
    if (!caption && images.length === 0 && event === null) throw validationError('Post vazio', { caption: 'Post sem foto precisa de um texto' });
    // "Quem vê" (público ou só convidados) muda na edição quando vier; virar post comum deixa público.
    const rawPrivate = input.event !== undefined && input.event !== null ? (input.event as { private?: unknown }).private : undefined;
    const eventPrivate = event === null ? false : rawPrivate === undefined || asAdmin ? undefined : this.parsePrivate(input.event);
    // Convidados novos: conferidos antes de salvar, para um erro não deixar a edição pela metade.
    const inviteIds = event === null ? [] : await this.validTags(actorId, input.inviteUserIds, 'inviteUserIds');
    // Filtro de palavras: só o texto que mudou (legenda ou nome do evento).
    const watch = contentWatchFor(this.deps);
    const changedTitle = event !== null && event.title !== post.eventTitle ? event.title : null;
    const screening = await watch.screen(actorId, 'POST', [changedTitle, caption !== post.caption ? caption : null], 'caption');
    const patch: PostPatch = { caption, placeName, placeAddress, placeVenueId, linkedEventId, eventTitle: event?.title ?? null, eventStartsAt: event?.startsAt ?? null, eventEndsAt: event?.endsAt ?? null, eventKind: event?.kind ?? 'OTHER', eventExtras, eventPlaylistUrl, eventTicketUrl, eventEntryUntil, ...(eventLateJoin === undefined ? {} : { eventLateJoin }), ...(eventPrivate === undefined ? {} : { eventPrivate }), editedAt: this.deps.clock.now() };
    // Data de um evento que já tinha data: `event.postponed` diz se a mudança é um adiamento (ver event-changes.ts).
    let change: EventChange | null = null;
    if (event !== null && post.eventTitle !== null && post.eventStartsAt !== null && event.startsAt !== null) {
      const rawPostponed = input.event ? (input.event as { postponed?: unknown }).postponed : undefined;
      if (rawPostponed !== undefined && rawPostponed !== null && typeof rawPostponed !== 'boolean') throw validationError('Escolha se o evento está adiado', { postponed: 'Use true ou false' });
      const current = postponedOf(post);
      const decided = decidePostponed({ startsAt: post.eventStartsAt, postponed: current }, { startsAt: event.startsAt, ...(typeof rawPostponed === 'boolean' ? { postponed: rawPostponed } : {}) }, this.deps.clock.now());
      if (!samePostponed(current, decided.state)) Object.assign(patch, { eventPostponedAt: decided.state.at, eventPostponedFrom: decided.state.from });
      change = decided.change;
    } else if (event === null || event.startsAt === null) {
      Object.assign(patch, { eventPostponedAt: null, eventPostponedFrom: null });
    }
    if (!(await this.deps.posts.update(post.id, post.authorId, patch))) throw notFound('Post não encontrado');
    await watch.record(screening, { contentId: post.id, postId: post.id });
    if (event) {
      if (change) await notifyEventChange(this.deps, { ref: { source: 'USER', id: post.id }, title: event.title, ownerId: post.authorId, actorId, change });
      await this.syncPollTitle(post.id, event.title);
      await this.deps.meetups.renameForEventPost(post.id, event.title);
      await this.inviteFriends(actorId, post.id, event.title, inviteIds);
    }
    return this.get(actorId, post.id);
  }

  /**
   * Marca ou tira o "Adiado" do evento (dono ou admin) sem mudar a data. Marcar aqui é adiado sem nova data: a data antiga
   * fica guardada e os lembretes param. A nova data vem pela edição. Avisa quem vai nas duas direções.
   */
  async setPostponed(actorId: string, postId: unknown, postponed: unknown, dateSet?: unknown): Promise<PostView> {
    const { post } = await this.seeable(actorId, postId);
    if (!post.eventTitle) throw notFound('Evento não encontrado');
    if (!(await canManageEvent(this.deps, actorId, post))) throw forbidden('Só quem organiza o evento pode adiar');
    if (typeof postponed !== 'boolean') throw validationError('Escolha se o evento está adiado', { postponed: 'Use true ou false' });
    if (!post.eventStartsAt) throw conflict('O evento ainda está sem data: a votação decide quando vai ser');
    const current = postponedOf(post);
    const decided = decidePostponed({ startsAt: post.eventStartsAt, postponed: current }, { startsAt: post.eventStartsAt, postponed, ...(typeof dateSet === 'boolean' ? { dateSet } : {}) }, this.deps.clock.now());
    if (!samePostponed(current, decided.state)) {
      if (!(await this.deps.posts.setEventPostponed(post.id, decided.state))) throw notFound('Evento não encontrado');
    }
    if (decided.change) await notifyEventChange(this.deps, { ref: { source: 'USER', id: post.id }, title: post.eventTitle, ownerId: post.authorId, actorId, change: decided.change });
    return this.get(actorId, post.id);
  }

  /**
   * Cancela (ou desfaz o cancelamento de) um evento sem excluir: só quem criou. A página continua no ar marcada como
   * cancelada, o evento sai das listas de descoberta e os lembretes param. Avisa quem vai nas duas direções.
   */
  async setCancelled(actorId: string, postId: unknown, cancelled: unknown): Promise<PostView> {
    const { post } = await this.seeable(actorId, postId);
    if (!post.eventTitle) throw notFound('Evento não encontrado');
    if (post.authorId !== actorId) throw forbidden('Só quem criou o evento pode cancelar');
    if (typeof cancelled !== 'boolean') throw validationError('Escolha se o evento está cancelado', { cancelled: 'Use true ou false' });
    const was = Boolean(post.eventCancelledAt);
    if (was !== cancelled) {
      if (!(await this.deps.posts.setEventCancelled(post.id, cancelled ? this.deps.clock.now() : null))) throw notFound('Evento não encontrado');
      const change: EventChange = cancelled ? { kind: 'CANCELLED' } : { kind: 'UNCANCELLED', startsAt: post.eventPostponedAt && !post.eventPostponedFrom ? null : post.eventStartsAt };
      await notifyEventChange(this.deps, { ref: { source: 'USER', id: post.id }, title: post.eventTitle, ownerId: post.authorId, actorId, change });
    }
    return this.get(actorId, post.id);
  }

  /**
   * Convidar mais amigos para o próprio evento depois de criado: como marcar na criação (convite, marcação e aviso).
   * Quem já foi convidado (na criação, pelo cartão numa conversa ou antes) não é convidado de novo nem recebe outro aviso,
   * a não ser que tenha recusado: aí o convite volta a ficar pendente e a pessoa é avisada de novo.
   */
  async inviteToEvent(actorId: string, postId: unknown, userIds: unknown): Promise<{ invited: string[] }> {
    const { post } = await this.seeable(actorId, postId);
    if (!(await canManageEvent(this.deps, actorId, post))) throw forbidden('Só quem organiza o evento convida por aqui');
    if (!post.eventTitle) throw validationError('Esse post não é um evento', { inviteUserIds: 'Só dá para convidar para um evento' });
    // Depois que o evento acabou, só com "Entrar depois que acabar" ligado: o convite vira "Você foi?" e a pessoa marca Eu fui.
    const ended = post.eventEndsAt !== null && post.eventEndsAt.getTime() <= this.deps.clock.now().getTime() && !(post.eventPostponedAt && !post.eventPostponedFrom);
    if (ended && post.eventLateJoin !== true) throw conflict('Esse evento já terminou');
    if (post.eventCancelledAt) throw conflict('Esse evento foi cancelado');
    const ids = await this.validTags(actorId, userIds, 'inviteUserIds');
    return { invited: await this.inviteFriends(actorId, post.id, post.eventTitle, ids, ended) };
  }

  /**
   * Desfaz um convite que ainda não foi aceito: some o convite, a marcação e o aviso no sino de quem foi convidado
   * (a pessoa pode ser convidada de novo). Cancela o dono do evento (qualquer convite) ou quem mandou aquele convite (um admin
   * do evento cancela os que ele mandou).
   * Quem já aceitou a marcação ou confirmou "Eu vou" não sai por aqui.
   */
  async cancelInvite(actorId: string, postId: unknown, userId: unknown): Promise<{ cancelled: true }> {
    const { post } = await this.seeable(actorId, postId);
    if (typeof userId !== 'string' || userId === '' || userId.length > 64) throw notFound('Convite não encontrado');
    const invite = (await this.deps.posts.listInvites(post.id)).find((i) => i.userId === userId);
    if (post.authorId !== actorId && invite?.invitedById !== actorId) throw forbidden('Só quem organiza o evento ou quem mandou o convite pode cancelar');
    if (!invite) throw notFound('Convite não encontrado');
    const tag = (await this.deps.posts.tagsFor([post.id])).find((t) => t.userId === userId);
    if (tag?.status === 'ACCEPTED' || (await this.deps.eventRoom.isGoing({ source: 'USER', id: post.id }, userId))) throw conflict('Essa pessoa já aceitou o convite');
    if (!(await this.deps.posts.removeInvite(post.id, userId))) throw notFound('Convite não encontrado');
    await this.deps.notifier.withdraw?.(userId, `post-tag:${post.id}`);
    return { cancelled: true };
  }

  /** Admins do evento (sem o dono). Vê quem pode abrir o evento; quem tem bloqueio com quem vê fica de fora. */
  async listEventAdmins(viewerId: string, postId: unknown): Promise<{ admins: PublicProfile[] }> {
    const { post } = await this.seeable(viewerId, postId);
    if (post.eventTitle === null) return { admins: [] };
    const hidden = new Set(await this.deps.blocks.listRelatedIds(viewerId));
    const ids = (await this.deps.posts.listEventAdmins(post.id)).map((a) => a.userId).filter((id) => id === viewerId || !hidden.has(id));
    const byId = new Map((await this.deps.users.findProfilesByIds(ids)).map((p) => [p.userId, toPublicProfile(p)]));
    return { admins: ids.flatMap((id) => byId.get(id) ?? []) };
  }

  /**
   * O dono torna alguém admin do evento. Só quem vai ao evento ("Eu vou") ou aceitou o convite; o dono continua dono.
   * O admin convida (também em evento privado), cancela os convites que mandou e edita o evento.
   */
  async addEventAdmin(actorId: string, postId: unknown, userId: unknown): Promise<{ admins: PublicProfile[] }> {
    const { post } = await this.seeable(actorId, postId);
    if (post.eventTitle === null) throw notFound('Evento não encontrado');
    if (post.authorId !== actorId) throw forbidden('Só quem criou o evento escolhe os admins');
    if (typeof userId !== 'string' || userId === '' || userId.length > 64) throw notFound('Pessoa não encontrada');
    if (userId === actorId) throw conflict('Você já é o dono do evento');
    if (await this.deps.posts.isEventAdmin(post.id, userId)) return this.listEventAdmins(actorId, post.id);
    if (!(await this.deps.users.findProfileById(userId)) || (await this.deps.blocks.existsEitherWay(actorId, userId))) throw notFound('Pessoa não encontrada');
    const going = await this.deps.eventRoom.isGoing({ source: 'USER', id: post.id }, userId);
    const accepted = (await this.deps.posts.tagsFor([post.id])).some((t) => t.userId === userId && t.status === 'ACCEPTED');
    if (!going && !accepted) throw conflict('Só quem vai ao evento ou aceitou o convite pode ser admin');
    if ((await this.deps.posts.listEventAdmins(post.id)).length >= EVENT_ADMINS_MAX) throw conflict(`O evento pode ter até ${EVENT_ADMINS_MAX} admins`);
    if (await this.deps.posts.addEventAdmin(post.id, userId, actorId, this.deps.clock.now())) {
      const who = (await this.deps.users.findProfileById(actorId))?.username ?? 'Alguém';
      await this.deps.notifier.notify({ userId, type: 'EVENT_ADMIN', title: `${who} fez você admin do evento ${post.eventTitle}`, body: 'Agora você pode convidar pessoas e editar o evento', url: `/eventos/${post.id}`, dedupeKey: `event-admin:${post.id}`, actorId });
    }
    return this.listEventAdmins(actorId, post.id);
  }

  /** O dono tira alguém dos admins; o próprio admin também pode sair do papel. Os convites que ele mandou continuam valendo. */
  async removeEventAdmin(actorId: string, postId: unknown, userId: unknown): Promise<{ admins: PublicProfile[] }> {
    const { post } = await this.seeable(actorId, postId);
    if (post.eventTitle === null) throw notFound('Evento não encontrado');
    if (typeof userId !== 'string' || userId === '' || userId.length > 64) throw notFound('Admin não encontrado');
    if (post.authorId !== actorId && userId !== actorId) throw forbidden('Só quem criou o evento tira os admins');
    if (!(await this.deps.posts.removeEventAdmin(post.id, userId))) throw notFound('Admin não encontrado');
    await this.deps.notifier.withdraw?.(userId, `event-admin:${post.id}`);
    return this.listEventAdmins(actorId, post.id);
  }

  /** Convida (sem duplicar) e, só para quem é novo, cria a marcação e avisa. Quem tinha recusado volta a ter o convite pendente. */
  private async inviteFriends(actorId: string, postId: string, eventTitle: string, ids: string[], ended = false): Promise<string[]> {
    if (ids.length === 0) return [];
    const now = this.deps.clock.now();
    const added = await this.deps.posts.addInvites(postId, ids, actorId, now);
    const fresh = new Set(added);
    const declined = (await this.deps.posts.tagsFor([postId])).filter((t) => t.status === 'DECLINED' && !fresh.has(t.userId) && ids.includes(t.userId)).map((t) => t.userId);
    for (const userId of declined) await this.deps.posts.respondTag(postId, userId, 'PENDING');
    if (added.length > 0) await this.deps.posts.createTags(postId, added, now);
    const invited = [...added, ...declined];
    if (invited.length > 0) await this.notifyTagged(actorId, postId, eventTitle, invited, new Set(), ended);
    return invited;
  }

  private async notifyTagged(actorId: string, postId: string, eventTitle: string | null, userIds: string[], auto: Set<string> = new Set(), ended = false): Promise<void> {
    const who = (await this.deps.users.findProfileById(actorId))?.username ?? 'Alguém';
    if (ended && eventTitle !== null) {
      // Evento que já acabou: abre a página perguntando "Você foi?".
      for (const userId of userIds) await this.deps.notifier.notify({ userId, type: 'POST_TAG', title: `${who} marcou você no evento ${eventTitle}`, body: 'Você foi? Marque Eu fui para o evento ir para o seu perfil', url: `/eventos/${postId}?foi=1`, dedupeKey: `post-tag:${postId}`, actorId });
      return;
    }
    for (const userId of userIds) {
      const accepted = auto.has(userId);
      const body = accepted
        ? (eventTitle !== null ? 'Já está no seu perfil, com presença confirmada. Dá para tirar quando quiser' : 'Já aparece no seu perfil. Dá para tirar quando quiser')
        : eventTitle !== null ? 'Aceite para o evento aparecer no seu perfil' : 'Aceite para ele aparecer no seu perfil';
      await this.deps.notifier.notify({ userId, type: 'POST_TAG', title: eventTitle !== null ? `${who} marcou você no evento ${eventTitle}` : `${who} marcou você num post`, body, url: `/posts/${postId}`, dedupeKey: `post-tag:${postId}`, actorId });
    }
  }

  /** Aceita a marcação; no evento, vale como aceitar o convite: confirma presença (no perfil), se ainda não tinha. */
  private async acceptTag(postId: string, userId: string, isEvent: boolean): Promise<void> {
    await this.deps.posts.respondTag(postId, userId, 'ACCEPTED');
    if (!isEvent) return;
    const ref = { source: 'USER' as const, id: postId };
    if (!(await this.deps.eventRoom.isGoing(ref, userId))) await this.deps.eventRoom.addGoing(ref, userId, this.deps.clock.now(), true);
  }

  /** Marcações automáticas: ligada, marcação entra sem pedir aprovação (perfil público: de qualquer pessoa; privado: de amigos). */
  async tagSettings(actorId: string): Promise<{ autoTags: boolean; isPrivate: boolean }> {
    const [auto, profile] = await Promise.all([this.deps.posts.autoTagUsers([actorId]), this.deps.users.findProfileById(actorId)]);
    return { autoTags: auto.has(actorId), isPrivate: profile?.isPrivate ?? false };
  }

  async setTagSettings(actorId: string, input: { autoTags?: unknown }): Promise<{ autoTags: boolean; isPrivate: boolean }> {
    if (typeof input.autoTags !== 'boolean') throw validationError('Valor inválido', { autoTags: 'Use true ou false' });
    await this.deps.posts.setAutoTags(actorId, input.autoTags);
    return this.tagSettings(actorId);
  }

  /** Ajuste (recorte) de uma foto enviada do próprio post. */
  async replaceImage(actorId: string, postId: unknown, imageId: unknown, dataUrl: unknown): Promise<PostView> {
    const { post, images } = await this.seeable(actorId, postId);
    if (post.authorId !== actorId && !(post.eventTitle !== null && (await this.deps.posts.isEventAdmin(post.id, actorId)))) throw forbidden('Só quem publicou ajusta as fotos');
    const target = typeof imageId === 'string' ? images.find((i) => i.id === imageId) : undefined;
    if (!target || !target.isUpload) throw notFound('Foto não encontrada');
    const decoded = decodeImageDataUrl(dataUrl, POST_IMAGE_MAX_BYTES, '100 KB');
    if (!(await this.deps.posts.replaceImage(post.id, target.id, this.deps.ids.next(), decoded.mime, new Uint8Array(decoded.bytes)))) throw notFound('Foto não encontrada');
    return this.get(actorId, post.id);
  }

  /**
   * Troca a capa do próprio evento (a foto do lugar ou o vídeo que era a capa saem; as outras fotos ficam). A capa nova é uma
   * foto enviada (dataUrl) ou, como na criação, a foto de um local do Google (`{placePhotoRef, placePhotoAuthor}`), com o crédito.
   */
  async setCover(actorId: string, postId: unknown, cover: unknown): Promise<PostView> {
    const { post } = await this.seeable(actorId, postId);
    if (!(await canManageEvent(this.deps, actorId, post))) throw forbidden('Só quem organiza o evento troca a capa');
    if (post.eventTitle === null) throw notFound('Evento não encontrado');
    if (cover !== null && typeof cover === 'object') {
      const place = cover as { placePhotoRef?: unknown; placePhotoAuthor?: unknown };
      if (typeof place.placePhotoRef !== 'string' || place.placePhotoRef === '' || place.placePhotoRef.length > 512) throw validationError('Foto inválida', { image: 'Foto do local inválida' });
      const author = optionalText(place.placePhotoAuthor, 100, 'image', 'Autor da foto');
      await this.deps.posts.setPlaceCover(post.id, this.deps.ids.next(), place.placePhotoRef, author);
      return this.get(actorId, post.id);
    }
    const dataUrl = cover;
    const decoded = decodeImageDataUrl(dataUrl, POST_IMAGE_MAX_BYTES, '100 KB');
    // Outro organizador trocou a capa: a foto fica com o nome de quem enviou, não do dono do evento.
    await this.deps.posts.setCover(post.id, this.deps.ids.next(), decoded.mime, new Uint8Array(decoded.bytes), actorId === post.authorId ? null : actorId);
    return this.get(actorId, post.id);
  }

  async archive(actorId: string, postId: unknown): Promise<{ archived: true }> {
    const { post } = await this.seeable(actorId, postId);
    if (!(await this.deps.posts.setArchived(post.id, actorId, this.deps.clock.now()))) throw forbidden('Só quem publicou arquiva o post');
    return { archived: true };
  }

  async unarchive(actorId: string, postId: unknown): Promise<{ archived: false }> {
    const { post } = await this.seeable(actorId, postId);
    if (!(await this.deps.posts.setArchived(post.id, actorId, null))) throw forbidden('Só quem publicou desarquiva o post');
    return { archived: false };
  }

  async listArchived(actorId: string, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostsPage> {
    const page = parsePage(query);
    const rows = await this.deps.posts.listArchived(actorId, { limit: page.limit + 1, offset: page.offset });
    const hasMore = rows.length > page.limit;
    return { items: await this.views(actorId, rows.slice(0, page.limit)), total: null, ...page, hasMore };
  }

  async delete(actorId: string, postId: unknown): Promise<{ deleted: true }> {
    if (typeof postId !== 'string' || postId === '' || postId.length > 64) throw notFound('Post não encontrado');
    const found = await this.deps.posts.findById(postId);
    const event = found && found.post.authorId === actorId && found.post.eventTitle !== null ? found.post : null;
    const ref = { source: 'USER' as const, id: postId };
    const going = event ? await goingBeforeDelete(this.deps, ref) : [];
    if (!(await this.deps.posts.delete(postId, actorId))) throw notFound('Post não encontrado');
    if (event) await afterEventDeleted(this.deps, { ref, title: event.eventTitle!, startsAt: event.eventStartsAt, endsAt: event.eventEndsAt }, going, actorId);
    return { deleted: true };
  }

  /** Posts de `username`, vistos por `viewerId`. Perfil privado só para quem segue (ou o próprio). */
  async listByUsername(viewerId: string, username: unknown, query: { limit?: unknown; offset?: unknown; kind?: unknown } = {}): Promise<PostsPage> {
    const only = parseKind(query.kind);
    const view = await this.profiles.getByUsername(viewerId, username);
    if (view.relationship.blockedByViewer) throw notFound('Usuário não encontrado');
    if (!view.canViewContent) throw forbidden('Esta conta é privada');
    const page = parsePage(query);
    const { posts } = this.deps;
    const [all, count] = await Promise.all([posts.listFor([view.profile.userId], [view.profile.userId], { limit: page.limit + 1, offset: page.offset }, only), posts.countFor(view.profile.userId, only)]);
    // Aba Eventos: sem os eventos que a pessoa deixou só no Participa.
    const hidden = only === 'EVENT' ? await this.eventsOnlyAttended(view.profile.userId) : new Set<string>();
    const rows = all.filter((r) => !hidden.has(r.post.id));
    const total = Math.max(0, count - hidden.size);
    const hasMore = rows.length > page.limit;
    const visible = await this.onlySeeable(viewerId, rows.slice(0, page.limit));
    return { items: await this.views(viewerId, visible), total, ...page, hasMore };
  }

  /** Eventos criados pela pessoa que ela tirou da aba Eventos (ficam só no Participa, que só ela vê). */
  private async eventsOnlyAttended(userId: string): Promise<Set<string>> {
    const rows = await this.deps.eventRoom.listGoingByUser(userId, 500);
    const out = new Set<string>();
    for (const r of rows) {
      if (r.onProfile || r.ref.source !== 'USER') continue;
      if ((await this.deps.posts.findById(r.ref.id))?.post.authorId === userId) out.add(r.ref.id);
    }
    return out;
  }

  /**
   * O mesmo evento em vários dias vira uma entrada só, na posição da mais recente: fica a próxima data que vai acontecer (se
   * todas já passaram, a publicada por último). Evento privado e repost de evento de pessoa ficam como estão: quem vê pode
   * não ter acesso às outras datas.
   */
  private async joinSeries<E extends { id: string; at: number; place?: boolean; row?: PostWithImages; otherDates?: EventDateRef[]; joined?: boolean }>(entries: readonly E[], placeEvents: PlaceEventCache): Promise<E[]> {
    const missing = entries.filter((e) => e.place && !placeEvents.has(e.id)).map((e) => e.id);
    for (let i = 0; i < missing.length; i += 20) await Promise.all(missing.slice(i, i + 20).map(async (id) => void placeEvents.set(id, await this.deps.places.findEvent(id))));
    const now = this.deps.clock.now();
    const groups = new Map<string, { entry: E; date: EventDateRef | null; on: boolean }[]>();
    entries.forEach((entry, i) => {
      const found = entry.place ? placeEvents.get(entry.id) : undefined;
      const post = entry.row?.post;
      let key: string | null = null;
      let date: EventDateRef | null = null;
      let on = false;
      if (found) {
        const { event, venue } = found;
        key = seriesKey({ title: event.title, venueId: venue.id });
        date = { id: event.id, title: event.title, startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() };
        on = event.endsAt > now && !event.cancelledAt && !(event.postponedAt && !event.postponedFrom);
      } else if (post?.eventTitle && post.eventStartsAt && post.eventEndsAt && !post.eventPrivate) {
        key = seriesKey({ title: post.eventTitle, venueId: post.placeVenueId ?? null, placeName: post.placeName, authorId: post.authorId });
        date = { id: post.id, title: post.eventTitle, startsAt: post.eventStartsAt.toISOString(), endsAt: post.eventEndsAt.toISOString() };
        on = post.eventEndsAt > now && !post.eventCancelledAt && !(post.eventPostponedAt && !post.eventPostponedFrom);
      }
      const id = key ?? `#${i}`;
      groups.set(id, [...(groups.get(id) ?? []), { entry, date, on }]);
    });
    return [...groups.values()].map((group) => {
      const first = group[0]!;
      if (group.length === 1) return first.entry;
      const on = group.filter((g) => g.on).sort((a, b) => (a.date!.startsAt < b.date!.startsAt ? -1 : a.date!.startsAt > b.date!.startsAt ? 1 : 0));
      const next = on[0] ?? first;
      const otherDates = on.slice(1).map((g) => g.date!);
      return { ...next.entry, at: first.entry.at, joined: true, ...(otherDates.length > 0 ? { otherDates } : {}) };
    });
  }

  /**
   * Início por relevância: as `FEED_RANK_WINDOW` entradas mais novas ganham uma nota (novidade, afinidade com o autor,
   * gosto, engajamento, o que a pessoa declarou) e vêm em ordem de nota; o que for mais antigo continua por data.
   */
  private async rankEntries<E extends { key: string; id: string; at: number; place?: boolean; row?: PostWithImages; by?: string }>(viewerId: string, merged: readonly E[], followedVenues: ReadonlySet<string>, personalize: boolean, position: { lat: number; lng: number } | undefined, events: PlaceEventCache): Promise<E[]> {
    const head = merged.slice(0, FEED_RANK_WINDOW);
    if (head.length <= 1) return [...merged];
    const rows = new Map<string, PostWithImages>();
    for (const e of head) if (e.row) rows.set(e.id, e.row);
    const missing = head.filter((e) => !e.place && !rows.has(e.id)).map((e) => e.id);
    for (let i = 0; i < missing.length; i += 20) {
      await Promise.all(missing.slice(i, i + 20).map(async (id) => {
        const found = await this.deps.posts.findById(id);
        if (found) rows.set(id, found);
      }));
    }
    const postIds = [...rows.keys()];
    const likes = new Map((await this.deps.posts.likeStats(postIds, viewerId)).map((l) => [l.postId, l.count]));
    const comments = new Map((await this.deps.posts.commentCounts(postIds)).map((c) => [c.postId, c.count]));
    const venuePos = new Map<string, { lat: number; lng: number }>();
    const postVenueIds = [...new Set([...rows.values()].flatMap((r) => (r.post.venueId ? [r.post.venueId] : [])))];
    await Promise.all(postVenueIds.map(async (id) => {
      const v = await this.deps.places.findVenue(id);
      if (v) venuePos.set(id, { lat: v.lat, lng: v.lng });
    }));
    const candidates: FeedCandidate[] = head.map((e) => {
      if (e.place) {
        const f = events.get(e.id);
        return { key: e.key, at: e.at, authorId: null, venueId: f?.event.venueId ?? null, byId: e.by ?? null, features: { tags: f?.event.tags ?? [], kind: f?.event.kind ?? null, venueId: f?.event.venueId ?? null, authorId: null, category: f?.venue.category ? fold(f.venue.category) : null, text: f?.event.title }, likes: 0, comments: 0, postId: null, category: f?.venue.category ?? null, venueFollowed: f ? followedVenues.has(f.event.venueId) : false, startsAt: f ? f.event.startsAt.getTime() : null, eventId: e.id, venuePos: f ? { lat: f.venue.lat, lng: f.venue.lng } : null };
      }
      const p = rows.get(e.id)?.post;
      const venueId = p?.venueId ?? null;
      return { key: e.key, at: e.at, authorId: p?.authorId ?? null, venueId, byId: e.by ?? null, features: { tags: hashtagsOf(p?.caption ?? null), kind: p?.eventTitle ? p.eventKind : null, venueId, authorId: p?.authorId ?? null, category: null, text: p?.eventTitle ?? undefined }, likes: likes.get(e.id) ?? 0, comments: comments.get(e.id) ?? 0, postId: e.id, category: null, venueFollowed: venueId !== null && followedVenues.has(venueId), startsAt: p?.eventStartsAt ? p.eventStartsAt.getTime() : null, eventId: null, venuePos: venueId ? (venuePos.get(venueId) ?? null) : null };
    });
    const ranked = await rankFeed(this.deps, viewerId, candidates, { personalize, now: quantizeNow(this.deps.clock.now()), ...(position ? { position } : {}) });
    const byKey = new Map(head.map((e) => [e.key, e] as const));
    return [...ranked.flatMap((c) => (byKey.has(c.key) ? [byKey.get(c.key)!] : [])), ...merged.slice(FEED_RANK_WINDOW)];
  }

  /**
   * Posts seus e de quem você segue (amigos ou não; perfil privado só aparece para quem já foi aceito), do mais recente ao mais antigo.
   * Eventos de pessoas repostados por você ou por quem você segue entram também, na data do repost, com quem repostou.
   * Cada post aparece uma vez só, na entrada mais recente (o post em si ou o repost mais novo).
   */
  async feed(viewerId: string, query: { limit?: unknown; offset?: unknown; before?: unknown } = {}, options: { placeEvents?: boolean; rank?: boolean; personalize?: boolean; position?: { lat: number; lng: number } } = {}): Promise<HomeFeedPage> {
    const page = parsePage(query);
    // `before`: a régua de datas pula para o que foi publicado antes deste instante; `offset` conta a partir daí.
    let before: Date | undefined;
    if (query.before !== undefined && query.before !== null && query.before !== '') {
      before = typeof query.before === 'string' && query.before.length <= 40 ? new Date(query.before) : new Date(NaN);
      if (Number.isNaN(before.getTime())) throw validationError('Data inválida', { before: 'Use uma data ISO' });
    }
    const following = await this.deps.follows.listFollowingIds(viewerId);
    // Quem administra um local vê os posts dele no próprio Início, mesmo sem segui-lo.
    const owned = await managedVenueIds(this.deps.places, viewerId);
    const venueIds = [...new Set([...(await this.deps.places.listFollowedVenueIds(viewerId)), ...owned])];
    // As listas vêm do começo até o fim desta página e são unidas aqui (mesma regra da lista de eventos do perfil).
    // Por relevância, as FEED_RANK_WINDOW entradas mais novas são reordenadas; por isso a janela nunca é menor que isso.
    let want = Math.max(page.offset + page.limit + 1, options.rank ? FEED_RANK_WINDOW + 1 : 0);
    const people = [viewerId, ...following];
    type Entry = { key: string; id: string; at: number; place?: boolean; row?: PostWithImages; by?: string; otherDates?: EventDateRef[]; joined?: boolean };
    const placeEvents: PlaceEventCache = new Map();
    let merged: Entry[];
    let hasMore: boolean;
    for (;;) {
      const [rows, reposts, placeReposts] = await Promise.all([
        this.deps.posts.listFor(people, [viewerId], { limit: want, offset: 0 }, undefined, { hideFor: viewerId, venueIds, before }),
        this.deps.profileEvents.listPostReposts(people, want, before),
        options.placeEvents ? this.deps.profileEvents.listPlaceReposts(people, want, before) : Promise.resolve([]),
      ]);
      const entries: Entry[] = [
        ...rows.map((row): Entry => ({ key: `p:${row.post.id}`, id: row.post.id, at: row.post.createdAt.getTime(), row })),
        ...reposts.map((r): Entry => ({ key: `p:${r.postId}`, id: r.postId, at: r.createdAt.getTime(), by: r.userId })),
        ...placeReposts.map((r): Entry => ({ key: `e:${r.eventId}`, id: r.eventId, at: r.createdAt.getTime(), by: r.userId, place: true })),
      ].sort((x, y) => y.at - x.at || (x.key < y.key ? 1 : x.key > y.key ? -1 : 0));
      // Cada post ou evento aparece uma vez só, na entrada mais recente, e o mesmo evento em vários dias também.
      const seen = new Set<string>();
      merged = await this.joinSeries(entries.filter((e) => (seen.has(e.key) ? false : (seen.add(e.key), true))), placeEvents);
      const cut = rows.length >= want || reposts.length >= want || placeReposts.length >= want;
      hasMore = cut || merged.length > page.offset + page.limit;
      // Muitas datas do mesmo evento viraram um item e faltou para a página: lê mais para trás.
      if (!cut || merged.length > page.offset + page.limit) break;
      want *= 2;
    }
    const ordered = options.rank ? await this.rankEntries(viewerId, merged, new Set(venueIds), options.personalize !== false, options.position, placeEvents) : merged;
    const slice = ordered.slice(page.offset, page.offset + page.limit);

    // Repostados ainda não carregados: o post precisa existir, ser um evento, não estar arquivado nem escondido por quem vê.
    const missing = slice.filter((e) => !e.row && !e.place).map((e) => e.id);
    const hidden = new Set(await this.deps.posts.hiddenAmong(viewerId, missing));
    const loaded = new Map<string, PostWithImages>();
    for (const id of missing) {
      if (hidden.has(id)) continue;
      const found = await this.deps.posts.findById(id);
      if (found && found.post.eventTitle && found.post.archivedAt === null) loaded.set(id, found);
    }
    const postEntries = slice.flatMap((e) => {
      if (e.place) return [];
      const row = e.row ?? loaded.get(e.id);
      return row ? [{ row, entry: e }] : [];
    });
    const visible = new Set((await this.onlySeeable(viewerId, postEntries.map((o) => o.row))).map((r) => r.post.id));
    // Quem repostou também precisa estar visível para quem vê (perfil privado só para seguidor aceito).
    const reposterIds = [...new Set(slice.flatMap((e) => (e.by ? [e.by] : [])))];
    const reposterOk = new Map<string, boolean>();
    for (const by of reposterIds) reposterOk.set(by, await this.canSee(viewerId, by));
    const reposters = new Map((await this.deps.users.findProfilesByIds(reposterIds)).map((p) => [p.userId, toPublicProfile(p)]));
    const views = new Map((await this.views(viewerId, postEntries.filter((o) => visible.has(o.row.post.id)).map((o) => o.row))).map((v) => [v.id, v]));
    const cards = await buildEventCards(this.deps, slice.filter((e) => e.place).map((e) => e.id));
    const items = slice.flatMap((e): HomeFeedItem[] => {
      const by = e.by && reposterOk.get(e.by) ? reposters.get(e.by) : undefined;
      if (e.by && !by) return [];
      const at = new Date(e.at).toISOString();
      const dates = { ...(e.otherDates ? { otherDates: e.otherDates } : {}), ...(e.joined ? { feedAt: at } : {}) };
      if (e.place) {
        const card = cards.get(e.id);
        // Só eventos de local (o de pessoa vem como post); o que sumiu fica de fora.
        if (!card || card.userEvent || !by) return [];
        return [{ type: 'PLACE_EVENT', id: e.id, event: card, repostedBy: by, repostedAt: at, ...dates }];
      }
      const view = views.get(e.id);
      if (!view) return [];
      return [by ? { ...view, repostedBy: by, repostedAt: at, ...dates } : { ...view, ...dates }];
    });
    if (page.offset > 0 || before) return { items, total: null, ...page, hasMore };
    const oldest = await this.deps.posts.oldestFor(people, [viewerId], { hideFor: viewerId, venueIds });
    return { items, total: null, ...page, hasMore, oldestAt: oldest ? oldest.toISOString() : null };
  }

  /** Posts publicados em nome de um estabelecimento, abertos a qualquer pessoa. */
  async listByVenue(viewerId: string, venueId: unknown, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostsPage> {
    const venue = typeof venueId === 'string' && venueId !== '' && venueId.length <= 64 ? await this.deps.places.findVenue(venueId) : undefined;
    if (!venue) throw notFound('Local não encontrado');
    const page = parsePage(query);
    const rows = await this.deps.posts.listFor([], [], { limit: page.limit + 1, offset: page.offset }, undefined, { hideFor: viewerId, venueIds: [venue.id] });
    const hasMore = rows.length > page.limit;
    return { items: await this.views(viewerId, rows.slice(0, page.limit)), total: null, ...page, hasMore };
  }

  /** Posts em que você foi marcado e ainda não respondeu. */
  async pendingTags(viewerId: string, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostsPage> {
    const page = parsePage(query);
    const rows = await this.deps.posts.listPendingTags(viewerId, { limit: page.limit + 1, offset: page.offset });
    const hasMore = rows.length > page.limit;
    const visible = await this.onlySeeable(viewerId, rows.slice(0, page.limit));
    return { items: await this.views(viewerId, visible), total: null, ...page, hasMore };
  }

  /**
   * Publicações marcadas (Configurações): posts e eventos em que você foi marcado e já respondeu.
   * `myTag` ACCEPTED aparece no seu perfil; DECLINED está oculto. Dá para trocar com `respondTag`.
   */
  async answeredTags(viewerId: string, query: { limit?: unknown; offset?: unknown } = {}): Promise<PostsPage> {
    const page = parsePage(query);
    const rows = await this.deps.posts.listAnsweredTags(viewerId, { limit: page.limit + 1, offset: page.offset });
    const hasMore = rows.length > page.limit;
    const visible = await this.onlySeeable(viewerId, rows.slice(0, page.limit));
    return { items: await this.views(viewerId, visible), total: null, ...page, hasMore };
  }

  /**
   * Aceitar ou recusar (ou desfazer) a sua marcação num post. Aceitar mostra no seu perfil; recusar oculta.
   * Em evento, a presença acompanha: aceitar mostra na aba Eventos, recusar tira de lá (a presença continua valendo).
   */
  async respondTag(viewerId: string, postId: unknown, action: unknown): Promise<{ status: PostTagStatus }> {
    if (typeof postId !== 'string' || postId === '' || postId.length > 64) throw notFound('Post não encontrado');
    if (action !== 'accept' && action !== 'decline') throw validationError('Ação inválida', { action: 'Use accept ou decline' });
    const status: PostTagStatus = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
    if (!(await this.deps.posts.respondTag(postId, viewerId, status))) throw notFound('Marcação não encontrada');
    const found = await this.deps.posts.findById(postId);
    if (found && found.post.eventTitle !== null) {
      const ref = { source: 'USER' as const, id: postId };
      // Aceitar a marcação num evento tem o mesmo efeito de aceitar o convite: confirma presença, e o evento aparece no perfil.
      if (status === 'ACCEPTED') {
        await this.acceptTag(postId, viewerId, true);
        await this.deps.eventRoom.setGoingOnProfile(ref, viewerId, true);
      } else {
        // Oculto do perfil: a presença (se houver) sai da aba Eventos, senão o evento continuaria aparecendo por ela.
        await this.deps.eventRoom.setGoingOnProfile(ref, viewerId, false);
      }
    }
    return { status };
  }

  /**
   * Quem postou marca alguém tocando num ponto de uma das fotos (como no álbum): `{userId, imageId, x, y}` (0 a 1).
   * Pessoa nova: entra como as marcações da criação (pede aprovação, salvo marcação automática, e avisa). Já marcada: só muda o lugar.
   * Evento fica de fora: lá, marcar é convidar, e isso é feito pelos convites.
   */
  async tagInPhoto(actorId: string, postId: unknown, input: { userId?: unknown; imageId?: unknown; x?: unknown; y?: unknown }): Promise<PostView> {
    const { post, images } = await this.seeable(actorId, postId);
    if (post.authorId !== actorId) throw forbidden('Só quem publicou marca pessoas nas fotos');
    if (post.eventTitle !== null) throw validationError('No evento, marque pelos convites', { userId: 'Use Convidar na página do evento' });
    const image = typeof input.imageId === 'string' ? images.find((i) => i.id === input.imageId) : undefined;
    if (!image) throw notFound('Foto não encontrada');
    const coord = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined);
    const x = coord(input.x);
    const y = coord(input.y);
    if (x === undefined || y === undefined) throw validationError('Ponto inválido', { spot: 'Toque num ponto da foto' });
    if (typeof input.userId !== 'string' || input.userId === '' || input.userId.length > 64) throw validationError('Escolha quem marcar', { userId: 'Escolha uma pessoa' });
    if (input.userId === actorId) throw validationError('Na sua foto você não se marca', { userId: 'Escolha outra pessoa' });
    const tags = await this.deps.posts.tagsFor([post.id]);
    const spot = { imageId: image.id, x, y };
    if (!tags.some((t) => t.userId === input.userId)) {
      if (tags.length >= POST_TAGS_MAX) throw validationError('Marcações inválidas', { userId: `Marque até ${POST_TAGS_MAX} pessoas` });
      const [userId] = await this.validTags(actorId, [input.userId]);
      if (!userId) throw validationError('Escolha quem marcar', { userId: 'Escolha uma pessoa' });
      await this.deps.posts.createTags(post.id, [userId], this.deps.clock.now());
      const auto = await this.autoTagFriends(actorId, [userId]);
      if (auto.has(userId)) await this.acceptTag(post.id, userId, false);
      await this.notifyTagged(actorId, post.id, null, [userId], auto);
    }
    await this.deps.posts.setTagSpot(post.id, input.userId, spot);
    return this.get(actorId, post.id);
  }

  /** Quem publicou desfaz uma marcação (o aviso para a pessoa some junto). Quem foi marcado sai pelo "Remover minha marcação". */
  async untag(actorId: string, postId: unknown, userId: unknown): Promise<PostView> {
    const { post } = await this.seeable(actorId, postId);
    if (post.authorId !== actorId) throw forbidden('Só quem publicou tira as marcações');
    if (post.eventTitle !== null) throw validationError('No evento, cancele pelos convites', { userId: 'Use os convites na página do evento' });
    if (typeof userId !== 'string' || userId === '' || userId.length > 64 || !(await this.deps.posts.removeTag(post.id, userId))) throw notFound('Marcação não encontrada');
    await this.deps.notifier.withdraw?.(userId, `post-tag:${post.id}`);
    return this.get(actorId, post.id);
  }

  /**
   * Vídeo do post (até 60 MB; a duração, até 3 minutos, o app confere antes de enviar). Entra num item de foto enviada, que serve de capa.
   * Só o autor, e no máximo um vídeo por post.
   */
  async attachVideo(actorId: string, postId: unknown, imageId: unknown, mime: unknown, bytes: unknown): Promise<PostView> {
    const { post, images } = await this.seeable(actorId, postId);
    if (post.authorId !== actorId) throw forbidden('Só quem publicou anexa vídeo');
    const target = typeof imageId === 'string' ? images.find((i) => i.id === imageId) : undefined;
    if (!target || !target.isUpload) throw notFound('Item não encontrado');
    if (images.some((i) => i.videoMime)) throw conflict('Este post já tem um vídeo');
    const media = parseChatMedia(mime, bytes, POST_VIDEO_MAX_BYTES);
    if (media.kind !== 'VIDEO') throw validationError('Envie um vídeo (MP4, WebM ou MOV)', { media: 'Envie um vídeo (MP4, WebM ou MOV)' });
    if (!(await this.deps.posts.attachVideo(post.id, target.id, media.mime, media.data))) throw notFound('Item não encontrado');
    return this.get(actorId, post.id);
  }

  /** Vídeo enviado, para o <video>. Quem tem o endereço (id aleatório) vê, como na foto. */
  async video(imageId: unknown): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (typeof imageId !== 'string' || imageId === '' || imageId.length > 64) return undefined;
    return this.deps.posts.findVideo(imageId);
  }

  /** Foto enviada, para o <img>. Quem tem o endereço (id aleatório) vê, como na foto de perfil. */
  async image(imageId: unknown): Promise<{ mime: string; data: Uint8Array } | undefined> {
    if (typeof imageId !== 'string' || imageId === '' || imageId.length > 64) return undefined;
    return this.deps.posts.findImage(imageId);
  }

  /** Evento: título, início de até 2 anos atrás a até 2 anos à frente, fim opcional (padrão: 3 h depois; no máximo 30 dias). O lugar é opcional. */
  /** Local do AskouT escolhido como rolê. Id que não existe (ou apagado) só não vincula: o nome digitado continua valendo. */
  private async placeVenue(raw: unknown): Promise<{ id: string; name: string; address: string | null } | undefined> {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string' || raw.length > 64) throw validationError('Local inválido', { placeVenueId: 'Local inválido' });
    const venue = await this.deps.places.findVenue(raw);
    return venue ? { id: venue.id, name: venue.name, address: venue.address } : undefined;
  }

  /** Evento que a pessoa pode vincular ao post: de um local, ou criado por alguém cujo conteúdo ela vê (privado, só por cartão). */
  private async linkableEvent(actorId: string, raw: unknown): Promise<{ id: string } | undefined> {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const invalid = () => validationError('Evento inválido', { linkedEventId: 'Evento não encontrado' });
    if (typeof raw !== 'string' || raw.length > 64) throw invalid();
    if (await this.deps.places.findEvent(raw)) return { id: raw };
    const found = await this.deps.posts.findById(raw);
    const post = found?.post;
    if (!post || post.eventTitle === null) throw invalid();
    if (post.authorId === actorId) return { id: post.id };
    if (post.archivedAt !== null) throw invalid();
    if (await this.deps.blocks.existsEitherWay(actorId, post.authorId)) throw invalid();
    const visible = !post.eventPrivate && (await this.canSee(actorId, post.authorId));
    if (!visible && !(await this.openedByCard(actorId, post))) throw invalid();
    return { id: post.id };
  }

  /** Nome e data dos eventos vinculados, para quem vê. Evento privado só aparece para o dono e para quem recebeu o cartão. */
  private async linkedEvents(viewerId: string, ids: string[]): Promise<Map<string, PostLinkedEventView>> {
    const out = new Map<string, PostLinkedEventView>();
    for (const id of ids) {
      const place = await this.deps.places.findEvent(id);
      if (place) {
        out.set(id, { id, source: 'PLACE', title: place.event.title, startsAt: place.event.startsAt.toISOString() });
        continue;
      }
      const post = (await this.deps.posts.findById(id))?.post;
      if (!post || post.eventTitle === null) continue;
      if (post.authorId !== viewerId) {
        if (post.archivedAt !== null) continue;
        if (post.eventPrivate && !(await this.openedByCard(viewerId, post))) continue;
      }
      out.set(id, { id, source: 'USER', title: post.eventTitle, startsAt: post.eventStartsAt ? post.eventStartsAt.toISOString() : null });
    }
    return out;
  }

  /** `keepUndated`: editando um evento que ainda espera a votação, sem data nova continua sem data. */
  private parseEvent(raw: unknown, placeName: string | null, keepStart?: Date | null, keepKind?: EventKind, keepUndated = false): ParsedEvent | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) throw validationError('Evento inválido', { event: 'Dados do evento inválidos' });
    const e = raw as { title?: unknown; startsAt?: unknown; endsAt?: unknown; kind?: unknown; dateByPoll?: unknown };
    let kind: EventKind = keepKind ?? 'OTHER';
    if (e.kind !== undefined && e.kind !== null) {
      if (!isEventKindKey(e.kind)) throw validationError('Evento inválido', { event: 'Tipo de evento inválido' });
      kind = e.kind;
    }
    const title = optionalText(e.title, 120, 'event', 'Título do evento');
    if (!title) throw validationError('Evento inválido', { event: 'Dê um nome ao evento' });
    const date = (v: unknown, label: string): Date => {
      const d = typeof v === 'string' && v.length <= 40 ? new Date(v) : new Date(Number.NaN);
      if (Number.isNaN(d.getTime())) throw validationError('Evento inválido', { event: `${label} inválido` });
      return d;
    };
    // Sem data só quando ela vai ser decidida numa votação (pedido explícito, ou o evento já estava assim).
    const noStart = e.startsAt === undefined || e.startsAt === null || e.startsAt === '';
    if (noStart && (e.dateByPoll === true || keepUndated)) return { title, startsAt: null, endsAt: null, kind };
    if (e.dateByPoll !== undefined && typeof e.dateByPoll !== 'boolean') throw validationError('Evento inválido', { event: 'Use true ou false em dateByPoll' });
    const now = this.deps.clock.now().getTime();
    const startsAt = date(e.startsAt, 'Início');
    // Data no passado vale (registrar um rolê que já rolou), até 2 anos atrás; quem mantém o início de antes nunca esbarra nisso.
    const unchanged = keepStart !== undefined && keepStart !== null && keepStart.getTime() === startsAt.getTime();
    if (!unchanged && startsAt.getTime() < now - 2 * 365 * 24 * 3_600_000) throw validationError('Evento inválido', { event: 'Início antigo demais' });
    if (startsAt.getTime() > now + 2 * 365 * 24 * 3_600_000) throw validationError('Evento inválido', { event: 'Início distante demais' });
    const endsAt = e.endsAt === undefined || e.endsAt === null || e.endsAt === '' ? new Date(startsAt.getTime() + 3 * 3_600_000) : date(e.endsAt, 'Fim');
    if (endsAt.getTime() <= startsAt.getTime()) throw validationError('Evento inválido', { event: 'O fim precisa ser depois do início' });
    if (endsAt.getTime() - startsAt.getTime() > POST_EVENT_MAX_DAYS * 24 * 3_600_000) throw validationError('Evento inválido', { event: `O evento pode durar até ${POST_EVENT_MAX_DAYS} dias` });
    return { title, startsAt, endsAt, kind };
  }

  /** `event.private` só vale ao criar: true marca o evento como privado. */
  private parsePrivate(raw: unknown): boolean {
    const value = (raw as { private?: unknown }).private;
    if (value === undefined || value === null) return false;
    if (typeof value !== 'boolean') throw validationError('Evento inválido', { event: 'Privado precisa ser sim ou não' });
    return value;
  }

  /** `event.lateJoin`: entrar depois que o evento acabou (convite ou Eu fui). Ausente/nulo: sem mudança. */
  private parseLateJoin(raw: unknown): boolean | undefined {
    if (raw === undefined || raw === null || typeof raw !== 'object') return undefined;
    const value = (raw as { lateJoin?: unknown }).lateJoin;
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'boolean') throw validationError('Evento inválido', { lateJoin: 'Use sim ou não' });
    return value;
  }

  /** `event.extras`: respostas às configurações de evento cadastradas pela gestão. */
  private async parseExtras(raw: unknown): Promise<EventExtraAnswer[]> {
    const value = (raw as { extras?: unknown }).extras;
    if (value === undefined || value === null) return [];
    return parseEventExtraAnswers(value, await loadEventExtras(this.deps));
  }

  /** Quem foi convidado para o evento (marcado ou recebeu o cartão numa conversa) abre o post, mesmo sem seguir o dono. */
  private async openedByCard(viewerId: string, post: { id: string; eventTitle?: string | null }): Promise<boolean> {
    return post.eventTitle ? canOpenByInvite(this.deps, viewerId, post.id) : false;
  }

  /** Marcação automática vale só entre amigos: quem não é amigo sempre recebe a marcação para aprovar. */
  private async autoTagFriends(actorId: string, userIds: string[]): Promise<Set<string>> {
    const auto = await this.deps.posts.autoTagUsers(userIds);
    if (auto.size === 0) return auto;
    const friends = new Set(await this.deps.follows.listFriendIds(actorId));
    return new Set([...auto].filter((id) => friends.has(id)));
  }

  private async validTags(actorId: string, raw: unknown, field: 'tagUserIds' | 'inviteUserIds' = 'tagUserIds'): Promise<string[]> {
    if (raw === undefined || raw === null) return [];
    const tagging = field === 'tagUserIds';
    if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string') || raw.length > POST_TAGS_MAX) {
      throw validationError(tagging ? 'Marcações inválidas' : 'Convites inválidos', { [field]: tagging ? `Marque até ${POST_TAGS_MAX} amigos` : `Convide até ${POST_TAGS_MAX} amigos por vez` });
    }
    const ids = [...new Set(raw as string[])].filter((id) => id !== actorId);
    if (ids.length === 0) return [];
    const friends = new Set(await this.deps.follows.listFriendIds(actorId));
    // Perfil público pode ser marcado por qualquer pessoa (a marcação pede aprovação, salvo marcação automática); privado, só por amigos.
    const strangers = ids.filter((id) => !friends.has(id));
    const publicIds = tagging && strangers.length > 0 ? new Set((await this.deps.users.findProfilesByIds(strangers)).filter((p) => !p.isPrivate).map((p) => p.userId)) : new Set<string>();
    if (strangers.some((id) => !publicIds.has(id))) {
      throw validationError(tagging ? 'Marcações inválidas' : 'Convites inválidos', { [field]: tagging ? 'Perfil privado só pode ser marcado por amigos (quem segue você e que você segue)' : 'Só dá para convidar amigos (quem segue você e que você segue)' });
    }
    return ids;
  }

  /** Posts de outras pessoas só entram numa lista se quem vê também pode ver o autor. */
  /** Dos ids dados, os posts que `viewerId` pode ver (existem, não estão arquivados, perfil e evento visíveis). Sem montar a tela. */
  async visibleIds(viewerId: string, ids: string[]): Promise<Set<string>> {
    const rows: PostWithImages[] = [];
    for (const id of new Set(ids)) {
      const found = await this.deps.posts.findById(id);
      if (found && found.post.archivedAt === null) rows.push(found);
    }
    return new Set((await this.onlySeeable(viewerId, rows)).map((r) => r.post.id));
  }

  /** Posts pelos ids (na mesma ordem), só os que `viewerId` pode ver e que não estão arquivados. Usado nas recomendações. */
  async viewsByIds(viewerId: string, ids: string[]): Promise<PostView[]> {
    const rows: PostWithImages[] = [];
    for (const id of ids) {
      const found = await this.deps.posts.findById(id);
      if (found && found.post.archivedAt === null) rows.push(found);
    }
    return this.views(viewerId, await this.onlySeeable(viewerId, rows));
  }

  private async onlySeeable(viewerId: string, rows: PostWithImages[]): Promise<PostWithImages[]> {
    const memo = new Map<string, boolean>();
    const out: PostWithImages[] = [];
    for (const row of rows) {
      if (row.post.venueId) {
        out.push(row);
        continue;
      }
      const author = row.post.authorId;
      // Evento privado só aparece em listas (feed, perfil) para quem tem acesso a ele: o dono e quem foi convidado ou marcado.
      if (row.post.eventPrivate && author !== viewerId && !(await canOpenByInvite(this.deps, viewerId, row.post.id))) continue;
      if (!memo.has(author)) memo.set(author, await this.canSee(viewerId, author));
      if (memo.get(author)) out.push(row);
    }
    return out;
  }

  private async canSee(viewerId: string, authorId: string): Promise<boolean> {
    if (viewerId === authorId) return true;
    const author = await this.deps.users.findProfileById(authorId);
    if (!author) return false;
    try {
      return (await this.profiles.getByUsername(viewerId, author.username)).canViewContent;
    } catch {
      return false;
    }
  }

  private async views(viewerId: string, rows: PostWithImages[]): Promise<PostView[]> {
    const uploaderIds = rows.flatMap((r) => r.images.flatMap((i) => (i.uploadedById && i.uploadedById !== r.post.authorId ? [i.uploadedById] : [])));
    const authors = await this.deps.users.findProfilesByIds([...new Set([...rows.map((r) => r.post.authorId), ...uploaderIds])]);
    const tagRows = await this.deps.posts.tagsFor(rows.map((r) => r.post.id));
    const tagged = await this.deps.users.findProfilesByIds([...new Set(tagRows.map((t) => t.userId))]);
    const taggedById = new Map(tagged.map((a) => [a.userId, toPublicProfile(a)]));
    const byId = new Map(authors.map((a) => [a.userId, toPublicProfile(a)]));
    const venueIds = [...new Set(rows.flatMap((r) => (r.post.venueId ? [r.post.venueId] : [])))];
    const venues = new Map((await Promise.all(venueIds.map(async (id) => { const v = await this.deps.places.findVenue(id); return v ? { v, following: await this.deps.places.isFollowingVenue(viewerId, v.id) } : undefined; }))).flatMap((x) => (x ? [[x.v.id, { id: x.v.id, name: x.v.name, logoUrl: x.v.logoUrl ?? null, following: x.following }] as const] : [])));
    // Post de pessoa com "rolê" digitado: se o nome é de um único local do AskouT, o nome leva à página dele.
    const typedNames = [...new Set(rows.flatMap((r) => (!r.post.venueId && !r.post.placeVenueId && r.post.placeName ? [r.post.placeName.trim().toLowerCase()] : [])))];
    const placeVenues = new Map<string, string>();
    for (const name of typedNames) {
      if (name === '') continue;
      const found = (await this.deps.places.searchVenues(name, undefined, 0, 10)).filter((m) => m.venue.name.trim().toLowerCase() === name);
      if (found.length === 1) placeVenues.set(name, found[0]!.venue.id);
    }
    const ids = rows.map((r) => r.post.id);
    const likes = new Map((await this.deps.posts.likeStats(ids, viewerId)).map((l) => [l.postId, l]));
    const comments = new Map((await this.deps.posts.commentCounts(ids)).map((c) => [c.postId, c.count]));
    const linked = await this.linkedEvents(viewerId, [...new Set(rows.flatMap((r) => (r.post.linkedEventId && !r.post.eventTitle ? [r.post.linkedEventId] : [])))]);
    // Admins de cada evento (sem o dono): o perfil marca "Admin" nos eventos que a pessoa administra sem ter criado.
    const adminRows = await Promise.all(rows.filter((r) => r.post.eventTitle).map(async (r) => [r.post.id, await this.deps.posts.listEventAdmins(r.post.id)] as const));
    const adminProfiles = new Map((await this.deps.users.findProfilesByIds([...new Set(adminRows.flatMap(([, list]) => list.map((a) => a.userId)))])).map((p) => [p.userId, p.username]));
    const adminsOf = new Map(adminRows.map(([postId, list]) => [postId, list.flatMap((a) => adminProfiles.get(a.userId) ?? [])]));
    return rows.flatMap(({ post, images }) => {
      const author = byId.get(post.authorId);
      if (!author) return [];
      return [
        {
          id: post.id,
          author,
          venue: (post.venueId ? venues.get(post.venueId) : undefined) ?? null,
          caption: post.caption,
          placeName: post.placeName,
          placeVenueId: post.venueId ? post.venueId : post.placeVenueId ? post.placeVenueId : post.placeName ? (placeVenues.get(post.placeName.trim().toLowerCase()) ?? null) : null,
          placeAddress: post.placeAddress,
          event: post.eventTitle ? { title: post.eventTitle, kind: post.eventKind, startsAt: post.eventStartsAt ? post.eventStartsAt.toISOString() : null, endsAt: post.eventEndsAt ? post.eventEndsAt.toISOString() : null, private: post.eventPrivate === true, extras: post.eventExtras ?? [], playlistUrl: post.eventPlaylistUrl ?? null, ticketUrl: post.eventTicketUrl ?? null, entryUntil: post.eventEntryUntil ? post.eventEntryUntil.toISOString() : null, lateJoin: post.eventLateJoin === true, postponed: Boolean(post.eventPostponedAt), postponedFrom: post.eventPostponedAt && post.eventPostponedFrom ? post.eventPostponedFrom.toISOString() : null, cancelled: Boolean(post.eventCancelledAt), admins: adminsOf.get(post.id) ?? [] } : null,
          linkedEvent: (post.linkedEventId && !post.eventTitle ? linked.get(post.linkedEventId) : undefined) ?? null,
          createdAt: post.createdAt.toISOString(),
          mine: post.authorId === viewerId,
          likeCount: likes.get(post.id)?.count ?? 0,
          likedByMe: likes.get(post.id)?.liked ?? false,
          commentCount: comments.get(post.id) ?? 0,
          archived: post.archivedAt !== null,
          edited: post.editedAt !== null,
          myTag: tagRows.find((t) => t.postId === post.id && t.userId === viewerId)?.status ?? null,
          tags: tagRows.flatMap((t): PostTagView[] => {
            if (t.postId !== post.id || t.status === 'DECLINED') return [];
            if (t.status === 'PENDING' && post.authorId !== viewerId && t.userId !== viewerId) return [];
            const user = taggedById.get(t.userId);
            // Ponto numa foto que saiu (ou foi trocada no ajuste) não aparece: a marcação fica só no post.
            const spot = t.spot && images.some((i) => i.id === t.spot!.imageId) ? t.spot : null;
            return user ? [{ user, status: t.status, spot }] : [];
          }),
          images: [...images]
            .sort((a, b) => a.position - b.position)
            .map((i): PostImageView => {
              const by = i.uploadedById && i.uploadedById !== post.authorId ? byId.get(i.uploadedById) : undefined;
              return { id: i.id, kind: i.isUpload ? 'UPLOAD' : 'PLACE', photoRef: i.placePhotoRef, photoAuthor: i.placePhotoAuthor, video: Boolean(i.videoMime), ...(by ? { uploadedBy: by } : {}) };
            }),
        },
      ];
    });
  }
}

function postponedOf(post: { eventPostponedAt?: Date | null; eventPostponedFrom?: Date | null }): PostponedState {
  return post.eventPostponedAt ? { at: post.eventPostponedAt, from: post.eventPostponedFrom ?? null } : { at: null, from: null };
}
