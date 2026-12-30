<script>
  import Icon from './lib/Icon.svelte'
  import { applyUi, t } from './lib/ui.svelte.js'
  $effect(applyUi) // tema, fuente e idioma: se aplican y guardan al cambiar
  let view = $state('Consola')
  let layout = $state('Consola')
  let visibilityLabel = $derived(t(layout === 'Consola' ? 'Mostrar el plan' : 'Ocultar el plan'))
  let sizeLabel = $derived(t(layout === 'Plan' ? 'Restaurar tamaño del plan' : 'Ampliar el plan'))
  function showConsole() {
    view = 'Consola'
    if (layout === 'Plan') layout = 'Dividir'
  }
  const names = { chat: 'Chat', claude: 'Claude', gemini: 'Gemini', shell: 'Shell' }

  import { onMount, tick } from 'svelte'
  import Chat from './lib/Chat.svelte'
  import Chip from './lib/Chip.svelte'
  import Feature from './lib/Feature.svelte'
  import History from './lib/History.svelte'
  import Preferences from './lib/Preferences.svelte'
  import DevMetrics from './lib/DevMetrics.svelte'
  import Confirm from './lib/Confirm.svelte'
  import { ask } from './lib/confirm.svelte.js'
  import Metrics from './lib/Metrics.svelte'
  import Git from './lib/Git.svelte'
  import Terminal from './lib/Terminal.svelte'
  import { needsYou, openNotes } from './lib/states.js'

  let data = $state({ repo: '', repos: [], agents: [], sessions: [], features: [], error: null })
  let repo = $state(localStorage.getItem('repo') ?? '') // '' = el proyecto de config.json
  let picking = $state(false)
  let selected = $state(null) // nombre del feature
  let detail = $state(null)
  $effect(() => {
    if (!selected) {
      layout = 'Consola'
      if (view === 'Detalle') view = 'Consola'
    }
  })
  let active = $state(null) // id de sesión
  let error = $state('')
  let history = $state(false) // panel de chats anteriores
  let devMetrics = $state(false)
  let prefs = $state(null) // ventana de preferencias: null | 'appearance' | 'devices' | 'settings'
  let prefsInstant = $state(false) // abierta con teclado: sin animación
  const openPrefs = (tab, instant = false) => ((prefsInstant = instant), (prefs = tab))
  let remote = $state(null) // { remote, health, devices } de /api/remote
  let health = $derived(remote?.health.state ?? 'unknown')
  let resuming = false
  const terms = {} // id de sesión -> componente Terminal
  let busy = $state({}) // id de chat -> 'working' | 'waiting' | null
  let seen = { repo: null, names: [] } // features ya vistos, para detectar uno nuevo

  let tabs = $derived(data.sessions.filter((s) => s.repo === data.repo))
  let hasSession = $derived(tabs.some((s) => s.id === active && s.alive))
  const live = (r) => data.sessions.some((s) => s.repo === r && s.alive)
  let activeRepos = $derived(data.repos.filter(live))
  let idleRepos = $derived(data.repos.filter((r) => !live(r)))
  const short = (p) => p.split('/').at(-1)
  const healthText = { ok: 'Acceso remoto activo', down: 'Acceso remoto caído', off: 'Acceso remoto sin configurar', unknown: 'Comprobando acceso remoto…' }
  const query = (r) => `?repo=${encodeURIComponent(r)}`

  async function refreshRemote() {
    remote = await fetch('/api/remote').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  }

  async function refresh() {
    try {
      const asked = repo
      const next = await (await fetch(`/api/state${query(asked)}`)).json()
      const names = next.features.map((f) => f.feature)
      if (selected && !names.includes(selected)) selected = null
      if (!selected && seen.repo === next.repo) {
        selected = names.find((n) => !seen.names.includes(n)) ?? null
        if (selected) layout = 'Dividir'
      }
      seen = { repo: next.repo, names }
      const res = selected ? await fetch(`/api/features/${encodeURIComponent(selected)}${query(next.repo)}`) : null
      const shown = res?.ok ? await res.json() : null
      if (asked !== repo) return // cambió de repo mientras tanto
      const mine = next.sessions.filter((s) => s.repo === next.repo)
      if (!mine.some((s) => s.id === active)) active = mine.at(-1)?.id ?? null
      detail = shown
      repo = next.repo
      data = next
      error = next.error ?? ''
    } catch {
      error = t('Sin conexión con el backend de la consola.')
    }
  }

  async function call(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const out = await res.json()
    if (!res.ok) throw new Error(out.error || 'falló la operación')
    return out
  }

  async function resume(id) {
    if (resuming) return // un doble clic no abre la misma conversación dos veces
    resuming = true
    try {
      active = (await call('POST', '/api/sessions', { agent: 'chat', repo: data.repo, resume: id })).id
      history = false
      view = 'Consola'
      await refresh()
    } catch (e) {
      history = false
      error = e.message
    } finally {
      resuming = false
    }
  }

  function selectRepo(next) {
    history = false
    repo = next
    localStorage.setItem('repo', next)
    selected = active = detail = null // que nada del repo anterior reciba comandos
    data = { ...data, repo: next, features: [] }
    refresh()
  }

  async function addRepo() {
    picking = true
    try {
      const added = (await call('POST', '/api/repos')).repo
      if (added) selectRepo(added)
    } catch (e) {
      error = e.message
    } finally {
      picking = false
    }
  }

  async function openSession(agent) {
    history = false
    try {
      active = (await call('POST', '/api/sessions', { agent, repo: data.repo })).id
      await refresh()
    } catch (e) {
      error = e.message
    }
  }

  async function closeSession(id) {
    await call('DELETE', `/api/sessions/${id}`).catch((e) => (error = e.message))
    refresh()
  }

  /** La × de la pestaña: cerrar mata la sesión, así que se pregunta antes. (/q en el chat cierra directo.) */
  async function confirmClose(s) {
    const chat = s.agent === 'chat'
    const ok = await ask({
      title: t(chat ? '¿Cerrar este chat?' : '¿Cerrar esta terminal?'),
      message: chat
        ? t('{id} se detiene. La conversación queda guardada y puedes retomarla desde «Chats anteriores».', { id: s.title ? `«${s.title}»` : s.id })
        : t('Se termina el proceso de {id}. Lo que no esté guardado se pierde.', { id: s.id }),
      action: t(chat ? 'Cerrar chat' : 'Cerrar terminal'),
      danger: true,
    })
    if (ok) closeSession(s.id)
  }

  /** enter: además lo envía (botón /exe); sin él solo lo deja escrito (/flow, que necesita lo que sigue). */
  async function send(text, enter = false) {
    showConsole()
    await tick()
    terms[active]?.send(text, enter)
  }

  /** Desde la barra de métricas: abre el chat y el subagente, aunque sea de otro repo. */
  function openAgent(chat, key) {
    const target = data.sessions.find((s) => s.id === chat)
    if (!target) return
    if (target.repo !== data.repo) selectRepo(target.repo)
    active = chat
    showConsole()
    terms[chat]?.show(key)
  }

  onMount(() => {
    refresh()
    const events = new EventSource('/api/events')
    events.addEventListener('flow', refresh)
    events.addEventListener('sessions', refresh)
    events.addEventListener('remote', refreshRemote)
    // el chat que releva a otro toma su lugar si era el que estabas viendo
    events.addEventListener('relay', async (e) => {
      const { from, to } = JSON.parse(e.data)
      await refresh()
      if (active === from) active = to
    })
    events.addEventListener('metrics', (e) => {
      const { id, metrics } = JSON.parse(e.data)
      const session = data.sessions.find((s) => s.id === id)
      if (session) session.metrics = metrics
    })
    events.onopen = () => (refresh(), refreshRemote()) // tras reiniciar el backend
    window.openPreferences = (tab = 'settings') => openPrefs(tab, true) // menú nativo de la app de Mac
    return () => events.close()
  })
