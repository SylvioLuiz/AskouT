import { t } from '../lib/i18n/index.ts';
/** Link público do evento, para mandar fora do app. */
export function eventLink(origin: string, eventId: string): string {
  return `${origin}/eventos/${encodeURIComponent(eventId)}`;
}

/** Link do post, para mandar fora do app ou numa conversa. */
export function postLink(origin: string, postId: string): string {
  return `${origin}/posts/${encodeURIComponent(postId)}`;
}

export function postShareText(authorName: string): string {
  return t('Olha esse post de {authorName} no AskouT', { authorName });
}

export function eventShareText(title: string): string {
  return t('Olha esse evento no AskouT: {title}', { title });
}

/** Link do perfil, para mandar fora do app ou numa conversa. */
export function profileLink(origin: string, username: string): string {
  return `${origin}/u/${encodeURIComponent(username)}`;
}

export function profileShareText(username: string): string {
  return t('Olha o perfil de @{username} no AskouT', { username });
}

/** Link do álbum: o de evento abre na página do evento, já na aba Álbum; o do NOW tem página própria. */
export function albumLink(origin: string, album: { id: string; eventId?: string | null }): string {
  return album.eventId ? `${origin}/eventos/${encodeURIComponent(album.eventId)}?aba=album` : `${origin}/albuns/${encodeURIComponent(album.id)}`;
}

export function albumShareText(name: string): string {
  return t('Olha o álbum {name} no AskouT', { name });
}
