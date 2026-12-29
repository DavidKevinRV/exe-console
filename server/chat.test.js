import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bashItem, bashTranscript, createChat, userText } from './chat.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))

function fakeSocket() {
  const seen = []
  return { seen, send: (raw) => seen.push(JSON.parse(raw)), on() {}, close() {} }
}

/** SDK falso: emite los mensajes dados y deja a mano canUseTool. */
function fake(messages = []) {
  const sdk = {}
  sdk.run = ({ options }) => {
    sdk.options = options
    return (async function* () {
      yield* messages
      await new Promise((resolve) => options.abortController.signal.addEventListener('abort', resolve))
    })()
  }
  return sdk
}

const snapshot = (chat) => {
  const ws = fakeSocket()
  chat.attach(ws)
  return ws.seen[0]
}

test('los eventos del SDK se vuelven mensajes del chat', async () => {
  const delta = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } })
  const sdk = fake([
    { type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } },
    delta('Ho'),
    delta('la'),
    { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Hola' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] } },
    { type: 'assistant', parent_tool_use_id: 'x', message: { id: 'sub', content: [{ type: 'text', text: 'del subagente' }] } },
    { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'] },
  ])
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run: sdk.run })
  await tick()
  const { items } = snapshot(chat)
  assert.deepEqual(items.map((i) => i.kind), ['assistant', 'tool', 'error'])
  assert.equal(items[0].text, 'Hola') // sin duplicar el texto ya transmitido
  assert.deepEqual([items[1].detail, items[1].state, items[1].result], ['ls', 'ok', 'a.txt'])
  chat.close()
})

test('una petición pendiente sobrevive a recargar y se responde una sola vez', async () => {
  const sdk = fake()
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run: sdk.run })
  const signal = new AbortController().signal
  const questions = [{ question: '¿Cuál?', options: [{ label: 'A' }] }]
  const asked = sdk.options.canUseTool('AskUserQuestion', { questions }, { toolUseID: 'q', signal })

  assert.equal(sdk.options.permissionMode, 'bypassPermissions')
  assert.equal(chat.waiting, true)
  assert.equal(snapshot(chat).items[0].state, 'pending')

  const reply = { t: 'answer', id: 'req-q', allow: true, answers: { '¿Cuál?': 'A' } }
  chat.receive(reply)
  chat.receive({ ...reply, allow: false })
  assert.deepEqual(await asked, { behavior: 'allow', updatedInput: { questions, answers: { '¿Cuál?': 'A' } }, updatedPermissions: undefined })
  assert.equal(chat.waiting, false)
  assert.equal(snapshot(chat).items[0].state, 'respondida')
  assert.deepEqual(snapshot(chat).items[0].answers, { '¿Cuál?': 'A' }) // el historial muestra qué se respondió
  chat.close()
})

test('rechazar un permiso le manda el comentario a Claude; "siempre" aplica las sugerencias', async () => {
  const sdk = fake()
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run: sdk.run })
  const signal = new AbortController().signal
  const suggestions = [{ type: 'addRules' }]

  const denied = sdk.options.canUseTool('Bash', { command: 'rm x' }, { toolUseID: 'a', signal, suggestions })
  chat.receive({ t: 'answer', id: 'req-a', allow: false, message: 'no borres' })
  assert.deepEqual(await denied, { behavior: 'deny', message: 'no borres' })
  assert.equal(snapshot(chat).items[0].message, 'no borres')

  const allowed = sdk.options.canUseTool('Bash', { command: 'ls' }, { toolUseID: 'b', signal, suggestions })
  chat.receive({ t: 'answer', id: 'req-b', allow: true, always: true })
  assert.deepEqual((await allowed).updatedPermissions, suggestions)
  chat.close()
})

