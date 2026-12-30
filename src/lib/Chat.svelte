<script>
  import AgentCall from './AgentCall.svelte'
  import ToolCall from './ToolCall.svelte'
  import ClaudeStatus from './ClaudeStatus.svelte'
  import StatusLine from './StatusLine.svelte'
  let activity = $state(null)
  let startedAt = $state(null)
  import { onMount, tick, untrack } from 'svelte'
  import ChatMessage from './ChatMessage.svelte'
  import { codeMarks, openCode } from './md.js'
  import { t } from './ui.svelte.js'

  let { id, repo, metrics = null, active, onquit, busy = $bindable() } = $props()

  // rama del repo del chat: la cambian Claude, una terminal o VS Code sin avisar, así que se relee
  // al terminar cada turno, al volver a la ventana y cada pocos segundos mientras el chat está a la vista
  let branch = $state('')
  function readBranch() {
    if (!repo) return
    fetch(`/api/branch?repo=${encodeURIComponent(repo)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => g && (branch = g.branch))
      .catch(() => {}) // sin conexión: se queda la última conocida y el siguiente ciclo reintenta
  }
  $effect(() => {
    if (status === 'idle') readBranch()
  })
  $effect(() => {
    if (!active) return
    readBranch()
    const timer = setInterval(() => document.visibilityState === 'visible' && readBranch(), 3000)
    window.addEventListener('focus', readBranch)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', readBranch)
    }
  })

  // propio de la consola, no de Claude: no se manda al agente
  let QUIT = $derived({ name: 'q', argumentHint: '', description: t('Cerrar este chat') })

  let items = $state([])
  let agents = $state([]) // subagentes, cada uno con su conversación
  let viewing = $state(null) // null = el chat principal
  let status = $state('idle')
  let alive = $state(true)
  let connected = $state(false)
  let text = $state('')
  let code = $derived(openCode(text))
  let commands = $state([])
  let models = $state([])
  let model = $state(null) // value del modelo en uso
  let suggestion = $state('')
  let cursor = $state(0)
  let hidden = $state(false) // Esc cierra la lista hasta que cambie el texto
  let picked = $state({}) // `${petición}/${índice}` -> etiquetas elegidas
  let other = $state({}) // respuesta libre o comentario al rechazar
  let log, box, mirror, ws

  // solo mientras se escribe el nombre: "/flo", no "/flow algo"
  let matches = $derived.by(() => {
    const typed = /^\/(\S*)$/.exec(text)?.[1]
    if (typed === undefined || hidden) return []
    const found = [QUIT, ...commands].filter((c) => c.name.includes(typed))
    return found.sort((a, b) => b.name.startsWith(typed) - a.name.startsWith(typed) || a.name.localeCompare(b.name))
  })

  function complete_(command) {
    text = `/${command.name} `
    box?.focus()
  }

  let running = $derived(agents.filter(a => a.state === 'running'))
  // para la pestaña: 'waiting' | 'working' | null
  $effect(() => {
    busy = !connected || !alive ? null : status === 'waiting' ? 'waiting' : status !== 'idle' || running.length ? 'working' : null
  })
  let agent = $derived(agents.find((a) => a.id === viewing))
  let shown = $derived(agent ? agent.items : items)
  const AGENT_STATE = { running: 'corriendo', completed: 'terminó', failed: 'falló', stopped: 'detenido' }

  const MCP = { connected: 'conectado', failed: 'falló', 'needs-auth': 'requiere autenticación', pending: 'conectando', disabled: 'desactivado' }
  const MCP_ORDER = ['needs-auth', 'failed', 'pending', 'connected', 'disabled']
  const sorted = (servers) =>
    servers.toSorted((a, b) => MCP_ORDER.indexOf(a.status) - MCP_ORDER.indexOf(b.status) || a.name.localeCompare(b.name))

  export function show(key) {
    viewing = key
    follow(true)
  }

  function upsert(list, item) {
    const at = list.findIndex((i) => i.id === item.id)
    if (at < 0) list.push(item)
    else list[at] = item
  }

  function agentFor(key) {
    if (!agents.some((a) => a.id === key)) agents.push({ id: key, name: t('agente'), description: '', state: 'running', items: [] })
    return agents.find((a) => a.id === key)
  }


  const post = (msg) => ws?.readyState === 1 && (ws.send(JSON.stringify(msg)), true)

  /** Deja el texto en la caja; el usuario da Enter (igual que en la terminal). */
  export function send(value, enter = false) {
    text = value
    box?.focus()
    // sin conexión, o con una pregunta abierta (no debe tomarse como respuesta), el texto se queda en la caja
    if (enter && !req) submit()
  }

  async function follow(force) {
    const atEnd = force || (log && log.scrollHeight - log.scrollTop - log.clientHeight < 80)
    await tick()
    if (atEnd) log?.scrollTo({ top: log.scrollHeight })
  }

  function onmessage(e) {
    const msg = JSON.parse(e.data)
    if (msg.t === 'item') {
      if ((msg.agent ?? null) === viewing) follow(msg.item.kind !== 'assistant')
      return upsert(msg.agent ? agentFor(msg.agent).items : items, msg.item)
    }
    if (msg.t === 'agent') return Object.assign(agentFor(msg.agent.id), msg.agent)
    if (msg.t === 'commands') return (commands = msg.commands)
    if (msg.t === 'models') return ((models = msg.models), (model = msg.selected))
    if (msg.t === 'suggestion') return (suggestion = msg.suggestion)
    if (msg.t === 'snapshot') {
      items = msg.items
      agents = msg.agents
      commands = msg.commands
      models = msg.models
      model = msg.selected
      suggestion = msg.suggestion
      follow(true)
    }
    activity = msg.activity
    startedAt = msg.startedAt
    status = msg.status
    alive = msg.alive
  }

  function submit(event) {
    event?.preventDefault()
    if (req) return enter()
    if (text.trim() === '/q') return onquit()
    if (text.trim() && post({ t: 'send', text })) (text = ''), (recall = 0)
  }

  let recall = 0 // cuántos mensajes hacia atrás se está viendo; 0 = lo que se está escribiendo
  let draft = ''

  /** Flecha arriba/abajo como en la terminal: solo desde la primera/última línea, para no romper la edición. */
  function recallSent(e) {
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]
    if (!step || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return false
    const { selectionStart, selectionEnd } = e.target
    if (step > 0 ? text.slice(0, selectionStart).includes('\n') : !recall || text.slice(selectionEnd).includes('\n')) return false
    const sent = items.filter((i) => i.kind === 'user').map((i) => i.text)
    const next = Math.min(recall + step, sent.length)
    if (next === recall) return false
    e.preventDefault()
    if (!recall) draft = text
    recall = next
    text = recall ? sent.at(-recall) : draft
    hidden = true // un "/comando" recuperado no abre la lista, que se quedaría con las flechas
    tick().then(() => box.setSelectionRange(text.length, text.length))
    return true
  }

  let escapeTimer = $state(null)
  let canStop = $derived(active && !agent && connected && alive && status !== 'idle')

  function resetEscape() {
    clearTimeout(escapeTimer)
    escapeTimer = null
  }

  function stop() {
    resetEscape()
    if (canStop) post({ t: 'stop' })
  }

  $effect(() => {
    // No arrastrar una pulsación a otra sesión, turno o pregunta.
    if (!canStop) return
    req?.id
    return resetEscape
  })

  function keydown(e) {
    if (e.key !== 'Escape' || e.isComposing) resetEscape()
    if (e.key === 'Escape' && !e.isComposing && canStop) {
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      if (escapeTimer !== null) return stop()
      if (matches.length) hidden = true
      // Esperar la segunda pulsación antes de omitir o rechazar una petición.
      const pending = req?.id
      escapeTimer = setTimeout(() => {
        resetEscape()
        if (pending && pending === req?.id && canStop && document.activeElement === box) skip()
      }, 800)
      return
    }
    if (req) return requestKey(e)
    // Tab acepta la sugerencia solo con la caja vacía; si no, sigue moviendo el foco
    if (e.key === 'Tab' && !e.shiftKey && !text && suggestion) {
      e.preventDefault()
      return (text = suggestion)
    }
    if (matches.length && !e.isComposing) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step) {
        e.preventDefault()
        cursor = (cursor + step + matches.length) % matches.length
        document.getElementById(`${id}-cmd-${cursor}`)?.scrollIntoView({ block: 'nearest' })
        return
      }
      if (e.key === 'Escape') return (hidden = true)
      // con el nombre ya completo, Enter envía
      const exact = matches[cursor]?.name === text.slice(1)
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !exact)) {
        e.preventDefault()
        return complete_(matches[cursor])
      }
    }
    if (recallSent(e)) return
    // dentro de un bloque ``` sin cerrar, Enter agrega línea (como en Slack)
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && code !== 'triple') submit(e)
  }

  function choose(key, label, multi) {
    const now = picked[key] ?? []
    if (!multi) other[key] = ''
    picked[key] = now.includes(label) ? now.filter((l) => l !== label) : multi ? [...now, label] : [label]
  }

  const answerFor = (item, i) => {
    const key = `${item.id}/${i}`
    const free = other[key]?.trim()
    const chosen = picked[key] ?? []
    return (item.questions[i].multiSelect ? [...chosen, ...(free ? [free] : [])] : free ? [free] : chosen).join(', ')
  }
  const complete = (item) => item.questions.every((_, i) => answerFor(item, i))

  function reply(item) {
    const answers = Object.fromEntries(item.questions.map((q, i) => [q.question, answerFor(item, i)]))
    post({ t: 'answer', id: item.id, allow: true, answers })
  }

  // --- La petición pendiente (pregunta o permiso) se responde en la caja de texto, como en la consola de Claude ---
  let req = $derived(items.find((i) => (i.kind === 'ask' || i.kind === 'permission') && i.state === 'pending'))
  let qi = $state(0) // pregunta que se está respondiendo
  let oi = $state(0) // opción resaltada
  let question = $derived(req?.kind === 'ask' ? req.questions[qi] : null)
  let qkey = $derived(req ? `${req.id}/${qi}` : '')
  let choices = $derived(
    !req ? []
    : req.kind === 'permission'
      ? [
          { id: 'allow', label: t('Permitir') },
          ...(req.canAlways ? [{ id: 'always', label: t('Permitir siempre'), description: t('No vuelve a preguntar por esto') }] : []),
          { id: 'deny', label: t('Rechazar') },
        ]
      : question.options.map((o) => ({ id: o.label, label: o.label, description: o.description })),
  )

  // lo que estabas escribiendo cuando llegó la petición vuelve a la caja al terminar
  let lastReq = null
  let stash = ''
  $effect(() => {
    const now = req?.id ?? null
    untrack(() => {
      if (now === lastReq) return
      if (now && !lastReq) stash = text
      text = now ? '' : stash
      if (!now) stash = ''
      lastReq = now
      qi = oi = 0
    })
  })

  const decide = (choice, message) =>
    post(choice === 'deny' ? { t: 'answer', id: req.id, allow: false, message } : { t: 'answer', id: req.id, allow: true, always: choice === 'always' })

  /** Siguiente pregunta; en la última, envía si todas tienen respuesta o salta a la que falte. */
  function advance() {
    if (qi < req.questions.length - 1) return ((qi += 1), (oi = 0))
    const missing = req.questions.findIndex((_, i) => !answerFor(req, i))
    if (missing === -1) reply(req)
    else (qi = missing), (oi = 0)
  }

  /** Clic, número o Enter sobre una opción. */
  function pick(i) {
    oi = i
    if (req.kind === 'permission') return decide(choices[i].id)
    if (question.multiSelect) return choose(qkey, choices[i].label, true)
    picked[qkey] = [choices[i].label]
    other[qkey] = ''
    advance()
  }

  /** Enter: con texto, es «otra respuesta» (o el comentario al rechazar un permiso); sin texto, la opción resaltada. */
  function enter() {
    const free = text.trim()
    if (req.kind === 'permission') return free ? decide('deny', free) : pick(oi)
    if (free) {
      other[qkey] = free
      if (!question.multiSelect) picked[qkey] = []
      text = ''
      return advance()
    }
    if (question.multiSelect && picked[qkey]?.length) return advance()
    pick(oi)
  }

  const skip = () =>
    req.kind === 'ask'
      ? post({ t: 'answer', id: req.id, allow: false, message: 'El usuario prefirió no responder' })
      : decide('deny', text.trim() || undefined)

  /** Teclas mientras hay una petición: las flechas y los números mueven las opciones solo con la caja vacía. */
  function requestKey(e) {
    if (e.isComposing) return
    const empty = !text
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    const tab = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (step && empty) oi = (oi + step + choices.length) % choices.length
    else if (empty && /^[1-9]$/.test(e.key) && Number(e.key) <= choices.length) pick(Number(e.key) - 1)
    else if (empty && e.key === ' ' && question?.multiSelect) choose(qkey, choices[oi].label, true)
    else if (tab && empty && req.kind === 'ask' && req.questions.length > 1) (qi = (qi + tab + req.questions.length) % req.questions.length), (oi = 0)
    else if (e.key === 'Escape') skip()
    else if (e.key === 'Enter' && !e.shiftKey) enter()
    else return
    e.preventDefault()
  }

  const STATE = { respondida: 'Respondida', rechazada: 'Rechazada', permitida: 'Permitida', cancelada: 'Cancelada' }
  /** Lo respondido, para la línea del historial: del servidor si lo guardó, si no de lo elegido aquí. */
  const answered = (item, q, i) => item.answers?.[q.question] ?? answerFor(item, i)

  onMount(() => {
    ws = new WebSocket(`ws://${location.host}/chat/${id}`)
    ws.onopen = () => (connected = true)
    ws.onclose = () => (connected = false)
    ws.onmessage = onmessage
    return () => ws.close()
  })

  $effect(() => {
    if (active) requestAnimationFrame(() => box?.focus())
  })
