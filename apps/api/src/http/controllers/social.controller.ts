import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import { validationError } from '../../core/errors.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor, Public } from '../decorators.ts';
import type { AppConfig } from '../support/config.ts';
import { asBody } from '../support/parse.ts';
import { CONFIG, CORE } from '../tokens.ts';

interface RedirectResponse {
  redirect(status: number, url: string): void;
}

/**
 * Gestão > Redes sociais: conectar o Instagram e o LinkedIn da marca e publicar as novidades.
 * As rotas `admin/...` exigem conta ADMIN (o serviço confere). O retorno do login das redes e a imagem pública não têm sessão.
 */
@Controller()
export class SocialController {
  private readonly core: Core;
  private readonly config: AppConfig;

  constructor(@Inject(CORE) core: Core, @Inject(CONFIG) config: AppConfig) {
    this.core = core;
    this.config = config;
  }

  @Get('admin/social')
  accounts(@CurrentActor() actor: Actor) {
    return this.core.social.accounts(actor);
  }

  /** `{returnTo}`: endereço da gestão (precisa estar em CORS_ORIGINS) para voltar depois do login na rede. Devolve `{url}`. */
  @Post('admin/social/:network/connect')
  @HttpCode(200)
  connect(@CurrentActor() actor: Actor, @Param('network') network: string, @Body() body: unknown) {
    const raw = asBody(body).returnTo;
    let origin = '';
    try {
      origin = typeof raw === 'string' ? new URL(raw).origin : '';
    } catch {
      origin = '';
    }
    if (!origin || !this.config.corsOrigins.includes(origin)) throw validationError('Endereço da gestão não autorizado', { returnTo: 'Use o endereço da gestão' });
    return this.core.social.connectStart(actor, network, origin);
  }

  @Delete('admin/social/:network')
  disconnect(@CurrentActor() actor: Actor, @Param('network') network: string) {
    return this.core.social.disconnect(actor, network);
  }

  /** Sem query: os mais recentes. `?from=&to=` (ISO): a agenda do período. */
  @Get('admin/social-posts')
  posts(@CurrentActor() actor: Actor, @Query('from') from: unknown, @Query('to') to: unknown) {
    return this.core.social.listPosts(actor, { from, to });
  }

  /** `{text, link?, altText?, image? (data URL JPEG), networks: ['INSTAGRAM','LINKEDIN'], action: 'DRAFT'|'SCHEDULE'|'PUBLISH', scheduledAt?}` */
  @Post('admin/social-posts')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.social.savePost(actor, null, asBody(body));
  }

  @Put('admin/social-posts/:id')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.social.savePost(actor, id, asBody(body));
  }

  @Post('admin/social-posts/:id/publish')
  @HttpCode(200)
  publish(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.social.publish(actor, id);
  }

  @Delete('admin/social-posts/:id')
  @HttpCode(204)
  async remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    await this.core.social.deletePost(actor, id);
  }

  /** Retorno do login do Instagram e do LinkedIn (endereços cadastrados nos apps das redes). Volta para a gestão. */
  @Public()
  @Get('social/:network/callback')
  async callback(@Param('network') network: string, @Query('code') code: unknown, @Query('state') state: unknown, @Query('error') error: unknown, @Res() res: RedirectResponse) {
    const r = await this.core.social.connectFinish(network, { code, state, error });
    const base = r.returnTo && this.config.corsOrigins.includes(r.returnTo) ? r.returnTo : this.config.corsOrigins.find((o) => o.includes('gestao')) ?? this.config.webBaseUrl;
    const q = new URLSearchParams(r.ok ? { social: 'ok', rede: network.toLowerCase() } : { social: 'erro', rede: network.toLowerCase(), motivo: r.message ?? '' });
    res.redirect(302, `${base}/redes-sociais?${q.toString()}`);
  }

  /** Imagem do post: o Instagram baixa por aqui na hora de publicar; a gestão mostra a prévia. */
  @Public()
  @Get('social/images/:file')
  @Header('Cache-Control', 'public, max-age=300')
  @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param('file') file: string) {
    const id = file.replace(/\.jpg$/, '');
    const bytes = await this.core.social.image(id);
    if (!bytes) throw new NotFoundException();
    return new StreamableFile(Buffer.from(bytes), { type: 'image/jpeg' });
  }
}
