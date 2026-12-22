import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import type { Actor } from '../../core/types.ts';
import { CurrentActor, Public } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { CORE } from '../tokens.ts';

/**
 * Gestão > Blog do site: pesquisar notícias, gerar o rascunho com a IA, revisar e publicar.
 * As rotas `admin/...` exigem conta ADMIN (o serviço confere). `blog/posts` é público: o build do site baixa por ali.
 */
@Controller()
export class BlogController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  @Get('admin/blog')
  overview(@CurrentActor() actor: Actor) {
    return this.core.blog.overview(actor);
  }

  /** `{sources: [{name, feedUrl}]}` */
  @Put('admin/blog/sources')
  setSources(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.blog.setSources(actor, asBody(body));
  }

  /** Busca agora nos sites e newsletters da lista e grava as novas (a coleta automática roda a cada 5 horas). */
  @Post('admin/blog/collect')
  @HttpCode(200)
  collect(@CurrentActor() actor: Actor) {
    return this.core.blog.collectNow(actor);
  }

  /** `{query?, days?, sources?: nomes[], kind?: 'SITE'|'NEWSLETTER'}` (pesquisa nas notícias gravadas) */
  @Post('admin/blog/search')
  @HttpCode(200)
  search(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.blog.search(actor, asBody(body));
  }

  /** `{items: [{title, url, source, summary}], angle, notes?}` → rascunho salvo. */
  @Post('admin/blog/generate')
  @HttpCode(200)
  generate(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.blog.generate(actor, asBody(body));
  }

  /** Sugestões de postagem esperando decisão. */
  @Get('admin/blog/suggestions')
  suggestions(@CurrentActor() actor: Actor) {
    return this.core.blog.suggestions(actor);
  }

  /** `{want}`: gera mais uma sugestão se houver menos que `want` (até 3) esperando. */
  @Post('admin/blog/suggestions/more')
  @HttpCode(200)
  suggestMore(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.blog.suggestMore(actor, asBody(body));
  }

  /** `{action: 'APPROVE'|'SNOOZE'|'DISCARD'}` */
  @Post('admin/blog/posts/:id/decide')
  @HttpCode(200)
  decide(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.blog.decide(actor, id, asBody(body));
  }

  /** `{angle, notes?}`: reescreve com a opinião de quem escreve, usando as mesmas fontes. */
  @Post('admin/blog/posts/:id/rewrite')
  @HttpCode(200)
  rewrite(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.blog.rewrite(actor, id, asBody(body));
  }

  @Get('admin/blog/posts')
  posts(@CurrentActor() actor: Actor) {
    return this.core.blog.listPosts(actor);
  }

  /** `{title, summary, body, slug?, sources?}` */
  @Post('admin/blog/posts')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.core.blog.savePost(actor, null, asBody(body));
  }

  @Put('admin/blog/posts/:id')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.core.blog.savePost(actor, id, asBody(body));
  }

  @Post('admin/blog/posts/:id/publish')
  @HttpCode(200)
  publish(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.blog.publish(actor, id);
  }

  @Post('admin/blog/posts/:id/unpublish')
  @HttpCode(200)
  unpublish(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.blog.unpublish(actor, id);
  }

  @Delete('admin/blog/posts/:id')
  @HttpCode(200)
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.core.blog.deletePost(actor, id);
  }

  /** Postagens publicadas, com o HTML pronto. O build do site (site/build-blog.mjs) baixa daqui. */
  @Public()
  @Get('blog/posts')
  @Header('Cache-Control', 'public, max-age=60')
  publicPosts() {
    return this.core.blog.publicPosts();
  }
}
