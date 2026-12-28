import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import webpush from 'web-push'

export const defaults = {
  enabled: false, question: true, permission: true, finished: true, error: true, subagent: false,
  review: true, phase: false, done: true, blocked: true, muteOpen: true, preview: false,
}
const titles = {
  question: 'Claude tiene una pregunta', permission: 'Claude necesita permiso',
  finished: 'Turno completado', error: 'Error en el chat', subagent: 'Subagente terminado',
  review: 'PRD listo para revisar', phase: 'Fase completada', done: 'PRD completado',
  blocked: 'PRD bloqueado', test: 'Notificaciones activadas',
}

export function changes(before, after) {
  const events = []
  const old = new Map(before.map(f => [f.feature, f]))
  for (const f of after) {
    if (f.mode !== 'prd') continue
    const prev = old.get(f.feature)
    const add = (kind, detail) => events.push({ kind, id: f.feature, detail, type: 'prd' })
    if (prev?.state !== f.state && f.state === 'prd_ready') add('review')
    if (prev?.state !== f.state && f.state === 'done') add('done')
    for (const p of f.phases ?? []) {
      const last = prev?.phases?.find(x => x.id === p.id)?.state
      if (last === p.state) continue
      const detail = 'Fase ' + p.id + ' · ' + p.title
      if (p.state === 'completed' && f.state !== 'done') add('phase', detail)
      if (['blocked', 'escalated'].includes(p.state) && !['blocked','escalated'].includes(last)) add('blocked', detail)
    }
  }
  return events
}

// Los endpoints llegan del navegador. Nunca enviar peticiones a direcciones arbitrarias.
function appleSubscription(sub) {
  const url = new URL(sub.endpoint)
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !(url.hostname === 'push.apple.com' || url.hostname.endsWith('.push.apple.com')) ||
      typeof sub.keys?.auth !== 'string' || typeof sub.keys?.p256dh !== 'string' ||
      Buffer.from(sub.keys.auth, 'base64url').length !== 16 || Buffer.from(sub.keys.p256dh, 'base64url').length !== 65)
    throw Error('Se requiere una suscripción Web Push de Apple.')
  return { endpoint: url.href, keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh } }
}

export function createNotifications({ dir, subject, send = webpush.sendNotification, now = Date.now }) {
  const file = path.join(dir, 'push.json')
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { devices: {} }
  const save = () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  }
  let invalidCodes = 0, resetAt = 0
  const pins = new Map(), visible = new Map(), links = new Map()
  const expire = map => {
    for (const [key, value] of map) if (value.until <= now()) map.delete(key)
  }
  const active = () => Object.values(state.devices).some(d => d.subscription && d.prefs.enabled)
  async function deliver(device, event) {
    const d = state.devices[device]
    const { prefs, subscription } = d
    if (!subscription || !prefs.enabled) return
    const { kind, repo, type, id, detail } = event
    const open = visible.get(device)
    if (kind !== 'test' && (!prefs[kind] ||
        (type === 'chat' && prefs.muteOpen && open?.id === id && open.until > now()))) return
    const ref = randomUUID()
    expire(links)
    if (type) links.set(ref, { device, type, repo, id, until: now() + 86400000 })
    const body = kind === 'test' ? 'Tu Mac puede enviar avisos a este iPhone.' :
      prefs.preview ? [path.basename(repo), id, detail].filter(Boolean).join(' · ').slice(0, 200) : 'Abre exe para ver los detalles.'
    try {
      await send(subscription, JSON.stringify({ title: titles[kind], body, ref: type ? ref : null }), {
        vapidDetails: { subject, ...state.keys }, TTL: 3600, timeout: 10000,
        urgency: ['question', 'permission', 'blocked'].includes(kind) ? 'high' : 'normal',
      })
    } catch (err) {
      links.delete(ref)
      if ([404,410].includes(err.statusCode) && d.subscription === subscription) {
        delete d.subscription
        save()
      }
      throw Error('Apple no aceptó el aviso' + (err.statusCode ? ' (' + err.statusCode + ')' : '') + '. Revisa la vinculación.')
    }
  }
  function notify(event) {
    for (const device of Object.keys(state.devices)) {
      deliver(device, event).catch(err => console.warn('[push]', err.message))
    }
  }
  async function handle(action, body) {
    expire(pins)
    if (action === 'key') {
      if (!state.keys) { state.keys = webpush.generateVAPIDKeys(); save() }
      return { key: state.keys.publicKey }
    }
    if (action === 'subscribe') {
      if (now() >= resetAt) { invalidCodes = 0; resetAt = now() + 60000 }
      if (invalidCodes >= 8) throw Error('Demasiados intentos. Espera un minuto.')
      const pin = pins.get(body.code)
      if (!pin || !state.keys) {
        invalidCodes++
        throw Error('Código incorrecto o caducado. Genera otro desde Ajustes.')
      }
      const subscription = appleSubscription(body.subscription)
      pins.delete(body.code)
      for (const d of Object.values(state.devices)) {
        if (d.subscription?.endpoint === subscription.endpoint) delete d.subscription
      }
      state.devices[pin.device].subscription = subscription
      save()
      return { ok: true }
    }
    if (action === 'registered') {
      return { linked: Object.values(state.devices).some(d => d.subscription && d.subscription.endpoint === body.endpoint) }
    }
    const device = body.device
    if (typeof device !== 'string' || !/^[0-9a-f-]{36}$/i.test(device)) throw Error('Falta la identificación del dispositivo.')
    const d = state.devices[device] ?? { prefs: { ...defaults } }
    const info = () => ({ preferences: d.prefs, linked: !!d.subscription })
    switch (action) {
      case 'status': return info()
      case 'preferences':
        for (const key of Object.keys(defaults)) {
          if (typeof body.preferences?.[key] !== 'boolean') throw Error('Preferencias incompletas.')
        }
        d.prefs = Object.fromEntries(Object.keys(defaults).map(k => [k, body.preferences[k]]))
        if (!d.prefs.enabled) {
          visible.delete(device)
          for (const [code, pin] of pins) if (pin.device === device) pins.delete(code)
        }
        state.devices[device] = d
        save()
        return info()
      case 'code': {
        if (!d.prefs.enabled) throw Error('Activa las notificaciones primero.')
        for (const [code, pin] of pins) if (pin.device === device) pins.delete(code)
        let code
        do { code = String(randomInt(10000000, 100000000)) } while (pins.has(code))
        pins.set(code, { device, until: now() + 600000 })
        return { code }
      }
      case 'test':
        if (!d.subscription || !d.prefs.enabled) throw Error('Activa y vincula los avisos primero.')
        await deliver(device, { kind: 'test' })
        return info()
      case 'unlink':
        for (const [code, pin] of pins) if (pin.device === device) pins.delete(code)
        delete d.subscription
        visible.delete(device)
        save()
        return info()
      case 'focus':
        if (body.id && d.subscription) visible.set(device, { id: body.id, until: now() + 35000, token: body.token })
        else if (visible.get(device)?.token === body.token) visible.delete(device)
        return {}
      case 'resolve': {
        expire(links)
        const target = links.get(body.ref)
        if (!target || target.device !== device) throw Error('El aviso caducó. Abre el proyecto desde la lista.')
        return { type: target.type, repo: target.repo, id: target.id }
      }
      default: throw Error('Acción desconocida.')
    }
  }
  return { notify, handle, active }
}
