import { validationError } from './errors.ts';

/**
 * Playlist do evento: quem cria (ou edita) o evento cola o link de uma playlist do Spotify, YouTube Music, Deezer, Apple
 * Music... A página do evento mostra o player do próprio serviço (quando ele oferece um) e um botão para abrir no app.
 * Nada passa pela conta de música de ninguém: é só o link público, então não depende de aprovação dos serviços.
 */
export const EVENT_PLAYLIST_URL_MAX = 500;

export const PLAYLIST_PROVIDERS = ['SPOTIFY', 'YOUTUBE_MUSIC', 'YOUTUBE', 'DEEZER', 'APPLE_MUSIC', 'SOUNDCLOUD', 'TIDAL', 'AMAZON_MUSIC'] as const;
export type PlaylistProvider = (typeof PLAYLIST_PROVIDERS)[number];

const LABELS: Record<PlaylistProvider, string> = {
  SPOTIFY: 'Spotify',
  YOUTUBE_MUSIC: 'YouTube Music',
  YOUTUBE: 'YouTube',
  DEEZER: 'Deezer',
  APPLE_MUSIC: 'Apple Music',
  SOUNDCLOUD: 'SoundCloud',
  TIDAL: 'Tidal',
  AMAZON_MUSIC: 'Amazon Music',
};

/** O que a página do evento mostra. Sem `embedUrl` (link curto, serviço sem player embutido): só o botão "Abrir". */
export interface EventPlaylistView {
  url: string;
  provider: PlaylistProvider;
  label: string;
  embedUrl: string | null;
  /** Altura do player, em px. */
  embedHeight: number;
}

function providerOf(host: string): PlaylistProvider | null {
  const h = host.toLowerCase().replace(/^www\./, '');
  if (h === 'open.spotify.com' || h === 'spotify.link' || h === 'play.spotify.com') return 'SPOTIFY';
  if (h === 'music.youtube.com') return 'YOUTUBE_MUSIC';
  if (h === 'youtube.com' || h === 'm.youtube.com' || h === 'youtu.be') return 'YOUTUBE';
  if (h === 'deezer.com' || h === 'link.deezer.com' || h === 'deezer.page.link') return 'DEEZER';
  if (h === 'music.apple.com') return 'APPLE_MUSIC';
  if (h === 'soundcloud.com' || h === 'on.soundcloud.com' || h === 'm.soundcloud.com') return 'SOUNDCLOUD';
  if (h === 'tidal.com' || h === 'listen.tidal.com') return 'TIDAL';
  if (/^music\.amazon\.[a-z.]+$/.test(h)) return 'AMAZON_MUSIC';
  return null;
}

const INVALID = 'Cole o link de uma playlist do Spotify, YouTube Music, Deezer, Apple Music, SoundCloud, Tidal ou Amazon Music';

/**
 * `event.playlistUrl` enviado pelo app. Vazio ou nulo: sem playlist. Guarda o link em https, sem usuário/senha nem
 * `#fragmento`; recusa o que não for de um serviço de música conhecido (o link vira um player dentro do app).
 */
export function parseEventPlaylistUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw validationError('Evento inválido', { playlistUrl: INVALID });
  const text = raw.trim();
  if (text === '') return null;
  if (text.length > EVENT_PLAYLIST_URL_MAX) throw validationError('Evento inválido', { playlistUrl: 'Link grande demais' });
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw validationError('Evento inválido', { playlistUrl: INVALID });
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.port !== '' || !providerOf(url.hostname)) throw validationError('Evento inválido', { playlistUrl: INVALID });
  url.protocol = 'https:';
  url.username = '';
  url.password = '';
  url.hash = '';
  return url.toString();
}

/** Player embutido de cada serviço, a partir do link guardado. */
export function eventPlaylistView(stored: string | null | undefined): EventPlaylistView | null {
  if (!stored) return null;
  let url: URL;
  try {
    url = new URL(stored);
  } catch {
    return null;
  }
  const provider = providerOf(url.hostname);
  if (!provider) return null;
  let embedUrl: string | null = null;
  let embedHeight = 152;
  const path = url.pathname;
  if (provider === 'SPOTIFY') {
    // open.spotify.com/intl-pt/playlist/ID → open.spotify.com/embed/playlist/ID
    const m = /^\/(?:intl-[a-z-]+\/)?(playlist|album|track|artist|episode|show)\/([A-Za-z0-9]+)/.exec(path);
    if (m && url.hostname !== 'spotify.link') {
      embedUrl = `https://open.spotify.com/embed/${m[1]}/${m[2]}`;
      embedHeight = m[1] === 'track' || m[1] === 'episode' ? 152 : 352;
    }
  } else if (provider === 'YOUTUBE_MUSIC' || provider === 'YOUTUBE') {
    const list = url.searchParams.get('list');
    if (list && /^[A-Za-z0-9_-]+$/.test(list)) {
      embedUrl = `https://www.youtube-nocookie.com/embed/videoseries?list=${list}`;
      embedHeight = 220;
    }
  } else if (provider === 'DEEZER') {
    // deezer.com/br/playlist/ID → widget.deezer.com/widget/auto/playlist/ID (links curtos não dá para abrir aqui)
    const m = /^\/(?:[a-z]{2}\/)?(playlist|album|track|artist)\/(\d+)/.exec(path);
    if (m && !url.hostname.includes('link')) {
      embedUrl = `https://widget.deezer.com/widget/auto/${m[1]}/${m[2]}`;
      embedHeight = m[1] === 'track' ? 152 : 352;
    }
  } else if (provider === 'APPLE_MUSIC') {
    // music.apple.com/br/playlist/nome/pl.xxx → embed.music.apple.com/br/playlist/nome/pl.xxx
    if (/^\/[a-z]{2}\/(playlist|album|song)\//.test(path)) {
      embedUrl = `https://embed.music.apple.com${path}${url.search}`;
      embedHeight = /^\/[a-z]{2}\/song\//.test(path) ? 175 : 450;
    }
  } else if (provider === 'SOUNDCLOUD') {
    if (url.hostname.replace(/^www\./, '') === 'soundcloud.com' && path.split('/').filter(Boolean).length >= 2) {
      embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com${path}`)}&visual=false`;
      embedHeight = 352;
    }
  }
  return { url: stored, provider, label: LABELS[provider], embedUrl, embedHeight };
}
