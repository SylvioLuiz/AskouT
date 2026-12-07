import assert from 'node:assert/strict';
import { it } from 'node:test';
import { playlistServiceName } from './playlist.ts';

it('reconhece o serviço do link da playlist', () => {
  assert.equal(playlistServiceName('https://open.spotify.com/playlist/abc'), 'Spotify');
  assert.equal(playlistServiceName('music.youtube.com/playlist?list=PL1'), 'YouTube Music');
  assert.equal(playlistServiceName('https://www.deezer.com/br/playlist/1'), 'Deezer');
  assert.equal(playlistServiceName('https://music.apple.com/br/playlist/x/pl.1'), 'Apple Music');
  assert.equal(playlistServiceName('https://example.com/x'), null);
  assert.equal(playlistServiceName('  '), null);
});
