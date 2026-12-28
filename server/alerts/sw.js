self.addEventListener('push', event => {
  const { title, body, ref } = event.data.json()
  event.waitUntil(self.registration.showNotification(title, { body, data: { ref }, icon: '/alerts/icon.png' }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const ref = event.notification.data?.ref
  const url = new URL('/alerts/', self.location.origin)
  if (ref) url.hash = ref
  event.waitUntil(self.clients.openWindow(url.href))
})
