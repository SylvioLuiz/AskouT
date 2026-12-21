import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import type { PlacePhotos } from './places.controller.ts';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import type { EventCoverView, EventPageView } from '../../core/event-page-service.ts';
import { asBody } from '../support/parse.ts';
import { DomainError } from '../../core/errors.ts';
import { parseStoryOverlaysHeader } from '../../core/story-overlays.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { CORE, PLACE_PHOTOS } from '../tokens.ts';

@Controller()
export class ExploreController {
  private readonly core: Core;
  private readonly photos: PlacePhotos;

  constructor(@Inject(CORE) core: Core, @Inject(PLACE_PHOTOS) photos: PlacePhotos) {
    this.core = core;
    this.photos = photos;
  }

  /** Eventos que ainda vão acontecer nos locais que você segue (feed). */
  @Get('explore/followed-events')
  async followedEvents(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.explore.followedEvents(actor.userId, query);
  }

  /** Topo da Home: eventos criados pelos amigos que ainda não acabaram (antes dos eventos dos locais). */
  @Get('explore/friends-events')
  friendsEvents(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.explore.friendsEvents(actor.userId, query);
  }

  /** "Veja mais" da Home: eventos públicos que ainda não acabaram, os mais perto primeiro (`lat`, `lng`, `offset`). */
  @Get('explore/discover')
  discover(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.explore.discover(actor.userId, query);
  }

  /** "Para você" da Home: locais para seguir perto da pessoa (`lat`, `lng`). */
  @Get('explore/suggested-venues')
  suggestedVenues(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.explore.suggestedVenues(actor.userId, query);
  }

  /** Anúncios da Home (eventos impulsionados). Sempre marcados como patrocinados. */
  @Get('explore/sponsored')
  sponsored(@CurrentActor() actor: Actor) {
    return this.core.explore.sponsored(actor.userId);
  }

  /** Sugestões enquanto digita na busca do Explorar: locais, eventos, # e pessoas, poucas de cada. */
  @Get('explore/suggest')
  suggest(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.explore.suggest(actor.userId, query);
  }

  /** Explorar: eventos perto (sem q) ou busca de eventos, locais, pessoas e #. A posição só vale para esta consulta. */
  @Get('explore')
  async explore(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    const view = await this.core.explore.search(actor.userId, query);
    // A referência da foto do Google não sai da API: o app recebe um endereço assinado e com validade.
    return {
      ...view,
      places: view.places.map(({ photoRef, ...p }) => ({ ...p, photoPath: photoRef && this.photos.google ? this.photos.signer.path(photoRef) : null })),
    };
  }

  /** Locais perto (AskouT + Google/OSM) para os pins do mapa do Explorar. A posição só vale para esta consulta. */
  @Get('explore/places')
  async mapPlaces(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    const view = await this.core.explore.mapPlaces(actor.userId, query);
    return {
      ...view,
      places: view.places.map(({ photoRef, ...p }) => ({ ...p, photoPath: photoRef && this.photos.google ? this.photos.signer.path(photoRef) : null })),
    };
  }

  /** Vincular um rolê: locais do AskouT e lugares do Google pelo nome ou endereço, em qualquer lugar. */
  @Get('explore/place-search')
  async searchPlaces(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    const view = await this.core.explore.searchPlaces(actor.userId, query);
    return {
      ...view,
      places: view.places.map(({ photoRef, ...p }) => ({ ...p, photoPath: photoRef && this.photos.google ? this.photos.signer.path(photoRef) : null })),
    };
  }

  /** Posta o evento no seu perfil. */
  @Post('events/:id/post')
  @HttpCode(200)
  post(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.profileEvents.post(actor.userId, id);
  }

  @Delete('events/:id/post')
  unpost(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.profileEvents.unpost(actor.userId, id);
  }

  /** Página do evento (do local ou criado por uma pessoa). */
  @Get('events/:id')
  async event(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: Record<string, unknown>) {
    const num = (v: unknown) => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
    const lat = num(query.lat);
    const lng = num(query.lng);
    return this.presentPage(await this.core.eventPages.get(actor.userId, id, lat !== undefined && lng !== undefined ? { lat, lng } : {}));
  }