test('las métricas siguen contexto, costo, agentes vivos y límites del plan', async () => {
  const system = (subtype, extra) => ({ type: 'system', subtype, ...extra })
  const sdk = fake([
    system('task_started', { task_id: 'a', subagent_type: 'Explore', description: 'busca' }),
    system('task_started', { task_id: 'b', description: 'servidor' }),
    system('task_started', { task_id: 'c', description: 'interna', ambient: true }),
    system('task_progress', { task_id: 'a', usage: { total_tokens: 900 } }),
    system('task_notification', { task_id: 'b', status: 'completed' }),
    { type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.3, status: 'allowed' } },
    { type: 'result', subtype: 'success', total_cost_usd: 0.12 },
  ])
  const run = (args) =>
    Object.assign(sdk.run(args), {
      getContextUsage: async () => ({ totalTokens: 50, maxTokens: 200, rawMaxTokens: 1000, percentage: 25, model: 'm' }),
    })
  let last
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, onMetrics: (m) => (last = m), run })
  await tick()
  assert.deepEqual(last.tasks.map((t) => [t.id, t.agent, t.tokens]), [['a', 'Explore', 900]])
  assert.deepEqual(last.context, { total: 50, max: 1000, percentage: 5, compactsAt: 200 })
  assert.equal(last.costUSD, 0.12)
  assert.equal(last.limits.five_hour.utilization, 0.3)
  chat.close()
})

test('el chat ofrece los comandos del repo', async () => {
  const sdk = fake()
  const review = { name: 'flow', description: 'd', argumentHint: '<x>' }
  const run = (args) => Object.assign(sdk.run(args), { supportedCommands: async () => [review] })
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run })
  await tick()
  assert.deepEqual(snapshot(chat).commands.map((c) => c.name), ['flow', 'mcp'])
  chat.close()
})

test('la sugerencia de Claude se conserva hasta que el usuario escribe', async () => {
  const sdk = fake([{ type: 'prompt_suggestion', suggestion: 'corre los tests' }])
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run: sdk.run })
  await tick()
  assert.equal(sdk.options.promptSuggestions, true)
  assert.equal(snapshot(chat).suggestion, 'corre los tests')
  chat.receive({ t: 'send', text: 'otra cosa' })
  assert.equal(snapshot(chat).suggestion, '')
  chat.close()
})

test('cada subagente tiene su propia conversación y se puede detener', async () => {
  const system = (subtype, extra) => ({ type: 'system', subtype, ...extra })
  const child = (type, content) => ({ type, parent_tool_use_id: 'tu1', message: { id: `m-${type}`, content } })
  const sdk = fake([
    system('task_started', { task_id: 'k1', tool_use_id: 'tu1', subagent_type: 'Explore', description: 'busca', prompt: 'encuentra X' }),
    child('user', 'encuentra X'),
    child('assistant', [{ type: 'text', text: 'voy' }, { type: 'tool_use', id: 't9', name: 'Bash', input: { command: 'ls' } }]),
    child('user', [{ type: 'tool_result', tool_use_id: 't9', content: 'a' }]),
  ])
  const stopped = []
  const run = (args) => Object.assign(sdk.run(args), { stopTask: async (id) => stopped.push(id) })
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run })
  await tick()
  const { items, agents } = snapshot(chat)
  assert.equal(items.length, 0) // nada del subagente cae en el chat principal
  assert.deepEqual(agents[0].items.map((i) => [i.kind, i.state]), [['user', undefined], ['assistant', undefined], ['tool', 'ok']])
  assert.equal(sdk.options.forwardSubagentText, true)
  chat.receive({ t: 'stopAgent', id: 'tu1' })
  assert.deepEqual(stopped, ['k1'])
  chat.close()
})

test('/mcp abre un panel con acciones y sin la configuración de los servidores', async () => {
  const sdk = fake()
  let state = 'failed'
  const run = (args) =>
    Object.assign(sdk.run(args), {
      mcpServerStatus: async () => [{ name: 'jira', status: state, config: { headers: { Authorization: 'secreto' } } }],
      reconnectMcpServer: async () => (state = 'connected'),
    })
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run })
  chat.receive({ t: 'send', text: '/mcp' })
  await tick()
  const panel = () => snapshot(chat).items.find((i) => i.kind === 'mcp')
  assert.equal(panel().servers[0].status, 'failed')
  assert.ok(!JSON.stringify(panel()).includes('secreto'))
  chat.receive({ t: 'mcp', id: panel().id, action: 'reconnect', name: 'jira' })
  await tick()
  assert.equal(panel().servers[0].status, 'connected')
  chat.close()
})

