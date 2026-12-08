import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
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

  /** Questionário: `{answers, lat?, lng?, city?, exclude?}`. */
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
}
