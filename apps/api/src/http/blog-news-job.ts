import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { Core } from '../core/index.ts';
import { CORE } from './tokens.ts';

const CHECK_EVERY_MS = 10 * 60_000;
const FIRST_CHECK_MS = 2 * 60_000;

/**
 * Coleta automática de notícias do blog: confere a cada 10 minutos e, se a última coleta tiver mais de 5 horas
 * (guardada no banco, então vale depois de reiniciar), lê os sites e newsletters da lista e grava as novas.
 */
@Injectable()
export class BlogNewsJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly core: Core;
  private readonly log = new Logger('BlogNewsJob');
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;
  private running = false;

  constructor(@Inject(CORE) core: Core) {
    this.core = core;
  }

  onApplicationBootstrap(): void {
    // Espera a API terminar de subir antes da primeira conferência.
    this.first = setTimeout(() => void this.run(), FIRST_CHECK_MS);
    this.first.unref();
    this.timer = setInterval(() => void this.run(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.core.blog.collectIfDue();
      // Depois da coleta, deixa uma sugestão de postagem pronta se não houver nenhuma esperando.
      if (r) {
        const sug = await this.core.blog.suggestIfEmpty();
        if (sug) this.log.log(`Nova sugestão de postagem do blog: ${sug.title}`);
      }
      if (r) this.log.log(`Notícias do blog: ${r.added} novas de ${r.found} lidas, ${r.removed} antigas apagadas, ${r.total} gravadas${r.failures.length ? `; falharam: ${r.failures.map((f) => f.source).join(', ')}` : ''}`);
    } catch (error) {
      this.log.error(`Falha na coleta de notícias do blog: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
