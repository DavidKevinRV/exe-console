import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import webpush from 'web-push'
import { changes, createNotifications, defaults } from './notifications.js'
import { monitorFlow } from './notificationFlow.js'

const device = randomUUID()
const prefs = { ...defaults, enabled: true }
const subscription = {
  endpoint: 'https://web.push.apple.com/test-only',
  keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: Buffer.alloc(16).toString('base64url') },
}
const event = { type: 'chat', repo: '/tmp/proyecto', id: 'chat-1', kind: 'question', detail: 'Privado' }
function setup(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'exe-push-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sent = []
  let time = 0
  const config = { dir, subject: 'https://localhost/alerts/', now: () => time,
    send: async (sub, raw, opts) => {
      // Construye el paquete cifrado real sin abrir conexiones a Apple.
      const packet = webpush.generateRequestDetails(sub, raw, opts)
      assert.equal(packet.headers['Content-Encoding'], 'aes128gcm')
      sent.push(JSON.parse(raw))
    } }
  const service = createNotifications(config)
  const call = (action, args) => service.handle(action, { device, ...args })
  const pair = async () => {
    await call('preferences', { preferences: prefs })
    const { code } = await call('code')
    await call('key')
    await call('subscribe', { code, subscription })
    return code
  }
  return { call, pair, service, sent, config, advance: ms => time += ms }
}

test('suscripción de Apple con código de un uso, revocación, caducidad y permisos de archivo', async t => {
  const { call, pair, config, advance } = setup(t)
  const code = await pair()
  await assert.rejects(call('subscribe', { subscription, code }))
  const another = await call('code')
  await assert.rejects(call('subscribe', { ...another, subscription: { ...subscription, endpoint: 'https://localhost/private' } }))
  advance(601000)
  await assert.rejects(call('subscribe', { ...another, subscription }))
  assert.equal(statSync(path.join(config.dir, 'push.json')).mode & 0o777, 0o600)
  assert.equal(createNotifications(config).active(), true)
  await call('unlink')
  assert.equal(createNotifications(config).active(), false)
})

test('privacidad, categorías, silencio por chat, vencimiento y enlaces por dispositivo', async t => {
  const { call, pair, service, sent, advance } = setup(t)
  await pair()
  service.notify(event)
  assert.equal(sent.length, 1)
  assert.doesNotMatch(JSON.stringify(sent), /Privado|proyecto|chat-1/)
  const ref = sent[0].ref
  await assert.rejects(call('resolve', { ref, device: randomUUID() }))
  assert.equal((await call('resolve', { ref })).id, event.id)
  await call('preferences', { preferences: { ...prefs, preview: true, error: false } })
  await call('focus', { id: event.id, token: '1' })
  service.notify(event)
  service.notify({ ...event, id: 'chat-2', kind: 'error' })
  service.notify({ ...event, id: 'chat-2' })
  assert.equal(sent.length, 2)
  assert.match(sent[1].body, /Privado/)
  advance(36000)
  service.notify(event)
  assert.equal(sent.length, 3)
  await call('test')
  assert.equal(sent.length, 4)
  await call('preferences', { preferences: defaults })
  service.notify(event)
  assert.equal(sent.length, 4)
  advance(86400000)
  await assert.rejects(call('resolve', { ref }))
})

test('un endpoint expirado se desvincula', async t => {
  const { config, pair } = setup(t)
  await pair()
  const service = createNotifications({ ...config, send: async () => { throw { statusCode: 410 } } })
  await assert.rejects(service.handle('test', { device }))
  assert.equal(service.active(), false)
})

test('PRDs sin duplicados, ni tareas rápidas ni avisos al iniciar', async () => {
  const sent = []
  let feature = { feature: 'f', mode: 'prd', state: 'prd_ready', phases: [] }
  const monitor = monitorFlow({ repos: () => ['/test'], flow: async () => ({ ok: true, stdout: JSON.stringify([feature]) }),
    notifications: { active: () => true, notify: e => sent.push(e.kind) } })
  await monitor.inspect('/test')
  assert.deepEqual(sent, [])
  feature = { ...feature, state: 'in_progress', phases: [{ id:'1', state:'blocked' }] }
  await monitor.inspect('/test')
  await monitor.inspect('/test')
  feature.phases[0].state = 'completed'
  await monitor.inspect('/test')
  feature.state = 'done'
  await monitor.inspect('/test')
  assert.deepEqual(sent, ['blocked','phase','done'])
  assert.deepEqual(changes([], [{ ...feature, mode: 'quick' }]), [])
  assert.equal(changes([], [{ ...feature, state: 'prd_ready', phases: [] }])[0].kind, 'review')
})