  /** Previsão do tempo para o dia e o lugar do evento. `{ available: false, reason }` quando a data está longe demais, sem lugar etc. */
  @Get('events/:id/weather')
  eventWeather(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.weather.forEvent(actor.userId, id);
  }

  /** Quem já foi convidado (marcado ou recebeu o cartão): o dono vê todos; os demais, quem eles convidaram. */
  @Get('events/:id/invites')
  eventInvites(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventPages.invites(actor.userId, id);
  }

  /** Cria o grupo do evento (só quem criou o evento) ou devolve o que já existe em que você está. */
  @Post('events/:id/group')
  @HttpCode(200)
  eventGroup(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.conversations.createEventGroup(actor.userId, id);
  }

  /** Aba "Álbum" do evento: abre quando começa, só para quem confirmou presença (ou criou). */
  @Get('events/:id/album')
  eventAlbum(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.albums.forEvent(actor.userId, id);
  }

  /** `{limit: ANY|NO_PUBLIC|TAGGED_ONLY}`: quem organiza limita quem vê as fotos do álbum do evento. */
  @Put('events/:id/album/limit')
  eventAlbumLimit(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.albums.setEventLimit(actor.userId, id, asBody(body).limit);
  }

  /** Stories no ar do evento, agrupados por pessoa. */
  @Get('events/:id/stories')
  stories(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventPages.stories(actor.userId, id).then((groups) => ({ groups }));
  }

  /**
   * Publica um story: o corpo é o arquivo cru (`Content-Type: image/jpeg`, `video/mp4`...).
   * `?profile=1` publica também no perfil, para os amigos verem na página inicial.
   * `X-Story-Overlays`: textos e figurinhas por cima (JSON em base64), já que o corpo é a mídia.
   * `?caption=...&captionY=0.4`: o texto único da versão anterior (ainda aceito para apps já instalados).
   */
  @Post('events/:id/stories')
  @HttpCode(200)
  async createStory(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Headers('content-type') contentType: string | undefined,
    @Headers('x-story-overlays') overlays: string | undefined,
    @Body() body: unknown,
    @Query('profile') profile: string | undefined,
    @Query('caption') caption: unknown,
    @Query('captionY') captionY: unknown,
  ) {
    const data = Buffer.isBuffer(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : undefined;
    return this.core.eventPages.createStory(actor.userId, id, contentType, data, profile === '1' || profile === 'true', parseStoryOverlaysHeader(overlays), { caption, captionY });
  }

  /** Página inicial: os stories que você e seus amigos publicaram também no perfil. */
  @Get('stories/friends')
  profileStories(@CurrentActor() actor: Actor) {
    return this.core.eventPages.profileStories(actor.userId).then((groups) => ({
      groups: groups.map((g) => ({
        ...g,
        items: g.items.map((item) => {
          if (!item.event) return { ...item, event: null };
          const { cover, ...event } = item.event;
          return { ...item, event: { ...event, coverPath: this.coverPath(cover) } };
        }),
      })),
    }));
  }

  /** Ocultação de stories com uma pessoa (como no Flash): não ver os dela e/ou não deixar ela ver os meus. */
  @Get('stories/visibility/:userId')
  storyVisibility(@CurrentActor() actor: Actor, @Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.core.eventPages.storyVisibility(actor.userId, userId);
  }

  @Put('stories/visibility/:userId')
  setStoryVisibility(@CurrentActor() actor: Actor, @Param('userId', new ParseUUIDPipe()) userId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventPages.setStoryVisibility(actor.userId, userId, { hideTheirs: b.hideTheirs, hideMine: b.hideMine });
  }

  @Delete('stories/:storyId')
  deleteProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string) {
    return this.core.eventPages.deleteProfileStory(actor.userId, storyId);
  }

