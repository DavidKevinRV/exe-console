import assert from 'node:assert/strict'
import { test } from 'node:test'
import { branches, checks, createGithub, currentBranch, stacks, switchBranch } from './github.js'

const pr = (number, head, base) => ({ number, head, base })

test('los PRs se agrupan en stacks desde la base', () => {
  const all = stacks([pr(31, 'b', 'a'), pr(30, 'a', 'devel'), pr(40, 'x', 'devel'), pr(32, 'c', 'b')])
  assert.deepEqual(all.map((s) => s.map((p) => [p.number, p.depth])), [[[30, 0], [31, 1], [32, 2]], [[40, 0]]])
})

test('el estado de los checks resume CheckRun y StatusContext', () => {
  assert.equal(checks([]), 'none')
  assert.equal(checks([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { state: 'SUCCESS' }]), 'ok')
  assert.equal(checks([{ status: 'IN_PROGRESS', conclusion: '' }]), 'pending')
  assert.equal(checks([{ status: 'IN_PROGRESS' }, { state: 'ERROR' }]), 'failed')
})

test('la lista se reusa, la rama se lee siempre y "fresh" vuelve a consultar', async () => {
  const calls = []
  let branch = 'a'
  const run = async (cmd, args) => {
    calls.push(`${cmd} ${args[0]}`)
    if (cmd === 'git') return `${branch}\n`
    if (args[0] === 'api') return 'yo\n'
    return JSON.stringify([
      { number: 30, headRefName: 'a', baseRefName: 'devel', statusCheckRollup: [], author: { login: 'yo' } },
      { number: 31, headRefName: 'b', baseRefName: 'devel', statusCheckRollup: [], author: { login: 'otro' } },
    ])
  }
  const status = createGithub({ run })
  const first = await status('/r')
  assert.equal(first.current, 30)
  assert.deepEqual(first.mine.flat().map((p) => p.number), [30]) // solo los del usuario
  branch = 'otra'
  assert.equal((await status('/r')).current, null)
  await status('/r', { fresh: true })
  assert.equal(calls.filter((c) => c === 'gh pr').length, 2)
  assert.equal(calls.filter((c) => c === 'gh api').length, 1) // el login se pide una vez
})

test('sin GitHub se informa el error y no se guarda', async () => {
  let fail = true
  const run = async (cmd, args) => {
    if (cmd === 'git') return 'a'
    if (fail) throw new Error('no git remotes found')
    return cmd === 'gh' && args[0] === 'api' ? 'yo' : '[]'
  }
  const status = createGithub({ run })
  assert.equal((await status('/r')).error, 'no git remotes found')
  fail = false
  assert.equal((await status('/r')).error, null)
})

test('solo se cambia a una rama local que exista', async () => {
  const calls = []
  const run = async (cmd, args) => (calls.push(args.join(' ')), 'devel\nfeature/feat-x\n')
  assert.deepEqual(await branches('/r', run), ['devel', 'feature/feat-x'])
  await switchBranch('/r', 'feature/feat-x', run)
  assert.equal(calls.at(-1), 'switch feature/feat-x')
  await assert.rejects(switchBranch('/r', '--orphan=x', run), /rama desconocida/)
  assert.ok(!calls.some((c) => c.includes('orphan')))
})

test('la rama actual se lee con git; fuera de un repo queda vacía', async () => {
  assert.equal(await currentBranch('/r', async () => 'feature/feat-x\n'), 'feature/feat-x')
  assert.equal(await currentBranch('/r', async () => { throw new Error('not a git repository') }), '')
})
