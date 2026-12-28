<script>
  import BranchPicker from './BranchPicker.svelte'
  import { t } from './ui.svelte.js'
  let { status, activity, startedAt, connected, alive, active, background = 0, branch = '', repo, onbranch } = $props()

  const phases = {
    thinking: 'Pensando', writing: 'Escribiendo', requesting: 'Consultando a Claude',
    compacting: 'Compactando contexto', retry: 'Reintentando conexión'
  }
  const tools = {
    Read: 'Leyendo archivo', Write: 'Escribiendo archivo', Edit: 'Editando archivo',
    Bash: 'Ejecutando comando', Glob: 'Buscando archivos', Grep: 'Buscando en el código',
    Agent: 'Coordinando subagentes', Task: 'Coordinando subagentes',
    WebSearch: 'Buscando en la web', WebFetch: 'Leyendo página', AskUserQuestion: 'Preparando pregunta'
  }

  // turno terminado pero con subagentes vivos: sigue trabajando, no "Listo"
  let idleWithAgents = $derived(status === 'idle' && background > 0)
  let state = $derived(!connected ? 'offline' : !alive ? 'closed' : idleWithAgents ? 'working' : status)
  let tool = $derived(activity?.tool)
  let label = $derived(idleWithAgents && connected && alive
    ? t(background > 1 ? '{n} subagentes en segundo plano' : '{n} subagente en segundo plano', { n: background })
    : t(key()))
  function key() {
    if (state === 'offline') return 'Sin conexión'
    if (state === 'closed') return 'Sesión terminada'
    if (state === 'idle') return 'Listo'
    if (state === 'waiting') return 'Esperando tu respuesta'
    if (tool) return tools[tool] ?? 'Usando herramienta'
    return phases[activity?.phase] ?? 'Trabajando'
  }
  let now = $state(Date.now())
  let seconds = $derived(Math.max(0, Math.floor((now - startedAt) / 1000)))
  $effect(() => {
    if (!active || !startedAt || !['working', 'waiting'].includes(state)) return
    now = Date.now()
    const timer = setInterval(() => now = Date.now(), 1000)
    return () => clearInterval(timer)
  })
</script>

<div class="activity" data-state={state} data-phase={activity?.phase}>
  <div class="signal" role="status">
    {#if state === 'working'}
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {#each Array(12) as _, i}
          <path d="M12 2v6" transform="rotate({30 * i} 12 12)" opacity={0.2 + i * 0.07} />
        {/each}
      </svg>
    {:else}
      <span class="dot"></span>
    {/if}
    {#key label}<span class="label">{label}</span>{/key}
    {#if state === 'working' && tool}<code title={tool}>{tool}</code>{/if}
  </div>
  <span class="end">
    {#if branch && repo}<BranchPicker {repo} {branch} locked={status !== 'idle'} onswitch={onbranch} />{/if}
    {#if startedAt && (state === 'working' || state === 'waiting')}
      <span class="time" title={t('Tiempo desde el envío')}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
    {/if}
  </span>
</div>

<style>
  .activity, .signal { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .activity { --color: var(--muted); min-height: 26px; margin: 0 3px 7px; font-size: 12.5px; color: var(--muted); }
  [data-state=idle] { --color: var(--ok); }
  [data-state=working], [data-state=waiting] { --color: var(--accent); color: var(--color); }
  [data-state=working][data-phase=writing] { --color: color-mix(in oklab, #3fbf9a 75%, var(--text)); }
  [data-state=working][data-phase=tool] { --color: color-mix(in oklab, var(--active) 80%, var(--text)); }
  [data-state=offline], [data-state=working][data-phase=retry] { --color: var(--alert); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--color); margin: 0 5px; flex: none; }
  svg { flex: none; width: 18px; height: 18px; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round; }
  .label { font-weight: 550; flex: none; }
  code { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: color-mix(in srgb, currentColor 10%, transparent); }
  .end { margin-left: auto; display: flex; align-items: center; gap: 8px; min-width: 0; }
  .time { flex: none; color: var(--muted); font: 12px var(--mono); }
  @media (prefers-reduced-motion: no-preference) {
    svg { animation: spin 1.3s steps(12) infinite; }
    .label { animation: enter 180ms ease-out; }
    [data-state=waiting] .dot { animation: pulse 2s ease-out infinite; }
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes enter { from { opacity: 0; transform: translateY(3px); } }
  @keyframes pulse {
    from { box-shadow: 0 0 0 0 #ffc36b80; }
    to { box-shadow: 0 0 0 6px #ffc36b00; }
  }
</style>
