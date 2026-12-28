// PRs abiertos de un repo y sus stacks, leídos con `gh` (solo lectura); y las ramas locales para cambiar de una a otra.
import { execFile } from 'node:child_process'

const FIELDS = 'number,title,url,headRefName,baseRefName,isDraft,reviewDecision,mergeable,statusCheckRollup,author'
const TTL = 45_000 // la lista de PRs se reusa este tiempo; la rama se lee siempre
const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'])

const sh = (cmd, args, cwd) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { cwd, timeout: 20_000, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout),
    ),
  )

/** CheckRun trae status/conclusion; StatusContext trae state. */
export function checks(rollup = []) {
  let state = rollup.length ? 'ok' : 'none'
  for (const c of rollup) {
    if (FAILED.has(c.conclusion) || FAILED.has(c.state)) return 'failed'
    if ((c.status && c.status !== 'COMPLETED') || ['PENDING', 'EXPECTED'].includes(c.state)) state = 'pending'
  }
  return state
}

/** Un stack va de la base (la que apunta a una rama sin PR, p. ej. devel) hacia arriba; un PR suelto es un stack de 1. */
export function stacks(prs) {
  const byHead = new Map(prs.map((p) => [p.head, p]))
  const children = new Map()
  for (const p of prs) if (byHead.has(p.base)) children.set(p.base, [...(children.get(p.base) ?? []), p])
  const byNumber = (a, b) => a.number - b.number
  const seen = new Set()
  const walk = (p, depth, out) => {
    if (seen.has(p.number)) return out
    seen.add(p.number)
    out.push({ ...p, depth })
    for (const child of (children.get(p.head) ?? []).sort(byNumber)) walk(child, depth + 1, out)
    return out
  }
  return prs.filter((p) => !byHead.has(p.base)).sort(byNumber).map((root) => walk(root, 0, []))
}

export function createGithub({ run = sh } = {}) {
  const cache = new Map() // repo -> { at, list: Promise }
  let me = null // login de GitHub de quien usa la consola; se pide una vez

  function login() {
    me ??= run('gh', ['api', 'user', '--jq', '.login']).then((out) => out.trim())
    me.catch(() => (me = null)) // un error no se queda en caché
    return me
  }

  function list(repo, fresh) {
    const hit = cache.get(repo)
    if (hit && !fresh && Date.now() - hit.at < TTL) return hit.list
    const pending = run('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', FIELDS], repo).then((raw) =>
      JSON.parse(raw).map((p) => ({
        number: p.number,
        title: p.title,
        url: p.url,
        head: p.headRefName,
        base: p.baseRefName,
        draft: p.isDraft,
        review: p.reviewDecision || null,
        conflict: p.mergeable === 'CONFLICTING',
        checks: checks(p.statusCheckRollup),
        author: p.author?.login ?? null,
      })),
    )
    cache.set(repo, { at: Date.now(), list: pending })
    pending.catch(() => cache.delete(repo)) // un error no se queda en caché
    return pending
  }

  return async function status(repo, { fresh = false } = {}) {
    const branch = await currentBranch(repo, run)
    try {
      const [prs, user] = await Promise.all([list(repo, fresh), login()])
      const current = prs.find((p) => p.head === branch)?.number ?? null
      return { branch, current, stacks: stacks(prs), mine: stacks(prs.filter((p) => p.author === user)), error: null }
    } catch (err) {
      return { branch, current: null, stacks: [], mine: [], error: String(err.message ?? err) }
    }
  }
}

/** La rama en la que está el repo ahora; vacía si no es un repo o está en detached HEAD. */
export async function currentBranch(repo, run = sh) {
  return (await run('git', ['branch', '--show-current'], repo).catch(() => '')).trim()
}

/** Ramas locales, la usada más recientemente primero. */
export async function branches(repo, run = sh) {
  const out = await run('git', ['branch', '--sort=-committerdate', '--format=%(refname:short)'], repo)
  return out.split('\n').filter(Boolean)
}

/** Solo a una rama local que exista: el nombre nunca llega a git como opción. Git rechaza el cambio si pisaría cambios sin guardar. */
export async function switchBranch(repo, name, run = sh) {
  if (!(await branches(repo, run)).includes(name)) throw new Error(`rama desconocida: ${name}`)
  await run('git', ['switch', name], repo)
}
