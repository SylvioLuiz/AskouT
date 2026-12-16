import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isEphemeralImage, mirrorCover } from './cover-mirror.ts';

describe('capa de link com validade', () => {
  it('reconhece só os CDNs do Instagram/Facebook', () => {
    assert.equal(isEphemeralImage('https://scontent-sea5-1.cdninstagram.com/v/x.jpg?oe=1'), true);
    assert.equal(isEphemeralImage('https://scontent.xx.fbcdn.net/a.jpg'), true);
    assert.equal(isEphemeralImage('https://images.shotgun.live/a.jpg'), false);
    assert.equal(isEphemeralImage('http://x.cdninstagram.com/a.jpg'), false);
    assert.equal(isEphemeralImage(null), false);
  });
  it('baixa imagem pequena como data URL e ignora o que não é imagem', async () => {
    const ok = (async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })) as unknown as typeof fetch;
    assert.equal(await mirrorCover('https://x.cdninstagram.com/a.jpg', ok), 'data:image/jpeg;base64,AQID');
    const html = (async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    assert.equal(await mirrorCover('https://x.cdninstagram.com/a.jpg', html), undefined);
    const gone = (async () => new Response('', { status: 403 })) as unknown as typeof fetch;
    assert.equal(await mirrorCover('https://x.cdninstagram.com/a.jpg', gone), undefined);
  });
});
