/**
 * Playlist do evento: o link colado (Spotify, YouTube Music, Deezer...). Quem valida e monta o player é a API
 * (`apps/api/src/core/event-playlist.ts`); aqui só o nome do serviço, para a linha "Playlist" da criação/edição.
 */
export function playlistServiceName(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let host: string;
  try {
    host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
  if (host === 'open.spotify.com' || host === 'spotify.link' || host === 'play.spotify.com') return 'Spotify';
  if (host === 'music.youtube.com') return 'YouTube Music';
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') return 'YouTube';
  if (host === 'deezer.com' || host === 'link.deezer.com' || host === 'deezer.page.link') return 'Deezer';
  if (host === 'music.apple.com') return 'Apple Music';
  if (host === 'soundcloud.com' || host === 'on.soundcloud.com' || host === 'm.soundcloud.com') return 'SoundCloud';
  if (host === 'tidal.com' || host === 'listen.tidal.com') return 'Tidal';
  if (/^music\.amazon\.[a-z.]+$/.test(host)) return 'Amazon Music';
  return null;
}
