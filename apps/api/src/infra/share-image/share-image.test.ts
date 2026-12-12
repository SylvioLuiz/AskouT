import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import sharp from 'sharp';
import { brandShareImage, composeShareImage, fetchCover, SHARE_HEIGHT, SHARE_WIDTH, ShareImageCache } from './share-image.ts';

const poster = (width: number, height: number, format: 'jpeg' | 'webp' | 'png' = 'jpeg') =>
  sharp({ create: { width, height, channels: 3, background: '#c0392b' } })[format]().toBuffer();

test('a prévia sai em JPEG 1200×630, leve, para cartaz em pé, quadrado e largo, e em WebP/PNG', async () => {
  for (const [w, h, f] of [[1080, 1350, 'jpeg'], [1080, 1080, 'webp'], [1920, 1080, 'png'], [300, 900, 'jpeg']] as const) {
    const out = await composeShareImage(await poster(w, h, f));
    const meta = await sharp(out).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, SHARE_WIDTH);
    assert.equal(meta.height, SHARE_HEIGHT);
    assert.ok(out.length < 300 * 1024, `${w}x${h}: ${out.length} bytes`);
  }
});

test('o que não é imagem é recusado; o cartão da marca sai no tamanho certo', async () => {
  await assert.rejects(composeShareImage(Buffer.from('<html>oi</html>')));
  const meta = await sharp(await brandShareImage()).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', SHARE_WIDTH, SHARE_HEIGHT]);
});

test('capa da própria API vem pela porta local; endereço de fora sem https ou numérico é recusado', async () => {
  const img = await poster(40, 40);
  const server = http.createServer((req, res) => {
    if (req.url === '/posts/images/abc') {
      res.writeHead(200, { 'content-type': 'image/jpeg' }).end(img);
    } else if (req.url === '/interno') {
      res.writeHead(302, { location: 'http://10.0.0.1/segredo' }).end();
    } else {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    assert.deepEqual(await fetchCover('/posts/images/abc', port), img);
    assert.equal(await fetchCover('/pagina', port), undefined);
    assert.equal(await fetchCover('/interno', port), undefined);
    assert.equal(await fetchCover(`http://127.0.0.1:${port}/posts/images/abc`, port), undefined);
    assert.equal(await fetchCover('https://127.0.0.1/x.jpg', port), undefined);
    assert.equal(await fetchCover('https://[::1]/x.jpg', port), undefined);
    assert.equal(await fetchCover('//evil.example/x.jpg', port), undefined);
  } finally {
    server.close();
  }
});

test('a memória das prévias expira e guarda só as últimas', () => {
  const cache = new ShareImageCache(2, 1000);
  cache.set('a', Buffer.from('a'), 0);
  cache.set('b', Buffer.from('b'), 0);
  cache.set('c', Buffer.from('c'), 0);
  assert.equal(cache.get('a', 10), undefined);
  assert.equal(cache.get('c', 10)?.toString(), 'c');
  assert.equal(cache.get('c', 2000), undefined);
});
