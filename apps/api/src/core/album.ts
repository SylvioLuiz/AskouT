import type { EventRef } from './types.ts';

/** De onde vem o álbum: um encontro do NOW (`refId` = id do convite) ou um evento (`refId` = `PLACE:<id>` ou `USER:<id>`). */
export type AlbumKind = 'FLASH' | 'EVENT';

/** Álbum do encontro: fotos só de quem foi. Os participantes ficam gravados aqui (o convite do NOW some do banco em 24 h). */
/**
 * Limite do álbum do evento, que quem organiza escolhe: nenhuma foto fica mais aberta que isso.
 * - `ANY`: sem limite (cada um escolhe).
 * - `NO_PUBLIC`: nada público (a pública vale como "só amigos que foram").
 * - `TAGGED_ONLY`: toda foto vale como "só marcados".
 */
export type AlbumLimit = 'ANY' | 'NO_PUBLIC' | 'TAGGED_ONLY';
export const ALBUM_LIMITS: readonly AlbumLimit[] = ['ANY', 'NO_PUBLIC', 'TAGGED_ONLY'];

export interface AlbumRecord {
  id: string;
  kind: AlbumKind;
  refId: string;
  /** Nome do evento; vazio no NOW. */
  title: string | null;
  /** Lugar do evento ou do encontro, quando se sabe. */
  placeName: string | null;
  /** Quando o encontro ou evento começou: o álbum abre aqui e o aviso do dia seguinte conta a partir daqui. */
  startedAt: Date;
  createdAt: Date;
  /** Limite de quem vê, escolhido por quem organiza. Sem o campo: `ANY`. */
  limit?: AlbumLimit;
  /** Apagado (para todos). Sem o campo: não. */
  deletedAt?: Date | null;
  /** Foto que quem organiza escolheu como capa. Sem o campo: a primeira que a pessoa vê. */
  coverPhotoId?: string | null;
}

/**
 * Quem vê a foto (quem postou escolhe na hora de publicar). Quem postou e quem está marcado na foto sempre veem.
 * - `PUBLIC`: todo mundo que abre o evento (em evento de local, aparece também nas fotos do local).
 * - `TAGGED`: só quem está marcado.
 * - `FRIENDS`: quem está no evento (no álbum) e é amigo de quem postou.
 * - `GROUP`: só quem está no grupo do evento escolhido (`visibleGroupId`).
 */
export type AlbumPhotoVisibility = 'PUBLIC' | 'TAGGED' | 'FRIENDS' | 'GROUP';
export const ALBUM_PHOTO_VISIBILITIES: readonly AlbumPhotoVisibility[] = ['PUBLIC', 'TAGGED', 'FRIENDS', 'GROUP'];

export interface AlbumPhotoRecord {
  id: string;
  albumId: string;
  authorId: string;
  mime: string;
  data: Uint8Array;
  /** Aparece também nas fotos do local (só em álbum de evento de local). Sem o campo: privada. */
  isPublic?: boolean;
  /** Quem vê. Sem o campo: `FRIENDS`. */
  visibility?: AlbumPhotoVisibility;
  /** Com `GROUP`: o grupo (conversa) do evento que vê. */
  visibleGroupId?: string | null;
  /** Reel: tem um vídeo vertical (os bytes acima são a capa). */
  reel?: boolean;
  /** SHA-256 (hex) dos bytes da imagem: a mesma foto não entra duas vezes no álbum. */
  contentHash?: string | null;
  /** Versão em HD (maior lado até 2048 px), quando o app mandou. Os bytes acima são a versão leve, para o mosaico. */
  /** Impressão visual (dHash 16×16, 64 dígitos hex) que o app calcula: acha a mesma foto em outra resolução ou compressão. */
  perceptualHash?: string | null;
  /** Tamanho da maior versão guardada (a HD, se houver): decide qual cópia tem mais qualidade. */
  width?: number | null;
  height?: number | null;
  hdMime?: string | null;
  hdData?: Uint8Array | null;
  /** Legenda de quem postou. */
  caption?: string | null;
  /** Veio de uma publicação no feed do evento (id do FeedPost): apagar a publicação tira a foto. */
  sourceFeedPostId?: string | null;
  createdAt: Date;
}

/** Legenda da foto do álbum: até tantos caracteres. */
export const ALBUM_CAPTION_MAX = 500;

/** Quem vê de verdade: a escolha de quem postou, apertada pelo limite do evento. */
export function effectiveVisibility(visibility: AlbumPhotoVisibility | undefined, limit: AlbumLimit | undefined): AlbumPhotoVisibility {
  const v = visibility ?? 'FRIENDS';
  if (limit === 'TAGGED_ONLY') return 'TAGGED';
  if (limit === 'NO_PUBLIC' && v === 'PUBLIC') return 'FRIENDS';
  return v;
}

export type AlbumPhotoMeta = Omit<AlbumPhotoRecord, 'data' | 'mime' | 'hdMime' | 'hdData'> & {
  /** Tem versão em HD. */
  hd?: boolean;
};

/** Marcação numa foto do álbum: `TAGGED` (quem postou marcou ou aprovou) ou `REQUESTED` (a pessoa pediu, falta aprovar). Só vale dentro do álbum, nunca no perfil. */
export type AlbumTagStatus = 'TAGGED' | 'REQUESTED';
export interface AlbumPhotoTag {
  photoId: string;
  userId: string;
  status: AlbumTagStatus;
  /** Ponto da foto onde a pessoa está (0 a 1, da esquerda e do topo). Sem ponto: só na lista de marcados. */
  x: number | null;
  y: number | null;
  createdAt: Date;
}

/** Ponto da marcação na foto. */
export interface TagSpot {
  x: number;
  y: number;
}

export interface AlbumPhotoLike {
  photoId: string;
  userId: string;
  createdAt: Date;
}

/** Reel do perfil de um local: vídeo vertical que quem administra o local publica. */
export interface VenueReelRecord {
  id: string;
  venueId: string;
  authorId: string;
  caption: string | null;
  createdAt: Date;
  /** O vídeo já chegou (antes disso o reel não aparece). */
  hasVideo: boolean;
}

/** Foto pública de um álbum de evento, com o evento (`refId`) a que o álbum pertence. */
export interface PublicAlbumPhoto extends AlbumPhotoMeta {
  refId: string;
}

/** A imagem de uma foto, para trocar por uma versão melhor (curtidas, marcações e quem vê ficam). */
export interface AlbumPhotoImage {
  mime: string;
  data: Uint8Array;
  contentHash: string;
  perceptualHash: string | null;
  width: number | null;
  height: number | null;
  hdMime: string | null;
  hdData: Uint8Array | null;
}

export function eventRefId(ref: EventRef): string {
  return `${ref.source}:${ref.id}`;
}