test('retomar una conversación muestra lo guardado sin el ruido interno', () => {
  const stored = (type, uuid, content, extra) => ({ type, uuid, message: { id: 'm', content }, ...extra })
  const history = [
    stored('user', 'u1', '<command-name>/flow</command-name><command-args>algo</command-args>'),
    stored('user', 'u2', '<task-notification>x</task-notification>'),
    stored('user', 'u3', 'resumen', { isCompactSummary: true }),
    stored('assistant', 'a1', [{ type: 'text', text: 'uno' }]),
    stored('assistant', 'a2', [{ type: 'text', text: 'dos' }]),
    stored('assistant', 'a3', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
  ]
  const sdk = fake()
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, resume: 'abc', history, run: sdk.run })
  const { items } = snapshot(chat)
  assert.deepEqual(items.map((i) => i.text ?? i.state), ['/flow algo', 'uno', 'dos', 'sin resultado'])
  assert.equal(sdk.options.resume, 'abc')
  assert.equal(chat.claudeId, 'abc')
  chat.close()
})

test('actividad del turno: deduplica, ignora subagentes y no expone razonamiento', async () => {
  const delta = (type) => ({ type: 'stream_event', event: {
    type: 'content_block_delta', index: 0, delta: { type, thinking: 'privado', text: 'hola' }
  } })
  const sdk = fake([
    delta('thinking_delta'), delta('thinking_delta'),
    { ...delta('text_delta'), parent_tool_use_id: 'otro' },
    { type: 'tool_progress', tool_name: 'Read' },
    { type: 'system', subtype: 'status', status: 'compacting' },
    { type: 'system', subtype: 'api_retry' },
    { type: 'system', subtype: 'status', status: 'requesting' },
    delta('text_delta'), { type: 'result' }
  ])
  const chat = createChat({ id: 'chat', repo: '/tmp', onChange() {}, run: sdk.run })
  const ws = fakeSocket()
  chat.attach(ws)
  chat.receive({ t: 'send', text: 'Hola' })
  await tick()
  const updates = ws.seen.filter(m => m.t === 'status')
  assert.deepEqual(updates.map(m => m.activity?.phase), [
    undefined, 'thinking', 'tool', 'compacting', 'retry', 'requesting', 'writing', undefined
  ])
  assert.equal(updates[2].activity.tool, 'Read')
  assert.ok(updates[0].startedAt)
  assert.equal(updates[6].startedAt, updates[0].startedAt)
  assert.equal(updates.at(-1).startedAt, null)
  assert.equal(updates.at(-1).status, 'idle')
  assert.ok(!JSON.stringify(ws.seen).includes('privado'))
  chat.close()
})

test('se puede cambiar de modelo, solo entre los disponibles', async () => {
  const sdk = fake()
  const set = []
  const run = (args) =>
    Object.assign(sdk.run(args), {
      supportedModels: async () => [{ value: 'a', displayName: 'A', description: '' }],
      setModel: async (value) => set.push(value),
    })
  const chat = createChat({ id: 'chat-1', repo: '/tmp', onChange() {}, run })
  await tick()
  assert.equal(sdk.options.model, 'opus')
  assert.equal(snapshot(chat).selected, 'opus')
  chat.receive({ t: 'model', value: 'inventado' })
  chat.receive({ t: 'model', value: 'a' })
  await tick()
  assert.deepEqual(set, ['a'])
  assert.equal(snapshot(chat).selected, 'a')
  chat.close()
})

