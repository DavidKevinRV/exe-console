import assert from 'node:assert/strict'
import test from 'node:test'
import { createRemote } from './remote.js'

const req = (ip) => ({ headers: { 'x-forwarded-for': ip, 'user-agent': 'ExeConsole/1' } })

test('cuenta dispositivos por IP, les pone nombre y los da de baja al cerrar', async () => {
  const run = async () => JSON.stringify({ Node: { Hostinfo: { Hostname: 'iPhone' } } })
  const remote = createRemote(null, { run })
  const [a, b, c] = [{}, {}, {}]
  const offA = remote.track(req('100.1.1.1'), a)
  remote.track(req('100.1.1.1'), b)
  remote.track(req('100.2.2.2'), c)
  await new Promise((r) => setImmediate(r))
  const list = remote.status().devices
  assert.equal(list.length, 2)
  assert.deepEqual([list[0].name, list[0].connections], ['iPhone', 2])
  offA()
  assert.equal(remote.status().devices[0].connections, 1)
})

test('salud: ok, caído por HTTP y caído por red; sin remote queda off', async () => {
  const cfg = { host: 'mac.tail.ts.net', user: 'yo' }
  const answers = [{ ok: true, status: 200 }, { ok: false, status: 403 }]
  const fetcher = async () => {
    if (!answers.length) throw new Error('ENOTFOUND')
    return answers.shift()
  }
  const remote = createRemote(cfg, { fetcher, run: async () => '' })
  remote.close()
  await new Promise((r) => setImmediate(r)) // chequeo del arranque: 200
  assert.equal(remote.status().health.state, 'ok')
  assert.equal((await remote.check()).error, 'HTTP 403')
  assert.deepEqual([(await remote.check()).state, remote.status().health.error], ['down', 'ENOTFOUND'])
  assert.equal(createRemote(null).status().health.state, 'off')
})
