import { test } from 'node:test'
import assert from 'node:assert/strict'
import { githubIndicators, jiraIndicators, levelBandScore, period, quality, scoreLevel } from './devMetrics.js'

test('la banda la fija el puntaje de líneas y nunca se sale de ella', () => {
  assert.equal(levelBandScore(0, []), 40) // bajo 40 sigue siendo «Bajo», base 40
  assert.equal(levelBandScore(60, [[1, 100]]), 67.5) // Medio: 60 + 5 × 0.5 + 5
  assert.equal(levelBandScore(79.9, [[1, 100]]), 79.9) // tope de Medio-alto
  assert.equal(levelBandScore(100, [[1, 100]]), 100)
})

test('el mismo trabajo puntúa distinto por nivel; el diario espera la quinta parte', () => {
  const q = { code: 100, delivery: null }
  const jr = scoreLevel(10500, null, q, 10500, 'week')
  const sr = scoreLevel(10500, null, q, 13800, 'week')
  assert.equal(jr.linesScore, 100)
  assert.equal(jr.band, 'Alto')
  assert.equal(sr.linesScore, 76.1)
  assert.equal(sr.band, 'Medio-alto')
  assert.equal(scoreLevel(2100, null, q, 10500, 'day').linesScore, 100)
  // pocas líneas recortan el planeado a la mitad
  assert.equal(scoreLevel(0, 100, q, 10500, 'week').plannedScore, 50)
})

test('calidad = (2 × código + 5 × entrega) ÷ 7, o la que tenga valor', () => {
  const both = quality({ pct_prs_grandes: 0, pct_commits_correccion: 0, pct_tickets_con_retorno: 50, pct_carry_over: 50 })
  assert.equal(both.code, 100)
  assert.equal(both.delivery, 0)
  assert.equal(both.score, 28.6)
  assert.equal(quality({ pct_prs_grandes: 0 }).code, null) // un solo semáforo no alcanza el mínimo de 2
})

test('líneas: squash del PR sin generados, sin volcados, y commits de ramas sin mergear', () => {
  const start = new Date('2026-12-21T00:00:00Z'), end = new Date('2026-12-28T00:00:00Z')
  const at = '2026-12-22T12:00:00Z'
  const pr = (o) => ({ title: 'x', head: 'h', base: 'devel', createdAt: at, mergedAt: at, state: 'MERGED', files: [], reviews: [], commits: [], changedFiles: 1, ...o })
  const commit = (o) => ({ oid: Math.random().toString(), message: 'feat: BANKS-1 x', authoredDate: at, parents: 1, author: 'me', additions: 10, deletions: 0, ...o })
  const { indicators, quality: q } = githubIndicators({
    login: 'me', start, end, direct: [],
    prs: [
      pr({ additions: 600, deletions: 100, changedFiles: 2, files: [{ path: 'web/package-lock.json', additions: 500, deletions: 0 }], commits: [commit()],
        reviews: [{ state: 'APPROVED', author: 'other', submittedAt: at }] }),
      pr({ additions: 60000, deletions: 0, changedFiles: 1 }), // volcado: no cuenta
      pr({ mergedAt: null, state: 'OPEN', additions: 0, deletions: 0, commits: [commit({ additions: 7 }), commit({ additions: 5000 })] }), // el masivo no cuenta
    ],
    reviewed: [],
  })
  assert.equal(indicators.lines, 100 + 100 + 7)
  assert.equal(indicators.prs_merged, 2)
  assert.equal(indicators.commits, 3)
  assert.equal(indicators.commits_with_jira_pct, 100)
  assert.equal(q.pct_prs_sin_aprobacion, 50)
})

test('planeado vs completado por sprint cerrado en el periodo', () => {
  const start = new Date('2026-12-21T00:00:00Z'), end = new Date('2026-12-28T00:00:00Z')
  const sprint = [{ name: 'S1', start: '2026-12-14T00:00:00Z', closed: '2026-12-24T00:00:00Z' }]
  const ticket = (o) => ({ type: 'Story', created: '2026-12-10T00:00:00Z', sprints: sprint, sprintChanges: [], transitions: [], storyPoints: 3, ...o })
  const { indicators } = jiraIndicators([
    ticket({ transitions: [{ date: '2026-12-23T00:00:00Z', from: 'In Progress', to: 'Ready QA' }] }),
    ticket({ storyPoints: null, transitions: [{ date: '2026-12-23T00:00:00Z', from: 'In Progress', to: 'Done' }] }),
    ticket({}),
  ], start, end)
  assert.equal(indicators.tickets_planned, 3)
  assert.equal(indicators.planned_completion, 50) // (1 + 0.5) ÷ 3
  assert.equal(indicators.tickets_delivered, 2)
})

test('la semana va de lunes a lunes', () => {
  const { start, end } = period('week', '2026-12-30') // miércoles
  assert.equal(start.getDay(), 1)
  assert.equal(start.getDate(), 28)
  assert.equal((end - start) / 86_400_000, 7)
})
