/* Service worker do AskouT: só recebe avisos (Web Push) e abre o app ao tocar. Não guarda páginas em cache. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Só o caminho da tela ("/conversas/1"), sem domínio, `?` e `#`. */
const pathOf = (u) => String(u || '').replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] || '/';

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title !== '' ? data.title : 'AskouT';
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Com o app aberto, avisa as abas para atualizarem na hora (lista de conversas, sino...).
      for (const w of windows) w.postMessage({ type: 'askout:push', url });
      // Conversa ativa, como no WhatsApp Web: quem está com essa conversa aberta e olhando a aba não recebe aviso.
      const watching = windows.some((w) => w.focused && w.visibilityState === 'visible' && pathOf(w.url) === pathOf(url));
      if (watching) return;
      await self.registration.showNotification(title, {
        body: typeof data.body === 'string' ? data.body : '',
        tag: typeof data.tag === 'string' ? data.tag : undefined,
        icon: '/favicon.svg',
        badge: '/favicon.svg',
        data: { url },
        // A pessoa escolheu "Sem som" para esse tipo de aviso (o navegador não deixa trocar o som, só calar).
        silent: data.silent === true,
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && typeof event.notification.data.url === 'string' ? event.notification.data.url : '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows[0];
      if (open) {
        await open.focus();
        open.postMessage({ type: 'askout:navigate', url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
