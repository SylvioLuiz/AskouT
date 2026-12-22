import { Body, Controller, Get, Headers, HttpCode, Inject, Post, Query } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/** Acessos dos sites (contagem anônima mandada pelo próprio site) e o relatório da gestão. */
@Controller()
export class SiteStatsController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  /** Não usa o IP nem nenhum dado de quem visitou: só soma o acesso do dia. */
  @Public()
  @Post('public/site-visits')
  @HttpCode(204)
  async visit(@Headers('user-agent') userAgent: string | undefined, @Body() body: unknown): Promise<void> {
    await this.core.siteStats.record(asBody(body), userAgent);
  }

  @Get('admin/growth')
  growth(@CurrentActor() actor: Actor, @Query() q: { days?: unknown; site?: unknown }) {
    return this.core.siteStats.report(actor, q);
  }
}
