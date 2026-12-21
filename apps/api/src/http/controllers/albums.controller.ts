import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, StreamableFile } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { PostView } from '../../core/post-service.ts';
import type { Actor } from '../../core/types.ts';
import { asBody } from '../support/parse.ts';
import { CurrentActor } from '../decorators.ts';
import { CORE } from '../tokens.ts';

/** Álbum do encontro: tudo exige token. Quem foi põe fotos; cada foto só aparece para quem quem postou deixou ver. */
@Controller('albums')
export class AlbumsController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.core.albums.list(actor.userId).then((items) => ({ items }));
  }

  /** Home: rolês dos últimos dias em que você foi e que ainda têm fotos para subir ou curtir. */
  @Get('recent')
  recent(@CurrentActor() actor: Actor) {
    return this.core.albums.recap(actor.userId).then((items) => ({ items }));
  }

  /** Abriu o rolê pelo cartão "Seus últimos rolês": com todos abertos, a seção aparece recolhida na Home. */
  @Post(':id/recap-opened')
  @HttpCode(200)
  recapOpened(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.albums.markRecapOpened(actor.userId, id);
  }

  /** Arrastar para a esquerda e "Excluir": apaga para todos (quem pode) ou tira da sua lista. `?so=mim`: só da sua lista, mesmo podendo apagar. */
  @Delete(':id')
  remove(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Query('so') only?: string) {
    return this.core.albums.remove(actor.userId, id, only === 'mim');
  }

  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.albums.get(actor.userId, id);
  }

  /** `{image: dataUrl, hd?: dataUrl, visibility?: PUBLIC|TAGGED|FRIENDS|GROUP, groupId?}`: foto já reduzida pelo app (até 100 KB) e, se a original é grande, a versão em HD (até 800 KB); e quem vê. */
  @Post(':id/photos')
  add(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.albums.addPhoto(actor.userId, id, b.image, b.public, b.hd, b.visibility, b.groupId, b.look, b.caption);
  }

  /** `{photoId: string | null}`: quem organiza escolhe a foto da capa (null volta para a primeira). */
  @Put(':id/cover')
  setCover(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.albums.setCover(actor.userId, id, asBody(body).photoId);
  }

  /** `{caption: string | null}`: quem postou escreve, troca ou tira a legenda da foto. */
  @Put(':id/photos/:photoId/caption')
  setCaption(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    return this.core.albums.setPhotoCaption(actor.userId, id, photoId, asBody(body).caption);
  }

  /** `{visibility, groupId?}`: quem postou troca quem vê a foto. */
  @Put(':id/photos/:photoId/visibility')
  setVisibility(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.albums.setPhotoVisibility(actor.userId, id, photoId, b.visibility, b.groupId);
  }

  /** `{public: boolean}` (versão antiga do app): quem enviou decide se a foto aparece também nas fotos do local. */
  @Put(':id/photos/:photoId/public')
  setPublic(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    return this.core.albums.setPhotoPublic(actor.userId, id, photoId, asBody(body).public);
  }

  /** Quem postou marca alguém que foi (ou aprova o pedido). Só vale dentro do álbum. */
  @Put(':id/photos/:photoId/tags/:userId')
  tag(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Param('userId', new ParseUUIDPipe()) userId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.albums.tagPhoto(actor.userId, id, photoId, userId, b.x, b.y);
  }

  /** Tira a marcação (quem postou: qualquer uma ou recusa o pedido; a pessoa: a própria). */
  @Delete(':id/photos/:photoId/tags/:userId')
  untag(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.core.albums.untagPhoto(actor.userId, id, photoId, userId);
  }

  /** "Me marca": pede para ser marcado numa foto de outra pessoa. */
  @Post(':id/photos/:photoId/tag-request')
  @HttpCode(200)
  requestTag(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.albums.requestTag(actor.userId, id, photoId, b.x, b.y);
  }

  /** `{liked: boolean}`. */
  @Put(':id/photos/:photoId/like')
  like(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    return this.core.albums.likePhoto(actor.userId, id, photoId, asBody(body).liked);
  }

  @Get(':id/photos/:photoId/likes')
  likes(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string) {
    return this.core.albums.photoLikes(actor.userId, id, photoId).then((items) => ({ items }));
  }

  /** `{reason, details?}`. */
  @Post(':id/photos/:photoId/report')
  @HttpCode(200)
  report(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.albums.reportPhoto(actor.userId, id, photoId, b.reason, b.details);
  }

  /** Bytes da foto. O app busca com o token e mostra como imagem local; nada de cache compartilhado. */
  @Get(':id/photos/:photoId')
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async photo(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Query('hd') hd?: string) {
    const media = await this.core.albums.photoMedia(actor.userId, id, photoId, hd === '1');
    if (!media) throw new NotFoundException();
    return new StreamableFile(media.data, { type: media.mime });
  }

  @Delete(':id/photos/:photoId')
  async removePhoto(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string) {
    await this.core.albums.deletePhoto(actor.userId, id, photoId);
    return { ok: true };
  }

  /** `{caption?}`: publica no perfil de quem pede a foto que a própria pessoa enviou. */
  @Post(':id/photos/:photoId/post')
  @HttpCode(201)
  async postToProfile(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Param('photoId', new ParseUUIDPipe()) photoId: string, @Body() body: unknown): Promise<{ id: string; post: PostView }> {
    const post = await this.core.albums.postToProfile(actor.userId, id, photoId, asBody(body).caption);
    return { id: post.id, post };
  }
}
