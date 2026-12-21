import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import type { PlacePhotos } from './places.controller.ts';
import { CurrentActor } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE, PLACE_PHOTOS } from '../tokens.ts';

/** "Lugares bons para todos" de um evento criado por uma pessoa: sugestões que atendem a localização de quem vai. */
@Controller()
export class EventPlacesController {
  private readonly core: Core;
  private readonly photos: PlacePhotos;

  constructor(@Inject(CORE) core: Core, @Inject(PLACE_PHOTOS) photos: PlacePhotos) {
    this.core = core;
    this.photos = photos;
  }

  /** `?climas=CALM,MUSIC`, `?tipos=BAR,FOOD` (gostos) e `?raioKm=5`. Só para quem participa do evento. */
  @Get('events/:id/places')
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('climas') climas?: string, @Query('tipos') tipos?: string, @Query('raioKm') raioKm?: string) {
    const view = await this.core.eventPlaces.forEvent(actor.userId, id, { vibes: climas, tastes: tipos, radiusKm: raioKm });
    // A referência da foto não sai da API: o app recebe um endereço assinado e com validade.
    return { ...view, items: view.items.map(({ photoRef, ...item }) => ({ ...item, photoPath: photoRef && this.photos.google ? this.photos.signer.path(photoRef) : null })) };
  }

  /** `{lat, lng}`: compartilha a sua localização (arredondada a ~1 km) com o evento. */
  @Put('events/:id/places/position')
  @HttpCode(200)
  share(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventPlaces.share(actor.userId, id, { lat: b.lat, lng: b.lng });
  }

  @Delete('events/:id/places/position')
  stop(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventPlaces.stopSharing(actor.userId, id);
  }
}