</script>

<div class="shell" data-view={view} data-layout={layout}>
  <div class="mobile">
    {#each selected ? ['Proyecto', 'Consola', 'Detalle'] : ['Proyecto', 'Consola'] as page}
      <button class="btn ghost" aria-pressed={view === page} onclick={() => view = page}>{t(page)}</button>
    {/each}
  </div>
  <aside class="rail">
    <header>
      <span class="logo"><Icon name="shell" /></span>
      <strong>exe</strong><span class="muted">console</span>
    </header>
    {#snippet repoItem(r)}
      {@const running = data.sessions.filter((s) => s.repo === r && s.alive).length}
      {@const asking = data.sessions.some((s) => s.repo === r && s.waiting)}
      <button class="feature" aria-current={r === data.repo} title={r} onclick={() => selectRepo(r)}>
        <span class="name repo"><Icon name="folder" size={16} />{short(r)}</span>
        {#if running}<span class="meta muted">{t(running > 1 ? '{n} sesiones' : '{n} sesión', { n: running })}</span>{/if}
        {#if asking}<span class="waiting">{t('Esperando tu respuesta')}</span>{/if}
      </button>
    {/snippet}
    <div class="label">{t('Activos')} <span>{activeRepos.length}</span></div>
    <nav aria-label={t('Proyectos activos')}>
      {#each activeRepos as r (r)}{@render repoItem(r)}{:else}<p class="muted empty">{t('Ningún proyecto con sesiones abiertas.')}</p>{/each}
    </nav>
    <button class="remote" aria-haspopup="dialog" title={t(healthText[health])}
      aria-label={t('Dispositivos remotos: {h}', { h: t(healthText[health]) })}
      onclick={() => openPrefs('devices')}>
      <Icon name="phone" size={15} />
      <span>{t('Dispositivos')}</span>
      <span class="status-dot" data-health={health}></span>
    </button>
    <button class="remote" aria-haspopup="dialog" onclick={() => (devMetrics = true)}>
      <Icon name="arrow" size={15} />
      <span>{t('Mis métricas')}</span>
    </button>
    {#if idleRepos.length}
      <div class="label">{t('Repositorios')}</div>
      <nav aria-label="Repos">
        {#each idleRepos as r (r)}{@render repoItem(r)}{/each}
      </nav>
    {/if}
    <button class="btn add" disabled={picking} onclick={addRepo}>
      {t(picking ? 'Elige la carpeta…' : '+ Abrir carpeta')}
    </button>

    <button class="btn new" disabled={!hasSession} onclick={() => { selected = detail = null; view = 'Consola'; send('/flow ') }}
      title={t(hasSession ? 'Escribe /flow en la consola' : 'Abre una sesión primero')}>
      {t('Nuevo trabajo')} <span class="mono muted">/flow</span>
    </button>

    <div class="label">Features <span>{data.features.length}</span></div>
    <nav aria-label="Features">
      {#each data.features as f (f.feature)}
        {@const waiting = needsYou(f)}
        {@const notes = openNotes(f).length}
        <button class="feature" aria-current={f.feature === selected}
          onclick={() => {
            selected = f.feature === selected && layout !== 'Consola' ? null : f.feature
            if (layout === 'Consola') layout = 'Dividir'
            if (selected) view = 'Detalle'
            else detail = null
            refresh()
          }}>
          <span class="name" title={f.feature}>{f.feature}</span>
          <span class="meta">
            <Chip kind="feature" state={f.state} />
            {#if notes}<span class="muted">{notes} nota{notes > 1 ? 's' : ''}</span>{/if}
          </span>
          {#if waiting}<span class="waiting">{waiting}</span>{/if}
        </button>
      {:else}
        <p class="muted empty">{t('Aún no hay features. Abre una sesión y escribe')} <code>/flow</code> {t('seguido de lo que necesitas.')}</p>
      {/each}
    </nav>
    <button class="btn ghost settings" aria-haspopup="dialog" aria-keyshortcuts="Meta+Comma" onclick={() => openPrefs('settings')}>
      <Icon name="settings" size={16} /> {t('Settings')} <span class="mono muted">⌘,</span>
    </button>
  </aside>

  <main class="console">
    <div class="tabs" role="tablist" aria-label={t('Sesiones')}>
      {#if !tabs.length}<span class="session"><Icon name="shell" size={16} /> {t('Consola')}</span>{/if}
      {#each tabs as s (s.id)}
        <div class="tab" class:on={s.id === active}>
          <button role="tab" aria-selected={s.id === active} title={s.title ? `${s.title} · ${s.id}` : s.id}
            onclick={() => ((active = s.id), (history = false))}>
            <span class="dot" class:dead={!s.alive} data-busy={busy[s.id]}
              aria-label={busy[s.id] ? t(busy[s.id] === 'waiting' ? 'Esperando tu respuesta' : 'Trabajando') : undefined}></span><span class="tab-name" class:titled={s.title}>{s.title ?? s.id}</span>
          </button>
          <button class="x" aria-label={t('Cerrar {id}', { id: s.title ?? s.id })} onclick={() => confirmClose(s)}>×</button>
        </div>
      {/each}
      <span class="spacer"></span>
      <button class="btn ghost" aria-pressed={history} disabled={!data.repo} onclick={() => (history = !history)}>{t('Chats anteriores')}</button>
      {#each data.agents as agent}
        <button class="btn ghost" onclick={() => openSession(agent)}>+ {names[agent] ?? agent}</button>
      {/each}
    </div>

    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <div class="stage">
      {#if history}
        {#key data.repo}
          <History repo={data.repo} onopen={resume} onclose={() => (history = false)} />
        {/key}
      {/if}
      {#each data.sessions as s (s.id)}
        {#if s.agent === 'chat'}
          <Chat id={s.id} repo={s.repo} metrics={s.metrics} active={s.id === active} onquit={() => closeSession(s.id)} bind:this={terms[s.id]} bind:busy={busy[s.id]} />
        {:else}
          <Terminal id={s.id} active={s.id === active} bind:this={terms[s.id]} />
        {/if}
      {/each}
      {#if !tabs.length}
        <div class="hello">
          <div class="mark"><Icon name="shell" size={32} /></div>
          <h1>{t('¿Qué vamos a construir?')}</h1>
          <p class="muted">{t('Elige una sesión y escribe')} <code>/flow</code> {t('seguido de lo que quieres hacer en')} <strong>{short(data.repo)}</strong>.</p>
          <div class="row">
            {#each data.agents as agent}
              <button class="btn launch" onclick={() => openSession(agent)} aria-label={t('Abrir {name}', { name: names[agent] ?? agent })}>
                <span data-agent={agent}><Icon name={agent} size={21} /></span>
                {names[agent] ?? agent}
                <Icon name="arrow" size={16} />
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  </main>

  {#if selected}
    <div class="handle" role="group" aria-label={t('Vista del plan')}>
      <button title={visibilityLabel} aria-label={visibilityLabel}
        onclick={() => layout = layout === 'Consola' ? 'Dividir' : 'Consola'}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d={layout === 'Consola' ? 'M10 4 6 8l4 4' : 'M6 4l4 4-4 4'}/>
        </svg>
      </button>
      <button title={sizeLabel} aria-label={sizeLabel}
        onclick={() => layout = layout === 'Plan' ? 'Dividir' : 'Plan'}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d={layout === 'Plan'
            ? 'M2 5h3V2m6 0v3h3M2 11h3v3m6 0v-3h3'
            : 'M5 2H2v3m9-3h3v3M2 11v3h3m6 0h3v-3'}/>
        </svg>
      </button>
    </div>
  {/if}
  <section class="panel">
    {#if data.repo}<Git repo={data.repo} panel />{/if}
    {#if detail}
      <button class="btn ghost unselect" onclick={() => { selected = detail = null }}>× {t('Quitar selección')}</button>
      {#key `${data.repo}/${detail.feature}`}
        <Feature feature={detail} {hasSession} {send} onchange={refresh}
          call={(method, url, body) => call(method, url + query(data.repo), body)} />
      {/key}
    {:else}
      <p class="muted empty">{t('Sin feature seleccionado. Elige uno en la lista para ver su resumen, Phases y notas.')}</p>
    {/if}
  </section>
</div>

<svelte:window onkeydown={(e) => {
  // ⌘, como en cualquier app de Mac; en la app nativa lo manda el menú (openPreferences)
  if (e.key === ',' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); openPrefs('settings', true) }
}} />

<Confirm />

{#if prefs}
  <Preferences bind:tab={prefs} instant={prefsInstant} {remote} sessions={data.sessions} {call} onremote={(next) => (remote = next)} onchange={refresh}
    onclose={() => (prefs = null)} />
{/if}

{#if devMetrics}<DevMetrics onclose={() => (devMetrics = false)} />{/if}

<Metrics sessions={data.sessions} active={tabs.find((s) => s.id === active)} onagent={openAgent} repo={data.repo} />

<style>
  .shell {
    display: grid;
    grid-template-columns: clamp(230px,18vw,300px) minmax(360px, 1fr) minmax(380px, 35vw); grid-template-rows: minmax(0,1fr);
    height: calc(100% - var(--bar));
  }
  .rail, .panel { background: var(--surface); min-width: 0; overflow: hidden auto; }
  .rail { border-right: 1px solid var(--border); padding: 14px; display: flex; flex-direction: column; gap: 12px; }
  .panel { border-left: 1px solid var(--border); }
  .unselect { margin: 8px 10px 0 auto; display: flex; }

  .rail header { display: flex; align-items: center; gap: 6px; padding: 0 8px 14px; border-bottom: 1px solid var(--border); font-size: 16px; }
  .rail header strong { font-size: 19px; letter-spacing: -0.01em; }
  .add { justify-content: center; width: 100%; flex: none; }
  .new { justify-content: space-between; width: 100%; }

  nav { display: flex; flex-direction: column; gap: 2px; }
  .feature {
    display: flex; flex-direction: column; gap: 5px; align-items: flex-start;
    width: 100%; padding: 8px; border: 0; border-radius: 8px; background: transparent;
    text-align: left; cursor: pointer;
    transition: background-color 120ms ease;
  }
  .feature[aria-current='true'] { background: var(--raised); }
  .feature:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (hover: hover) and (pointer: fine) {
    .feature:hover { background: var(--raised); }
    .x:hover { color: var(--text); }
  }
  .name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
  .meta { display: flex; align-items: center; gap: 8px; font-size: 11.5px; }
  .waiting { font-size: 11.5px; color: var(--wait); }
  .empty { padding: 16px 12px; margin: 0; }

  .console { display: flex; flex-direction: column; min-width: 0; }
  .tabs { display: flex; align-items: center; gap: 2px; padding: 10px 14px; flex: none; border-bottom: 1px solid var(--border); overflow-x: auto; }
  .tab { display: flex; align-items: center; border-radius: 7px; color: var(--muted); }
  .tab.on { background: var(--raised); color: var(--text); }
  .tab button { border: 0; background: none; cursor: pointer; height: 28px; }
  .tab button:first-child { display: flex; align-items: center; gap: 7px; padding: 0 4px 0 10px; font-family: var(--mono); font-size: 12px; }
  .tab button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 7px; }
  /* el título puede ser el primer mensaje entero: se corta */
  .tab-name { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tab-name.titled { font-family: var(--sans); font-size: 12.5px; }
  .x { padding: 0 8px 0 4px; color: var(--faint); font-size: 15px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); }
  .dot.dead { background: var(--faint); }
  .dot[data-busy=working] { background: var(--active); }
  .dot[data-busy=waiting] { background: var(--wait); }
  @media (prefers-reduced-motion: no-preference) {
    .dot[data-busy] { animation: tab-pulse 1.4s ease-in-out infinite; }
  }
  @keyframes tab-pulse { 50% { box-shadow: 0 0 0 4px color-mix(in oklab, currentColor 25%, transparent); opacity: .6; } }
  .spacer { flex: 1; }

  .error { margin: 0; padding: 8px 14px; color: var(--alert); background: color-mix(in oklab, var(--alert) 10%, transparent); overflow-wrap: anywhere; }

  .stage { position: relative; flex: 1; min-height: 0; }
  .mobile { display: none; }
  .logo, .mark { display: grid; place-items: center; border-radius: 8px; }
  .logo { background: var(--accent); color: var(--bg); width: 28px; height: 28px; margin-right: 4px; }
  .label { display: flex; justify-content: space-between; margin: 10px 8px 0; color: var(--muted); font: 600 11px var(--sans); text-transform: uppercase; letter-spacing: .1em; }
  .repo :global(svg) { vertical-align: middle; margin-right: 8px; }
  .feature { padding: 11px; color: var(--muted); }
  .feature[aria-current=true] { color: var(--text); box-shadow: inset 3px 0 var(--accent); background: color-mix(in oklab, var(--accent) 10%, var(--surface)); }
  .feature[aria-current=true] .repo { color: var(--accent); }
  .new { flex: none; }
  .remote {
    display: flex; align-items: center; gap: 9px; flex: none; width: 100%; height: 34px; padding: 0 11px;
    border: 1px solid var(--border); border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer;
    transition: transform 160ms var(--ease-out), background-color 120ms ease, color 120ms ease;
  }
  .remote:active { transform: scale(0.98); }
  .remote:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .remote .status-dot { margin-left: auto; }
  @media (hover: hover) and (pointer: fine) { .remote:hover { background: var(--raised); color: var(--text); } }
  .settings { margin-top: auto; flex: none; width: 100%; }
  .settings span { margin-left: auto; }
  .session { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .stage:has(.hello) { display: grid; overflow: auto; }
  .hello { width: min(100%, 470px); margin: auto; padding: 26px 22px; text-align: center; position: relative; isolation: isolate; }
  .hello::before {
    content: ''; position: absolute; inset: -25px 0 auto; height: 155px; z-index: -1;
    background: radial-gradient(color-mix(in oklab, var(--accent) 55%, var(--bg)) 1px, transparent 1px) center / 13px 13px;
    mask-image: radial-gradient(ellipse, black, transparent 69%);
  }
  .mark { margin: 0 auto 22px; width: 58px; height: 58px; border-radius: 16px; background: color-mix(in oklab, var(--accent) 12%, var(--surface)); border: 1px solid color-mix(in oklab, var(--accent) 45%, var(--border)); color: var(--accent); box-shadow: 0 0 48px color-mix(in oklab, var(--accent) 10%, transparent); }
  .hello h1 { margin: 0; font-size: clamp(22px,2vw,30px); letter-spacing: -.04em; }
  .hello p { margin: 10px auto 26px; max-width: 360px; line-height: 1.7; overflow-wrap: anywhere; }
  .hello code { color: var(--accent); }
  .row { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; }
  .launch { height: 62px; border-radius: 12px; padding: 0 16px; gap: 12px; font-size: 15px; font-weight: 550; background: var(--surface); }
  .launch span { display: flex; color: var(--ok); }
  .launch [data-agent=chat] { color: var(--accent); }
  .launch [data-agent=claude] { color: var(--agent-claude); }
  .launch [data-agent=gemini] { color: var(--agent-gemini); }
  .launch :global(> svg) { margin-left: auto; color: var(--faint); }
  .launch:hover { background: var(--raised); transform: translateY(-2px); }

  @media (max-width: 1100px) {
    .shell { --rail-width: 220px; grid-template-columns: 220px minmax(0,1fr); grid-template-rows: 56% 44%; }
    .rail { grid-row: 1 / 3; }
    .panel { border-left: 0; border-top: 1px solid var(--border); }
    .hello { padding-block: 16px; }
  }
  .shell { position: relative; }
  .handle {
    position: absolute; grid-area: 1 / 3 / 2 / 4; top: 50%; left: 0;
    transform: translate(-50%, -50%); z-index: 3;
    display: flex; flex-direction: column; gap: 1px; overflow: hidden;
    background: var(--border); border: 1px solid var(--border);
    border-radius: 10px; box-shadow: 0 2px 8px #0005;
  }
  .handle button {
    display: grid; place-items: center; padding: 0; width: 28px; height: 36px;
    background: var(--raised); color: var(--text); border: none; cursor: pointer;
  }
  .handle svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .handle button:hover, .handle button:focus-visible { color: var(--accent); background: var(--surface); }
  .handle button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .shell:not([data-layout=Dividir]) .handle { grid-area: 1 / 2 / 2 / 3; }
  [data-layout=Consola] .handle { left: auto; right: 0; transform: translateY(-50%); border-radius: 10px 0 0 10px; }
  @media (max-width: 1100px) {
    [data-layout=Dividir] .handle { grid-area: 2 / 2 / 3 / 3; left: 50%; top: 0; flex-direction: row; }
    [data-layout=Dividir] .handle button:first-child svg { transform: rotate(90deg); }
  }
  @media (min-width: 741px) {
    .shell:not([data-layout=Dividir]) {
      grid-template-columns: var(--rail-width, clamp(230px,18vw,300px)) minmax(0,1fr);
      grid-template-rows: minmax(0,1fr);
    }
    .shell:not([data-layout=Dividir]) .rail { grid-row: 1; }
    .shell[data-layout=Plan] .console, .shell[data-layout=Consola] .panel { display: none; }
    .shell[data-layout=Plan] .panel { --task-wrap: normal; border-left: 1px solid var(--border); border-top: none; }
  }
  @media (max-width: 740px) {
    .handle { display: none; }
    .shell { grid-template-columns: 100%; grid-template-rows: auto minmax(0,1fr); }
    .mobile { display: flex; padding: 6px; border-bottom: 1px solid var(--border); }
    .mobile button { flex: 1; justify-content: center; height: 40px; }
    .mobile [aria-pressed=true] { background: var(--raised); color: var(--accent); }
    .rail { grid-row: auto; }
    .shell:not([data-view=Proyecto]) .rail,
    .shell:not([data-view=Consola]) .console,
    .shell:not([data-view=Detalle]) .panel, .session { display: none; }
    .hello { padding-inline: 14px; }
    .launch { padding: 0 10px; gap: 7px; }
    .tabs { padding: 6px; }
  }
</style>
