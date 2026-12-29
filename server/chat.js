// Una conversación con Claude (Agent SDK). El estado vive aquí: al recargar la página
// se repite completo, incluidas las preguntas y permisos sin responder.
import { execFile } from 'node:child_process'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { finishHandoff, handoffFile, handoffPrompt } from './relay.js'

const RESULT_MAX = 4000 // caracteres del resultado de una herramienta que se muestran

/** Lo que hay que ver antes de permitir una herramienta. */
export function describe(name, input) {
  if (name === 'Bash') return input.command
  if (name === 'Edit') return `${input.file_path}\n\n- ${input.old_string}\n\n+ ${input.new_string}`
  if (name === 'Write') return `${input.file_path}\n\n${input.content}`
  if (name === 'ExitPlanMode' && input.plan) return input.plan
  return JSON.stringify(input, null, 2)
}

const BASH_TIMEOUT = 120_000 // un `!comando` que no termina (un servidor, un watch) se corta aquí
const BASH_MAX = 30_000 // caracteres de salida que se guardan: Claude los lee en su siguiente turno
const clip = (s) => (s.length > BASH_MAX ? `${s.slice(0, BASH_MAX)}\n[… salida recortada]` : s)
const BASH_BLOCK = /<bash-input>[\s\S]*?<\/bash-input>\s*(<bash-stdout>[\s\S]*?<\/bash-stdout>)?\s*(<bash-stderr>[\s\S]*?<\/bash-stderr>)?\s*(<bash-exit-code>\d+<\/bash-exit-code>)?/g

/** Corre un `!comando` del chat en la shell del usuario, en la carpeta del repo. Nunca rechaza. */
function runShell(command, cwd) {
  return new Promise((resolve) =>
    execFile(process.env.SHELL || '/bin/zsh', ['-lc', command], { cwd, timeout: BASH_TIMEOUT, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
      resolve({
        stdout: String(stdout),
        stderr: err?.killed ? `${stderr}\n[detenido a los ${BASH_TIMEOUT / 1000} s]` : String(stderr || (err && !Number.isInteger(err.code) ? err.message : '')),
        code: err ? (Number.isInteger(err.code) ? err.code : 1) : 0,
      }),
    ),
  )
}

/** `!comando` como lo guarda Claude Code (modo bash): entra a la conversación y Claude lo ve en su siguiente turno. */
export const bashTranscript = ({ command, stdout, stderr, code }) =>
  `<bash-input>${command}</bash-input>\n<bash-stdout>${clip(stdout)}</bash-stdout><bash-stderr>${clip(stderr)}</bash-stderr>` +
  (code ? `<bash-exit-code>${code}</bash-exit-code>` : '')

/** Texto guardado -> elemento visible del `!comando`; null si no hay ninguno. */
export function bashItem(id, text) {
  const command = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(text)?.[1]
  if (command === undefined) return null
  const tag = (name) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1] ?? ''
  const code = Number(tag('bash-exit-code') || 0)
  const output = [tag('bash-stdout'), tag('bash-stderr')].map((s) => s.trimEnd()).filter(Boolean).join('\n')
  return { id, kind: 'tool', name: 'Bash', mine: true, detail: command, result: output || '(sin salida)', state: code ? 'error' : 'ok' }
}

const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).map((c) => c.text ?? '').join('')

// alias de Claude Code: siempre el Opus más reciente que permite tu cuenta, sin importar el /model de la terminal
const DEFAULT_MODEL = 'opus'

const HISTORY_MAX = 400 // elementos que se repiten al retomar una conversación larga

/** Texto guardado de un mensaje del usuario -> lo que se muestra; '' si es ruido interno. */
export function userText(content) {
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? [])
  // un `!comando` se muestra aparte (bashItem), no como mensaje
  const text = blocks.map((b) => (b.type === 'text' ? b.text : b.type === 'image' ? '[imagen]' : '')).join('\n').replace(BASH_BLOCK, '').trim()
  const command = /<command-name>\/?([^<]*)<\/command-name>/.exec(text)?.[1]
  if (command) return `/${command} ${/<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? ''}`.trim()
  return /^<(task-notification|local-command-|system-reminder)/.test(text) ? '' : text
}

