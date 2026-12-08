import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 10 * 60_000;

/**
 * A cada 10 minutos confere se já é quinta depois das 18 h (Brasil). Na primeira vez da semana, avisa os grupos de amigos
 * com a sequência em risco e sem rolê marcado até domingo. O resto do tempo só lê uma configuração e sai.
 */
@Injectable()
export class GroupStreakJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('GroupStreakJob');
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
      const n = await this.core.communities.sendStreakNudges();
      if (n > 0) this.log.log(`Avisos de sequência do grupo enviados: ${n}`);
    } catch (error) {
      this.log.error(`Falha nos avisos de sequência do grupo: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
