import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/** Corrida até o evento no chat do grupo de um evento particular. As ações que pedem posição recebem `{lat, lng, accuracyM?}`. */
@Controller()
export class EventRacesController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  /** Corridas do grupo (de hoje e as que ainda não acabaram) e se dá para propor. */
  @Get('conversations/:id/races')
  @Header('Cache-Control', 'private, no-store')
  board(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventRaces.board(actor.userId, id);
  }

  @Post('conversations/:id/races')
  @HttpCode(200)
  propose(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventRaces.propose(actor.userId, id, { lat: b.lat, lng: b.lng, accuracyM: b.accuracyM });
  }

  @Post('races/:id/join')
  @HttpCode(200)
  join(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventRaces.join(actor.userId, id, { lat: b.lat, lng: b.lng, accuracyM: b.accuracyM });
  }

  @Post('races/:id/leave')
  @HttpCode(200)
  leave(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventRaces.leave(actor.userId, id);
  }

  @Post('races/:id/start')
  @HttpCode(200)
  start(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventRaces.start(actor.userId, id);
  }

  /** Posição de quem corre (o app manda também em segundo plano, pelo HTTP nativo). 404: parou de valer, o app para de mandar. */
  @Put('races/:id/position')
  position(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.eventRaces.position(actor.userId, id, { lat: b.lat, lng: b.lng, accuracyM: b.accuracyM });
  }

  @Post('races/:id/give-up')
  @HttpCode(200)
  giveUp(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventRaces.giveUp(actor.userId, id);
  }

  @Post('races/:id/end')
  @HttpCode(200)
  end(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.eventRaces.end(actor.userId, id);
  }

  /** Histórico de corridas: só a própria pessoa vê. */
  @Get('me/races')
  @Header('Cache-Control', 'private, no-store')
  history(@CurrentActor() actor: Actor) {
    return this.core.eventRaces.history(actor.userId);
  }
}
