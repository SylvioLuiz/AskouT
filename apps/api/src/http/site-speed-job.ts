import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 60 * 60_000;
const MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Mede sozinho a velocidade dos sites da gestão uma vez por dia (celular e computador), para o histórico andar mesmo
 * sem ninguém apertar "Medir agora". Só roda com a chave do Google configurada.
 */
@Injectable()
export class SiteSpeedJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('SiteSpeedJob');
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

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
    if (this.running) return;
    this.running = true;
    try {
      const measured = await this.core.siteSpeed.measureStale(MAX_AGE_MS);
      if (measured > 0) this.log.log(`Velocidade dos sites: ${measured} medições`);
    } catch (error) {
      this.log.error(`Falha ao medir a velocidade dos sites: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
