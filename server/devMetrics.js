// Métricas de desarrollo de quien usa la consola, con las fórmulas de engineering-insights (perfil Development v3):
// GitHub de toda la org (con `gh`, solo lectura) y Jira (REST, solo lectura). Se calculan los tres niveles a la vez.
import { execFile } from 'node:child_process'

// líneas por semana esperadas por nivel (LINES_PER_WEEK_V2 del original); el diario es ÷ 5
export const LEVELS = { Jr: 10500, Mid: 11800, Sr: 13800 }
const WORKDAYS = 5
const BANDS = [[80, 'Alto'], [70, 'Medio-alto'], [50, 'Medio'], [40, 'Bajo']]
const BAND_BASE = { Alto: 90, 'Medio-alto': 70, Medio: 60, Bajo: 40 } // LEVEL_BAND_SCORING_V2
const WEIGHTS = { lines: 0.9, planned: 0.03, quality: 0.07 } // componentes de «Cumple nivel»
const QUALITY_PARTS = { code: 2, delivery: 5 }
// semáforos del original: [verde, ámbar, dirección]
export const THRESHOLDS = {
  mediana_lineas_por_pr: [200, 400, 'lower'],
  pct_prs_grandes: [20, 40, 'lower'],
  pct_prs_sin_aprobacion: [10, 25, 'lower'],
  cambios_solicitados_por_pr: [0.5, 1, 'lower'],
  pct_prs_ci_fallido: [10, 25, 'lower'],
  pct_commits_correccion: [20, 35, 'lower'],
  pct_carry_over: [15, 30, 'lower'],
  pct_tickets_con_retorno: [10, 20, 'lower'],
  pct_bugs_con_retorno: [10, 25, 'lower'],
}
// sin Sonar, CCN ni bugs repetidos: esos semáforos no entran
const CODE_WEIGHTS = { pct_prs_ci_fallido: 1, pct_commits_correccion: 1, pct_prs_grandes: 1, mediana_lineas_por_pr: 1, pct_prs_sin_aprobacion: 1, cambios_solicitados_por_pr: 1 }
const DELIVERY_WEIGHTS = { pct_tickets_con_retorno: 2, pct_bugs_con_retorno: 2, pct_carry_over: 1 }
const PRODUCTION = ['master', 'main', 'devel', 'develop', 'development', 'staging', 'qa', 'piloto', 'pilot/*', 'release/*', 'hotfix/*']
const GENERATED = ['*.Designer.cs', '*ModelSnapshot.cs', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'Pipfile.lock', 'uv.lock', 'composer.lock', 'Gemfile.lock', '*.lock',
  '*/wwwroot/api/specification.json', '*.min.js', '*.min.css', '*.map', '*/__snapshots__/*', '*.snap', '*.g.cs', '*.generated.*', '*_pb2.py', '*_pb2_grpc.py', '*.pb.go']
const MASSIVE = 3000 // un commit suelto de más líneas no cuenta
const DUMP = 50000
const DUMP_PER_FILE = 1500
const FIX = /\b(fix|fixes|fixed|bug|bugfix|hotfix|patch|revert|corrige|corrección|correccion|arregl\w*)\b/i
const JIRA_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/
const BUG = /bug|error|defect|incidente|falla/i
const DELIVERED = /ready\s*(for\s*)?qa|\bqa\b|en\s*qa|test|prueba|done|hecho|cerrad|closed|resuelt|resolved|terminad|finaliz|listo|complet/i
const ADVANCED = /qa|test|prueba|review|revisi|valid|uat|staging|done|hecho|cerrad|closed|resuelt|resolved|terminad|finaliz|listo|complet/i
const HOUR = 3_600_000
const DAY = 24 * HOUR
const TTL = 5 * 60_000

