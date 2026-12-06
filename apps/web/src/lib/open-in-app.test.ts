import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  androidAppInstalled,
  androidIntentUrl,
  countView,
  INSTALL_AFTER_MS,
  INSTALL_SNOOZE_MS,
  installDueIn,
  installSnoozed,
  iosSchemeUrl,
  isAppLinkPath,
  isIosSafari,
  mobilePlatform,
  OPEN_SNOOZE_MS,
  openSnoozed,
  snoozeInstall,
  snoozeOpen,
  storeUrl,
} from './open-in-app.ts';

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPHONE_INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

describe('abrir no app', () => {
  it('reconhece o aparelho e o Safari do iPhone', () => {
    assert.equal(mobilePlatform(ANDROID_CHROME), 'android');
    assert.equal(mobilePlatform(IPHONE_SAFARI), 'ios');
    assert.equal(mobilePlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), 'ios', 'iPad em modo computador');
    assert.equal(mobilePlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'), 'other');
    assert.equal(isIosSafari(IPHONE_SAFARI), true);
    assert.equal(isIosSafari(IPHONE_CHROME), false);
    assert.equal(isIosSafari(IPHONE_INSTAGRAM), false);
  });

  it('só oferece nas telas que existem no app', () => {
    for (const p of ['/eventos/place%3Aabc_1', '/bares/abc', '/locais/abc', '/u/ana.s', '/u/ana.s/', '/posts/9f', '/checkin/bar-1', '/planejar/p1', '/albuns/a1', '/now/encontro/3f2a-77']) {
      assert.equal(isAppLinkPath(p), true, p);
    }
    for (const p of ['/', '/entrar', '/configuracao', '/u', '/convite/ana', '/bares/../configuracao', '/u/a/b/c/d/e']) {
      assert.equal(isAppLinkPath(p), false, p);
    }
  });

  it('monta o link que abre o app na mesma tela, ou a loja sem o app', () => {
    const intent = androidIntentUrl('/eventos/abc?x=1');
    assert.ok(intent.startsWith('intent://eventos/abc?x=1#Intent;scheme=br.com.askout;package=br.com.askout;'));
    assert.ok(intent.includes(`S.browser_fallback_url=${encodeURIComponent('https://play.google.com/store/apps/details?id=br.com.askout')};end`));
    assert.equal(iosSchemeUrl('/u/ana.s'), 'br.com.askout://u/ana.s');
    assert.match(storeUrl('ios'), /^https:\/\/apps\.apple\.com\//);
    assert.match(storeUrl('android'), /^https:\/\/play\.google\.com\//);
  });

  it('fechar esconde por um tempo', () => {
    const s = memory();
    assert.equal(openSnoozed(s, 1000), false);
    snoozeOpen(s, 1000);
    assert.equal(openSnoozed(s, 1000 + OPEN_SNOOZE_MS - 1), true);
    assert.equal(openSnoozed(s, 1000 + OPEN_SNOOZE_MS), false);
    snoozeInstall(s, 1000);
    assert.equal(installSnoozed(s, 1000 + INSTALL_SNOOZE_MS - 1), true);
    assert.equal(installSnoozed(s, 1000 + INSTALL_SNOOZE_MS), false);
  });

  it('sugere baixar depois de navegar 3 telas e 40 segundos', () => {
    const s = memory();
    assert.equal(installDueIn(countView(s, 0), 0), undefined);
    assert.equal(installDueIn(countView(s, 5000), 5000), undefined);
    assert.equal(installDueIn(countView(s, 10_000), 10_000), INSTALL_AFTER_MS - 10_000);
    assert.equal(installDueIn(countView(s, 60_000), 60_000), 0);
  });

  it('pergunta ao Chrome do Android se o app está instalado', async () => {
    assert.equal(await androidAppInstalled({}), undefined, 'navegador sem a função');
    assert.equal(await androidAppInstalled({ getInstalledRelatedApps: async () => [{ platform: 'play', id: 'br.com.askout' }] }), true);
    assert.equal(await androidAppInstalled({ getInstalledRelatedApps: async () => [] }), false);
    assert.equal(await androidAppInstalled({ getInstalledRelatedApps: async () => { throw new Error('x'); } }), undefined);
  });
});
