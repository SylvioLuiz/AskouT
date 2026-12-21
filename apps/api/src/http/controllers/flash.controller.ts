import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { PlacePhotos } from './places.controller.ts';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE, PLACE_PHOTOS } from '../tokens.ts';

@Controller()
export class FlashController {
  private readonly core: Core;
  private readonly photos: PlacePhotos;

  constructor(@Inject(CORE) core: Core, @Inject(PLACE_PHOTOS) photos: PlacePhotos) {
    this.core = core;
    this.photos = photos;
  }

  @Get('me/flash')
  status(@CurrentActor() actor: Actor) {
    return this.core.flash.status(actor.userId);
  }

  @Post('me/flash')
  @HttpCode(200)
  turnOn(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.turnOn(actor.userId, { hours: b.hours, minutes: b.minutes, note: b.note, lat: b.lat, lng: b.lng });
  }

  /** Estende o NOW ligado: `{minutes: 30 | 60}`. */
  @Post('me/flash/extend')
  @HttpCode(200)
  extend(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.flash.extend(actor.userId, { minutes: asBody(body).minutes });
  }

  /** Troca o recado do NOW ligado: `{note: string}` (vazio tira o recado). */
  @Put('me/flash/note')
  setNote(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.flash.setNote(actor.userId, { note: asBody(body).note });
  }

  @Delete('me/flash')
  turnOff(@CurrentActor() actor: Actor) {
    return this.core.flash.turnOff(actor.userId);
  }

  @Get('flash/available')
  /** `?ordem=perto` (padrão quando ligou com localização) ou `?ordem=interacao`. */
  async available(@CurrentActor() actor: Actor, @Query('ordem') ordem?: string) {
    return this.core.flash.listAvailableRanked(actor.userId, ordem === 'perto' ? 'near' : ordem === 'interacao' ? 'interaction' : undefined);
  }

  @Get('flash/active')
  async active(@CurrentActor() actor: Actor) {
    return { userIds: await this.core.flash.activeIds(actor.userId) };
  }

  @Get('flash/visibility/:userId')
  visibility(@CurrentActor() actor: Actor, @Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.core.flash.visibility(actor.userId, userId);
  }

  @Put('flash/visibility/:userId')
  setVisibility(@CurrentActor() actor: Actor, @Param('userId', new ParseUUIDPipe()) userId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.setVisibility(actor.userId, userId, { hideTheirs: b.hideTheirs, hideMine: b.hideMine });
  }

  @Get('flash/invites')
  invites(@CurrentActor() actor: Actor) {
    return this.core.flash.listInvites(actor.userId);
  }

  /** Listas de transmissão do NOW (só a dona vê). */
  @Get('flash/lists')
  lists(@CurrentActor() actor: Actor) {
    return this.core.flash.listLists(actor.userId);
  }

  /** Cria uma lista: `{name, userIds: [...]}`. */
  @Post('flash/lists')
  createList(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.createList(actor.userId, { name: b.name, userIds: b.userIds });
  }

  /** Troca nome e/ou amigos: `{name?, userIds?}`. */
  @Put('flash/lists/:id')
  updateList(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.updateList(actor.userId, id, { name: b.name, userIds: b.userIds });
  }

  @Delete('flash/lists/:id')
  deleteList(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.flash.deleteList(actor.userId, id);
  }

  /** Avisa a lista que você está disponível (NOW ligado): `{message?}`. */
  @Post('flash/lists/:id/send')
  @HttpCode(200)
  sendToList(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.flash.sendToList(actor.userId, id, { message: asBody(body).message });
  }

  /** "Perguntar se está livre": `{userIds: [...]}`. Cada amigo recebe um aviso que abre o NOW. */
  @Post('flash/ask')
  @HttpCode(200)
  ask(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.flash.ask(actor.userId, { userIds: asBody(body).userIds });
  }

  @Post('flash/invites')
  invite(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.invite(actor.userId, typeof b.userId === 'string' ? b.userId : '', { approx: b.approx, lat: b.lat, lng: b.lng, accuracyM: b.accuracyM, place: b.place });
  }

  @Post('flash/invites/:inviteId/respond')
  @HttpCode(200)
  respond(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.respond(actor.userId, inviteId, b.action, { approx: b.approx, lat: b.lat, lng: b.lng, accuracyM: b.accuracyM });
  }

  /** Encontro em grupo: `{ userIds: [...] }` chama mais amigos para o encontro. */
  @Post('flash/matches/:inviteId/invites')
  @HttpCode(200)
  inviteToMeet(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.inviteToMeet(actor.userId, inviteId, { userIds: asBody(body).userIds });
  }

