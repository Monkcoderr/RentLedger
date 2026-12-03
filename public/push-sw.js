self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { title: 'FlatLedger', body: event.data ? event.data.text() : '' }
  }

  const title = payload.title || 'FlatLedger'
  const actions = Array.isArray(payload.actions) ? payload.actions.slice(0, 2) : []
  const tag = payload.tag || 'flatledger-general'

  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || '',
    tag,
    icon: '/flatledger-192.png',
    badge: '/badge-72.png',
    actions,
    data: { url: payload.url || '/' },
    vibrate: [140, 60, 140],
    renotify: true,
    timestamp: Number.isFinite(payload.timestamp) ? payload.timestamp : Date.now(),
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  if (event.action === 'dismiss') return

  const targetUrl = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if ('focus' in client) {
        await client.navigate(targetUrl)
        return client.focus()
      }
    }
    return self.clients.openWindow(targetUrl)
  })())
})
