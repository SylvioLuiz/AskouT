import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventPlaylistView, parseEventPlaylistUrl } from './event-playlist.ts';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const JPEG = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;

test('link de playlist: aceita os serviços de música e monta o player de cada um', () => {
  const view = (raw: string) => eventPlaylistView(parseEventPlaylistUrl(raw));
  const sp = view(' https://open.spotify.com/intl-pt/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc#x ');
  assert.equal(sp?.provider, 'SPOTIFY');
  assert.equal(sp?.url, 'https://open.spotify.com/intl-pt/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc');
  assert.equal(sp?.embedUrl, 'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M');
  const yt = view('music.youtube.com/playlist?list=PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM');
  assert.equal(yt?.provider, 'YOUTUBE_MUSIC');
  assert.equal(yt?.label, 'YouTube Music');
  assert.equal(yt?.embedUrl, 'https://www.youtube-nocookie.com/embed/videoseries?list=PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM');
  assert.equal(view('https://www.deezer.com/br/playlist/1313621735')?.embedUrl, 'https://widget.deezer.com/widget/auto/playlist/1313621735');
  const short = view('https://link.deezer.com/s/30AbCdE');
  assert.equal(short?.provider, 'DEEZER');
  assert.equal(short?.embedUrl, null, 'link curto: só o botão de abrir');
  assert.equal(view('https://music.apple.com/br/playlist/hits/pl.f4d106fed2bd41149aaacabb233eb5eb')?.embedUrl, 'https://embed.music.apple.com/br/playlist/hits/pl.f4d106fed2bd41149aaacabb233eb5eb');
  assert.equal(view('https://tidal.com/browse/playlist/abc')?.provider, 'TIDAL');
  assert.equal(view('https://music.amazon.com.br/playlists/B0X')?.label, 'Amazon Music');
  assert.equal(parseEventPlaylistUrl('  '), null);
  assert.equal(parseEventPlaylistUrl(null), null);
  for (const bad of ['https://example.com/playlist/1', 'javascript:alert(1)', 'https://open.spotify.com.evil.com/playlist/1', 'https://open.spotify.com:8080/playlist/1', 'x'.repeat(600)]) {
    assert.throws(() => parseEventPlaylistUrl(bad), /inválido/, bad);
  }
});

test('playlist do evento: criar, editar, manter, tirar e aparecer na página', async () => {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia');
  const ana = u['ana']!, bia = u['bia']!;
  await w.core.follows.follow(ana, bia);
  await w.core.follows.follow(bia, ana);
  const start = new Date(w.clock.now().getTime() + 24 * 3_600_000).toISOString();
  await rejectsWith(w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Festa', startsAt: start, playlistUrl: 'https://example.com/x' } }), 'VALIDATION');
  const ev = await w.core.posts.create(ana, { images: [JPEG()], event: { title: 'Festa', startsAt: start, playlistUrl: 'https://open.spotify.com/playlist/abc123' } });
  assert.equal(ev.event?.playlistUrl, 'https://open.spotify.com/playlist/abc123');
  const page = await w.core.eventPages.get(bia, ev.id);
  assert.equal(page.playlist?.embedUrl, 'https://open.spotify.com/embed/playlist/abc123');

  const kept = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start } });
  assert.equal(kept.event?.playlistUrl, 'https://open.spotify.com/playlist/abc123', 'sem o campo, mantém');
  const changed = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start, playlistUrl: 'https://www.deezer.com/playlist/42' } });
  assert.equal((await w.core.eventPages.get(bia, changed.id)).playlist?.provider, 'DEEZER');
  const cleared = await w.core.posts.update(ana, ev.id, { event: { title: 'Festa!', startsAt: start, playlistUrl: '' } });
  assert.equal(cleared.event?.playlistUrl, null);
  assert.equal((await w.core.eventPages.get(bia, ev.id)).playlist, null);
});
