import { Controller, Get, Header, Inject, Param, Query, StreamableFile } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import { CORE } from '../tokens.ts';

/** Busca de fotos na web (Pexels) para a capa do evento. A chave fica no servidor; sem ela `enabled` é falso e o app esconde o botão. */
@Controller()
export class WebImagesController {
  private readonly core: Core;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  /** Resposta: `{ enabled, items, nextPage }`. Sem `q`, lista vazia. */
  @Get('web-images')
  search(@Query() query: Record<string, unknown>) {
    return this.core.webImages.search({ q: query.q, page: query.page, lang: query.lang });
  }

  /** Só para o app saber se mostra o botão. */
  @Get('web-images/status')
  status() {
    return { enabled: this.core.webImages.enabled };
  }

  /** A foto escolhida, baixada pelo servidor: o app ajusta e envia como capa (fica guardada no AskouT). */
  @Get('web-images/:id/file')
  @Header('Cache-Control', 'private, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async file(@Param('id') id: string) {
    const found = await this.core.webImages.file(id);
    return new StreamableFile(found.data, { type: found.mime });
  }
}
