import { t } from './i18n/index.ts';
import type { AlbumSummary } from './types.ts';

/** Nome do álbum: no NOW, "Encontro com Fulana" (a outra pessoa); no evento, o nome dele; sem nada, o lugar ou o padrão. */
export function albumName(album: Pick<AlbumSummary, 'kind' | 'title' | 'placeName'> & { otherName?: string | null | undefined }): string {
  if (album.kind === 'FLASH' && album.otherName) return t('Encontro com {name}', { name: album.otherName });
  return album.title ?? album.placeName ?? (album.kind === 'FLASH' ? t('Encontro do NOW') : t('Evento'));
}

/** "Com 4 amigos" / "Com 1 amigo" / "Só você". */
export function albumWith(friendCount: number): string {
  if (friendCount <= 0) return t('Só você');
  return friendCount === 1 ? t('Com 1 amigo') : t('Com {n} amigos', { n: friendCount });
}

export function albumPhotosText(photoCount: number): string {
  return photoCount === 1 ? t('1 foto') : t('{n} fotos', { n: photoCount });
}
