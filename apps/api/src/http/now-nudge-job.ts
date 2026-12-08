import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 60_000;

/** A cada minuto, vê se é dia e hora do "Quem topa hoje?" e cria o envio (o agendador de notificações manda em seguida). */
@Injectable()
export class NowNudgeJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('NowNudgeJob');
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
      if (await this.core.nowNudge.runDue()) this.log.log('"Quem topa hoje?" agendado para agora');
    } catch (error) {
      this.log.error(`Falha no "Quem topa hoje?": ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