/** relay: { at, dir, onRelay } — al pasar `at` tokens, deja un resumen en `dir` y onRelay abre el chat que sigue.
 *  relayed: { prompt, said } — este chat nace de un relevo: su primer mensaje y lo que el usuario dijo antes. */
export function createChat({ id, repo, onChange, onNotice = () => {}, onMetrics = () => {}, onTurn = () => {}, resume, history = [], run = query, shell = runShell, model: initialModel = DEFAULT_MODEL, relay = null, relayed = null }) {
  const items = new Map() // id -> elemento visible, en orden de llegada
  const clients = new Set()
  const pending = new Map() // id -> resolve de canUseTool
  const queue = []
  const abortController = new AbortController()
  let wake = null
  let status = 'idle'
  let activity = null
  let startedAt = null
  let alive = true
  let messageId = null
  const streamed = new Set()
  let seq = 0
  let claudeId = resume ?? null // id de la conversación en disco
  let commands = [] // comandos con / disponibles en este repo
  let suggestion = '' // siguiente mensaje que propone Claude
  let model = null
  let models = [] // los que ofrece tu cuenta
  let chosen = initialModel // el elegido en este chat
  let context = null // { total, max, percentage }
  let costUSD = 0 // acumulado de la sesión; con suscripción es el equivalente en API
  let inventory = null // lo que cargó la sesión: { skills, mcp, plugins }
  let cache = null // % de la entrada del último turno que salió de la caché de prompts
  const tasks = new Map() // subagentes y comandos en segundo plano que siguen vivos
  const limits = {} // ventana del plan -> { utilization, resetsAt, status }
  let reading = false
  let stale = false
  const agents = new Map() // tool_use_id que lo lanzó -> { info, items }
  let handoff = null // relevo de este chat: { file, prompt, phase: 'writing' | 'done' | 'failed' | 'off' }
  let interrupted = false
  const notice = (kind, detail) => {
    if (!abortController.signal.aborted) onNotice({ type: 'chat', repo, id, kind, detail })
  }
  let turns = 0 // abrir una conversación vieja y grande no dispara el relevo: hace falta un turno aquí

  const broadcast = (msg) => {
    const raw = JSON.stringify(msg)
    for (const ws of clients) ws.send(raw)
  }
  const put = (item) => {
    items.set(item.id, item)
    broadcast({ t: 'item', item })
  }
  const agentOf = (key) => {
    if (!agents.has(key)) {
      agents.set(key, { info: { id: key, taskId: null, name: 'agente', description: '', state: 'running', tokens: 0 }, items: new Map() })
    }
    return agents.get(key)
  }
  const update = (key, changes) => {
    const agent = agentOf(key)
    Object.assign(agent.info, changes)
    broadcast({ t: 'agent', agent: agent.info })
  }
  const addToAgent = (key, item) => {
    agentOf(key).items.set(item.id, item)
    broadcast({ t: 'item', agent: key, item })
  }
  const byTask = (taskId) => [...agents.values()].find((a) => a.info.taskId === taskId)?.info
  const metrics = () => ({ model, context, costUSD, status, tasks: [...tasks.values()], limits, inventory, cache })
  const publish = () => onMetrics(metrics())
  const sendStatus = () => broadcast({ t: 'status', status, alive, activity, startedAt })
  function progress(phase, tool = null) {
    if (status === 'idle' || (activity?.phase === phase && activity.tool === tool)) return
    activity = { phase, tool }
    sendStatus()
  }
  const setStatus = (next) => {
    if (next === 'idle' || status === 'idle') {
      startedAt = next === 'idle' ? null : Date.now()
      activity = null
    }
    status = next
    sendStatus()
    if (next === 'idle') onTurn() // turno terminado: el dueño puede releer lo que Claude guardó (p. ej. el título)
    onChange()
    publish()
  }

  /** 'summary' sale del último uso y estimaciones locales: no gasta llamadas a la API. */
  async function readContext() {
    stale = true
    if (reading || !stream.getContextUsage) return
    reading = true
    while (stale && alive) {
      stale = false
      try {
        const usage = await stream.getContextUsage({ detail: 'summary' })
        // como la barra de la terminal: contra la ventana total del modelo; aparte, dónde compacta si es antes
        const max = usage.rawMaxTokens || usage.maxTokens
        context = {
          total: usage.totalTokens,
          max,
          percentage: (usage.totalTokens / max) * 100,
          compactsAt: usage.maxTokens < max ? usage.maxTokens : null,
        }
        model = usage.model
        publish()
        sendModels()
        startRelay()
      } catch {
        context = null // se muestra como "sin dato", nunca un valor viejo
      }
    }
    reading = false
  }

  const setCommands = (list) => {
    commands = list.map(({ name, description, argumentHint }) => ({ name, description, argumentHint }))
    // /mcp lo atiende la consola: el SDK solo devuelve un resumen
    if (!commands.some((c) => c.name === 'mcp')) commands.push({ name: 'mcp', description: 'Servidores MCP', argumentHint: '' })
    broadcast({ t: 'commands', commands })
  }

  const suggest = (text) => {
    suggestion = text
    broadcast({ t: 'suggestion', suggestion })
  }

  const modelState = () => ({
    models,
    selected: chosen ?? (models.find((m) => m.value === model) ?? models.find((m) => m.resolvedModel === model))?.value ?? null,
  })
  const sendModels = () => broadcast({ t: 'models', ...modelState() })

  /** Se marca solo si Claude Code aceptó el cambio; aplica desde la siguiente respuesta. */
  async function selectModel(value) {
    if (!alive || !models.some((m) => m.value === value)) return
    try {
      await stream.setModel(value)
      chosen = value
      sendModels()
      readContext() // cada modelo tiene su propia ventana
    } catch (err) {
      fail(err)
    }
  }

  /** Devuelve true si el mensaje no es parte de la conversación. */
  function onSystem(msg) {
    if (msg.type === 'prompt_suggestion') {
      suggest(msg.suggestion)
      return true
    }
    if (msg.subtype === 'commands_changed') {
      setCommands(msg.commands)
      return true
    }
    if (msg.type === 'rate_limit_event') {
      const { rateLimitType = 'plan', utilization, resetsAt, status: state } = msg.rate_limit_info
      limits[rateLimitType] = { utilization, resetsAt, status: state }
    } else if (msg.subtype === 'task_started' && !msg.ambient) {
      const key = msg.tool_use_id ?? msg.task_id
      tasks.set(msg.task_id, { id: msg.task_id, key, agent: msg.subagent_type ?? null, description: msg.description, tokens: 0 })
      if (msg.subagent_type) update(key, { taskId: msg.task_id, name: msg.subagent_type, description: msg.description, state: 'running' })
      if (msg.subagent_type && msg.prompt) addToAgent(key, { id: `${key}:prompt`, kind: 'user', text: msg.prompt })
    } else if (msg.subtype === 'task_progress' && tasks.has(msg.task_id)) {
      const agent = byTask(msg.task_id)
      if (agent) update(agent.id, { tokens: msg.usage.total_tokens, summary: msg.summary ?? agent.summary })
      tasks.set(msg.task_id, { ...tasks.get(msg.task_id), tokens: msg.usage.total_tokens, tool: msg.last_tool_name })
    } else if (
      msg.subtype === 'task_notification' ||
      (msg.subtype === 'task_updated' && ['completed', 'failed', 'killed'].includes(msg.patch.status))
    ) {
      const tracked = tasks.delete(msg.task_id)
      const agent = byTask(msg.task_id)
      const state = msg.status ?? msg.patch.status
      if (tracked && agent && state === 'completed') notice('subagent', agent.description)
      if (tracked && agent && state === 'failed') notice('error', agent.description)
      if (agent) update(agent.id, { state: state === 'killed' ? 'stopped' : state })
    } else return false
    publish()
    return true
  }

  async function* input() {
    while (!abortController.signal.aborted) {
      while (queue.length) {
        const next = queue.shift()
        // shouldQuery false: queda en la conversación sin abrir un turno; Claude lo lee junto con tu siguiente mensaje
        yield typeof next === 'string'
          ? { type: 'user', message: { role: 'user', content: next }, parent_tool_use_id: null }
          : { type: 'user', message: { role: 'user', content: next.content }, parent_tool_use_id: null, shouldQuery: false }
      }
      await new Promise((resolve) => (wake = resolve))
    }
  }

  function canUseTool(toolName, toolInput, options) {
    const ask = toolName === 'AskUserQuestion'
    const requestId = `req-${options.toolUseID}`
    const suggestions = options.suppressAlwaysAllowRule ? [] : (options.suggestions ?? [])
    const item = ask
      ? { id: requestId, kind: 'ask', questions: toolInput.questions, state: 'pending' }
      : {
          id: requestId,
          kind: 'permission',
          title: `${options.agentID ? `[${byTask(options.agentID)?.name ?? 'subagente'}] ` : ''}${options.title ?? `Claude quiere usar ${toolName}`}`,
          detail: describe(toolName, toolInput),
          canAlways: suggestions.length > 0,
          state: 'pending',
        }
    return new Promise((resolve) => {
      // extra: lo que se respondió, para que el historial lo muestre aunque se recargue
      const settle = (result, state, extra = {}) => {
        if (!pending.delete(requestId)) return false
        put({ ...item, state, ...extra })
        setStatus(pending.size ? 'waiting' : 'working')
        resolve(result)
        return true
      }
      pending.set(requestId, { settle, toolInput, suggestions, ask })
      options.signal.addEventListener('abort', () => settle({ behavior: 'deny', message: 'Interrumpido' }, 'cancelada'))
      put(item)
      setStatus('waiting')
      notice(ask ? 'question' : 'permission', ask ? item.questions?.[0]?.question : item.title)
    })
  }

  /** Devuelve false si la petición ya no está pendiente: solo se responde una vez. */
  function answer({ id: requestId, allow, always, message, answers }) {
    const request = pending.get(requestId)
    if (!request) return false
    const { settle, toolInput, suggestions, ask } = request
    if (!allow) return settle({ behavior: 'deny', message: message || 'El usuario lo rechazó' }, 'rechazada', message ? { message } : {})
    const updatedInput = ask ? { questions: toolInput.questions, answers } : toolInput
    const updatedPermissions = always && suggestions.length ? suggestions : undefined
    return settle({ behavior: 'allow', updatedInput, updatedPermissions }, ask ? 'respondida' : 'permitida', ask ? { answers } : updatedPermissions ? { always: true } : {})
  }

  /** Texto ya transmitido no se repite; las herramientas pasan de "running" a su resultado. */
  function addContent(msg, store, add) {
    const { content } = msg.message
    if (msg.type === 'assistant') {
      content.forEach((block, i) => {
        if (block.type === 'tool_use' && block.name !== 'AskUserQuestion') {
          add({ id: block.id, kind: 'tool', name: block.name, detail: describe(block.name, block.input), state: 'running' })
        } else if (block.type === 'text' && !streamed.has(msg.message.id)) {
          add({ id: `${msg.message.id}:${i}`, kind: 'assistant', text: block.text })
        }
      })
    } else if (Array.isArray(content)) {
      for (const block of content) {
        const tool = block.type === 'tool_result' && store.get(block.tool_use_id)
        if (tool) add({ ...tool, state: block.is_error ? 'error' : 'ok', result: textOf(block.content).slice(0, RESULT_MAX) })
      }
    }
  }

  function onAgentMessage(msg) {
    if (msg.type !== 'assistant' && msg.type !== 'user') return
    const key = msg.parent_tool_use_id
    const { items: store } = agentOf(key)
    addContent(msg, store, (item) => addToAgent(key, item))
  }

  function onMessage(msg) {
    if (msg.session_id) claudeId = msg.session_id
    // Solo señales de actividad del turno principal. Nunca reenviar contenido de pensamiento.
    if (!msg.parent_tool_use_id) {
      if (msg.type === 'tool_progress') progress('tool', msg.tool_name)
      if (msg.type === 'system' && msg.subtype === 'api_retry') progress('retry')
      if (msg.type === 'system' && msg.subtype === 'status') {
        if (msg.status === 'compacting') progress('compacting')
        else if (msg.status === 'requesting' || activity?.phase === 'compacting') progress('requesting')
      }
    }
    if (onSystem(msg)) return
    if (msg.parent_tool_use_id) return onAgentMessage(msg)
    if (msg.subtype === 'init') inventory = { skills: msg.skills?.length ?? 0, mcp: msg.mcp_servers?.length ?? 0, plugins: msg.plugins?.length ?? 0 }
    if (msg.type === 'assistant' || msg.type === 'result' || msg.subtype === 'init') readContext()
    if (msg.type === 'stream_event') {
      const { event } = msg
      if (event.type === 'message_start') {
        messageId = event.message.id
        progress('requesting')
      }
      if (event.type === 'content_block_start') {
        const block = event.content_block
        if (block.type === 'thinking') progress('thinking')
        if (block.type === 'tool_use') progress('tool', block.name)
      }
      if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta') progress('thinking')
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        progress('writing')
        const key = `${messageId}:${event.index}`
        streamed.add(messageId)
        put({ id: key, kind: 'assistant', text: (items.get(key)?.text ?? '') + event.delta.text })
      }
    } else if (msg.type === 'assistant' || msg.type === 'user') {
      const blocks = msg.message.content
      if (Array.isArray(blocks)) {
        const tool = blocks.findLast(block => block.type === 'tool_use')
        if (tool) progress('tool', tool.name)
        else if (blocks.some(block => block.type === 'tool_result')) progress('requesting')
      }
      addContent(msg, items, put)
    } else if (msg.type === 'system' && msg.subtype === 'local_command_output') {
      put({ id: `local-${++seq}`, kind: 'assistant', text: msg.content })
    } else if (msg.type === 'result') {
      costUSD = msg.total_cost_usd ?? costUSD
      const u = msg.usage ?? {}
      const input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
      if (input) cache = ((u.cache_read_input_tokens ?? 0) / input) * 100
      if (msg.is_error) put({ id: `error-${++seq}`, kind: 'error', text: msg.result || msg.errors?.join('\n') || msg.subtype })
      if (status !== 'idle' && !interrupted && handoff?.phase !== 'writing') {
        notice(msg.is_error ? 'error' : 'finished', msg.result || msg.errors?.[0])
      }
      interrupted = false
      turns++
      setStatus('idle')
      if (handoff?.phase === 'writing') finishRelay(msg)
    }
  }

  /** Solo entre turnos y sin nada vivo: lo que estaba en curso (git, integraciones, subagentes) ya terminó. */
  function startRelay() {
    if (!relay || handoff || !turns || !alive || status !== 'idle' || tasks.size || pending.size || queue.length) return
    if (!(context?.total >= relay.at)) return
    if (relayed && turns === 1) {
      // nació de un relevo y ya está sobre el umbral: relevarlo abriría otro igual, en cadena
      handoff = { phase: 'off' }
      put({ id: `note-${++seq}`, kind: 'note', text: `Este chat pasó el umbral de relevo (${Math.round(relay.at / 1000)}k) en su primer turno: el relevo automático queda desactivado aquí para no encadenar relevos.` })
      return
    }
    const file = handoffFile(relay.dir, repo, id)
    handoff = { file, prompt: `relay-${++seq}`, phase: 'writing', total: context.total }
    put({ id: `note-${++seq}`, kind: 'note', text: `Relevo: ${Math.round(context.total / 1000)}k de contexto. Claude cierra lo pendiente y escribe el resumen en ${file}.` })
    send(handoffPrompt({ file, total: context.total }), handoff.prompt)
  }

  /** Sin resumen completo no hay relevo, ni reintento: el chat sigue aquí y se dice por qué. */
  function finishRelay(msg) {
    const own = [...items.values()].filter((i) => i.kind === 'user' && i.id !== handoff.prompt && i.id !== 'relayed').map((i) => i.text)
    const said = [...(relayed?.said ?? []), ...own]
    let next = null
    let written = false
    try {
      written = !msg.is_error && finishHandoff(handoff.file, said)
      if (written) next = relay.onRelay({ from: id, file: handoff.file, model: chosen, claudeId, total: handoff.total, said })
    } catch (err) {
      fail(err)
    }
    if (!next) {
      handoff.phase = 'failed'
      const why = written ? `no se pudo abrir el chat nuevo (el resumen sí quedó en ${handoff.file})` : `el resumen no quedó completo en ${handoff.file}`
      put({ id: `error-${++seq}`, kind: 'error', text: `El relevo no se hizo: ${why}. Este chat sigue activo y no lo volverá a intentar; puedes seguir aquí o abrir un chat nuevo.` })
      return
    }
    handoff.phase = 'done'
    put({ id: `note-${++seq}`, kind: 'note', text: `Relevado por ${next}. Resumen: ${handoff.file}. Esta conversación queda guardada y se puede reabrir desde el historial.` })
    abortController.abort() // congelado: no acepta más mensajes, la conversación sigue en disco
    wake?.()
  }

  /** Repite la conversación guardada con el mismo formato que en vivo. */
  function replay() {
    for (const m of history) {
      if (m.parent_tool_use_id || m.isCompactSummary || m.is_meta || !m.message) continue
      // cada bloque se guarda aparte con el mismo message.id: el uuid evita que se pisen
      const message = { ...m.message, id: m.uuid }
      if (m.type === 'user') {
        const bash = bashItem(`${m.uuid}:bash`, textOf(message.content))
        if (bash) put(bash)
        const text = userText(message.content)
        if (text) put({ id: m.uuid, kind: 'user', text })
      }
      addContent({ type: m.type, message }, items, put)
    }
    for (const item of items.values()) if (item.state === 'running') item.state = 'sin resultado'
    const skipped = items.size - HISTORY_MAX
    if (skipped <= 0) return
    const last = [...items.values()].slice(-HISTORY_MAX)
    items.clear()
    for (const item of [{ id: 'skipped', kind: 'note', text: `Se omiten ${skipped} elementos anteriores.` }, ...last]) put(item)
  }
  replay()

  async function consume(stream) {
    try {
      for await (const msg of stream) onMessage(msg)
    } catch (err) {
      if (!abortController.signal.aborted) {
        if (!interrupted) notice('error', err.message)
        put({ id: `error-${++seq}`, kind: 'error', text: String(err.message ?? err) })
      }
    }
    alive = false
    tasks.clear()
    for (const { info } of agents.values()) if (info.state === 'running') update(info.id, { state: 'stopped' })
    setStatus('idle')
  }

  // el chat usa tu login de Claude Code: una API key del shell tendría prioridad sobre él
  const { ANTHROPIC_API_KEY: _ignored, ...env } = process.env

  const stream = run({
    prompt: input(),
    options: {
      cwd: repo,
      resume,
      model: initialModel,
      env,
      abortController,
      canUseTool,
      includePartialMessages: true,
      promptSuggestions: true,
      forwardSubagentText: true,
      agentProgressSummaries: true,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      settingSources: ['user', 'project', 'local'],
      // como `claude --dangerously-skip-permissions`: no pide permiso. Siguen llegando las
      // preguntas (AskUserQuestion), las reglas deny/ask de settings y los borrados críticos.
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
    },
  })
  consume(stream)
  // después de devolver el chat: setStatus avisa a quien lo está creando
  if (relayed) queueMicrotask(() => send(relayed.prompt, 'relayed'))
  stream.supportedCommands?.().then(setCommands, (err) =>
    put({ id: `error-${++seq}`, kind: 'error', text: `No se pudo leer la lista de comandos: ${err.message ?? err}` }),
  )

  stream.supportedModels?.().then(
    (list) => {
      models = list.map(({ value, resolvedModel, displayName, description }) => ({ value, resolvedModel, displayName, description }))
      sendModels()
    },
    (err) => put({ id: `error-${++seq}`, kind: 'error', text: `No se pudo leer la lista de modelos: ${err.message ?? err}` }),
  )

  const fail = (err) => put({ id: `error-${++seq}`, kind: 'error', text: String(err.message ?? err) })

  /** Solo estado: la configuración de un servidor puede traer tokens y no sale del backend. */
  async function showMcp(itemId, action) {
    put({ ...(items.get(itemId) ?? { id: itemId, kind: 'mcp', servers: [] }), busy: true, error: '' })
    let error = ''
    try {
      await action?.()
    } catch (err) {
      error = String(err.message ?? err)
    }
    try {
      const servers = (await stream.mcpServerStatus()).map(({ name, status: state, error, scope, tools }) => ({
        name,
        status: state,
        error,
        scope,
        tools: tools?.length ?? 0,
      }))
      put({ id: itemId, kind: 'mcp', servers, busy: false, error })
    } catch (err) {
      put({ ...items.get(itemId), busy: false, error: String(err.message ?? err) })
    }
  }

  function receive(msg) {
    if (msg.t === 'answer') answer(msg)
    else if (msg.t === 'model') selectModel(msg.value)
    else if (msg.t === 'send' && alive && String(msg.text).trim() === '/mcp') {
      put({ id: `user-${++seq}`, kind: 'user', text: '/mcp' })
      showMcp(`mcp-${++seq}`)
    } else if (msg.t === 'mcp' && alive && items.get(msg.id)?.kind === 'mcp') {
      const known = items.get(msg.id).servers.some((s) => s.name === msg.name)
      if (msg.action === 'refresh') showMcp(msg.id)
      else if (known && msg.action === 'reconnect') showMcp(msg.id, () => stream.reconnectMcpServer(msg.name))
      else if (known && msg.action === 'toggle') showMcp(msg.id, () => stream.toggleMcpServer(msg.name, msg.enabled === true))
    }
    else if (msg.t === 'stopAgent') {
      const taskId = agents.get(msg.id)?.info.taskId
      if (taskId && alive) stream.stopTask?.(taskId)?.catch(fail)
    }
    else if (msg.t === 'stop' && stream.interrupt && status !== 'idle') {
      interrupted = true
      stream.interrupt().catch(err => { interrupted = false; fail(err) })
    }
    else if (msg.t === 'send' && alive && handoff?.phase === 'writing') {
      put({ id: `note-${++seq}`, kind: 'note', text: 'Relevo en curso: tu mensaje no se envió. Escríbelo en el chat nuevo cuando abra.' })
    }
    else if (msg.t === 'send' && alive && /^!\s*\S/.test(String(msg.text ?? ''))) runBash(String(msg.text).replace(/^!\s*/, ''))
    else if (msg.t === 'send' && alive && String(msg.text ?? '').trim()) send(String(msg.text), `user-${++seq}`)
  }

  /** `!comando`: corre en el repo sin pasar por Claude; la salida queda en la conversación para su siguiente turno. */
  async function runBash(command) {
    const id = `bash-${++seq}`
    put({ id, kind: 'tool', name: 'Bash', mine: true, detail: command, state: 'running' })
    const transcript = bashTranscript({ command, ...(await shell(command, repo)) })
    put(bashItem(id, transcript))
    if (!alive) return
    queue.push({ content: transcript })
    wake?.()
  }

  function send(text, itemId) {
    queue.push(text)
    suggest('')
    put({ id: itemId, kind: 'user', text })
    setStatus('working')
    wake?.()
  }

  return {
    id,
    repo,
    agent: 'chat',
    get claudeId() {
      return claudeId
    },
    get alive() {
      return alive
    },
    get waiting() {
      return pending.size > 0
    },
    receive,
    get metrics() {
      return metrics()
    },
    attach(ws) {
      ws.send(JSON.stringify({ t: 'snapshot', items: [...items.values()], commands, suggestion, status, alive, activity, startedAt, ...modelState(),
        agents: [...agents.values()].map((a) => ({ ...a.info, items: [...a.items.values()] })) }))
      clients.add(ws)
      ws.on('close', () => clients.delete(ws))
      ws.on('message', (raw) => receive(JSON.parse(String(raw))))
    },
    close() {
      abortController.abort()
      wake?.()
      for (const ws of clients) ws.close()
    },
  }
}