// ---- primitivas (scoring.py del original) ----
const has = (v) => v != null && !Number.isNaN(v)
const r1 = (v) => Math.round(v * 10) / 10
const pct = (n, d) => (d ? r1((100 * n) / d) : null)
export function median(values) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const scoreVsRef = (v, ref) => (!has(v) ? null : !ref ? (v === 0 ? 0 : 100) : r1(Math.min(100, (100 * v) / ref)))
export function light(v, [green, amber, dir]) {
  if (!has(v)) return null
  if (dir === 'higher') return v >= green ? 'green' : v >= amber ? 'amber' : 'red'
  return v <= green ? 'green' : v <= amber ? 'amber' : 'red'
}
const LIGHT = { green: 1, amber: 0.5, red: 0 }
export function lightIndex(lights, weights, min = 2) {
  const used = Object.entries(weights).filter(([k, w]) => w && lights[k])
  const total = used.reduce((s, [, w]) => s + w, 0)
  if (used.length < min || !total) return null
  return Math.round((100 * used.reduce((s, [k, w]) => s + w * LIGHT[lights[k]], 0)) / total)
}
export const bandOf = (score) => (!has(score) ? null : (BANDS.find(([min]) => score >= min) ?? BANDS.at(-1))[1])
const glob = (text, pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(text)
const generated = (path) => GENERATED.some((p) => glob(path, p) || glob(path.split('/').at(-1), p))

/** `_level_band_score` del original: la banda la fija el puntaje de líneas; su posición y los demás componentes suman hasta 5 + 5 puntos sin salir de ella. */
export function levelBandScore(linesScore, others) {
  const lines = Math.max(0, Math.min(100, linesScore))
  const cuts = [0, 50, 70, 80, 100]
  const start = Math.max(...cuts.slice(0, -1).filter((c) => lines >= c))
  const end = cuts[cuts.indexOf(start) + 1]
  const used = others.filter(([w, v]) => w && has(v))
  const weight = used.reduce((s, [w]) => s + w, 0)
  const mean = weight ? used.reduce((s, [w, v]) => s + w * v, 0) / weight : null
  const total = BAND_BASE[bandOf(lines)] + 5 * ((lines - start) / (end - start)) + (mean == null ? 0 : (5 * mean) / 100)
  const cap = start < 80 ? cuts[cuts.indexOf(start) + 1] - 0.1 : 100
  return r1(Math.min(cap, total))
}

/** «Cumple nivel» con la expectativa de un nivel; planeado se recorta si las líneas quedan bajo el 70 % (REGLA_PLANEADO_POR_LINEAS). */
export function scoreLevel(lines, planned, quality, perWeek, mode) {
  const expected = mode === 'day' ? perWeek / WORKDAYS : perWeek
  const linesScore = scoreVsRef(lines, expected)
  const raw = scoreVsRef(planned, 100)
  const plannedScore = raw == null ? null : r1(raw * (0.5 + 0.5 * Math.min(1, linesScore / 70)))
  const partTotal = QUALITY_PARTS.code + QUALITY_PARTS.delivery
  const score = levelBandScore(linesScore, [
    [WEIGHTS.planned, plannedScore],
    [(WEIGHTS.quality * QUALITY_PARTS.code) / partTotal, quality.code],
    [(WEIGHTS.quality * QUALITY_PARTS.delivery) / partTotal, quality.delivery],
  ])
  return { expected: Math.round(expected), linesScore, plannedScore, score, band: bandOf(score) }
}

/** Calidad = (2 × código + 5 × entrega) ÷ 7, o la que tenga valor. */
export function quality(values) {
  const lights = Object.fromEntries(Object.entries(THRESHOLDS).map(([k, t]) => [k, light(values[k], t)]))
  const code = lightIndex(lights, CODE_WEIGHTS)
  const delivery = lightIndex(lights, DELIVERY_WEIGHTS)
  const parts = [[QUALITY_PARTS.code, code], [QUALITY_PARTS.delivery, delivery]].filter(([, v]) => v != null)
  const w = parts.reduce((s, [p]) => s + p, 0)
  return { lights, code, delivery, score: w ? r1(parts.reduce((s, [p, v]) => s + p * v, 0) / w) : null }
}

// ---- periodo ----
/** Día local o semana ISO (lunes a domingo) que contiene `date` (YYYY-MM-DD); [start, end). */
export function period(mode, date, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '')
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (mode === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  const end = new Date(d)
  end.setDate(end.getDate() + (mode === 'week' ? 7 : 1))
  return { start: d, end }
}

// ---- GitHub ----
/** Indicadores y semáforos de código a partir de los PRs del usuario, los PRs que revisó y sus commits sueltos. */
export function githubIndicators({ prs, reviewed, direct, login, start, end }) {
  const inP = (ts) => ts != null && new Date(ts) >= start && new Date(ts) < end
  const merged = prs.filter((p) => inP(p.mergedAt))
  const size = (x) => (x.additions ?? 0) + (x.deletions ?? 0)
  let added = 0, removed = 0
  // un PR mergeado cuenta una vez, como su squash, sin archivos generados; un volcado nunca cuenta
  // shortcut: solo se miran los primeros 100 archivos del PR; paginar `files` si aparecen PRs más grandes con generados
  for (const p of merged) {
    const gen = p.files.filter((f) => generated(f.path))
    const a = p.additions - gen.reduce((s, f) => s + f.additions, 0)
    const r = p.deletions - gen.reduce((s, f) => s + f.deletions, 0)
    if (size(p) > DUMP || (p.changedFiles && size(p) / p.changedFiles > DUMP_PER_FILE)) continue
    added += a
    removed += r
  }
  const own = (c) => !c.author || c.author === login
  const prCommits = prs.flatMap((p) => p.commits.map((c) => ({ ...c, merged: !!p.mergedAt })))
  const commits = new Map()
  for (const c of [...prCommits, ...direct]) if (own(c) && inP(c.authoredDate) && c.parents <= 1) commits.set(c.oid, c)
  // commits de ramas aún sin mergear y commits sueltos: cuentan enteros si no son masivos (el squash aún no existe)
  for (const c of commits.values()) {
    if ((c.merged || c.inPr) || size(c) > MASSIVE) continue
    added += c.additions ?? 0
    removed += c.deletions ?? 0
  }
  const list = [...commits.values()]
  const lines = added + removed

  const hoursToMerge = merged.map((p) => (new Date(p.mergedAt) - new Date(p.createdAt)) / HOUR)
  const firstOther = (p) => p.reviews.filter((r) => r.author !== login && r.submittedAt).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))[0]
  const waiting = prs.map((p) => [p, firstOther(p)]).filter(([, r]) => r && inP(r.submittedAt)).map(([p, r]) => (new Date(r.submittedAt) - new Date(p.createdAt)) / HOUR)

  const mine = reviewed.flatMap((p) => p.reviews.filter((r) => r.author === login && inP(r.submittedAt)).map((r) => ({ ...r, pr: p })))
  const kind = (r) => {
    if (r.state === 'APPROVED' && new Date(r.submittedAt) - new Date(r.pr.createdAt) <= 10 * 60_000 && size(r.pr) >= 30) return 'express'
    if ((r.body ?? '').trim().length >= 15 || r.comments > 0) return 'comments'
    return r.state === 'APPROVED' ? 'approval' : 'comments'
  }
  const kinds = mine.map(kind)
  const firstGiven = reviewed.map((p) => mine.filter((r) => r.pr === p).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))[0]).filter(Boolean)
    .map((r) => (new Date(r.submittedAt) - new Date(r.pr.createdAt)) / HOUR)
  const sizes = merged.map(size)
  const ci = merged.map((p) => p.ci).filter(Boolean)
  const round = (v) => (v == null ? null : r1(v))

  return {
    indicators: {
      lines, lines_added: added, lines_removed: removed,
      commits: list.length,
      commits_with_jira_pct: pct(list.filter((c) => JIRA_KEY.test(c.message)).length, list.length),
      prs_opened: prs.filter((p) => inP(p.createdAt)).length,
      prs_open_now: prs.filter((p) => p.state === 'OPEN').length,
      prs_merged: merged.length,
      prs_merged_production: merged.filter((p) => PRODUCTION.some((g) => glob(p.base, g))).length,
      prs_with_jira_pct: pct(merged.filter((p) => JIRA_KEY.test(`${p.title} ${p.head}`)).length, merged.length),
      median_hours_to_merge: round(median(hoursToMerge)),
      hours_waiting_first_review: round(median(waiting)),
      reviews_given: mine.length,
      reviews_with_comments: kinds.filter((k) => k === 'comments').length,
      reviews_approval_only: kinds.filter((k) => k === 'approval').length,
      reviews_express_approval: kinds.filter((k) => k === 'express').length,
      pct_reviews_with_comments: pct(kinds.filter((k) => k === 'comments').length, kinds.length),
      hours_to_first_review: round(median(firstGiven)),
    },
    quality: {
      mediana_lineas_por_pr: median(sizes),
      pct_prs_grandes: sizes.length ? pct(sizes.filter((s) => s > 400).length, sizes.length) : null,
      pct_prs_sin_aprobacion: merged.length ? pct(merged.filter((p) => !p.reviews.some((r) => r.state === 'APPROVED' && r.author !== login)).length, merged.length) : null,
      cambios_solicitados_por_pr: merged.length ? Math.round((100 * merged.reduce((s, p) => s + p.reviews.filter((r) => r.state === 'CHANGES_REQUESTED').length, 0)) / merged.length) / 100 : null,
      pct_prs_ci_fallido: ci.length ? pct(ci.filter((s) => s === 'FAILURE' || s === 'ERROR').length, ci.length) : null,
      pct_commits_correccion: list.length ? pct(list.filter((c) => FIX.test(c.message)).length, list.length) : null,
    },
  }
}

