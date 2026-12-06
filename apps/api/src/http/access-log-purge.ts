import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 6 * 60 * 60_000;

/**
 * Apaga os registros de acesso que passaram do prazo de guarda (Marco Civil, art. 15: mínimo de 6 meses).
 * Quem está sob retenção legal fica de fora.
 */
@Injectable()
export class AccessLogPurge implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('AccessLogPurge');
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      const removed = await this.core.judicial.purgeAccessLogs();
      if (removed > 0) this.log.log(`Registros de acesso expirados apagados: ${removed}`);
    } catch (error) {
      this.log.error(`Falha ao apagar registros de acesso: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
