import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { networkKey } from '../support/network-key.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/** "Cadastre seu bar": envio pelo site (sem conta) e a fila de aprovação na gestão. */
@Controller()
export class VenueSignupsController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  @Public()
  @Post('public/venue-signups')
  @HttpCode(201)
  submit(@Req() req: { ip?: string }, @Body() body: unknown) {
    return this.core.venueSignups.submit(networkKey(req.ip), asBody(body));
  }

  @Get('admin/venue-signups')
  list(@CurrentActor() actor: Actor, @Query() q: { status?: unknown; limit?: unknown }) {
    return this.core.venueSignups.list(actor, q);
  }

  @Post('admin/venue-signups/:id/review')
  @HttpCode(200)
  review(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.venueSignups.review(actor, id, b.decision, b.note);
  }
}
