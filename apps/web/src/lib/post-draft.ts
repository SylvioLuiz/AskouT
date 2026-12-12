import type { CropRect } from './crop.ts';
import type { EventExtraAnswer, EventKind } from './types.ts';
import { t } from '../lib/i18n/index.ts';

export const POST_IMAGES_MAX = 5;
export const POST_CAPTION_MAX = 500;

export interface DraftUpload {
  key: string;
  kind: 'UPLOAD';
  preview: string;
  dataUrl: string;
  /** Cópia de trabalho (até 1600 px) para recortar de novo sem perder qualidade. */
  source?: string;
  crop?: CropRect;
  /** Item de vídeo: `preview`/`dataUrl` são a capa e o arquivo segue para a API depois que o post é criado. */
  video?: File;
}

export interface DraftPlacePhoto {
  key: string;
  kind: 'PLACE';
  preview: string;
  photoPath: string;
  author: string | null;
  placeName: string;
  placeAddress: string | null;
}

export type DraftImage = DraftUpload | DraftPlacePhoto;

export interface LinkedPlace {
  name: string;
  address: string | null;
  /** Local do AskouT escolhido (ou criado a partir do Google): o nome no post leva à página dele. */
  venueId?: string | null;
  /** Foto do Google do lugar, quando houver: a criação de evento oferece usá-la como capa. */
  photo?: { photoPath: string; author: string | null } | null;
}

/** Adiciona sem passar de 5 e sem repetir foto de lugar (a nova foto de lugar troca a anterior). */
export function addImages(current: readonly DraftImage[], added: readonly DraftImage[]): DraftImage[] {
  let next = [...current];
  for (const image of added) {
    if (image.kind === 'PLACE') next = next.filter((i) => i.kind !== 'PLACE');
    if (next.length >= POST_IMAGES_MAX) continue;
    next.push(image);
  }
  return next;
}

/** O vídeo do rascunho (no máximo um) e a posição dele entre os itens. */
export function videoOf(images: readonly DraftImage[]): { index: number; file: File } | undefined {
  const index = images.findIndex((i) => i.kind === 'UPLOAD' && i.video !== undefined);
  const item = images[index];
  return item && item.kind === 'UPLOAD' && item.video ? { index, file: item.video } : undefined;
}

/** O lugar do post: o da foto do lugar (fixo) ou o que a pessoa vinculou quando só tem fotos próprias. */
export function effectivePlace(images: readonly DraftImage[], linked: LinkedPlace | null): LinkedPlace | null {
  const fromPhoto = images.find((i): i is DraftPlacePhoto => i.kind === 'PLACE');
  // A foto é do próprio lugar vinculado: fica o vínculo (com o local do AskouT), não só o nome da foto.
  if (fromPhoto && linked && linked.name === fromPhoto.placeName) return linked;
  if (fromPhoto) return { name: fromPhoto.placeName, address: fromPhoto.placeAddress };
  return linked;
}

export interface EventDraft {
  title: string;
  /** Tipo do evento (decide o ícone da página). Sem escolha, "Outros". */
  kind?: EventKind;
  /** Valor de <input type="datetime-local">, na hora do aparelho. Vazio só com `dateByPoll`. */
  startsAt: string;
  endsAt: string;
  /** A data vai ser decidida numa votação: o evento nasce sem data. */
  dateByPoll?: boolean;
  /** Evento privado: só vai para as conversas escolhidas e ninguém posta no perfil. */
  private?: boolean;
  /** Respostas às configurações de evento da gestão. */
  extras?: EventExtraAnswer[];
  /** Link da playlist (Spotify, YouTube Music, Deezer...). */
  playlistUrl?: string;
  /** Link de compra de ingresso (opcional). */
  ticketUrl?: string;
  /** Entrada até esta hora ("23:30"), contada a partir do início. */
  entryUntil?: string;
  /** Depois que acaba ainda dá para entrar (convite ou Eu fui). */
  lateJoin?: boolean;
}

/** Converte o valor do campo de data/hora (hora local do aparelho) para ISO; vazio ou inválido vira null. */
export function localToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * "Entrada até" 23:30 vira data e hora: no dia do início; se a hora já passou do início (festa que vira a noite),
 * no dia seguinte. Sem início ou hora inválida: null.
 */
