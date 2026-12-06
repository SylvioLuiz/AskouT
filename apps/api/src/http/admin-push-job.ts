import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 30_000;

/** A cada 30 segundos, manda as notificações da gestão que chegaram na hora marcada. */
@Injectable()
export class AdminPushJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('AdminPushJob');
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
      const n = await this.core.adminPushes.sendDue();
      if (n > 0) this.log.log(`Notificações da gestão enviadas: ${n}`);
    } catch (error) {
      this.log.error(`Falha ao enviar notificações da gestão: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
