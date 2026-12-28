// Dispositivos remotos (iPhone/iPad por `tailscale serve`) y salud del acceso remoto.
// Un dispositivo cuenta como conectado mientras tenga abierto el SSE de /api/events.
import { execFile } from 'node:child_process'

const TAILSCALE = '/usr/local/bin/tailscale'
const CHECK_EVERY = 60_000

const tailscale = (...args) =>
  new Promise((resolve, reject) =>
    execFile(TAILSCALE, args, { timeout: 15_000 }, (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout))),
  )

/** IP de la tailnet que pone `tailscale serve` en X-Forwarded-For; sin ella, el user-agent. */
export const deviceKey = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || `ua:${req.headers['user-agent'] ?? '?'}`

/** remote = { host, user } de config.json o null. onChange avisa a las páginas (evento SSE). */
export function createRemote(remote, { onChange = () => {}, run = tailscale, fetcher = fetch } = {}) {
  const streams = new Map() // respuesta SSE -> { key, since }
  const names = new Map() // ip -> nombre del dispositivo en la tailnet
  let health = { state: remote ? 'unknown' : 'off', at: null, error: null }

  async function name(key) {
    if (key.startsWith('ua:') || names.has(key)) return
    names.set(key, null)
    try {
      const { Node } = JSON.parse(await run('whois', '--json', key))
      names.set(key, Node?.Hostinfo?.Hostname || Node?.Name?.split('.')[0] || null)
      onChange()
    } catch {} // sin nombre se muestra la IP
  }

  /** Registra un SSE que llegó por Tailscale; devuelve la función que lo da de baja. */
  function track(req, res) {
    const key = deviceKey(req)
    streams.set(res, { key, agent: req.headers['user-agent'] ?? '', since: new Date().toISOString() })
    name(key)
    onChange()
    return () => streams.delete(res) && onChange()
  }

  /** Un dispositivo por IP aunque tenga varias conexiones abiertas. */
  function devices() {
    const byKey = new Map()
    for (const s of streams.values()) {
      const seen = byKey.get(s.key)
      if (seen) seen.connections++
      else byKey.set(s.key, { id: s.key, name: names.get(s.key) ?? null, agent: s.agent, since: s.since, connections: 1 })
    }
    return [...byKey.values()]
  }

  /** Mismo camino que el iPhone: Mac -> Tailscale Serve -> consola. */
  async function check() {
    if (!remote) return health
    let next
    try {
      const res = await fetcher(`https://${remote.host}/api/health`, { signal: AbortSignal.timeout(10_000) })
      next = res.ok ? { state: 'ok', error: null } : { state: 'down', error: `HTTP ${res.status}` }
    } catch (e) {
      next = { state: 'down', error: String(e.cause?.message ?? e.message) }
    }
    const changed = next.state !== health.state || next.error !== health.error
    health = { ...next, at: new Date().toISOString() }
    if (changed) onChange()
    return health
  }

  async function off() {
    await run('serve', '--https=443', 'off')
    return check()
  }

  const timer = remote ? setInterval(check, CHECK_EVERY) : null
  timer?.unref()
  if (remote) check()

  return {
    track,
    check,
    off,
    status: () => ({ remote, health, devices: devices() }),
    close: () => clearInterval(timer),
  }
}