</script>

{#snippet stopIcon()}
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
    <rect x="2" y="2" width="12" height="12" rx="2" fill="currentColor" />
  </svg>
{/snippet}

<div class="chat" hidden={!active}>
  {#if agent}
    <div class="agent-head">
      <button class="btn ghost" onclick={() => show(null)}>← Chat{status === 'waiting' ? ` · ${t('te espera')}` : ''}</button>
      <span class="subject" title={agent.description}>{agent.summary || agent.description || agent.name}</span>
      <span class="muted">{t(AGENT_STATE[agent.state] ?? agent.state)}{agent.tokens ? ` · ${Math.round(agent.tokens / 1000)}k tokens` : ''}</span>
      {#if agent.state === 'running'}<button class="btn stop" aria-label={t('Detener')} title={t('Detener')} onclick={() => post({ t: 'stopAgent', id: agent.id })}>{@render stopIcon()}</button>{/if}
    </div>
  {/if}

  <div class="log" bind:this={log} aria-live="polite">
    {#each shown as item (item.id)}
      {#if item.kind === 'user' || item.kind === 'assistant'}
        <ChatMessage text={item.text} user={item.kind === 'user'} />
      {:else if item.kind === 'error'}
        <p class="error" role="alert">{item.text}</p>
      {:else if item.kind === 'note'}
        <p class="muted">{item.text}</p>
      {:else if item.kind === 'mcp'}
        <section class="card mcp" aria-busy={item.busy}>
          <div class="mcp-row">
            <strong>Servidores MCP ({item.servers.length})</strong>
            <button class="btn ghost" disabled={item.busy} onclick={() => post({ t: 'mcp', id: item.id, action: 'refresh' })}>
              {t(item.busy ? 'Consultando…' : 'Actualizar')}
            </button>
          </div>
          {#if item.error}<p class="error" role="alert">{item.error}</p>{/if}
          {#each sorted(item.servers) as s (s.name)}
            <div class="mcp-row">
              <span class="dot" data-state={{ connected: 'ok', failed: 'error' }[s.status] ?? s.status}></span>
              <span class="mcp-name">
                <strong>{s.name}</strong>
                <span class="muted">{t(MCP[s.status] ?? s.status)}{s.tools ? ` · ${t('{n} herramientas', { n: s.tools })}` : ''}{s.error ? ` · ${s.error}` : ''}</span>
              </span>
              {#if s.status === 'failed' || s.status === 'needs-auth' || s.status === 'pending'}
                <button class="btn" disabled={item.busy} onclick={() => post({ t: 'mcp', id: item.id, action: 'reconnect', name: s.name })}>{t('Reconectar')}</button>
              {/if}
              <button class="btn ghost" disabled={item.busy}
                onclick={() => post({ t: 'mcp', id: item.id, action: 'toggle', name: s.name, enabled: s.status === 'disabled' })}>
                {t(s.status === 'disabled' ? 'Activar' : 'Desactivar')}
              </button>
            </div>
          {/each}
          {#if item.servers.some((s) => s.status === 'needs-auth')}
            <p class="muted">{t('La autenticación no se puede hacer desde el chat: abre')} <strong>+ Claude</strong> {t('(terminal), escribe')} <code>/mcp</code> {t('y luego «Reconectar» aquí.')}</p>
          {/if}
        </section>
      {:else if item.kind === 'tool'}
        {#if item.name === 'Agent' || item.name === 'Task'}
          <AgentCall {item} agent={agents.find(a => a.id === item.id)} {show} />
        {:else}
          <ToolCall {item} />
        {/if}
      {:else if item.kind === 'permission' || item.kind === 'ask'}
        <!-- la petición se responde abajo, en la caja; aquí queda la constancia -->
        <div class="request-log" data-state={item.state}>
          {#if item.state === 'pending'}
            <span class="wait">{t(item.kind === 'ask' ? 'Pregunta esperando tu respuesta' : 'Permiso esperando tu respuesta')} ↓</span>
          {:else if item.kind === 'permission'}
            <span><strong>{item.title}</strong> · {t(STATE[item.state] ?? item.state)}{item.always ? ` · ${t('siempre')}` : ''}</span>
            {#if item.message}<span class="muted">«{item.message}»</span>{/if}
          {:else}
            {#each item.questions as q, i}
              <span><strong>{q.question}</strong> → {item.state === 'respondida' ? answered(item, q, i) : t(STATE[item.state] ?? item.state)}</span>
            {/each}
          {/if}
        </div>
      {/if}
    {:else}
      <p class="muted">{#if agent}{t('Este subagente todavía no ha enviado mensajes.')}{:else}{t('Escribe lo que necesitas. Los comandos como')} <code>/flow</code> {t('funcionan igual.')}{/if}</p>
    {/each}
  </div>

  <form onsubmit={submit} hidden={!!agent}>
    <ClaudeStatus {status} {activity} {startedAt} {connected} {alive} active={active && !agent} background={running.length} {branch} {repo} onbranch={(b) => (branch = b)} />
    {#if req}
      <section class="request" aria-label={t(req.kind === 'ask' ? 'Pregunta de Claude' : 'Permiso para Claude')}>
        {#if req.kind === 'ask'}
          {#if req.questions.length > 1}
            <div class="steps" role="tablist" aria-label={t('Preguntas')}>
              {#each req.questions as q, i}
                <button type="button" role="tab" aria-selected={i === qi} class:answered={answerFor(req, i)}
                  onclick={() => ((qi = i), (oi = 0), box?.focus())}>{q.header || `${i + 1}`}</button>
              {/each}
              <span class="muted">{qi + 1}/{req.questions.length}</span>
            </div>
          {/if}
          <h3>{question.question}</h3>
          {#if question.multiSelect}<p class="muted hint">{t('Varias opciones: Espacio marca, Enter continúa.')}</p>{/if}
        {:else}
          <h3>{req.title}</h3>
          {#if req.detail}<pre>{req.detail}</pre>{/if}
        {/if}
        <ol class="choices" role="listbox" aria-label={t('Opciones')}>
          {#each choices as c, i (c.id)}
            {@const on = req.kind === 'ask' && (picked[qkey] ?? []).includes(c.label)}
            <li role="option" aria-selected={i === oi}>
              <button type="button" tabindex="-1" class:on class:deny={c.id === 'deny'} onclick={() => (pick(i), box?.focus())}>
                <kbd>{i + 1}</kbd>
                <span class="label">{c.label}{#if on} ✓{/if}</span>
                {#if c.description}<span class="muted about">{c.description}</span>{/if}
              </button>
            </li>
          {/each}
        </ol>
      </section>
    {:else if matches.length}
      <ul class="commands" id="{id}-commands" role="listbox" aria-label={t('Comandos')}>
        {#each matches as c, i (c.name)}
          <li id="{id}-cmd-{i}" role="option" aria-selected={i === cursor}>
            <button type="button" tabindex="-1" onclick={() => complete_(c)}>
              <strong>/{c.name}</strong> <span class="muted">{c.argumentHint}</span>
              <span class="muted about">{c.description}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if models.length && !req}
      <div class="models" role="group" aria-label={t('Modelo')}>
        {#each models as m (m.value)}
          <button type="button" class="btn" aria-pressed={m.value === model} title={m.description}
            disabled={!connected || !alive} onclick={() => post({ t: 'model', value: m.value })}>{m.displayName}</button>
        {/each}
      </div>
    {/if}
    {#if code}<p class="code-mode">{t(code === 'triple' ? 'Bloque de código: Enter agrega una línea · ciérralo con ``` para enviar' : 'Código en línea sin cerrar: ciérralo con `')}</p>{/if}
    {#if text.startsWith('!')}<p class="bash-mode">{t('Modo shell: corre en el repo y Claude ve la salida en su siguiente turno')}</p>{/if}
    <div class="box">
    <!-- Espejo detrás del textarea: pinta el fondo de los tramos `código` y ```bloques``` -->
    <div class="mirror" class:mono={text.startsWith('!') || code === 'triple'} aria-hidden="true" bind:this={mirror}>{@html codeMarks(text)}</div>
    <textarea bind:this={box} bind:value={text} onkeydown={keydown} onblur={resetEscape} onscroll={() => (mirror.scrollTop = box.scrollTop)} rows="3" aria-label={t('Mensaje para Claude')} class:bash={text.startsWith('!')} class:code={code === 'triple'}
      oninput={() => ((cursor = 0), (hidden = false), (recall = 0))} aria-controls="{id}-commands"
      aria-activedescendant={matches.length ? `${id}-cmd-${cursor}` : undefined}
      placeholder={req
        ? t(req.kind === 'ask' ? '↑↓ o número para elegir · o escribe otra respuesta · Esc omite' : '↑↓ o número para elegir · o escribe qué hacer distinto y Enter lo rechaza · Esc rechaza')
        : suggestion ? `${suggestion}  (Tab)` : t('Enter envía · Shift+Enter agrega una línea')}></textarea>
    </div>
    <div class="row">
      {#if escapeTimer !== null}
        <span class="stop-hint" role="status"><kbd>Esc</kbd> → {t('Detener')}</span>
      {/if}
      {#if status !== 'idle'}
        <button type="button" class="btn stop" onclick={stop} disabled={!canStop}
          aria-label={t('Detener')} title={t('Detener') + ' (Esc Esc)'} class:armed={escapeTimer !== null}>
          {@render stopIcon()}
        </button>
      {/if}
      {#if req}
        <button type="button" class="btn ghost" onclick={skip}>{t(req.kind === 'ask' ? 'Omitir' : 'Rechazar')} <kbd>Esc</kbd></button>
        {#if req.kind === 'ask'}
          <button class="btn primary" disabled={!connected || !alive}>
            {t(qi < req.questions.length - 1 ? 'Siguiente' : 'Responder')} <kbd>↵</kbd>
          </button>
        {:else if text.trim()}
          <button class="btn primary" disabled={!connected || !alive}>{t('Rechazar con este comentario')} <kbd>↵</kbd></button>
        {/if}
      {:else}
        <button class="btn primary" disabled={!connected || !alive || !text.trim()}>{t('Enviar')}</button>
      {/if}
    </div>
    <StatusLine {metrics} active={active && !agent} />
  </form>

  {#if running.length && !agent}
    <nav class="agents" aria-label={t('Subagentes en curso')}>
      <div class="caption">{t('Subagentes en curso')} · {running.length}</div>
      {#each running as a (a.id)}
        <button title={a.description || a.name} onclick={() => show(a.id)}>
          <span class="dot"></span>
          <span class="task">
            <strong>{a.description || a.name}</strong>
            {#if a.summary && a.summary !== a.description}<span class="muted">{a.summary}</span>{/if}
          </span>
          <span class="arrow" aria-hidden="true">›</span>
        </button>
      {/each}
    </nav>
  {/if}
</div>

<style>
  .chat { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .chat[hidden] { display: none; }
  .log { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px; overflow-wrap: anywhere; }
  .log > p { white-space: pre-wrap; margin: 0 0 12px; }
  .error { color: var(--alert); }
  pre { margin: 6px 0; max-height: 220px; overflow: auto; padding: 8px 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--border); font: 12px var(--mono); white-space: pre-wrap; }
  .dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--active); }
  .dot[data-state='ok'] { background: var(--ok); }
  .dot[data-state='error'] { background: var(--alert); }
  .card { margin-bottom: 12px; padding: 12px; border: 1px solid var(--wait); border-radius: 10px; background: var(--surface); }
  .card.done { border-color: var(--border); opacity: 0.65; }
  /* constancia de preguntas y permisos en el historial */
  .request-log { display: flex; flex-direction: column; gap: 2px; margin: 0 0 12px; padding: 6px 10px; border-left: 2px solid var(--border); font-size: 12.5px; }
  .request-log[data-state=pending] { border-left-color: var(--wait); }
  .request-log .wait { color: var(--wait); }

  /* la petición pendiente, acoplada a la caja de texto */
  .request { margin-bottom: 8px; padding: 10px 12px; border: 1px solid color-mix(in oklab, var(--wait) 55%, var(--border)); border-radius: 10px; background: var(--surface); }
  .request h3 { margin: 0 0 8px; font-size: 13.5px; font-weight: 600; line-height: 1.45; }
  .request .hint { margin: -4px 0 8px; font-size: 12px; }
  .request pre { margin: 0 0 8px; }
  .steps { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; }
  .steps button { height: 24px; padding: 0 9px; border: 1px solid var(--border); border-radius: 999px; background: none; color: var(--muted); font-size: 12px; cursor: pointer; }
  .steps button.answered { color: var(--text); }
  .steps button.answered::after { content: ' ✓'; color: var(--ok); }
  .steps button[aria-selected=true] { border-color: var(--accent); color: var(--text); }
  .steps .muted { margin-left: auto; font-size: 12px; }
  .choices { display: flex; flex-direction: column; gap: 2px; max-height: 240px; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
  .choices button {
    display: grid; grid-template-columns: auto 1fr; column-gap: 10px; align-items: baseline; width: 100%;
    padding: 6px 8px; border: 0; border-radius: 7px; background: none; text-align: left; cursor: pointer;
    transition: background-color 100ms ease;
  }
  .choices .about { grid-column: 2; font-size: 12px; }
  .choices [aria-selected=true] button { background: var(--raised); }
  .choices button.on .label { color: var(--accent); font-weight: 600; }
  .choices button.deny .label { color: var(--alert); }
  kbd { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 4px; border: 1px solid var(--border); border-radius: 4px; color: var(--muted); font: 11px var(--mono); }
  .choices [aria-selected=true] kbd { border-color: var(--accent); color: var(--accent); }
  .btn.stop { width: 32px; padding: 0; justify-content: center; border-radius: 50%; color: var(--text); }
  .btn.stop:hover, .btn.stop.armed { color: var(--alert); border-color: currentColor; }
  .stop-hint { align-self: center; color: var(--muted); font-size: 12px; }
  .row kbd { margin-left: 2px; border-color: currentColor; color: inherit; opacity: 0.7; }
  input, textarea { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: inherit; font: inherit; }
  textarea { resize: none; position: relative; background: transparent; }
  .box { position: relative; border-radius: 8px; background: var(--bg); }
  .mirror { position: absolute; inset: 0; padding: 8px 10px; border: 1px solid transparent; white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; color: transparent; pointer-events: none; }
  .mirror.mono { font-family: var(--mono); }
  .mirror :global(mark) { color: transparent; background: var(--raised); border-radius: 3px; box-shadow: 0 0 0 2px var(--raised); }
  textarea.bash { border-color: var(--wait); font-family: var(--mono); }
  .bash-mode { margin: 0 0 6px; color: var(--wait); font-size: 12px; }
  textarea.code { font-family: var(--mono); }
  .code-mode { margin: 0 0 6px; color: var(--muted); font-size: 12px; }
  input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 8px; }
  .mcp { border-color: var(--border); }
  .mcp-row { display: flex; align-items: center; gap: 8px; padding: 5px 0; }
  .mcp-row > strong, .mcp-name { flex: 1; min-width: 0; }
  .mcp-name strong { display: block; }
  .mcp-name .muted { font-size: 12px; }
  .dot[data-state='needs-auth'] { background: var(--wait); }
  .dot[data-state='disabled'], .dot[data-state='sin resultado'] { background: var(--faint); }
  .agents { flex: none; max-height: min(28%, 190px); overflow-y: auto; border-top: 1px solid var(--border); background: var(--surface); }
  .caption { padding: 9px 16px 4px; color: var(--muted); font-size: 11px; font-weight: 600; }
  .agents button { display: flex; width: 100%; align-items: center; gap: 10px; min-height: 40px; padding: 7px 16px; border: 0; background: none; cursor: pointer; text-align: left; }
  .agents button:hover { background: var(--raised); }
  .agents button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .task { min-width: 0; flex: 1; font-size: 12.5px; }
  .task > * { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .task strong { font-weight: 550; }
  .task .muted { font-size: 12px; }
  .arrow { color: var(--muted); font-size: 18px; }
  @media (prefers-reduced-motion: no-preference) {
    .agents .dot { animation: pulse 1.8s infinite; }
  }
  @keyframes pulse { 50% { box-shadow: 0 0 0 4px #6ea8fe30; } }
  .agent-head { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; font-size: 12.5px; border-bottom: 1px solid var(--border); }
  .subject { flex: 1 1 120px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .models { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .models button { height: 26px; font-size: 12px; }
  .models button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  form[hidden] { display: none; }
  form { padding: 8px 12px 12px; border-top: 1px solid var(--border); }
  .commands { max-height: 220px; overflow-y: auto; margin: 0 0 8px; padding: 4px; list-style: none; border: 1px solid var(--border); border-radius: 8px; background: var(--raised); }
  .commands button { display: block; width: 100%; padding: 5px 8px; border: 0; border-radius: 6px; background: none; text-align: left; cursor: pointer; }
  .commands [aria-selected='true'] button { background: var(--border); }
  .about { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 12px; }
</style>
