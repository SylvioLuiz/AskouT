import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { asBody } from '../support/parse.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { CORE } from '../tokens.ts';

/**
 * Para os dias sem evento: lista "Quero ir", dicas dos amigos nos locais, "Aberto agora", roleta, "Descobrir" e o
 * Top 10 por nicho (na gestão sempre; no app só quando a gestão liga).
 */
@Controller()
export class DiscoveryController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  @Get('me/wishes')
  wishes(@CurrentActor() actor: Actor) {
    return this.core.discovery.wishes(actor.userId);
  }

  @Get('venues/:id/wish')
  wishStatus(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.wishStatus(actor.userId, id);
  }

  @Put('venues/:id/wish')
  wish(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.wish(actor.userId, id);
  }

  @Delete('venues/:id/wish')
  unwish(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.unwish(actor.userId, id);
  }

  /** "Já fui": marca que conheceu o local (e tira do "Quero ir"). */
  @Put('venues/:id/been')
  markBeen(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.markBeen(actor.userId, id);
  }

  @Delete('venues/:id/been')
  unmarkBeen(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.unmarkBeen(actor.userId, id);
  }

  @Get('venues/:id/tips')
  tips(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.tips(actor, id);
  }

  /** `{text, photo?}` (foto em data URL, até 300 KB). */
  @Post('venues/:id/tips')
  createTip(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.discovery.createTip(actor.userId, id, asBody(body));
  }

  @Delete('venue-tips/:id')
  deleteTip(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.discovery.deleteTip(actor, id);
  }

  /** Foto da dica, para o <img> (que não manda o token). O id é aleatório. */
  @Public()
  @Get('venue-tips/:id/photo')
  @Header('Cache-Control', 'public, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async tipPhoto(@Param('id') id: string) {
    const photo = await this.core.discovery.tipPhoto(id);
    if (!photo) throw new NotFoundException();
    return new StreamableFile(photo.data, { type: photo.mime });
  }

  /** `?lat=&lng=&radiusKm=` */
  @Get('discovery/open-now')
  openNow(@Query() query: { lat?: string; lng?: string; radiusKm?: string }) {
    return this.core.discovery.openNow(query.lat, query.lng, query.radiusKm);
  }

  /** `?lat=&lng=&exclude=id1,id2` */
  @Get('discovery/roulette')
  roulette(@CurrentActor() actor: Actor, @Query() query: { lat?: string; lng?: string; exclude?: string }) {
    return this.core.discovery.roulette(actor.userId, query.lat, query.lng, query.exclude);
  }

  /** Cidades com locais no AskouT, para sugerir enquanto a pessoa digita. */
  @Get('discovery/cities')
  cities() {
    return this.core.discovery.cities();
  }

  /** Questionário: `{answers, lat?, lng?, radiusKm?, city?, exclude?}`. */
  @Post('discovery/discover')
  @HttpCode(200)
  discover(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.discovery.discover(actor.userId, asBody(body));
  }

  @Get('discovery/top/available')
  topAvailable() {
    return this.core.discovery.topAvailable();
  }

  /** 404 enquanto a gestão não liga o Top 10 no app. */
  @Get('discovery/top')
  top() {
    return this.core.discovery.publicTop();
  }

  @Get('admin/venue-top')
  adminTop(@CurrentActor() actor: Actor) {
    return this.core.discovery.adminTop(actor);
  }

  /** `{public: boolean}` */
  @Put('admin/venue-top/visibility')
  setTopPublic(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.discovery.setTopPublic(actor, asBody(body).public);
  }

  /** Cardápio na página do local (null quando não tem). */
  @Get('venues/:id/menu')
  menu(@Param('id') id: string) {
    return this.core.venueMenus.view(id).then((menu) => ({ menu }));
  }

  /** Texto do cardápio, como num bloco de notas: `{ text }` (vazio apaga só o texto). */
  @Put('venues/:id/menu/text')
  setMenuText(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.venueMenus.setText(actor.userId, id, asBody(body)['text']).then((menu) => ({ menu }));
  }

  /** PDF ou foto do cardápio, com o arquivo puro no corpo e o tipo no Content-Type. */
  @Post('venues/:id/menu/files')
  @HttpCode(200)
  addMenuFile(@CurrentActor() actor: Actor, @Param('id') id: string, @Headers('content-type') contentType: string | undefined, @Body() body: unknown) {
    const data = Buffer.isBuffer(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : undefined;
    return this.core.venueMenus.addFile(actor.userId, id, contentType, data).then((menu) => ({ menu }));
  }

  @Delete('venues/:id/menu/files/:fileId')
  removeMenuFile(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('fileId') fileId: string) {
    return this.core.venueMenus.removeFile(actor.userId, id, fileId).then((menu) => ({ menu }));
  }

  /** Arquivo do cardápio (endereço com id aleatório, como as fotos das dicas). */
  @Public()
  @Get('venue-menu-files/:id')
  @Header('Cache-Control', 'public, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async menuFile(@Param('id') id: string) {
    const file = await this.core.venueMenus.file(id);
    return new StreamableFile(file.data, { type: file.mime });
  }

  /** "Quem estava lá" num evento que já acabou (lista só para quem esteve e ligou a opção). */
  @Get('events/:id/who-was-there')
  whoWasThere(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.whoWasThere.list(actor.userId, id);
  }

  /** Opção "Aparecer para quem estava no mesmo rolê". */
  @Get('me/who-was-there')
  whoWasThereStatus(@CurrentActor() actor: Actor) {
    return this.core.whoWasThere.status(actor.userId);
  }

  @Put('me/who-was-there')
  setWhoWasThere(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.whoWasThere.setVisible(actor.userId, asBody(body)['visible']);
  }

  /** "Vocês já estiveram em N rolês juntos" no perfil (0 quando um dos dois não ligou a opção). */
  @Get('profiles/:id/together')
  together(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.whoWasThere.together(actor.userId, id);
  }

  /** O app avisa que a página do local foi aberta (conta para os números do dono). */
  @Post('venues/:id/visit')
  @HttpCode(200)
  recordVisit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.venueInsights.recordVisit(actor.userId, id);
  }

  /** Números do local para quem administra: `?days=7|30|90`. */
  @Get('venues/:id/insights')
  insights(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('days') days: string | undefined) {
    return this.core.venueInsights.insights(actor.userId, id, days);
  }
}
