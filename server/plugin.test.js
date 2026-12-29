import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allowed, repoDir, settingsPatch, soundFile } from './plugin.js'

const req = (host, origin) => ({ headers: { host, ...(origin ? { origin } : {}) } })

test('solo la propia página en loopback puede escribir o abrir una terminal', () => {
  assert.equal(allowed(req('127.0.0.1:5199', 'http://127.0.0.1:5199'), { needOrigin: true }), true)
  assert.equal(allowed(req('localhost:5199', 'http://localhost:5199'), { needOrigin: true }), true)
  // otra web abierta en el navegador
  assert.equal(allowed(req('127.0.0.1:5199', 'https://evil.example'), { needOrigin: true }), false)
  // otro puerto local no es esta consola
  assert.equal(allowed(req('127.0.0.1:5199', 'http://127.0.0.1:3000'), { needOrigin: true }), false)
  // sin Origin no se escribe
  assert.equal(allowed(req('127.0.0.1:5199'), { needOrigin: true }), false)
  assert.equal(allowed(req('127.0.0.1:5199'), { needOrigin: false }), true)
  // DNS rebinding: el Host no es loopback
  assert.equal(allowed(req('evil.example:5199', 'http://evil.example:5199'), { needOrigin: true }), false)
  assert.equal(allowed(req('127.0.0.1:5199', 'no-es-url'), { needOrigin: true }), false)
})

test('solo se agregan carpetas que existen, con ruta absoluta o ~', () => {
  assert.equal(repoDir('/tmp/'), '/tmp')
  assert.ok(repoDir('~').startsWith('/'))
  for (const bad of ['', 'relativa', '/no/existe', import.meta.filename]) assert.throws(() => repoDir(bad))
})

test('por tailscale serve solo entra tu cuenta, desde la app de iOS o la página de ese host', () => {
  const remote = { host: 'mac.tail.ts.net', user: 'yo@x.com' }
  const ts = (login, origin, host = 'mac.tail.ts.net') =>
    ({ headers: { host, 'tailscale-user-login': login, ...(origin ? { origin } : {}) } })
  assert.equal(allowed(ts('yo@x.com'), { needOrigin: true, remote }), true) // app nativa: sin Origin
  assert.equal(allowed(ts('yo@x.com', 'https://mac.tail.ts.net'), { needOrigin: true, remote }), true)
  assert.equal(allowed(ts('otro@x.com'), { needOrigin: true, remote }), false)
  assert.equal(allowed(ts('yo@x.com', 'https://evil.example'), { needOrigin: true, remote }), false)
  // aunque el proxy reescriba el Host a loopback, la identidad manda
  assert.equal(allowed(ts('otro@x.com', undefined, '127.0.0.1:5199'), { needOrigin: true, remote }), false)
  // sin config remota, Tailscale no abre nada
  assert.equal(allowed(ts('yo@x.com'), { needOrigin: true }), false)
  // proxy sin identidad (Funnel) con Origin falsificado
  const funnel = { headers: { host: '127.0.0.1:5199', origin: 'http://127.0.0.1:5199', 'x-forwarded-for': '1.2.3.4' } }
  assert.equal(allowed(funnel, { needOrigin: true, remote }), false)
})

test('settings solo acepta agentes con nombre y comando válidos y un umbral razonable', () => {
  assert.deepEqual(settingsPatch({ agents: { shell: ['zsh', '-l'] }, relayAt: 200_000 }), { agents: { shell: ['zsh', '-l'] }, relayAt: 200_000 })
  assert.deepEqual(settingsPatch({}), {})
  for (const bad of [
    { agents: { chat: ['x'] } }, // reservado para el chat del SDK
    { agents: { 'Mal Nombre': ['x'] } },
    { agents: { a: [] } },
    { agents: { a: [''] } },
    { agents: { a: 'zsh' } },
    { agents: ['zsh'] },
    { relayAt: 10 },
    { relayAt: '300000' },
    { sound: 'beep' },
  ]) assert.throws(() => settingsPatch(bad))
  assert.deepEqual(settingsPatch({ sound: 'walnut' }), { sound: 'walnut' })
  assert.deepEqual(settingsPatch({ sound: null }), { sound: null })
})

test('cada aviso suena con el archivo de su evento y sin perfil no suena', () => {
  assert.equal(soundFile('walnut', 'question'), 'walnut-input.mp3')
  assert.equal(soundFile('terminal', 'finished'), 'terminal-done.mp3')
  assert.equal(soundFile('terminal', 'blocked'), 'terminal-blocked.mp3')
  assert.equal(soundFile('walnut', 'subagent'), null)
  assert.equal(soundFile(null, 'question'), null)
  assert.equal(soundFile('../x', 'question'), null)
})
