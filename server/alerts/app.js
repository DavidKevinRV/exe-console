const $ = id => document.getElementById(id)
function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id
}
async function post(action, body) {
  const res = await fetch('/api/notifications/' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'No se pudo conectar con la Mac.')
  return data
}
function openNotice() {
  const ref = location.hash.slice(1)
  if (!/^[a-f0-9-]{36}$/i.test(ref)) return false
  show('notice')
  $('open').href = 'execonsole://alert?ref=' + ref
  return true
}
window.addEventListener('hashchange', openNotice)
async function start() {
  if (openNotice()) return
  if (!navigator.standalone && !matchMedia('(display-mode: standalone)').matches) return
  show('pair')
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    throw Error('Se requiere iOS 16.4 o posterior y abrir desde la pantalla de inicio.')
  }
  await navigator.serviceWorker.register('/alerts/sw.js', { scope: '/alerts/' })
  const registration = await navigator.serviceWorker.ready
  const { key } = await post('key', {})
  const bytes = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
  const current = await registration.pushManager.getSubscription()
  if (current && (await post('registered', { endpoint: current.endpoint })).linked) show('linked')
  $('again').onclick = () => show('pair')
  $('enable').disabled = false
  $('enable').onclick = async () => {
    const code = $('code').value.trim()
    if (!/^\d{8}$/.test(code)) { $('status').textContent = 'Escribe los ocho dígitos.'; return }
    $('enable').disabled = true
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw Error('Permite las notificaciones de exe Avisos en Ajustes del iPhone.')
      const existing = await registration.pushManager.getSubscription()
      if (existing && String(new Uint8Array(existing.options.applicationServerKey)) !== String(bytes)) await existing.unsubscribe()
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
      await post('subscribe', { code, subscription: subscription.toJSON() })
      $('code').value = ''
      $('status').textContent = ''
      show('linked')
    } catch (err) { $('status').textContent = err.message }
    finally { $('enable').disabled = false }
  }
}
start().catch(err => { $('status').textContent = err.message + ' Comprueba Tailscale y vuelve a abrir exe Avisos.' })