  @Post('stories/:storyId/report')
  @HttpCode(200)
  reportProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventPages.reportProfileStory(actor.userId, storyId, b.reason, b.details);
  }

  /** Reage a um story da página inicial: vira mensagem na conversa com quem publicou. */
  @Post('stories/:storyId/react')
  @HttpCode(200)
  reactProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.react(actor.userId, storyId, asBody(body).emoji);
  }

  /** Reage a um story do evento: mensagem se forem amigos, senão um aviso para quem publicou. */
  @Post('events/:id/stories/:storyId/react')
  @HttpCode(200)
  reactStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.react(actor.userId, storyId, asBody(body).emoji, id);
  }

  /** Coração do story (como no Instagram): `{liked: boolean}`. Quem publicou recebe um aviso; não vira mensagem. */
  @Post('stories/:storyId/like')
  @HttpCode(200)
  likeProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.like(actor.userId, storyId, asBody(body).liked);
  }

  @Post('events/:id/stories/:storyId/like')
  @HttpCode(200)
  likeStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.like(actor.userId, storyId, asBody(body).liked, id);
  }

  /** Quem viu o seu flash (só quem publicou). */
  @Get('stories/:storyId/viewers')
  storyViewers(@CurrentActor() actor: Actor, @Param('storyId') storyId: string) {
    return this.core.storyReactions.viewers(actor.userId, storyId);
  }

  /** Marca o story de outra pessoa como visto (uma vez por pessoa). Quem publicou vê a contagem e a lista. */
  @Post('stories/:storyId/view')
  @HttpCode(200)
  viewProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string) {
    return this.core.storyReactions.view(actor.userId, storyId);
  }

  @Post('events/:id/stories/:storyId/view')
  @HttpCode(200)
  viewStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string) {
    return this.core.storyReactions.view(actor.userId, storyId, id);
  }

  /** Responde a um story com texto: `{text}`. Entre amigos vai direto para a conversa; senão, chega como aviso. */
  @Post('stories/:storyId/reply')
  @HttpCode(200)
  replyProfileStory(@CurrentActor() actor: Actor, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.reply(actor.userId, storyId, asBody(body).text);
  }

  @Post('events/:id/stories/:storyId/reply')
  @HttpCode(200)
  replyStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string, @Body() body: unknown) {
    return this.core.storyReactions.reply(actor.userId, storyId, asBody(body).text, id);
  }

  @Delete('events/:id/stories/:storyId')
  deleteStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string) {
    return this.core.eventPages.deleteStory(actor.userId, id, storyId);
  }

  @Post('events/:id/stories/:storyId/report')
  @HttpCode(200)
  reportStory(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('storyId') storyId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventPages.reportStory(actor.userId, id, storyId, b.reason, b.details);
  }

  /** Foto ou vídeo do story (com Range para o vídeo). O id é aleatório; some quando o story acaba. */
  @Public()
  @Get('stories/media/:storyId')
  @Header('Cache-Control', 'private, max-age=300')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Accept-Ranges', 'bytes')
  async storyMedia(@Param('storyId') storyId: string, @Headers('range') range: string | undefined, @Res({ passthrough: true }) res: { status(code: number): unknown; setHeader(name: string, value: string): unknown }) {
    const media = await this.core.eventPages.storyMedia(storyId);
    if (!media) throw new NotFoundException();
    const total = media.data.byteLength;
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (!m || (m[1] === '' && m[2] === '')) return new StreamableFile(media.data, { type: media.mime, length: total });
    const suffix = m[1] === '';
    const start = suffix ? Math.max(0, total - Number(m[2])) : Number(m[1]);
    const end = suffix || m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
    if (start >= total || start > end) {
      res.status(416);
      res.setHeader('Content-Range', `bytes */${total}`);
      return new StreamableFile(new Uint8Array(0), { type: media.mime });
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    return new StreamableFile(media.data.subarray(start, end + 1), { type: media.mime, length: end - start + 1 });
  }

  /** Seus flashes que já saíram do ar, por evento (histórico em "Suas interações"). `?cursor=` continua a lista. */
  @Get('me/stories/past')
  pastStories(@CurrentActor() actor: Actor, @Query('cursor') cursor: unknown) {
    return this.core.eventPages.pastStories(actor.userId, cursor);
  }

  /** A foto ou o vídeo de um flash seu, mesmo fora do ar, para ver e baixar. Exige o token: de outra pessoa dá 404. */
  @Get('me/stories/:storyId/media')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async pastStoryMedia(@CurrentActor() actor: Actor, @Param('storyId') storyId: string) {
    const media = await this.core.eventPages.myStoryMedia(actor.userId, storyId);
    if (!media) throw new NotFoundException();
    return new StreamableFile(media.data, { type: media.mime, length: media.data.byteLength });
  }

  /** Eventos em que você confirmou presença e que ainda não acabaram (alimenta a agenda). `recentDays` (até 366) traz também os que já acabaram. */
  @Get('me/events/going')
  async myGoing(@CurrentActor() actor: Actor, @Query('recentDays') recentDays?: string) {
    const days = recentDays && /^\d{1,3}$/.test(recentDays) ? Number(recentDays) : 0;
    return { items: await this.core.eventPages.listMyGoing(actor.userId, { recentDays: days }) };
  }

  /** "Eu vou". `{onProfile?: boolean}`: mostrar na aba Eventos do perfil (padrão: não, fica só na aba Participa). */
  @Post('events/:id/going')
  @HttpCode(200)
  async go(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.presentPage(await this.core.eventPages.go(actor.userId, id, asBody(body).onProfile));
  }

  /** `{onProfile: boolean}`: leva a presença para a aba Eventos do perfil ou de volta para a aba Participa. */
  @Patch('events/:id/going')
  @HttpCode(200)
  async setGoingOnProfile(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const onProfile = asBody(body).onProfile;
    try {
      return this.presentPage(await this.core.eventPages.setGoingOnProfile(actor.userId, id, onProfile));
    } catch (failure) {
      // Tirar do perfil precisa funcionar mesmo sem poder abrir o evento (convite que deixou de valer).
      if (onProfile === false && failure instanceof DomainError && (await this.core.eventPages.hideGoingQuietly(actor.userId, id))) return { onProfile: false };
      throw failure;
    }
  }

  /** Lembretes deste evento: `{reminders, custom, general}` (custom false = segue a escolha geral). */
  @Get('events/:id/reminders')
  reminders(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventPages.reminders(actor.userId, id);
  }

  /** `{reminders: [...] | null}`: lembretes só deste evento (vazia = nenhum) ou `null` para seguir a escolha geral. */
  @Put('events/:id/reminders')
  setReminders(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.eventPages.setReminders(actor.userId, id, asBody(body).reminders);
  }

  /** Depois do evento: `{went: true}` "Eu fui" ou `{went: false}` "Não fui" (sai do perfil e vai para a lista "Não fui"). */
  @Put('events/:id/attended')
  async setAttended(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.presentPage(await this.core.eventPages.setAttended(actor.userId, id, asBody(body).went));
  }

  /** Eventos que você disse que não foi (só você vê). */
  @Get('me/events/missed')
  async myMissed(@CurrentActor() actor: Actor) {
    return { items: await this.core.eventPages.listMissed(actor.userId) };
  }

  /** `?deleteStories=1`: apaga também os flashes da pessoa neste evento (o app confirma antes). */
  @Delete('events/:id/going')
  async cancel(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('deleteStories') deleteStories?: string) {
    return this.presentPage(await this.core.eventPages.cancel(actor.userId, id, deleteStories === '1' || deleteStories === 'true'));
  }

  private coverPath(cover: EventCoverView | null): string | null {
    if (!cover) return null;
    if (cover.kind === 'URL') return cover.url;
    if (cover.kind === 'UPLOAD') return `/posts/images/${cover.imageId}`;
    return this.photos.google ? this.photos.signer.path(cover.photoRef) : null;
  }

  private presentPage(view: EventPageView) {
    const { cover, ...rest } = view;
    return { ...rest, coverPath: this.coverPath(cover), coverVideoPath: cover?.kind === 'UPLOAD' && cover.video ? `/posts/videos/${cover.imageId}` : null, coverAuthor: cover?.kind === 'PLACE' ? cover.author : null };
  }
}
