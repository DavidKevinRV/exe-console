import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { WebSocketServer } from 'ws'

const dir = mkdtempSync(join(tmpdir(), 'chat-reconnect-'))
const binary = join(dir, 'test')
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
try {
  await once(server, 'listening')
  execFileSync('swiftc', ['-default-isolation', 'MainActor', 'ios/ExeConsole/API.swift',
    'ios/Shared/ChatTitle.swift', 'ios/ExeConsole/Chat/ChatModel.swift',
    'ios/ExeConsole/Terminal/TerminalConnection.swift', 'ios/Tests/ChatReconnectTest.swift', '-o', binary], { stdio: 'inherit' })
  let count = 0
  let terminals = 0
  server.on('connection', (socket, request) => {
    if (request.url === '/pty/test') {
      terminals++
      if (terminals === 2) return socket.terminate()
      socket.send('buffer-' + terminals)
      socket.send(' delta')
      if (terminals === 3) setTimeout(() => socket.terminate(), 300)
      return
    }
    const text = String(++count)
    socket.send(JSON.stringify({ t: 'snapshot', alive: true, items: [{ id: 'm', kind: 'assistant', text }] }))
    if (count > 1) setTimeout(() => socket.terminate(), 300)
  })
  const child = spawn(binary, ['http://127.0.0.1:' + server.address().port], { stdio: 'inherit' })
  const [code] = await once(child, 'exit')
  assert.equal(code, 0)
  assert.equal(count, 3)
  assert.equal(terminals, 3)
  console.log('Reconexión y cancelación verificadas')
} finally {
  server.close()
  rmSync(dir, { recursive: true, force: true })
}
