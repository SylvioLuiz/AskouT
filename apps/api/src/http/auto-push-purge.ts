import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const EVERY_MS = 6 * 60 * 60_000;

/** Apaga o registro das notificações automáticas que passou do prazo de guarda (ver AUTO_PUSH_RETENTION_DAYS) e cifra o texto de conversa que ficou aberto. */
@Injectable()
export class AutoPushPurge implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('AutoPushPurge');
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
    // Cifra já o texto de conversa que ficou aberto de antes.
    void this.run();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      const removed = await this.core.autoPushes.purgeOld();
      if (removed > 0) this.log.log(`Registros de notificações automáticas apagados: ${removed}`);
      const sealed = await this.core.autoPushes.sealOld();
      if (sealed > 0) this.log.log(`Registros de notificações automáticas com texto de conversa cifrado: ${sealed}`);
    } catch (error) {
      this.log.error(`Falha ao apagar registros de notificações automáticas: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
