<script>
  // Reporte diario/semanal con las fórmulas de engineering-insights. El servidor calcula Jr, Mid y Sr; el botón solo elige cuál ver.
  import { onMount } from 'svelte'
  import { locale, t } from './ui.svelte.js'

  let { onclose } = $props()
  let dialog
  onMount(() => dialog.showModal())

  const today = () => new Date().toLocaleDateString('sv') // YYYY-MM-DD local
  let mode = $state('week')
  let date = $state(today())
  let level = $state(localStorage.getItem('devLevel') ?? 'Mid')
  let report = $state(null)
  let error = $state(null)
  let loading = $state(false)
  $effect(() => localStorage.setItem('devLevel', level))

  let seq = 0
  async function load(fresh = false) {
    const mine = ++seq
    loading = true
    error = null
    try {
      const res = await fetch(`/api/devmetrics?mode=${mode}&date=${date}${fresh ? '&fresh' : ''}`)
      const body = await res.json()
      if (mine !== seq) return
      if (!res.ok) throw new Error(body.error)
      report = body
    } catch (err) {
      if (mine === seq) error = String(err.message ?? err)
    } finally {
      if (mine === seq) loading = false
    }
  }
  $effect(() => {
    mode, date
    load()
  })

  const LEVELS = ['Jr', 'Mid', 'Sr']
  const SECTIONS = [
    ['Código', [['lines', 'Líneas que cuentan'], ['lines_added', 'Líneas agregadas'], ['lines_removed', 'Líneas eliminadas'], ['commits', 'Commits (sin merges)'], ['commits_with_jira_pct', '% commits con ticket de Jira', '%']]],
    ['Pull requests', [['prs_opened', 'PRs abiertos'], ['prs_merged', 'PRs mergeados'], ['prs_merged_production', 'PRs a ramas de producción'], ['prs_open_now', 'PRs aún abiertos'],
      ['median_hours_to_merge', 'Mediana de horas hasta el merge', 'h'], ['hours_waiting_first_review', 'Horas esperando la primera review', 'h'], ['prs_with_jira_pct', '% PRs con ticket de Jira', '%']]],
    ['Reviews', [['reviews_given', 'Reviews dadas'], ['reviews_with_comments', 'Con comentarios'], ['reviews_approval_only', 'Aprobaciones sin comentarios'],
      ['reviews_express_approval', 'Aprobaciones exprés'], ['pct_reviews_with_comments', '% reviews con comentarios', '%'], ['hours_to_first_review', 'Horas para dar la primera review', 'h']]],
    ['Jira', [['tickets_delivered', 'Tickets entregados (Ready QA o Done)'], ['story_points_delivered', 'Story points entregados'], ['tickets_resolved', 'Tickets resueltos'],
      ['planned_completion', 'Planeado completado', '%'], ['tickets_planned', 'Tickets en sprints cerrados'], ['tickets_planned_completed', 'Planeados completados'],
      ['pct_unplanned', '% agregados tras iniciar el sprint', '%'], ['pct_unestimated', '% sin estimar', '%']]],
  ]
  const LIGHTS = [
    ['mediana_lineas_por_pr', 'Tamaño mediano de PR (líneas)'], ['pct_prs_grandes', '% PRs de más de 400 líneas', '%'], ['pct_prs_sin_aprobacion', '% PRs mergeados sin aprobación', '%'],
    ['cambios_solicitados_por_pr', 'Cambios solicitados por PR'], ['pct_prs_ci_fallido', '% PRs con CI fallido', '%'], ['pct_commits_correccion', '% commits de corrección', '%'],
    ['pct_tickets_con_retorno', '% tickets que regresaron', '%'], ['pct_bugs_con_retorno', '% bugs reabiertos', '%'], ['pct_carry_over', '% tickets que pasaron a otro sprint', '%'],
  ]
  const LIGHT = { green: 'Verde', amber: 'Ámbar', red: 'Rojo' }
  const num = (v, unit = '') => (v == null ? '—' : `${v.toLocaleString(locale(), { maximumFractionDigits: 1 })}${unit === '%' ? ' %' : unit === 'h' ? ' h' : ''}`)
  const range = (r) => {
    const fmt = (d) => new Date(d).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
    return r.mode === 'day' ? fmt(r.start) : `${fmt(r.start)} – ${fmt(new Date(r.end) - 1)}`
  }
  function shift(step) {
    const d = new Date(`${date}T12:00`)
    d.setDate(d.getDate() + step * (mode === 'week' ? 7 : 1))
    date = d.toLocaleDateString('sv')
  }
  let sel = $derived(report?.levels[level])
</script>

