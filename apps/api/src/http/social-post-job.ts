import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 60_000;
const REFRESH_EVERY_MS = 6 * 3_600_000;

/** A cada minuto publica os posts agendados das redes sociais; a cada 6 horas renova os acessos perto de vencer. */
@Injectable()
export class SocialPostJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('SocialPostJob');
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private lastRefresh = 0;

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
      const n = await this.core.social.publishDue();
      if (n > 0) this.log.log(`Posts agendados publicados: ${n}`);
      if (Date.now() - this.lastRefresh > REFRESH_EVERY_MS) {
        this.lastRefresh = Date.now();
        const r = await this.core.social.refreshTokens();
        if (r > 0) this.log.log(`Acessos das redes sociais renovados: ${r}`);
      }
    } catch (error) {
      this.log.error(`Falha nas redes sociais: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