/** SDK falso que se alimenta a mano: push(msg) lo emite, said() devuelve lo que el chat le mandó. */
function live(total) {
  const out = []
  let wake = null
  let prompt = null
  const run = ({ prompt: input, options }) => {
    prompt = input
    const stream = (async function* () {
      while (!options.abortController.signal.aborted) {
        while (out.length) yield out.shift()
        if (options.abortController.signal.aborted) break
        await new Promise((resolve) => {
          wake = resolve
          options.abortController.signal.addEventListener('abort', resolve)
        })
      }
    })()
    return Object.assign(stream, { getContextUsage: async () => ({ totalTokens: total, maxTokens: 1e6, rawMaxTokens: 1e6, model: 'm' }) })
  }
  return {
    run,
    push: (msg) => (out.push(msg), wake?.()),
    said: async () => (await prompt.next()).value.message.content,
  }
}

const relayDir = () => mkdtempSync(path.join(os.tmpdir(), 'relay-'))

test('al pasar el umbral entre turnos: resumen en disco, chat nuevo y el viejo congelado', async () => {
  const sdk = live(330_000)
  const relays = []
  const relay = { at: 320_000, dir: relayDir(), onRelay: (r) => (relays.push(r), 'chat-2') }
  const chat = createChat({ id: 'chat-1', repo: '/tmp/repo', onChange() {}, run: sdk.run, relay })

  chat.receive({ t: 'send', text: 'usa la rama feature/x' })
  assert.equal(await sdk.said(), 'usa la rama feature/x')
  sdk.push({ type: 'system', subtype: 'task_started', task_id: 'a', subagent_type: 'coding-agent', description: 'd' })
  sdk.push({ type: 'result', subtype: 'success' })
  await tick(); await tick()
  assert.equal(relays.length, 0) // con un subagente vivo no se releva

  sdk.push({ type: 'system', subtype: 'task_notification', task_id: 'a', status: 'completed' })
  sdk.push({ type: 'result', subtype: 'success' })
  const handoff = await sdk.said()
  const file = /ruta exacta: (\S+)/.exec(handoff)[1]
  chat.receive({ t: 'send', text: 'otra cosa' }) // durante el relevo no entra nada
  writeFileSync(file, '## Objetivo\nx\n## Siguiente paso\n/exe x\n')
  sdk.push({ type: 'result', subtype: 'success' })
  await tick(); await tick()

  assert.deepEqual(relays.map((r) => [r.from, r.file, r.total]), [['chat-1', file, 330_000]])
  const saved = readFileSync(file, 'utf8')
  assert.match(saved, /> usa la rama feature\/x/)
  assert.doesNotMatch(saved, /Relevo automático/) // el propio pedido de relevo no se copia
  for (let i = 0; i < 20 && chat.alive; i++) await tick() // el stream se cierra al abortar
  assert.equal(chat.alive, false)
  assert.match(snapshot(chat).items.at(-1).text, /Relevado por chat-2/)
})

test('sin resumen completo no hay relevo ni reintento, y el chat sigue vivo', async () => {
  const sdk = live(330_000)
  const relays = []
  const chat = createChat({ id: 'chat-1', repo: '/tmp/repo', onChange() {}, run: sdk.run, relay: { at: 320_000, dir: relayDir(), onRelay: (r) => relays.push(r) } })
  chat.receive({ t: 'send', text: 'hola' })
  await sdk.said()
  sdk.push({ type: 'result', subtype: 'success' })
  await sdk.said() // pedido de relevo; Claude no escribe el archivo
  sdk.push({ type: 'result', subtype: 'success' })
  await tick(); await tick()
  sdk.push({ type: 'result', subtype: 'success' })
  await tick(); await tick()

  assert.equal(relays.length, 0)
  assert.equal(chat.alive, true)
  assert.equal(snapshot(chat).items.filter((i) => i.kind === 'error').length, 1)
  chat.close()
})