export function entryUntilIso(startsLocal: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startsLocal) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const day = startsLocal.slice(0, 10);
  let candidate = `${day}T${time}`;
  if (candidate < startsLocal) {
    const next = new Date(`${day}T12:00`);
    next.setDate(next.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    candidate = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${time}`;
  }
  return localToIso(candidate);
}

/** Hora ("23:30") do horário de entrada guardado, no fuso do aparelho. */
export function entryUntilTime(iso: string | null | undefined): string {
  return iso ? isoToLocalInput(iso).slice(11, 16) : '';
}

/** ISO para o valor de <input type="datetime-local"> (hora do aparelho). */
export function isoToLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Duração máxima de um evento (igual à da API). */
export const POST_EVENT_MAX_DAYS = 30;

/** Evento escolhido para vincular ao post. */
export interface LinkedEvent {
  id: string;
  title: string;
}

/** O que falta para publicar um post comum (null = tudo certo): um evento ou um rolê, e foto, vídeo ou texto. */
export function postProblem(input: { items: number; caption: string; place: LinkedPlace | null; event: LinkedEvent | null }): string | null {
  if (!input.place && !input.event) return t('Escolha um evento ou um local para publicar.');
  if (input.items === 0 && input.caption.trim() === '') return t('Escreva algo ou escolha uma foto ou um vídeo.');
  return null;
}

/** O que falta para publicar como evento (null = tudo certo). */
/** Link de ingresso: vazio vale (é opcional); preenchido, precisa ser o endereço completo em https. */
export function ticketUrlProblem(value: string | undefined): string | null {
  const raw = (value ?? '').trim();
  if (raw === '') return null;
  if (!/^https:\/\/[^\s/]+\.[^\s]+$/i.test(raw)) return t('Use o endereço completo do ingresso, começando com https://');
  return null;
}

export function eventProblem(event: EventDraft, _place: LinkedPlace | null, now: Date): string | null {
  if (!event.title.trim()) return t('Dê um nome ao evento.');
  const ticket = ticketUrlProblem(event.ticketUrl);
  if (ticket) return ticket;
  if (event.dateByPoll && !event.startsAt) return null;
  const start = localToIso(event.startsAt);
  if (!start) return t('Escolha o dia e a hora de início.');
  // Pode ser no passado (um rolê que já rolou), até 2 anos atrás.
  if (new Date(start).getTime() < now.getTime() - 2 * 365 * 24 * 3_600_000) return t('O início pode ser de no máximo 2 anos atrás.');
  if (event.endsAt) {
    const end = localToIso(event.endsAt);
    if (!end || new Date(end).getTime() <= new Date(start).getTime()) return t('O fim precisa ser depois do início.');
    if (new Date(end).getTime() - new Date(start).getTime() > POST_EVENT_MAX_DAYS * 24 * 3_600_000) return t('O evento pode durar até {POST_EVENT_MAX_DAYS} dias.', { POST_EVENT_MAX_DAYS });
  }
  return null;
}

/** Corpo do `POST /posts` a partir do rascunho. */
export function buildPostBody(images: readonly DraftImage[], caption: string, linked: LinkedPlace | null, tagUserIds: readonly string[], event: EventDraft | null = null, datePollId: string | null = null, linkedEvent: LinkedEvent | null = null) {
  const place = effectivePlace(images, linked);
  return {
    ...(linkedEvent && !event ? { linkedEventId: linkedEvent.id } : {}),
    images: images.map((i) => (i.kind === 'UPLOAD' ? i.dataUrl : { photoPath: i.photoPath, photoAuthor: i.author })),
    ...(caption.trim() ? { caption: caption.trim() } : {}),
    ...(place ? { placeName: place.name, ...(place.address ? { placeAddress: place.address } : {}), ...(place.venueId ? { placeVenueId: place.venueId } : {}) } : {}),
    ...(tagUserIds.length > 0 ? { tagUserIds: [...tagUserIds] } : {}),
    ...(event && datePollId ? { datePollId } : {}),
    ...(event ? { event: { title: event.title.trim(), kind: event.kind ?? 'OTHER', ...(event.dateByPoll && !event.startsAt ? { dateByPoll: true } : { startsAt: localToIso(event.startsAt), ...(event.endsAt ? { endsAt: localToIso(event.endsAt) } : {}) }), ...(event.private ? { private: true } : {}), ...(event.extras && event.extras.length > 0 ? { extras: event.extras } : {}), ...(event.playlistUrl?.trim() ? { playlistUrl: event.playlistUrl.trim() } : {}), ...(event.ticketUrl?.trim() ? { ticketUrl: event.ticketUrl.trim() } : {}), ...(event.entryUntil && !event.dateByPoll ? (() => { const iso = entryUntilIso(event.startsAt, event.entryUntil); return iso ? { entryUntil: iso } : {}; })() : {}), ...(event.lateJoin ? { lateJoin: true } : {}) } } : {}),
  };
}
