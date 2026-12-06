import { eventRefId } from './album.ts';
import { notFound } from './errors.ts';
import type { CoreDeps } from './ports.ts';
import type { PublicProfile } from './types.ts';
import { toPublicProfile } from './types.ts';

/** Fotos por página na aba "Dos eventos" das fotos do local. */
export const VENUE_EVENT_PHOTOS_PAGE = 24;
/** Até onde a lista vai (páginas somadas): mais que isso é arquivo, não vitrine. */
export const VENUE_EVENT_PHOTOS_MAX = 240;

export interface VenueEventPhotoView {
  /** `feed:<id da imagem>` ou `album:<id da foto>`. */
  id: string;
  source: 'FEED' | 'ALBUM';
  /** Caminho da imagem na API (sem login, só fotos públicas). */
  path: string;
  author: PublicProfile;
  event: { id: string; title: string; startsAt: string };
  createdAt: string;
}

export interface VenueEventPhotosPage {
  items: VenueEventPhotoView[];
  hasMore: boolean;
}

function int(value: unknown, fallback: number, max: number): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
}

/**
 * Aba "Dos eventos" nas fotos do local: as fotos que as pessoas marcaram como públicas no feed e nos álbuns dos
 * eventos daquele local. Privada é o padrão (a foto é lembrança de quem foi), então aqui só entra o que a pessoa escolheu
 * mostrar. Quem tem bloqueio com o autor não vê.
 */
export class VenueEventPhotosService {
  private readonly deps: CoreDeps;

  constructor(deps: CoreDeps) {
    this.deps = deps;
  }

  async list(viewerId: string, venueId: unknown, query: { limit?: unknown; offset?: unknown } = {}): Promise<VenueEventPhotosPage> {
    const { places, feed, albums, blocks, users } = this.deps;
    if (typeof venueId !== 'string' || venueId.length === 0 || venueId.length > 64) throw notFound('Local não encontrado');
    const venue = await places.findVenue(venueId);
    if (!venue) throw notFound('Local não encontrado');
    const limit = Math.max(1, int(query.limit, VENUE_EVENT_PHOTOS_PAGE, 60));
    const offset = int(query.offset, 0, VENUE_EVENT_PHOTOS_MAX);
    const events = new Map((await places.listVenueEvents(venue.id)).map((e) => [e.id, e] as const));
    if (events.size === 0) return { items: [], hasMore: false };
    // Uma a mais do que a página pede, para saber se há mais.
    const want = Math.min(offset + limit + 1, VENUE_EVENT_PHOTOS_MAX + 1);
    const ids = [...events.keys()];
    const [fromFeed, fromAlbums, related] = await Promise.all([
      feed.listPublicEventPhotos(ids, want),
      albums.listPublicPhotos(ids.map((id) => eventRefId({ source: 'PLACE', id })), want),
      blocks.listRelatedIds(viewerId),
    ]);
    const blocked = new Set(related);
    const merged = [
      ...fromFeed.map((p) => ({ id: `feed:${p.imageId}`, source: 'FEED' as const, path: `/feed/images/${p.imageId}`, authorId: p.authorId, eventId: p.placeEventId, createdAt: p.createdAt })),
      ...fromAlbums.map((p) => ({ id: `album:${p.id}`, source: 'ALBUM' as const, path: `/venues/event-photos/${p.id}`, authorId: p.authorId, eventId: p.refId.slice(p.refId.indexOf(':') + 1), createdAt: p.createdAt })),
    ]
      .filter((p) => !blocked.has(p.authorId) && events.has(p.eventId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
    const page = merged.slice(offset, offset + limit);
    const profiles = new Map((await users.findProfilesByIds([...new Set(page.map((p) => p.authorId))])).map((p) => [p.userId, toPublicProfile(p)] as const));
    const items: VenueEventPhotoView[] = [];
    for (const p of page) {
      const author = profiles.get(p.authorId);
      const event = events.get(p.eventId);
      if (!author || !event) continue;
      items.push({ id: p.id, source: p.source, path: p.path, author, event: { id: event.id, title: event.title, startsAt: event.startsAt.toISOString() }, createdAt: p.createdAt.toISOString() });
    }
    return { items, hasMore: merged.length > offset + limit && offset + limit < VENUE_EVENT_PHOTOS_MAX };
  }
}
