import { changes } from './notifications.js'

// No emitir avisos por estados preexistentes, errores de lectura o respuestas fuera de orden.
export function monitorFlow({ repos, flow, notifications }) {
  const previous = new Map(), running = new Set(), again = new Set()
  async function inspect(repo) {
    if (!notifications.active()) { previous.clear(); return }
    if (running.has(repo)) { again.add(repo); return }
    running.add(repo)
    try {
      const list = await flow(repo, 'list')
      if (!list.ok) return
      const current = JSON.parse(list.stdout)
      if (!Array.isArray(current)) return
      const before = previous.get(repo)
      previous.set(repo, current)
      if (before) for (const change of changes(before, current)) notifications.notify({ ...change, repo })
    } catch { /* conservar la última lectura válida */ }
    finally {
      running.delete(repo)
      if (again.delete(repo)) void inspect(repo)
    }
  }
  function scan() {
    const current = new Set(repos())
    for (const repo of previous.keys()) if (!current.has(repo)) previous.delete(repo)
    for (const repo of current) void inspect(repo)
  }
  return { inspect, scan }
}