// ---- Jira ----
/** Primera vez que el ticket llegó a Ready QA / Done; si no hay historial, la fecha de resolución. */
const deliveredAt = (t) => {
  const tr = t.transitions.find((x) => DELIVERED.test(x.to ?? ''))
  if (tr) return new Date(tr.date)
  return (DELIVERED.test(t.status ?? '') || t.statusCategory === 'done') && t.resolved ? new Date(t.resolved) : null
}

/** Planeado vs completado, entregas y semáforos de entrega (quality.py del original). */
export function jiraIndicators(tickets, start, end) {
  const inP = (d) => d != null && d >= start && d < end
  const delivered = tickets.filter((t) => inP(deliveredAt(t)))
  const plan = [] // [completado, estimado, no planeado]
  for (const t of tickets) {
    const at = deliveredAt(t)
    const estimated = Number(t.storyPoints) > 0
    const dated = t.sprints.filter((s) => s.closed || s.end)
    if (dated.length) {
      for (const s of dated) {
        const close = new Date(s.closed || s.end)
        if (!inP(close)) continue
        const change = t.sprintChanges.find((c) => s.name && (c.to ?? '').includes(s.name))
        const entered = change ? new Date(change.date) : t.created ? new Date(t.created) : null
        const unplanned = !!(s.start && entered && entered - new Date(s.start) > 12 * HOUR)
        plan.push([!!at && at - close <= DAY, estimated, unplanned])
      }
    } else if (t.sprints.length) {
      const ref = at ?? (t.updated ? new Date(t.updated) : null)
      if (inP(ref)) plan.push([inP(at) && t.sprints.length <= 1, estimated, false])
    }
  }
  const credit = plan.reduce((s, [ok, est]) => s + (ok ? (est ? 1 : 0.5) : 0), 0)
  const resolved = tickets.filter((t) => t.resolved && inP(new Date(t.resolved)))
  const returns = (t) => t.transitions.some((x) => ADVANCED.test(x.from ?? '') && !ADVANCED.test(x.to ?? ''))
  const bugs = resolved.filter((t) => BUG.test(t.type ?? ''))
  const inSprint = tickets.filter((t) => t.sprints.length)
  return {
    indicators: {
      tickets_delivered: delivered.length,
      story_points_delivered: delivered.reduce((s, t) => s + (Number(t.storyPoints) || 0), 0),
      tickets_resolved: resolved.length,
      planned_completion: plan.length ? r1(Math.min(100, (100 * credit) / plan.length)) : null,
      tickets_planned: plan.length,
      tickets_planned_completed: plan.filter(([ok]) => ok).length,
      tickets_unplanned: plan.filter(([, , un]) => un).length,
      pct_unplanned: pct(plan.filter(([, , un]) => un).length, plan.length),
      pct_unestimated: pct(plan.filter(([, est]) => !est).length, plan.length),
    },
    quality: {
      pct_tickets_con_retorno: pct(resolved.filter(returns).length, resolved.length),
      pct_bugs_con_retorno: pct(bugs.filter(returns).length, bugs.length),
      pct_carry_over: pct(inSprint.filter((t) => t.sprints.length >= 2).length, inSprint.length),
    },
  }
}

