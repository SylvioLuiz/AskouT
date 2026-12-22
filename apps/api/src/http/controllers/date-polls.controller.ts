import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/** "Encontrar a melhor data": votação de disponibilidade, ranking e confirmação. */
@Controller('date-polls')
export class DatePollsController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  /** Votações abertas em que você participa. */
  @Get()
  mine(@CurrentActor() actor: Actor) {
    return this.core.scheduling.listMine(actor.userId);
  }

  /** Abre a votação numa conversa: `{conversationId, title, rangeStart, rangeEnd, ...}`. */
  @Post()
  @HttpCode(200)
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.scheduling.create(actor.userId, b.conversationId, b);
  }

  /** Votações de uma conversa. */
  @Get('conversation/:conversationId')
  forConversation(@CurrentActor() actor: Actor, @Param('conversationId', new ParseUUIDPipe()) conversationId: string) {
    return this.core.scheduling.listForConversation(actor.userId, conversationId);
  }

  /** Previsão do tempo de cada opção, no lugar do evento: `{ available, days: {AAAA-MM-DD: …}, times: {HH:MM: …} }`. */
  @Get(':id/weather')
  weather(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.weather.forPoll(actor.userId, id);
  }

  @Get(':id')
  get(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.scheduling.get(actor.userId, id);
  }

  /** Quem organiza edita: `{title?, rangeStart?, rangeEnd?, confirmationPolicy?}`. */
  @Patch(':id')
  update(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.scheduling.update(actor.userId, id, { title: b.title, rangeStart: b.rangeStart, rangeEnd: b.rangeEnd, confirmationPolicy: b.confirmationPolicy });
  }

  /** Marca dias: `{status: 'YES'|'MAYBE'|'NO'|'CLEAR', dates: ['AAAA-MM-DD']}`. */
  @Post(':id/votes')
  @HttpCode(200)
  vote(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    const b = asBody(body);
    return this.core.scheduling.vote(actor.userId, id, { status: b.status, dates: b.dates });
  }

  /** `{finished: boolean}`: concluí (ou reabro) a minha votação. */
  @Post(':id/finish')
  @HttpCode(200)
  finish(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.scheduling.finish(actor.userId, id, asBody(body).finished);
  }

  /** Quem organiza manda uma data para confirmação: `{date}`. */
  /** Encerra os votos (só quando todos concluíram). */
  @Post(':id/close')
  @HttpCode(200)
  close(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.scheduling.closeVoting(actor.userId, id);
  }

  @Post(':id/propose')
  @HttpCode(200)
  propose(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.scheduling.propose(actor.userId, id, asBody(body).date, asBody(body).time);
  }

  /** Quem organiza confirma a melhor data de uma vez, com quem pode e quem talvez: `{date?}` (sem data, vale a 1ª do ranking). */
  @Post(':id/confirm-best')
  @HttpCode(200)
  confirmBest(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.scheduling.confirmBest(actor.userId, id, asBody(body).date, asBody(body).time);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  withdraw(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.scheduling.withdraw(actor.userId, id);
  }

  /** `{status: 'CONFIRMED'|'ADJUST'|'DECLINED'}`. */
  @Post(':id/respond')
  @HttpCode(200)
  respond(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    return this.core.scheduling.respond(actor.userId, id, asBody(body).status);
  }

  @Post(':id/finalize')
  @HttpCode(200)
  finalize(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.scheduling.finalizeManual(actor.userId, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentActor() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.core.scheduling.cancel(actor.userId, id);
  }
}
