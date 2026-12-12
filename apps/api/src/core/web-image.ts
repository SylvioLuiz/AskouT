import { notFound } from './errors.ts';
import type { CoreDeps, WebImagePage } from './ports.ts';

export const WEB_IMAGE_PAGE_SIZE = 24;
export const WEB_IMAGE_PAGE_MAX = 20;
export const WEB_IMAGE_QUERY_MAX = 60;
const WEB_IMAGE_ID = /^\d{1,15}$/;

export interface WebImageSearchView extends WebImagePage {
  enabled: boolean;
}

/**
 * Busca de fotos na web para a capa do evento (banco de fotos livres, hoje o Pexels).
 * A pessoa vê as miniaturas e, ao escolher, o servidor baixa a foto pelo id e devolve os bytes:
 * o app passa pela tela de ajuste e envia como qualquer foto da galeria, então a capa fica guardada no AskouT.
 * Sem a chave (`deps.webImages` ausente) o recurso fica desligado e o app esconde o botão.
 */
export class WebImageService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  get enabled(): boolean {
    return this.deps.webImages !== undefined;
  }

  private locale(raw: unknown): string {
    if (raw === 'en') return 'en-US';
    if (raw === 'es') return 'es-ES';
    return 'pt-BR';
  }

  async search(query: { q?: unknown; page?: unknown; lang?: unknown }): Promise<WebImageSearchView> {
    const source = this.deps.webImages;
    if (!source) return { enabled: false, items: [], nextPage: null };
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, WEB_IMAGE_QUERY_MAX) : '';
    if (!q) return { enabled: true, items: [], nextPage: null };
    const raw = Number(query.page ?? 1);
    const page = Number.isInteger(raw) ? Math.min(Math.max(raw, 1), WEB_IMAGE_PAGE_MAX) : 1;
    const found = await source.search(q, { page, perPage: WEB_IMAGE_PAGE_SIZE, locale: this.locale(query.lang) });
    return { enabled: true, items: found.items, nextPage: found.nextPage !== null && found.nextPage <= WEB_IMAGE_PAGE_MAX ? found.nextPage : null };
  }

  /** Os bytes da foto escolhida, para o app ajustar e enviar como capa. */
  async file(id: unknown): Promise<{ mime: string; data: Uint8Array }> {
    const source = this.deps.webImages;
    if (!source || typeof id !== 'string' || !WEB_IMAGE_ID.test(id)) throw notFound('Foto não encontrada');
    const found = await source.download(id);
    if (!found) throw notFound('Foto não encontrada');
    return found;
  }
}