/** Historial de estados y de sprints de un changelog de Jira. */
function history(histories) {
  const status = [], sprint = []
  for (const h of histories) for (const it of h.items ?? []) {
    if (it.field === 'status' || it.fieldId === 'status') status.push({ date: h.created, from: it.fromString, to: it.toString })
    else if (String(it.field).toLowerCase() === 'sprint') sprint.push({ date: h.created, to: it.toString })
  }
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date))
  return { transitions: status.sort(byDate), sprintChanges: sprint.sort(byDate) }
}

/** Tickets asignados al dueño del token que estuvieron vivos en el periodo (creados antes del fin, actualizados desde el inicio). */
export async function jiraTickets({ site, email, token }, start, end, fetchImpl = fetch) {
  const base = site.replace(/\/+$/, '')
  const headers = { authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`, accept: 'application/json', 'content-type': 'application/json' }
  const call = async (method, path, body) => {
    const res = await fetchImpl(base + path, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`Jira ${res.status} en ${path.split('?')[0]}`)
    return res.json()
  }
  const fields = await call('GET', '/rest/api/3/field')
  const sprintField = fields.find((f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint')?.id
  const points = fields.filter((f) => /story point/i.test(f.name)).map((f) => f.id)
  // JQL solo sabe de fechas en la zona del perfil de Jira: se pide con dos días de margen y se filtra exacto aquí
  const day = (d, shift) => new Date(d.getTime() + shift * DAY).toISOString().slice(0, 10)
  const jql = `assignee = currentUser() AND updated >= "${day(start, -2)}" AND created <= "${day(end, 2)} 23:59" ORDER BY key ASC`
  const out = []
  let nextPageToken
  do {
    const page = await call('POST', '/rest/api/3/search/jql', {
      jql, maxResults: 100, expand: 'changelog', nextPageToken,
      fields: ['issuetype', 'status', 'created', 'updated', 'resolutiondate', sprintField, ...points].filter(Boolean),
    })
    for (const issue of page.issues ?? []) {
      const f = issue.fields ?? {}
      let histories = issue.changelog?.histories ?? []
      if (issue.changelog?.total > histories.length) { // la búsqueda trunca el historial: se pide completo
        histories = []
        for (let at = 0, last = false; !last; ) {
          const h = await call('GET', `/rest/api/3/issue/${issue.key}/changelog?startAt=${at}&maxResults=100`)
          histories.push(...(h.values ?? []))
          at += h.values?.length ?? 0
          last = h.isLast ?? true
          if (!h.values?.length) break
        }
      }
      const sprints = (f[sprintField] ?? []).filter((s) => s && typeof s === 'object')
      out.push({
        key: issue.key, type: f.issuetype?.name, status: f.status?.name, statusCategory: f.status?.statusCategory?.key,
        created: f.created, updated: f.updated, resolved: f.resolutiondate,
        storyPoints: points.map((p) => f[p]).find((v) => v != null) ?? null,
        sprints: sprints.map((s) => ({ name: s.name, start: s.startDate, end: s.endDate, closed: s.completeDate })),
        ...history(histories),
      })
    }
    nextPageToken = page.isLast ? null : page.nextPageToken
  } while (nextPageToken)
  return out.filter((t) => !(t.updated && new Date(t.updated) < start) && !(t.created && new Date(t.created) >= end))
}

// ---- lectura de GitHub con gh ----
const sh = (cmd, args) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 60_000, maxBuffer: 64 << 20 }, (err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout))),
  )

const PR_FIELDS = `number title state headRefName baseRefName createdAt mergedAt additions deletions changedFiles
  files(first: 100) { nodes { path additions deletions } }
  reviews(first: 50) { nodes { state author { login } submittedAt body comments { totalCount } } }
  commits(first: 100) { nodes { commit { oid message additions deletions authoredDate parents { totalCount } author { user { login } } statusCheckRollup { state } } } }`

const normPr = (p) => {
  const commits = p.commits?.nodes ?? []
  return {
    number: p.number, title: p.title, state: p.state, head: p.headRefName, base: p.baseRefName,
    createdAt: p.createdAt, mergedAt: p.mergedAt, additions: p.additions, deletions: p.deletions, changedFiles: p.changedFiles,
    files: p.files?.nodes ?? [],
    reviews: (p.reviews?.nodes ?? []).map((r) => ({ state: r.state, author: r.author?.login, submittedAt: r.submittedAt, body: r.body, comments: r.comments?.totalCount ?? 0 })),
    commits: commits.map(({ commit: c }) => ({ oid: c.oid, message: c.message, additions: c.additions, deletions: c.deletions, authoredDate: c.authoredDate, parents: c.parents.totalCount, author: c.author?.user?.login ?? null })),
    ci: commits.at(-1)?.commit.statusCheckRollup?.state ?? null,
  }
}

async function searchPrs(run, q, fields) {
  const query = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 25, after: $after) {
    pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { ${fields} } } } }`
  const out = []
  for (let after = null, more = true; more; ) {
    const args = ['api', 'graphql', '-f', `query=${query}`, '-f', `q=${q}`, ...(after ? ['-f', `after=${after}`] : [])]
    const { search } = JSON.parse(await run('gh', args)).data
    out.push(...search.nodes.filter((n) => n.number != null))
    more = search.pageInfo.hasNextPage && out.length < 1000 // la búsqueda de GitHub no da más de 1000
    after = search.pageInfo.endCursor
  }
  return out
}

/** Commits del usuario en la rama por defecto que no vienen de un PR (los del PR ya cuentan como su squash). */
async function directCommits(run, org, login, from, to) {
  // shortcut: una sola página (100 commits sueltos); paginar si alguien empuja más que eso a la rama por defecto en una semana
  const raw = await run('gh', ['api', '-X', 'GET', 'search/commits', '-f', `q=org:${org} author:${login} author-date:${from}..${to}`, '-f', 'per_page=100'])
  const items = JSON.parse(raw).items.filter((i) => i.parents.length <= 1)
  const out = []
  for (let i = 0; i < items.length; i += 50) {
    const ids = items.slice(i, i + 50).map((x) => x.node_id)
    const query = `query($ids: [ID!]!) { nodes(ids: $ids) { ... on Commit { oid message additions deletions authoredDate parents { totalCount } associatedPullRequests(first: 1) { totalCount } } } }`
    const { nodes } = JSON.parse(await run('gh', ['api', 'graphql', '-f', `query=${query}`, ...ids.flatMap((id) => ['-f', `ids[]=${id}`])])).data
    for (const c of nodes) out.push({ oid: c.oid, message: c.message, additions: c.additions, deletions: c.deletions, authoredDate: c.authoredDate, parents: c.parents.totalCount, author: null, inPr: c.associatedPullRequests.totalCount > 0 })
  }
  return out
}

export function createDevMetrics(config, { run = sh, fetchImpl = fetch } = {}) {
  const cache = new Map() // `${mode}:${start}` -> { at, report: Promise }
  let me = null

  async function build(mode, start, end) {
    const settings = config.metrics ?? {}
    if (!settings.org) throw new Error('falta "metrics.org" en config.json')
    me ??= run('gh', ['api', 'user', '--jq', '.login']).then((s) => s.trim())
    me.catch(() => (me = null))
    const login = await me
    const day = (d, shift) => new Date(d.getTime() + shift * DAY).toISOString().slice(0, 10)
    const from = day(start, -1), to = day(end, 1) // la búsqueda usa fechas UTC: margen de un día y filtro exacto después
    const warnings = []
    const jira = settings.jira?.site && settings.jira?.email && settings.jira?.token ? settings.jira : null
    if (!jira) warnings.push('Jira sin configurar: planeado vs completado y calidad de entrega quedan sin dato.')
    const [prs, reviewed, direct, tickets] = await Promise.all([
      searchPrs(run, `org:${settings.org} author:${login} is:pr updated:>=${from} created:<=${to}`, PR_FIELDS),
      searchPrs(run, `org:${settings.org} reviewed-by:${login} -author:${login} is:pr updated:>=${from}`,
        `number createdAt additions deletions reviews(first: 50, author: "${login}") { nodes { state author { login } submittedAt body comments { totalCount } } }`),
      directCommits(run, settings.org, login, from, to),
      jira ? jiraTickets(jira, start, end, fetchImpl).catch((err) => (warnings.push(`Jira: ${err.message}`), null)) : null,
    ])
    const gh = githubIndicators({ prs: prs.map(normPr), reviewed: reviewed.map(normPr), direct, login, start, end })
    const jr = tickets ? jiraIndicators(tickets, start, end) : { indicators: {}, quality: {} }
    const q = quality({ ...gh.quality, ...jr.quality })
    const indicators = { ...gh.indicators, ...jr.indicators }
    const levels = Object.fromEntries(Object.entries(LEVELS).map(([name, perWeek]) => [name, scoreLevel(indicators.lines, indicators.planned_completion ?? null, q, perWeek, mode)]))
    return { mode, start: start.toISOString(), end: end.toISOString(), login, org: settings.org, jira: !!tickets, indicators, quality: { ...gh.quality, ...jr.quality }, scores: q, levels, warnings, at: new Date().toISOString() }
  }

  return function report({ mode = 'week', date, fresh = false } = {}) {
    mode = mode === 'day' ? 'day' : 'week'
    const { start, end } = period(mode, date)
    const key = `${mode}:${start.toISOString()}`
    const hit = cache.get(key)
    if (hit && !fresh && Date.now() - hit.at < TTL) return hit.report
    const pending = build(mode, start, end)
    cache.set(key, { at: Date.now(), report: pending })
    pending.catch(() => cache.delete(key)) // un error no se queda en caché
    return pending
  }
}
