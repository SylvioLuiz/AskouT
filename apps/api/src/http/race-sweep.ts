import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 5 * 60_000;

/**
 * Corridas até o evento: cancela propostas sem largada e encerra corridas longas demais. Tudo também é conferido na
 * leitura; este job só garante que o resultado (e os troféus) não fique esperando alguém abrir a conversa.
 */
@Injectable()
export class RaceSweep implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('RaceSweep');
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
      const result = await this.core.eventRaces.sweep();
      if (result.cancelled + result.finished > 0) this.log.log(`Corridas: ${JSON.stringify(result)}`);
    } catch (error) {
      this.log.error(`Falha na limpeza das corridas: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
