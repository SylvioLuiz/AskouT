import type { BlogSitePublisher } from '../../core/blog-ports.ts';

/**
 * Atualiza o site de apresentação depois de publicar no blog: chama o gancho de deploy do Render (o build baixa as
 * postagens da API e gera o HTML) e, alguns minutos depois, avisa o Bing e os outros buscadores pelo IndexNow.
 * A chave do IndexNow é pública (o arquivo <chave>.txt fica na raiz do site).
 */
export interface RenderSitePublisherOptions {
  deployHookUrl: string;
  siteUrl: string;
  indexNowKey: string | undefined;
  /** Tempo até o Render terminar o build antes do aviso aos buscadores. */
  indexNowDelayMs?: number;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

export class RenderSitePublisher implements BlogSitePublisher {
  private readonly o: RenderSitePublisherOptions & { fetchImpl: typeof fetch; indexNowDelayMs: number; log: (m: string) => void };
  private pending: Set<string> = new Set();
  private timer: NodeJS.Timeout | undefined;

  constructor(options: RenderSitePublisherOptions) {
    this.o = { fetchImpl: fetch, indexNowDelayMs: 6 * 60_000, log: (m) => console.warn(m), ...options };
  }

  async rebuild(urls: string[]): Promise<boolean> {
    let ok = false;
    try {
      const res = await this.o.fetchImpl(this.o.deployHookUrl, { method: 'POST', signal: AbortSignal.timeout(15_000) });
      ok = res.ok;
      if (!ok) this.o.log(`[blog] o Render recusou o deploy do site (${res.status})`);
    } catch (error) {
      this.o.log(`[blog] não deu para pedir o deploy do site: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (ok && this.o.indexNowKey) this.scheduleIndexNow(urls);
    return ok;
  }

  /** Junta as URLs de várias publicações seguidas num aviso só, depois do build. */
  private scheduleIndexNow(urls: string[]): void {
    for (const u of urls) if (u.startsWith(this.o.siteUrl)) this.pending.add(u);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sendIndexNow(), this.o.indexNowDelayMs);
    this.timer.unref?.();
  }

  private async sendIndexNow(): Promise<void> {
    const urlList = [...this.pending, `${this.o.siteUrl}/sitemap.xml`];
    this.pending = new Set();
    this.timer = undefined;
    const host = new URL(this.o.siteUrl).host;
    try {
      const res = await this.o.fetchImpl('https://api.indexnow.org/IndexNow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key: this.o.indexNowKey, keyLocation: `${this.o.siteUrl}/${this.o.indexNowKey}.txt`, urlList }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok && res.status !== 202) this.o.log(`[blog] IndexNow respondeu ${res.status}`);
    } catch (error) {
      this.o.log(`[blog] IndexNow falhou: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