test('un chat nacido de un relevo arranca solo, hereda lo que dijo el usuario y no encadena otro relevo', async () => {
  const sdk = live(330_000)
  const relays = []
  const relay = { at: 320_000, dir: relayDir(), onRelay: (r) => relays.push(r) }
  const chat = createChat({ id: 'chat-2', repo: '/tmp/repo', onChange() {}, run: sdk.run, relay, relayed: { prompt: 'lee el resumen', said: ['usa la rama feature/x'] } })
  assert.equal(await sdk.said(), 'lee el resumen')
  sdk.push({ type: 'result', subtype: 'success' })
  await tick(); await tick()
  assert.equal(relays.length, 0)
  assert.match(snapshot(chat).items.at(-1).text, /desactivado/)
  chat.close()
})

test('avisos por pregunta y permiso, sin repetir en snapshots ni al cerrar', async () => {
  const sdk = fake()
  const notices = []
  const chat = createChat({ id: 'chat-1', repo: '/tmp', run: sdk.run, onChange() {}, onNotice: e => notices.push(e) })
  const signal = new AbortController()
  const ask = sdk.options.canUseTool('AskUserQuestion', { questions: [{question:'¿Continuar?'}] }, { toolUseID: '1', signal: signal.signal })
  const permit = sdk.options.canUseTool('Bash', { command: 'pwd' }, { toolUseID: '2', signal: signal.signal })
  snapshot(chat)
  signal.abort()
  await Promise.all([ask, permit])
  chat.close()
  assert.deepEqual(notices.map(e => e.kind), ['question','permission'])
  assert.equal(notices[0].detail, '¿Continuar?')
})

test('notifica resultados del turno, errores y subagentes sin duplicar eventos', async () => {
  const sdk = live(1000)
  const notices = []
  const chat = createChat({ id:'x', repo:'/demo', onChange() {}, run:sdk.run, onNotice: e => notices.push(e.kind) })
  chat.receive({t:'send', text:'hola'})
  sdk.push({type:'system', subtype:'task_started', task_id:'k', subagent_type:'Explore'})
  for (let i=0;i<2;i++) sdk.push({type:'system', subtype:'task_notification', task_id:'k', status:'completed'})
  sdk.push({type:'result', subtype:'success', result:'OK'})
  sdk.push({type:'result', subtype:'success'})
  await tick()
  chat.receive({t:'send', text:'otro'})
  sdk.push({type:'result', is_error:true})
  await tick()
  chat.close()
  assert.deepEqual(notices, ['subagent','finished','error'])
})

test('!comando corre en el repo y su salida entra a la conversación sin abrir un turno', async () => {
  const sent = []
  const run = ({ prompt, options }) =>
    (async function* () {
      for await (const m of prompt) sent.push(m)
      await new Promise((resolve) => options.abortController.signal.addEventListener('abort', resolve))
    })()
  const calls = []
  const shell = async (command, cwd) => (calls.push([command, cwd]), { stdout: 'a.txt\n', stderr: '', code: 0 })
  const chat = createChat({ id: 'chat-1', repo: '/r', onChange() {}, run, shell })
  chat.receive({ t: 'send', text: '! ls' })
  await tick()
  await tick()
  assert.deepEqual(calls, [['ls', '/r']])
  const [item] = snapshot(chat).items
  assert.deepEqual([item.kind, item.mine, item.detail, item.result, item.state], ['tool', true, 'ls', 'a.txt', 'ok'])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].shouldQuery, false)
  assert.match(sent[0].message.content, /<bash-input>ls<\/bash-input>/)
  assert.equal(snapshot(chat).status, 'idle') // no despierta a Claude
  chat.close()
})

test('al retomar, el !comando guardado se muestra como comando y no como mensaje', () => {
  const saved = bashTranscript({ command: 'false', stdout: '', stderr: 'boom', code: 1 })
  assert.deepEqual(bashItem('x', saved), { id: 'x', kind: 'tool', name: 'Bash', mine: true, detail: 'false', result: 'boom', state: 'error' })
  assert.equal(userText(saved), '')
  assert.equal(userText(`${saved}\nahora arréglalo`), 'ahora arréglalo')
  assert.equal(bashItem('y', 'hola'), null)
})
