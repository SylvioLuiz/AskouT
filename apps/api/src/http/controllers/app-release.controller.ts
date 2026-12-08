import { Body, Controller, ForbiddenException, Headers, HttpCode, Inject, NotFoundException, Post, Req } from '@nestjs/common';
import type { Core } from '../../core/index.ts';
import { Public } from '../decorators.ts';
import { asBody } from '../support/parse.ts';
import { appleSignatureValid, sameSecret } from '../support/apple-signature.ts';
import type { AppConfig } from '../support/config.ts';
import { CONFIG, CORE } from '../tokens.ts';

/**
 * Automações das lojas que atualizam a "versão mais recente" do aviso de atualização (Gestão › Versão do app).
 * Sem APP_RELEASE_SECRET no servidor, tudo aqui responde 404.
 */
@Public()
@Controller('app-release')
export class AppReleaseController {
  private readonly core: Core;
  private readonly secret: string | undefined;

  constructor(@Inject(CORE) core: Core, @Inject(CONFIG) config: AppConfig) {
    this.core = core;
    this.secret = config.appReleaseSecret;
  }

  private assertBearer(authorization: string | undefined): void {
    if (!this.secret) throw new NotFoundException();
    const token = authorization?.replace(/^Bearer\s+/i, '') ?? '';
    if (!sameSecret(token, this.secret)) throw new ForbiddenException('Segredo inválido');
  }

  /** Action do Android (faixa produção): `{platform: 'android', version}`. */
  @Post('published')
  @HttpCode(200)
  published(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.assertBearer(auth);
    const b = asBody(body);
    return this.core.appReleases.published(b.platform, b.version, 'GitHub Actions');
  }

  /** Action da Apple ao mandar para revisão: `{appStoreVersionId, version}`. */
  @Post('ios-pending')
  @HttpCode(200)
  iosPending(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.assertBearer(auth);
    const b = asBody(body);
    return this.core.appReleases.pendingIos(b.appStoreVersionId, b.version);
  }

  /** Webhook do App Store Connect (APP_STORE_VERSION_APP_VERSION_STATE_UPDATED), assinado com o mesmo segredo. */
  @Post('apple-webhook')
  @HttpCode(200)
  async appleWebhook(@Headers('x-apple-signature') signature: string | undefined, @Req() req: { rawBody?: Buffer }, @Body() body: unknown) {
    if (!this.secret) throw new NotFoundException();
    const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body ?? {});
    if (!appleSignatureValid(this.secret, raw, signature)) throw new ForbiddenException('Assinatura inválida');
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return { updated: false, reason: 'Corpo inválido' };
    }
    return this.core.appReleases.appleStateChanged(payload);
  }
}
