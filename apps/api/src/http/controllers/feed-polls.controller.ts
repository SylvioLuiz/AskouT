import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { asBody } from '../support/parse.ts';
import { CurrentActor } from '../decorators.ts';
import { CORE } from '../tokens.ts';

/** Posts automáticos do AskouT no feed da Home e a enquete do dia, com a gestão das enquetes. */
@Controller()
export class FeedPollsController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  /** `?lat=&lng=&radiusKm=`: convite, enquete, lugar e notícia. Com eventos suficientes na região, só a enquete. */
  @Get('feed/fill')
  fill(@CurrentActor() actor: Actor, @Query() query: Record<string, unknown>) {
    return this.core.feedFill.fill(actor.userId, query);
  }

  /** `{option, lat?, lng?}`. A posição vira um quadrado de cerca de 11 km. Devolve a enquete com quem votou igual por perto. */
  @Post('feed/polls/:id/vote')
  @HttpCode(200)
  vote(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.feedPolls.vote(actor.userId, id, { option: b.option, lat: b.lat, lng: b.lng });
  }

  /** Gestão > Enquetes: a de hoje, a fila, as passadas e as amizades que surgiram. */
  @Get('admin/feed-polls')
  list(@CurrentActor() actor: Actor) {
    return this.core.feedPolls.adminList(actor);
  }

  /** `{question, options: string[]}`: entra no fim da fila. */
  @Post('admin/feed-polls')
  @HttpCode(200)
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.feedPolls.create(actor, { question: b.question, options: b.options });
  }

  @Put('admin/feed-polls/:id')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.feedPolls.update(actor, id, { question: b.question, options: b.options });
  }

  /** `{direction: 'up' | 'down'}` */
  @Post('admin/feed-polls/:id/move')
  @HttpCode(200)
  move(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.feedPolls.move(actor, id, asBody(body).direction);
  }

  @Delete('admin/feed-polls/:id')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.feedPolls.remove(actor, id);
  }
}