<!-- Esc cierra el <dialog> solo; clic en el fondo también -->
<dialog bind:this={dialog} tabindex="-1" aria-labelledby="dev-title" {onclose} onclick={(e) => e.target === dialog && dialog.close()}>
  <header>
    <h2 id="dev-title">{t('Mis métricas')}</h2>
    <div class="seg" role="group" aria-label={t('Periodo')}>
      <button aria-pressed={mode === 'day'} onclick={() => (mode = 'day')}>{t('Diario')}</button>
      <button aria-pressed={mode === 'week'} onclick={() => (mode = 'week')}>{t('Semanal')}</button>
    </div>
    <button class="btn ghost" aria-label={t('Anterior')} onclick={() => shift(-1)}>‹</button>
    <input type="date" bind:value={date} max={today()} aria-label={t('Fecha')} />
    <button class="btn ghost" aria-label={t('Siguiente')} disabled={date >= today()} onclick={() => shift(1)}>›</button>
    <button class="btn ghost" disabled={loading} onclick={() => load(true)}>{t(loading ? 'Cargando…' : 'Actualizar')}</button>
    <span class="spacer"></span>
    <button class="close" aria-label={t('Cerrar')} title={t('Cerrar (Esc)')} onclick={() => dialog.close()}>×</button>
  </header>

  <div class="body" aria-busy={loading}>
    <div class="seg levels" role="group" aria-label={t('Nivel')}>
      {#each LEVELS as name}
        <button aria-pressed={level === name} onclick={() => (level = name)}>
          <strong>{name}</strong>
          <span class="muted">{report ? `${num(report.levels[name].score)} · ${report.levels[name].band}` : '—'}</span>
        </button>
      {/each}
    </div>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if !report && loading}<p class="muted">{t('Leyendo GitHub y Jira… la primera vez de una semana tarda unos segundos.')}</p>{/if}

    {#if report && sel}
      <p class="muted">{range(report)} · {report.login} · {report.org}</p>
      <section class="score">
        <div><span class="big">{num(sel.score)}</span> <span class="band" data-band={sel.band}>{sel.band}</span></div>
        <p class="muted">{t('Cumple nivel {level}: líneas 90 %, planeado 3 %, calidad 7 %. La banda la fija el puntaje de líneas.', { level })}</p>
        <dl>
          <dt>{t('Líneas vs esperado')}</dt><dd>{num(report.indicators.lines)} / {num(sel.expected)} → {num(sel.linesScore)}</dd>
          <dt>{t('Planeado')}</dt><dd>{num(sel.plannedScore)}</dd>
          <dt>{t('Calidad')}</dt><dd>{num(report.scores.score)} <span class="muted">({t('código')} {num(report.scores.code)} · {t('entrega')} {num(report.scores.delivery)})</span></dd>
        </dl>
      </section>

      {#each report.warnings as w}<p class="warn">{w}</p>{/each}

      <div class="grid">
        {#each SECTIONS as [title, rows]}
          <section>
            <h3>{t(title)}</h3>
            <dl>{#each rows as [key, label, unit]}<dt>{t(label)}</dt><dd>{num(report.indicators[key], unit)}</dd>{/each}</dl>
          </section>
        {/each}
        <section>
          <h3>{t('Semáforos de calidad')}</h3>
          <dl>
            {#each LIGHTS as [key, label, unit]}
              {@const l = report.scores.lights[key]}
              <dt>{t(label)}</dt><dd><span class="dot" data-light={l} aria-label={l ? t(LIGHT[l]) : t('sin dato')}></span>{num(report.quality[key], unit)}</dd>
            {/each}
          </dl>
        </section>
      </div>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(980px, calc(100vw - 48px)); height: min(720px, calc(100vh - 64px));
    padding: 0; overflow: hidden; outline: none; display: flex; flex-direction: column;
    border: 1px solid var(--border); border-radius: 14px; background: var(--bg); color: var(--text);
    box-shadow: 0 0 0 1px #0002, 0 24px 64px -12px #0007;
  }
  dialog:not([open]) { display: none; }
  dialog::backdrop { background: #0007; }
  header { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--border); background: var(--surface); flex-wrap: wrap; }
  h2 { margin: 0 8px 0 0; font-size: 16px; }
  h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
  .spacer { flex: 1; }
  .close { border: 0; background: none; color: var(--muted); font-size: 20px; cursor: pointer; }
  input[type=date] { font: inherit; color: inherit; background: var(--raised); border: 1px solid var(--border); border-radius: 6px; padding: 3px 6px; }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  .seg button { border: 0; background: none; color: var(--muted); padding: 5px 12px; cursor: pointer; font: inherit; }
  .seg button + button { border-left: 1px solid var(--border); }
  .seg button[aria-pressed=true] { background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--text); }
  .seg button:focus-visible, .close:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .body { overflow: auto; padding: 16px; display: flex; flex-direction: column; gap: 14px; font-variant-numeric: tabular-nums; }
  .levels button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 120px; padding: 8px 14px; }
  .score { padding: 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
  .big { font-size: 34px; font-weight: 700; }
  .band { padding: 2px 8px; border-radius: 999px; background: var(--raised); font-size: 12px; }
  .band[data-band=Alto] { color: var(--active); }
  .band[data-band=Bajo] { color: var(--wait); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .grid section { padding: 12px; border: 1px solid var(--border); border-radius: 10px; }
  dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; margin: 0; font-size: 13px; }
  dt { color: var(--muted); }
  dd { margin: 0; text-align: right; display: flex; align-items: center; gap: 6px; justify-content: flex-end; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--border); }
  .dot[data-light=green] { background: #3fb950; }
  .dot[data-light=amber] { background: #d29922; }
  .dot[data-light=red] { background: #f85149; }
  .warn { margin: 0; color: var(--wait); font-size: 13px; }
  .error { margin: 0; color: #f85149; }
</style>
