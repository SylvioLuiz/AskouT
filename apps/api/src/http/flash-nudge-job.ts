import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 5 * 60_000;
/** A primeira rodada espera a API subir e as tarefas do deploy terminarem. */
const FIRST_DELAY_MS = 3 * 60_000;

/**
 * A cada 5 minutos, manda o "Quem topa hoje?" se for horário de pico do NOW. Fora do pico só confere a hora
 * (os horários ficam guardados por 6 h), então não pesa na API.
 */
@Injectable()
export class FlashNudgeJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('FlashNudgeJob');
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  onApplicationBootstrap(): void {
    this.first = setTimeout(() => {
      void this.run();
      this.timer = setInterval(() => void this.run(), EVERY_MS);
      this.timer.unref();
    }, FIRST_DELAY_MS);
    this.first.unref();
  }

  onApplicationShutdown(): void {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      const n = await this.core.flashNudges.sendDue();
      if (n > 0) this.log.log(`"Quem topa hoje?" enviados: ${n}`);
    } catch (error) {
      this.log.error(`Falha ao mandar o "Quem topa hoje?": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
