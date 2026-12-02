/* ChezaDM Service Worker Push & Notification Click Handler */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'ChezaDM', body: event.data.text() || 'New message' };
  }

  const title = payload.title || 'ChezaDM';
  const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/')
      ? payload.url
      : roomId
        ? `/?room=${encodeURIComponent(roomId)}`
        : '/';

  const options = {
    body: payload.body || 'You have a new message',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: roomId ? `chezadm-room-${roomId}` : 'chezadm-message',
    renotify: true,
    data: {
      roomId,
      messageId: payload.messageId || '',
      url: targetUrl,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const roomId = typeof data.roomId === 'string' ? data.roomId : '';
  const targetUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : roomId
        ? `/?room=${encodeURIComponent(roomId)}`
        : '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            return client.focus().then((focused) => {
              if (focused && roomId) {
                focused.postMessage({ type: 'OPEN_ROOM', roomId });
              }
              return focused;
            });
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
