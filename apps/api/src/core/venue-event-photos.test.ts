import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rejectsWith } from './testing/helpers.ts';
import { makeWorld } from './testing/world.ts';

const HOUR = 3_600_000;
const JPEG = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10, 1)]).toString('base64')}`;
/** Uma imagem diferente a cada chamada (a mesma imagem não entra duas vezes no álbum). */
let jpegs = 0;
const newJpeg = () => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(String(++jpegs).padStart(10, '0'))]).toString('base64')}`;

/** Bar do Zé com um evento que já começou; Bia e Caio foram, e o álbum abriu. */
async function setup() {
  const w = makeWorld();
  const u = await w.signUpMany('ana', 'bia', 'caio');
  const ana = u['ana']!, bia = u['bia']!, caio = u['caio']!;
  await w.places.createVenue({ id: 'v1', name: 'Bar do Zé', address: 'Rua A', category: 'bar', lat: -23.58, lng: -46.65, isSample: true });
  const t0 = w.clock.now().getTime();
  await w.places.createEvent({ id: 'e1', venueId: 'v1', title: 'Noite de samba', description: null, kind: 'SHOW', isFree: true, imageUrl: null, tags: [], startsAt: new Date(t0 + HOUR), endsAt: new Date(t0 + 6 * HOUR), isSample: true });
  await w.core.eventPages.go(bia, 'e1');
  await w.core.eventPages.go(caio, 'e1');
  w.clock.tick(2 * HOUR);
  await w.core.albums.syncEvents();
  const albumId = (await w.core.albums.list(bia))[0]!.id;
  return { w, ana, bia, caio, albumId };
}

test('fotos do local, aba "Dos eventos": só entra o que a pessoa deixou público (privado é o padrão)', async () => {
  const { w, ana, bia, caio, albumId } = await setup();
  const privada = await w.core.albums.addPhoto(bia, albumId, newJpeg());
  assert.equal(privada.isPublic, false, 'privada por padrão');
  const publica = await w.core.albums.addPhoto(caio, albumId, newJpeg(), true);
  assert.equal(publica.isPublic, true);
  // Uma publicação pública no feed do evento e uma privada.
  await w.feed.createPost({ id: 'p-pub', target: { type: 'PLACE_EVENT', id: 'e1' }, authorId: bia, kind: 'POST', body: null, status: 'PUBLISHED', asVenue: false, isPublic: true, createdAt: w.clock.now(), reviewedAt: null }, [{ id: 'img-pub', mime: 'image/jpeg', data: new Uint8Array([1]) }]);
  await w.feed.createPost({ id: 'p-priv', target: { type: 'PLACE_EVENT', id: 'e1' }, authorId: bia, kind: 'POST', body: null, status: 'PUBLISHED', asVenue: false, createdAt: w.clock.now(), reviewedAt: null }, [{ id: 'img-priv', mime: 'image/jpeg', data: new Uint8Array([1]) }]);

  const page = await w.core.venueEventPhotos.list(ana, 'v1');
  assert.deepEqual(page.items.map((i) => i.id).sort(), [`album:${publica.id}`, 'feed:img-pub'].sort());
  assert.equal(page.items[0]!.event.title, 'Noite de samba');
  assert.equal(page.hasMore, false);

  // A foto pública do álbum sai sem login; a privada não.
  assert.ok(await w.core.albums.publicPhotoMedia(publica.id));
  assert.equal(await w.core.albums.publicPhotoMedia(privada.id), undefined);

  // Quem enviou muda de ideia: volta a ser só lembrança de quem foi.
  await w.core.albums.setPhotoPublic(caio, albumId, publica.id, false);
  await rejectsWith(w.core.albums.setPhotoPublic(bia, albumId, publica.id, true), 'NOT_FOUND');
  assert.deepEqual((await w.core.venueEventPhotos.list(ana, 'v1')).items.map((i) => i.id), ['feed:img-pub']);
  assert.equal(await w.core.albums.publicPhotoMedia(publica.id), undefined);

  // Quem tem bloqueio com o autor não vê.
  await w.core.blocks.block(ana, bia);
  assert.deepEqual((await w.core.venueEventPhotos.list(ana, 'v1')).items, []);
  await rejectsWith(w.core.venueEventPhotos.list(ana, 'nao-existe'), 'NOT_FOUND');
});

test('álbum de encontro do NOW ou de evento de pessoa não fica público', async () => {
  const { w, bia, albumId } = await setup();
  const album = (await w.albums.find(albumId))!;
  await w.albums.ensure({ ...album, id: 'a2', kind: 'FLASH', refId: 'convite-1' });
  await w.albums.addMembers('a2', [bia], w.clock.now());
  const photo = await w.core.albums.addPhoto(bia, 'a2', newJpeg(), true);
  assert.equal(photo.isPublic, false, 'pedido de público ignorado fora de evento de local');
  await rejectsWith(w.core.albums.setPhotoPublic(bia, 'a2', photo.id, true), 'VALIDATION');
});
