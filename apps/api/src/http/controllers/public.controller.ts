import { Controller, Get, Header, Inject, Param, Query, StreamableFile } from '@nestjs/common';
import type { PlacePhotos } from './places.controller.ts';
import type { Core } from '../../core/index.ts';
import type { EventPageView } from '../../core/event-page-service.ts';
import type { ExplorePlaceItem } from '../../core/explore-service.ts';
import { Public } from '../decorators.ts';
import type { AppConfig } from '../support/config.ts';
import { brandShareImage, composeShareImage, fetchCover, ShareImageCache } from '../../infra/share-image/share-image.ts';
import { CONFIG, CORE, PLACE_PHOTOS } from '../tokens.ts';

/**
 * Modo visitante: leituras sem login, de locais, dos eventos deles e da página de evento público de pessoa
 * com perfil público (sem quem vai).
 * Limite próprio por endereço (ver rate-limit-policy). Qualquer ação continua exigindo conta.
 */
@Public()
@Controller('public')
export class PublicController {
  private readonly core: Core;
  private readonly photos: PlacePhotos;
  private readonly port: number;
  private readonly shareImages = new ShareImageCache();

  constructor(@Inject(CORE) core: Core, @Inject(PLACE_PHOTOS) photos: PlacePhotos, @Inject(CONFIG) config: AppConfig) {
    this.core = core;
    this.photos = photos;
    this.port = config.port;
  }

  /** Capa do evento: link (https), foto enviada ou foto do lugar no Google. */
  private eventCoverPath(cover: EventPageView['cover']): string | null {
    return !cover ? null : cover.kind === 'URL' ? cover.url : cover.kind === 'UPLOAD' ? `/posts/images/${cover.imageId}` : this.photoPath(cover.photoRef);
  }

  /** Imagem da prévia (1200×630, JPEG), da capa ou, sem ela, o cartão da marca. Fica em memória por um tempo. */
  private async shareImage(key: string, coverPath: string | null): Promise<StreamableFile> {
    const cacheKey = `${key}|${coverPath ?? ''}`;
    let data = this.shareImages.get(cacheKey);
    if (!data) {
      const cover = coverPath ? await fetchCover(coverPath, this.port) : undefined;
      data = cover ? await composeShareImage(cover).catch(() => undefined) : undefined;
      data ??= await brandShareImage();
      this.shareImages.set(cacheKey, data);
    }
    return new StreamableFile(data, { type: 'image/jpeg', length: data.length });
  }

  private photoPath(ref: string | null): string | null {
    return ref && this.photos.google ? this.photos.signer.path(ref) : null;
  }

  private presentPlaces(places: ExplorePlaceItem[]) {
    return places.map(({ photoRef, ...p }) => ({ ...p, photoPath: this.photoPath(photoRef) }));
  }

  /** Versões das lojas que a gestão informou: o app pede para atualizar ao abrir (apps/web/src/lib/app-update.ts). */
  @Get('app-version')
  appVersion() {
    return this.core.appVersion.get();
  }

  @Get('explore')
  async explore(@Query() query: Record<string, unknown>) {
    const view = await this.core.publicReads.search(query);
    return { ...view, places: this.presentPlaces(view.places) };
  }

  @Get('explore/places')
  async mapPlaces(@Query() query: Record<string, unknown>) {
    const view = await this.core.publicReads.mapPlaces(query);
    return { ...view, places: this.presentPlaces(view.places) };
  }

  @Get('events/:id')
  async event(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    const num = (v: unknown) => (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
    const lat = num(query.lat);
    const lng = num(query.lng);
    const view: EventPageView = await this.core.publicReads.event(id, lat !== undefined && lng !== undefined ? { lat, lng } : {});
    const { cover, ...rest } = view;
    const coverPath = this.eventCoverPath(cover);
    return { ...rest, coverPath, coverVideoPath: cover?.kind === 'UPLOAD' && cover.video ? `/posts/videos/${cover.imageId}` : null, coverAuthor: cover?.kind === 'PLACE' ? cover.author : null };
  }

  /**
   * Imagem da prévia do link do evento (og:image, ver apps/web/public/_worker.js). Mesmas regras da página:
   * evento privado ou de perfil fechado dá 404, como em `events/:id`.
   */
  @Get('events/:id/share.jpg')
  @Header('Cache-Control', 'public, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async eventShareImage(@Param('id') id: string) {
    const view = await this.core.publicReads.event(id, {});
    return this.shareImage(`e:${view.id}`, this.eventCoverPath(view.cover));
  }

  /** Imagem da prévia do link do local: a capa, ou a foto do Google. */
  @Get('venues/:id/share.jpg')
  @Header('Cache-Control', 'public, max-age=3600')
  @Header('X-Content-Type-Options', 'nosniff')
  async venueShareImage(@Param('id') id: string) {
    const view = await this.core.publicReads.venue(id);
    return this.shareImage(`v:${view.id}`, view.coverUrl ?? this.photoPath(view.photoRef));
  }

  @Get('venues/:id')
  async venue(@Param('id') id: string) {
    const { photoRef, ...rest } = await this.core.publicReads.venue(id);
    return { ...rest, photoPath: this.photoPath(photoRef) };
  }
}
