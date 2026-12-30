// Backend de la consola como plugin de Vite: un solo proceso, un solo puerto.
// - /api/*  estado del flow (siempre a través de flow.py, único escritor del YAML) y sesiones
// - /pty/:id  WebSocket hacia el pty de un agente
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, watch, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as pty from 'node-pty'
import { getSessionInfo, getSessionMessages, listSessions } from '@anthropic-ai/claude-agent-sdk'
import { WebSocketServer } from 'ws'
import { createChat } from './chat.js'
import { createDevMetrics } from './devMetrics.js'
import { branches, createGithub, currentBranch, switchBranch } from './github.js'
import { startPrompt } from './relay.js'
import { createNotifications } from './notifications.js'
import { monitorFlow } from './notificationFlow.js'
import { createRemote } from './remote.js'

const BUFFER_MAX = 400_000 // caracteres de scrollback que se repiten al reconectar
const BODY_MAX = 64 * 1024

/** Solo páginas servidas por esta misma consola en loopback pueden hablarle al backend.
 *  Sin esto, cualquier web abierta en el navegador podría abrir ws://127.0.0.1 y escribir
 *  en una terminal con tus permisos.
 *  remote = { host, user }: además, lo que llega por `tailscale serve` desde tu cuenta. */
export function allowed(req, { needOrigin, remote = null }) {
  const login = req.headers['tailscale-user-login']
  if (login !== undefined) return remoteAllowed(req, remote, login)
  // un proxy sin identidad de Tailscale (p. ej. Funnel) nunca cuenta como loopback
  if (req.headers['x-forwarded-for'] || req.headers.forwarded) return false
  const host = req.headers.host ?? ''
  const name = host.replace(/:\d+$/, '')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(name)) return false
  const origin = req.headers.origin
  if (!origin) return !needOrigin
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/** Solo tu login de Tailscale. La app de iOS no manda Origin; un navegador siempre lo manda
 *  en POST y WebSocket, y solo vale si es la propia página servida por ese host. */
function remoteAllowed(req, remote, login) {
  if (!remote?.host || !remote?.user || login !== remote.user) return false
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === remote.host
  } catch {
    return false
  }
}

/** Ruta escrita a mano -> carpeta existente, absoluta. */
export function repoDir(input) {
  const raw = String(input ?? '').trim().replace(/^~(?=$|\/)/, os.homedir())
  if (!path.isAbsolute(raw)) throw new Error('usa una ruta absoluta o que empiece con ~')
  const dir = path.resolve(raw)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`no es una carpeta: ${dir}`)
  return dir
}

/** Selector de carpetas de macOS (el navegador no entrega rutas). null = el usuario canceló. */
const pickFolder = () =>
  new Promise((resolve, reject) => {
    const script = ['activate', 'POSIX path of (choose folder with prompt "Agregar repo")']
    execFile('osascript', script.flatMap((line) => ['-e', line]), (err, stdout, stderr) => {
      if (!err) resolve(stdout.trim())
      else if (stderr.includes('-128')) resolve(null)
      else reject(new Error(stderr.trim() || err.message))
    })
  })

/** Cambios de Settings validados: { agents?, relayAt? }. Los agentes se ejecutan con tus permisos. */
export function settingsPatch(body) {
  const out = {}
  if (body.agents !== undefined) {
    if (!body.agents || typeof body.agents !== 'object' || Array.isArray(body.agents)) throw new Error('agents debe ser un objeto')
    for (const [name, argv] of Object.entries(body.agents)) {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(name) || name === 'chat') throw new Error(`nombre de agente inválido: ${name}`)
      if (!Array.isArray(argv) || !argv.length || !argv.every((a) => typeof a === 'string' && a)) throw new Error(`comando inválido para ${name}`)
    }
    out.agents = body.agents
  }
  if (body.relayAt !== undefined) {
    if (!Number.isInteger(body.relayAt) || body.relayAt < 50_000 || body.relayAt > 1_000_000)
      throw new Error('el umbral de relevo debe ser un entero entre 50000 y 1000000')
    out.relayAt = body.relayAt
  }
  if (body.sound !== undefined) {
    if (body.sound !== null && !SOUND_PROFILES.includes(body.sound)) throw new Error('perfil de sonido desconocido')
    out.sound = body.sound
  }
  return out
}

