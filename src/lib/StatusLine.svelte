<script>
  import { bar, level, untilReset } from './statusline.js'
  import { t } from './ui.svelte.js'

  let { metrics, active } = $props()

  const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
  // utilization viene como fracción 0–1, y no siempre
  const pct = (l) => (l?.utilization == null ? null : l.utilization * 100)

  let now = $state(Date.now())
  $effect(() => {
    if (!active) return
    now = Date.now()
    const timer = setInterval(() => (now = Date.now()), 60_000)
    return () => clearInterval(timer)
  })

  let ctx = $derived(metrics?.context)
  let rows = $derived([
    { name: 'ctx', pct: ctx?.percentage ?? null, extra: ctx ? `${k(ctx.total)}/${k(ctx.max)}` : '' },
    { name: '5h', pct: pct(metrics?.limits?.five_hour), extra: untilReset(metrics?.limits?.five_hour?.resetsAt, now) },
    { name: '7d', pct: pct(metrics?.limits?.seven_day), extra: untilReset(metrics?.limits?.seven_day?.resetsAt, now) },
  ])
  let inv = $derived(metrics?.inventory)
  let side = $derived([['Skills', inv?.skills], ['MCP', inv?.mcp], ['Plugins', inv?.plugins]])
</script>

<div class="statusline" aria-label={t('Estado de la sesión')}>
  {#if metrics?.model || metrics?.cache != null}
    <div class="head">
      {#if metrics?.model}<span>🤖 {metrics.model}</span>{/if}
      {#if metrics?.cache != null}<span class="muted">cache {Math.round(metrics.cache)}%</span>{/if}
    </div>
  {/if}
  {#each rows as row, i (row.name)}
    <span class="name">{row.name}</span>
    <span class="bar" data-level={level(row.pct)} aria-hidden="true">{bar(row.pct)}</span>
    <span class="pct">{row.pct == null ? '–' : `${Math.round(row.pct)}%`}</span>
    <span class="muted">{row.extra}</span>
    <span class="inv">{side[i][0]}</span>
    <span class="count">{side[i][1] ?? '–'}</span>
  {/each}
</div>

<style>
  .statusline { display: grid; grid-template-columns: auto auto 4ch minmax(0, 1fr) auto 4ch; column-gap: 10px; margin: 8px 3px 0; font: 11.5px/1.45 var(--mono); color: var(--text); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .head { grid-column: 1 / -1; display: flex; gap: 14px; margin-bottom: 2px; }
  .bar { letter-spacing: -0.5px; }
  .bar[data-level='ok'] { color: var(--ok); }
  .bar[data-level='warn'] { color: var(--wait); }
  .bar[data-level='alert'] { color: var(--alert); }
  .bar[data-level='none'] { color: var(--faint); }
  .pct, .count { text-align: right; }
  .name, .inv, .muted { color: var(--muted); }
  .muted { overflow: hidden; text-overflow: ellipsis; }
</style>
