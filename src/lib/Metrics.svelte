<script>
  import Git from './Git.svelte'
  import { locale, t } from './ui.svelte.js'

  let { sessions, active, onagent, repo } = $props()

  let awake = $state(false)
  $effect(() => {
    fetch('/api/awake').then((r) => r.json()).then((s) => (awake = s.on), () => {})
  })
  async function toggleAwake() {
    const res = await fetch('/api/awake', { method: 'POST', body: JSON.stringify({ on: !awake }) })
    if (res.ok) awake = (await res.json()).on
  }

  let chats = $derived(sessions.filter((s) => s.agent === 'chat' && s.alive))
  let terminals = $derived(sessions.filter((s) => s.agent !== 'chat' && s.alive).length)
  let working = $derived(chats.filter((s) => s.metrics?.status === 'working').length)
  let waiting = $derived(chats.filter((s) => s.waiting).length)
  let tasks = $derived(chats.flatMap((s) => (s.metrics?.tasks ?? []).map((task) => ({ ...task, chat: s.id, repo: s.repo.split('/').at(-1) }))))
  let agents = $derived(tasks.filter((task) => task.agent).length)
  let shown = $derived(active?.agent === 'chat' ? active : null)
  let m = $derived(shown?.metrics)

  // el color avisa respecto al autocompactado (compactsAt), no a la ventana completa
  const near = (c, f) => ((c.compactsAt ?? c.max) / c.max) * 100 * f
  const k = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
  const WINDOW = { five_hour: '5 h', seven_day: '7 días', seven_day_opus: '7 días Opus', seven_day_sonnet: '7 días Sonnet', overage: 'Extra' }
  const STATE = { allowed: 'ok', allowed_warning: 'cerca del tope', rejected: 'agotado' }
  // el porcentaje (fracción 0–1) no siempre viene; el estado sí
  const usage = (l) => (l.utilization == null ? t(STATE[l.status] ?? l.status) : `${Math.round(l.utilization * 100)}%`)
  const hour = (s) => new Date(s * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
</script>

<footer aria-label={t('Métricas de Claude')}>
  <Git {repo} />
  <button class="cafe" class:on={awake} aria-pressed={awake} onclick={toggleAwake}
    title={t(awake ? 'La Mac no se dormirá. Clic para apagar.' : 'Mantener la Mac despierta')}>☕</button>
  <span class="sep" aria-hidden="true"></span>
  <span><strong>{chats.length}</strong> {chats.length === 1 ? 'chat' : 'chats'}</span>
  <span class:hot={working}>{t('{n} trabajando', { n: working })}</span>
  <span class:wait={waiting}>{t('{n} esperándote', { n: waiting })}</span>
  <details>
    <summary><strong>{agents}</strong> {t(agents === 1 ? 'agente' : 'agentes')} · {t('{n} en 2.º plano', { n: tasks.length - agents })}</summary>
    <ul>
      {#each tasks as task (task.chat + task.id)}
        <li>{#if task.agent}<button class="btn" onclick={() => onagent(task.chat, task.key)}>{t('Ver')}</button>{/if}
          <strong>{task.agent ?? t('comando')}</strong> {task.description} <span class="muted">{task.repo} · {task.chat}{task.tokens ? ` · ${k(task.tokens)} tokens` : ''}</span></li>
      {:else}
        <li class="muted">{t('Nada ejecutándose.')}</li>
      {/each}
    </ul>
  </details>
  <span class="muted">{t(terminals === 1 ? '{n} terminal' : '{n} terminales', { n: terminals })}</span>
  <span class="spacer"></span>

  {#if shown}
    <span class="muted">{shown.id}{m?.model ? ` · ${m.model}` : ''}</span>
    {#if m?.context}
      <span class="context" title={m.context.compactsAt ? t('Claude Code compacta cerca de {n}', { n: k(m.context.compactsAt) }) : undefined}>
        {t('Contexto')}
        <meter min="0" max="100" low={near(m.context, 0.75)} high={near(m.context, 0.9)} optimum="0" value={m.context.percentage} aria-label={t('Contexto usado')}></meter>
        {Math.round(m.context.percentage)}% <span class="muted">{k(m.context.total)}/{k(m.context.max)}</span>
      </span>
    {:else}
      <span class="muted">{t('Contexto: sin dato aún')}</span>
    {/if}
    {#if m?.costUSD}<span title={t('Equivalente en precio de API')}>US${m.costUSD.toFixed(2)}</span>{/if}
    {#each Object.entries(m?.limits ?? {}) as [name, limit] (name)}
      <span class:wait={limit.status !== 'allowed'}>{t('Límite {name}', { name: t(WINDOW[name] ?? name) })}: {usage(limit)}{limit.resetsAt ? ` · ${t('reinicia {at}', { at: hour(limit.resetsAt) })}` : ''}</span>
    {/each}
  {:else}
    <span class="muted">{t('Contexto: abre o selecciona un chat')}</span>
  {/if}
</footer>

<style>
  footer { overflow-x: auto; display: flex; align-items: center; gap: 14px; height: var(--bar); padding: 0 12px; border-top: 1px solid var(--border); background: var(--surface); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .spacer { flex: 1; }
  .cafe { border: 0; background: none; padding: 2px 4px; border-radius: 6px; font-size: 14px; cursor: pointer; filter: grayscale(1); opacity: 0.5; }
  .cafe.on { filter: none; opacity: 1; background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .cafe:focus-visible { outline: 2px solid var(--accent); }
  .sep { width: 1px; height: 16px; background: var(--border); }
  .hot { color: var(--active); }
  .wait { color: var(--wait); }
  .context { display: flex; align-items: center; gap: 6px; }
  meter { width: 90px; height: 10px; }
  details { position: relative; }
  summary { cursor: pointer; list-style: none; }
  summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  ul { position: fixed; bottom: var(--bar); left: 8px; z-index: 5; width: min(360px, 95vw); max-height: 260px; overflow: auto; margin: 0; padding: 10px 12px; list-style: none; border: 1px solid var(--border); border-radius: 10px; background: var(--raised); white-space: normal; }
  li + li { margin-top: 8px; }
</style>