  /** Encontro em grupo com aprovação: `{ approve: true }` aprova (ou `false` recusa) a entrada de quem foi chamado. */
  @Post('flash/meet-invites/:inviteId/review')
  @HttpCode(200)
  reviewJoin(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.reviewJoin(actor.userId, inviteId, asBody(body).approve);
  }

  /** Quem começou o encontro: `{ required: true }` pede que todos aprovem antes de alguém novo ser chamado. */
  @Put('flash/matches/:inviteId/approval')
  approval(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.setRequireApproval(actor.userId, inviteId, asBody(body).required);
  }

  /** `{ approx: true }`: a outra pessoa passa a ver só a sua posição aproximada (~1 km). */
  @Put('flash/matches/:inviteId/precision')
  precision(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.setPrecision(actor.userId, inviteId, asBody(body).approx);
  }

  /** `{ share: true }`: a outra pessoa acompanha a sua chegada nas notificações do celular (só neste encontro). */
  @Put('flash/matches/:inviteId/arrival')
  arrival(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.setArrival(actor.userId, inviteId, asBody(body).share);
  }

  /**
   * iPhone: a pessoa voltou ao NOW e a Live Activity da chegada do amigo não está na tela (fechou): abre de novo,
   * em silêncio, se a chegada ainda estiver em andamento.
   */
  @Post('flash/matches/:inviteId/arrival/reopen')
  @HttpCode(200)
  reopenArrival(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string) {
    return this.core.flash.reopenArrival(actor.userId, inviteId);
  }

  /** `?album=1`: encerra o encontro e cria o álbum dele (sem isso, o encontro não tem álbum). */
  @Delete('flash/invites/:inviteId')
  end(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Query('album') album?: string, @Query('cancelar') cancel?: string) {
    return this.core.flash.end(actor.userId, inviteId, { album: album === '1' || album === 'true', cancel: cancel === '1' });
  }

  @Get('flash/matches/:inviteId')
  match(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string) {
    return this.core.flash.getMatch(actor.userId, inviteId);
  }

  @Get('flash/matches/:inviteId/suggestions')
  /** `?raioKm=5`: raio escolhido (2, 5, 10, 25, 50, 100 ou 200 km). Sem ele, o raio cresce com a distância entre os dois. `?desdeKm=5`: "ver mais", só além desse raio. */
  async suggestions(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Query('raioKm') raioKm?: string, @Query('desdeKm') desdeKm?: string) {
    const view = await this.core.suggestions.forMatch(actor.userId, inviteId, { radiusKm: raioKm, innerKm: desdeKm });
    // A referência da foto não sai da API: o app recebe um endereço assinado e com validade.
    return {
      ...view,
      items: view.items.map(({ photoRef, ...item }) => ({ ...item, photoPath: photoRef && this.photos.google ? this.photos.signer.path(photoRef) : null })),
    };
  }

  /** Um dos dois escolhe o lugar do encontro: `{name, lat, lng}`. */
  @Put('flash/matches/:inviteId/destination')
  chooseDestination(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.chooseDestination(actor.userId, inviteId, { name: b.name, lat: b.lat, lng: b.lng });
  }

  /** Hora do encontro: `{at}` (ISO) marca ou troca; `{at: null}` tira. O outro é avisado. */
  @Put('flash/matches/:inviteId/meet-at')
  proposeMeetAt(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    return this.core.flash.proposeMeetAt(actor.userId, inviteId, { at: asBody(body).at });
  }

  /** O outro aceita a hora proposta. */
  @Post('flash/matches/:inviteId/meet-at/confirm')
  @HttpCode(200)
  confirmMeetAt(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string) {
    return this.core.flash.confirmMeetAt(actor.userId, inviteId);
  }

  @Delete('flash/matches/:inviteId/destination')
  clearDestination(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string) {
    return this.core.flash.clearDestination(actor.userId, inviteId);
  }

  /** Rota de cada um até o lugar escolhido. `?modo=carro` para de carro; o padrão é a pé. */
  @Get('flash/matches/:inviteId/routes')
  routes(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Query('modo') modo?: string) {
    return this.core.flash.routes(actor.userId, inviteId, modo === 'carro' ? 'driving' : 'foot');
  }

  @Put('flash/matches/:inviteId/location')
  shareLocation(@CurrentActor() actor: Actor, @Param('inviteId', new ParseUUIDPipe()) inviteId: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.flash.shareLocation(actor.userId, inviteId, { lat: b.lat, lng: b.lng, accuracyM: b.accuracyM });
  }
}
