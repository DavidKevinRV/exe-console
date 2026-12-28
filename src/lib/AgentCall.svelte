<script>
  import ChatMessage from './ChatMessage.svelte'
  import { locale, t } from './ui.svelte.js'
  let { item, agent, show } = $props()
  let expanded = $state(false)

  function parse(detail) {
    try {
      const data = JSON.parse(detail)
      if (data && typeof data === 'object' && !Array.isArray(data)) return data
    } catch { /* Algunas conversaciones solo guardan texto. */ }
    return { prompt: detail }
  }

  const labels = { running: 'En curso', completed: 'Completado', ok: 'Completado',
    failed: 'Error', error: 'Error', stopped: 'Detenido' }
  let input = $derived(parse(item.detail))
  let title = $derived(input.description || agent?.description || input.name || t('Tarea del agente'))
  let role = $derived(input.subagent_type || agent?.name || t('Agente'))
  let state = $derived(agent?.state ?? item.state)
  let tools = $derived(agent?.items?.filter(entry => entry.kind === 'tool') ?? [])
  let last = $derived(tools.at(-1))
  let prompt = $derived(input.prompt || agent?.items?.find(entry => entry.kind === 'user')?.text)
</script>

<details bind:open={expanded} data-state={state}>
  <summary>
    <span class="head">
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <circle cx="10" cy="4" r="2.5"/><path d="M10 7v3M4 13v-3h12v3"/>
        <circle cx="4" cy="16" r="2.5"/><circle cx="16" cy="16" r="2.5"/>
      </svg>
      <span class="role" title={role}>{role}</span>
      <span class="state">{t(labels[state] ?? state)}</span>
      <svg class="arrow" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.6"/></svg>
    </span>
    <strong>{title}</strong>
    {#if state === 'running' && (agent?.summary || last)}
      <span class="progress">{agent?.summary || last.name}</span>
    {/if}
  </summary>
  {#if expanded}
    {#if agent}
      <div class="activity">
        <span>{t(tools.length === 1 ? '{n} acción' : '{n} acciones', { n: tools.length })}{agent.tokens ? ' · ' + agent.tokens.toLocaleString(locale()) + ' tokens' : ''}</span>
        <button type="button" class="btn" onclick={() => show(agent.id)}>{t('Ver conversación')} ↗</button>
      </div>
    {/if}
    {#if item.result}
      <div class="section">
        <b>{t('Resultado')}</b>
        <ChatMessage text={item.result} user={false} />
      </div>
    {/if}
    {#if prompt}
      <div class="section">
        <b>{t('Instrucciones')}</b>
        <ChatMessage text={prompt} user={false} />
      </div>
    {/if}
    {#if item.detail}
      <details class="raw">
        <summary>{t('Datos originales')}</summary>
        <pre>{item.detail}</pre>
      </details>
    {/if}
  {/if}
</details>

<style>
  details:not(.raw) { --status: var(--muted); background: var(--surface); border: 1px solid var(--border); border-radius: 11px; margin-bottom: 9px; overflow-wrap: anywhere; }
  details:is([data-state=completed],[data-state=ok]) { --status: var(--ok); }
  details[data-state=running] { --status: var(--active); border-color: color-mix(in oklab, var(--active) 40%, var(--border)); }
  details:is([data-state=failed],[data-state=error]) { --status: var(--alert); }
  summary { display: block; padding: 11px 14px; cursor: pointer; border-radius: 10px; }
  summary::-webkit-details-marker { display: none; }
  summary:hover { background: var(--raised); }
  summary:focus-visible { outline-offset: -2px; }
  .head, .activity, .state { display: flex; align-items: center; gap: 8px; }
  .head { color: var(--accent); font-size: 12px; }
  svg, .state { flex: none; }
  .role { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .state { margin-left: auto; font-size: 11px; color: var(--muted); }
  .state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--status); }
  .arrow { color: var(--muted); }
  details[open] .arrow { transform: rotate(180deg); }
  strong, .progress { display: block; margin-top: 6px; }
  .progress, .activity, .raw { color: var(--muted); font-size: 12px; }
  .activity, .section, .raw { border-top: 1px solid var(--border); }
  .activity { padding: 9px 14px; justify-content: space-between; flex-wrap: wrap; }
  .section { padding: 12px 14px 0; max-height: 320px; overflow: auto; line-height: 1.65; }
  b { display: block; color: var(--muted); font-size: 12px; margin-bottom: 6px; }
  pre { white-space: pre-wrap; max-height: 220px; overflow: auto; background: var(--bg); margin: 0; padding: 12px; }
  @media (prefers-reduced-motion: no-preference) {
    [data-state=running] .state::before { animation: pulse 1.6s infinite; }
    .arrow { transition: transform 160ms ease; }
  }
  @keyframes pulse { 50% { box-shadow: 0 0 0 4px #6ea8fe33; } }
</style>