export const SOUND_PROFILES = ['terminal', 'walnut']
// los tres sonidos de cada perfil: hace falta tu respuesta, terminó, se detuvo
const SOUND_OF = { question: 'input', permission: 'input', review: 'input', finished: 'done', done: 'done', blocked: 'blocked', error: 'blocked' }

/** Archivo de sounds/ para un aviso, o null si el perfil está apagado o el aviso no tiene sonido. */
export function soundFile(profile, kind) {
  return SOUND_PROFILES.includes(profile) && SOUND_OF[kind] ? `${profile}-${SOUND_OF[kind]}.mp3` : null
}

export function exeConsole(configPath = 'config.json') {
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  // execFile no expande ~: sin esto flow lee una ruta relativa inexistente y devuelve [] sin error
  const project = config.project.replace(/^~(?=$|\/)/, os.homedir())
  const remote = config.remote ?? null // { host, user } de Tailscale; sin esto solo loopback
  // el flow lo instala install.sh en ~/.claude, con su propio entorno; config.python solo para usar otro intérprete
  const flowPy = path.join(os.homedir(), '.claude', 'flow', 'flow.py')
  const featuresDir = (repo) => path.join(repo, '.claude/flow/features')
  const repos = () => [...new Set([project, ...(config.repos ?? [])])]
  const known = (repo) => (repos().includes(repo) ? repo : project)
  const python = config.python ? path.resolve(project, config.python) : path.join(os.homedir(), '.claude', 'flow', '.venv', 'bin', 'python')
  // relevo de contexto de los chats: umbral en tokens (se lee al crear cada chat) y carpeta de los resúmenes (fuera de los repos)
  const relayAt = () => config.relayAt ?? 320_000
  const save = () => writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')
  const handoffDir = path.join(path.dirname(path.resolve(configPath)), 'handoffs')

  // siempre el flow.py del proyecto principal: no se ejecuta código de los repos agregados
  const github = createGithub()
  const devMetrics = createDevMetrics(config)

  const flow = (repo, ...args) =>
    new Promise((resolve) => {
      execFile(python, [flowPy, '--root', repo, ...args], { maxBuffer: 16 << 20 }, (err, stdout, stderr) =>
        resolve({ ok: !err, stdout, error: stderr.trim() || err?.message || '' }),
      )
    })

  /** Terminales y chats comparten forma: id, agent, repo, alive, attach(ws), close().
   *  @type {Map<string, any>} */
  const sessions = new Map()
  const streams = new Set() // respuestas SSE abiertas
  let awake = null // proceso caffeinate: mientras viva, la Mac no se duerme
  let nextId = 1

  const emit = (event, data = {}) => {
    for (const res of streams) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }
  const devices = createRemote(remote, { onChange: () => emit('remote') })
  const titles = new Map() // id de chat -> título de su sesión de Claude
  const sessionList = () =>
    [...sessions.values()].map(({ id, agent, repo, alive, waiting = false, metrics = null }) => ({
      id, agent, repo, alive, waiting, metrics, title: titles.get(id) ?? null,
    }))

  /** El título que da Claude Code (el de /rename, el generado o el primer mensaje); el SDK no avisa cuando cambia. */
  async function refreshTitle(chat) {
    if (!chat.claudeId) return
    const info = await getSessionInfo(chat.claudeId, { dir: chat.repo }).catch(() => undefined)
    const title = info?.summary?.trim()
    if (!title || title === titles.get(chat.id)) return
    titles.set(chat.id, title)
    emit('sessions')
  }

  const notifications = createNotifications({
    dir: path.join(os.homedir(), 'Library', 'Application Support', 'ExeConsole', 'WebPush'),
    subject: remote?.host ? 'https://' + remote.host + '/alerts/' : 'https://localhost/alerts/',
  })
  // los sonidos suenan en la Mac aunque ningún iPhone esté vinculado
  const soundsDir = path.join(path.dirname(path.resolve(configPath)), 'sounds')
  const alerting = () => notifications.active() || !!config.sound
  const notify = (event) => {
    notifications.notify(event)
    const file = soundFile(config.sound, event.kind)
    if (file) execFile('afplay', [path.join(soundsDir, file)], (err) => err && console.warn('[sound]', err.message))
  }
  const monitor = monitorFlow({ repos, flow, notifications: { notify, active: alerting } })
  const watched = new Set()
  let timer
  function watchFlow(repo) {
    const dir = featuresDir(repo)
    if (watched.has(dir) || !existsSync(dir)) return
    watched.add(dir)
    watch(dir, () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        emit('flow')
        if (alerting()) monitor.scan()
      }, 250)
    })
  }

  function createSession(agent, repo, resumed = {}) {
    if (agent === 'chat') {
      const id = `chat-${nextId++}`
      // solo se avisa a la lista cuando cambia algo que ella muestra
      let last = ''
      const chat = createChat({
        id,
        repo,
        ...resumed,
        relay: {
          at: relayAt(),
          dir: handoffDir,
          onRelay: ({ from, file, model, claudeId, total, said }) => {
            const next = createSession('chat', repo, { model, relayed: { prompt: startPrompt({ file, from, claudeId, total }), said } })
            emit('relay', { from, to: next.id })
            return next.id
          },
        },
        // evento propio: no vuelve a ejecutar flow.py en cada cambio
        onNotice: notify,
        onMetrics: (metrics) => emit('metrics', { id, metrics }),
        onTurn: () => refreshTitle(chat),
        onChange: () => {
          const now = `${chat?.alive}/${chat?.waiting}`
          if (now !== last) emit('sessions')
          last = now
        },
      })
      sessions.set(id, chat)
      if (resumed.resume) refreshTitle(chat) // retomada: ya tiene título en disco
      emit('sessions')
      return chat
    }
    const argv = config.agents[agent]
    if (!argv) return null
    const id = `${agent}-${nextId++}`
    const proc = pty.spawn(argv[0], argv.slice(1), {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd: repo,
      env: process.env,
    })
    const session = { id, agent, repo, proc, buffer: '', clients: new Set(), alive: true }
    session.attach = (ws) => attachPty(session, ws)
    session.close = () => {
      if (session.alive) proc.kill()
      for (const ws of session.clients) ws.close()
    }
    proc.onData((data) => {
      session.buffer = (session.buffer + data).slice(-BUFFER_MAX)
      for (const ws of session.clients) ws.send(data)
    })
    proc.onExit(() => {
      session.alive = false
      emit('sessions')
    })
    sessions.set(id, session)
    emit('sessions')
    return session
  }

  function attachPty(session, ws) {
    ws.send(session.buffer)
    session.clients.add(ws)
    ws.on('close', () => session.clients.delete(ws))
    ws.on('message', (raw) => {
      if (!session.alive) return
      const msg = JSON.parse(String(raw))
      if (msg.t === 'i') session.proc.write(String(msg.d))
      // redraw: el buffer repetido puede cortar una secuencia; un cambio de tamaño
      // real obliga al TUI a repintarse entero.
      else if (msg.t === 'r' && msg.cols > 1 && msg.rows > 1) {
        if (msg.redraw) session.proc.resize(msg.cols, msg.rows - 1)
        session.proc.resize(msg.cols, msg.rows)
      }
    })
  }

  function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  async function readBody(req) {
    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > BODY_MAX) throw new Error('body demasiado grande')
    }
    return JSON.parse(raw || '{}')
  }

  async function api(req, res) {
    const url = new URL(req.url, 'http://x')
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent) // connect ya quitó /api
    const route = `${req.method} ${parts[0]}`
    const repo = known(url.searchParams.get('repo'))

    if (route === 'POST notifications') {
      res.setHeader('Cache-Control', 'no-store')
      const result = await notifications.handle(parts[1], await readBody(req))
      if (['preferences', 'subscribe', 'unlink'].includes(parts[1])) monitor.scan()
      return json(res, 200, result)
    }
    if (route === 'GET events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      res.write('retry: 1000\n\n')
      streams.add(res)
      const untrack = req.headers['tailscale-user-login'] ? devices.track(req, res) : null
      req.on('close', () => {
        streams.delete(res)
        untrack?.()
      })
      return
    }
    if (route === 'GET health') return json(res, 200, { ok: true })
    if (route === 'GET awake') return json(res, 200, { on: !!awake })
    if (route === 'POST awake') {
      const { on } = await readBody(req)
      if (on && !awake) {
        // -di: ni la Mac ni la pantalla se duermen por inactividad; -w: muere si muere este proceso
        const proc = spawn('caffeinate', ['-di', '-w', String(process.pid)], { stdio: 'ignore' })
        proc.on('exit', () => { if (awake === proc) awake = null })
        proc.on('error', () => { if (awake === proc) awake = null })
        awake = proc
      } else if (!on && awake) {
        awake.kill()
        awake = null
      }
      return json(res, 200, { on: !!awake })
    }
    if (route === 'GET remote') return json(res, 200, devices.status())
    if (route === 'POST remote' && parts[1] === 'check') {
      await devices.check()
      return json(res, 200, devices.status())
    }
    if (route === 'POST remote' && parts[1] === 'off') {
      await devices.off()
      return json(res, 200, devices.status())
    }
    if (route === 'GET state') {
      watchFlow(repo)
      const list = await flow(repo, 'list')
      return json(res, 200, {
        repo,
        repos: repos(),
        agents: ['chat', ...Object.keys(config.agents)],
        sessions: sessionList(),
        features: list.ok ? JSON.parse(list.stdout) : [],
        error: list.ok ? null : list.error,
      })
    }
    if (route === 'GET features' && parts[1]) {
      const shown = await flow(repo, 'show', parts[1])
      return shown.ok ? json(res, 200, JSON.parse(shown.stdout)) : json(res, 404, { error: shown.error })
    }
    if (route === 'POST features' && parts[2] === 'notes') {
      const body = await readBody(req)
      const done = parts[3]
        ? await flow(repo, 'note', parts[1], 'close', String(parts[3]), String(body.state))
        : await flow(repo, 'note', parts[1], 'add', '--scope', String(body.scope), '--kind', String(body.kind), '--', String(body.text))
      return done.ok ? json(res, 200, {}) : json(res, 400, { error: done.error })
    }
    if (route === 'POST repos') {
      const picked = await pickFolder()
      if (!picked) return json(res, 200, { repo: null })
      const dir = repoDir(picked)
      if (!repos().includes(dir)) {
        config.repos = [...(config.repos ?? []), dir]
        save()
      }
      return json(res, 200, { repo: dir })
    }
    if (route === 'DELETE repos') {
      const { repo: dir } = await readBody(req)
      if (dir === project) return json(res, 400, { error: 'el proyecto principal no se puede quitar' })
      if (!(config.repos ?? []).includes(dir)) return json(res, 400, { error: 'repo desconocido' })
      if (sessionList().some((s) => s.repo === dir && s.alive)) return json(res, 400, { error: 'cierra antes sus sesiones' })
      config.repos = config.repos.filter((r) => r !== dir)
      save()
      emit('sessions') // las demás pestañas recargan la lista
      return json(res, 200, {})
    }
    if (route === 'GET settings') {
      return json(res, 200, { project, python, remote, repos: config.repos ?? [], agents: config.agents, relayAt: relayAt(), sound: config.sound ?? null })
    }
    if (route === 'PUT settings') {
      Object.assign(config, settingsPatch(await readBody(req)))
      save()
      monitor.scan() // con sonido y sin iPhone, el monitor de PRDs arranca aquí
      emit('sessions')
      return json(res, 200, {})
    }
    if (route === 'GET branch' || route === 'GET branches' || route === 'POST branches') {
      // leer o cambiar la rama de otro repo por la caída al proyecto principal sería un error grave
      if (url.searchParams.get('repo') !== repo) return json(res, 400, { error: 'repo desconocido' })
      // solo git, sin `gh`: el chat la consulta cada pocos segundos
      if (route === 'GET branch') return json(res, 200, { branch: await currentBranch(repo) })
      try {
        if (route === 'POST branches') await switchBranch(repo, String((await readBody(req)).branch))
        return json(res, 200, { branch: await currentBranch(repo), branches: await branches(repo) })
      } catch (err) {
        return json(res, 400, { error: String(err.message ?? err) })
      }
    }
    if (route === 'GET github') return json(res, 200, await github(repo, { fresh: url.searchParams.has('fresh') }))
    if (route === 'GET devmetrics') {
      try {
        const q = url.searchParams
        return json(res, 200, await devMetrics({ mode: q.get('mode'), date: q.get('date'), fresh: q.has('fresh') }))
      } catch (err) {
        return json(res, 502, { error: String(err.message ?? err) })
      }
    }
    if (route === 'GET history') {
      const limit = Math.min(Number(url.searchParams.get('limit')) || 50, 200)
      const offset = Number(url.searchParams.get('offset')) || 0
      const list = await listSessions({ dir: repo, limit, offset, includeWorktrees: false })
      return json(res, 200, {
        sessions: list.map((s) => ({ id: s.sessionId, title: s.summary || s.firstPrompt || 'Sin título', at: s.lastModified, branch: s.gitBranch })),
      })
    }
    if (route === 'POST sessions') {
      const body = await readBody(req)
      if (!repos().includes(body.repo)) return json(res, 400, { error: 'repo desconocido' })
      let resumed = {}
      if (body.resume) {
        const resume = String(body.resume)
        if (body.agent !== 'chat' || !/^[0-9a-f-]{36}$/i.test(resume)) return json(res, 400, { error: 'conversación inválida' })
        const history = await getSessionMessages(resume, { dir: body.repo })
        if (!history.length) return json(res, 404, { error: 'no se encontró la conversación en este repo' })
        // dos procesos escribiendo la misma conversación la corrompen: se reusa la abierta
        const open = [...sessions.values()].find((s) => s.claudeId === resume && s.alive)
        if (open) return json(res, 200, { id: open.id })
        resumed = { resume, history }
      }
      const session = createSession(body.agent, repoDir(body.repo), resumed)
      return session ? json(res, 200, { id: session.id }) : json(res, 400, { error: 'agente desconocido' })
    }
    if (route === 'DELETE sessions' && sessions.has(parts[1])) {
      sessions.get(parts[1]).close()
      sessions.delete(parts[1])
      titles.delete(parts[1])
      emit('sessions')
      return json(res, 200, {})
    }
    json(res, 404, { error: 'no existe' })
  }

  return {
    name: 'exe-console',
    configureServer(server) {
      mkdirSync(featuresDir(project), { recursive: true })
      mkdirSync(handoffDir, { recursive: true })
      watchFlow(project)
      monitor.scan()
      const poll = setInterval(() => {
        if (!alerting()) return
        for (const repo of repos()) watchFlow(repo)
        monitor.scan()
      }, 60000)
      poll.unref()
      server.middlewares.use('/alerts', (req, res) => {
        if (!allowed(req, { needOrigin: false, remote })) return json(res, 403, { error: 'Acceso denegado' })
        const file = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html'
        const mime = new Map([['index.html','text/html'], ['app.js','text/javascript'], ['sw.js','text/javascript'],
          ['style.css','text/css'], ['app.webmanifest','application/manifest+json'], ['icon.png','image/png']])
        if (!mime.has(file)) return json(res, 404, { error: 'No encontrado' })
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        res.setHeader('Content-Type', mime.get(file))
        res.end(readFileSync(path.join(path.dirname(configPath), 'server/alerts', file)))
      })

      server.middlewares.use('/api', (req, res) => {
        if (!allowed(req, { needOrigin: req.method !== 'GET', remote })) return json(res, 403, { error: 'origen no permitido' })
        api(req, res).catch((err) => json(res, 400, { error: String(err.message ?? err) }))
      })

      const wss = new WebSocketServer({ noServer: true })
      server.httpServer?.on('upgrade', (req, socket, head) => {
        const match = /^\/(?:pty|chat)\/([\w-]+)$/.exec(req.url ?? '')
        if (!match) return // el resto (HMR) es de Vite
        const session = sessions.get(match[1])
        if (!session || !allowed(req, { needOrigin: true, remote })) return socket.destroy()
        wss.handleUpgrade(req, socket, head, (ws) => session.attach(ws))
      })
      server.httpServer?.on('close', () => {
        for (const session of sessions.values()) session.close()
        clearInterval(poll)
        devices.close()
        awake?.kill() // Vite reinicia en el mismo proceso: -w no lo mataría
      })
    },
  }
}
