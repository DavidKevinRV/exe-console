<script>
  import { t } from './ui.svelte.js'
  let { repo, panel = false } = $props() // panel: bloque del panel derecho en vez de la barra inferior

  let git = $state(null)
  let loading = $state(false)
  let show = $state(null) // panel: null | 'prs' | 'stacks'

  const CHECKS = { ok: '✓ checks', failed: '✗ checks', pending: '… checks' }
  const REVIEW = { APPROVED: 'aprobado', CHANGES_REQUESTED: 'cambios pedidos', REVIEW_REQUIRED: 'review pendiente' }

  let all = $derived(git?.stacks.flat() ?? [])
  let current = $derived(all.find((p) => p.number === git?.current))
  // solo los PRs del usuario (panel y barra inferior); un PR suelto no es stack
  let mine = $derived(git?.mine ?? [])
  let mineCount = $derived(mine.flat().length)
  let open = $derived(mine.filter((s) => s.length > 1))
  let stack = $derived(git?.stacks.find((s) => s.some((p) => p.number === git?.current)))

  async function load(fresh = false) {
    const asked = repo
    loading = true
    try {
      const res = await fetch(`/api/github?repo=${encodeURIComponent(asked)}${fresh ? '&fresh' : ''}`)
      const out = await res.json()
      if (asked === repo) git = res.ok ? out : { branch: '', stacks: [], mine: [], error: out.error }
    } catch {
      if (asked === repo) git = { branch: '', stacks: [], mine: [], error: t('Sin conexión con la consola') }
    } finally {
      loading = false
    }
  }

  // un agente puede cambiar de rama o abrir un PR: se revisa cada minuto y al volver a la ventana
  $effect(() => {
    if (!repo) return
    git = null
    load()
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 60_000)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  })
</script>

{#snippet badges(p)}
  {#if p.draft}<span class="muted">{t('borrador')}</span>{/if}
  {#if CHECKS[p.checks]}<span data-tone={p.checks}>{CHECKS[p.checks]}</span>{/if}
  {#if REVIEW[p.review]}<span data-tone={p.review === 'APPROVED' ? 'ok' : 'pending'}>{t(REVIEW[p.review])}</span>{/if}
  {#if p.conflict}<span data-tone="failed">{t('conflictos')}</span>{/if}
{/snippet}

{#snippet group(s)}
<section>
  {#if s.length > 1}<div class="caption">Stack · {s.length} PRs</div>{/if}
  {#each s as p (p.number)}
    <a class="pr" href={p.url} target="_blank" rel="noreferrer" aria-current={p.number === git.current}
      style:padding-left="{10 + p.depth * 14}px">
      <span><strong>#{p.number}</strong> {p.title}</span>
      <span class="meta">
        <span class="mono">{p.head} → {p.base}</span>
        {#if p.author}<span>{p.author}</span>{/if}
        {@render badges(p)}
      </span>
    </a>
  {/each}
</section>
{/snippet}

{#if git && panel}
  <section class="side" aria-label={t('Rama y stacks')}>
    <div class="row">
      <span class="caption">{t('Rama actual')}</span>
      <span class="mono branch" title={git.branch}>{git.branch || '—'}</span>
      {#if current}
        <a href={current.url} target="_blank" rel="noreferrer" title={current.title}>PR #{current.number}</a>
        {#if stack.length > 1}<span class="muted">stack {stack.indexOf(current) + 1}/{stack.length}</span>{/if}
      {/if}
    </div>
    {#if git.error}
      <p class="muted" title={git.error}>{t('GitHub: sin datos')}</p>
    {:else}
      <div class="row">
        <button type="button" class="pill" class:hot={mineCount} aria-expanded={show === 'prs'} disabled={!mineCount}
          onclick={() => (show = show === 'prs' ? null : 'prs')}>{mineCount} {mineCount === 1 ? 'PR' : 'PRs'}</button>
        <button type="button" class="pill" class:hot={open.length} aria-expanded={show === 'stacks'} disabled={!open.length}
          onclick={() => (show = show === 'stacks' ? null : 'stacks')}>{open.length} {open.length === 1 ? 'stack' : 'stacks'}</button>
        <button type="button" class="btn ghost refresh" disabled={loading} title={t('Actualizar')} aria-label={t('Actualizar')} onclick={() => load(true)}>↻</button>
      </div>
      {#if show}
        {#each show === 'prs' ? mine : open as s, i (i)}
          {@render group(s)}
        {/each}
      {/if}
    {/if}
  </section>
{:else if git}
  <span class="git">
    {#if git.branch}<span class="mono branch" title={t('Rama actual')}>{git.branch}</span>{/if}
    {#if current}
      <a href={current.url} target="_blank" rel="noreferrer" title={current.title}>PR #{current.number}</a>
      {#if stack.length > 1}<span class="muted">stack {stack.indexOf(current) + 1}/{stack.length}</span>{/if}
      {@render badges(current)}
    {:else if git.error}
      <span class="muted" title={git.error}>{t('GitHub: sin datos')}</span>
    {:else}
      <span class="muted">{t('sin PR')}</span>
    {/if}
    {#if !git.error}
      <details>
        <summary>{t(mineCount === 1 ? '{n} PR abierto' : '{n} PRs abiertos', { n: mineCount })}</summary>
        <div class="list">
          <div class="head">
            <strong>{t('PRs abiertos')}</strong>
            <button class="btn ghost" disabled={loading} onclick={() => load(true)}>{t(loading ? 'Consultando…' : 'Actualizar')}</button>
          </div>
          {#each mine as s, i (i)}
            {@render group(s)}
          {:else}
            <p class="muted">{t('No tienes PRs abiertos en este repo.')}</p>
          {/each}
        </div>
      </details>
    {/if}
  </span>
{/if}

<style>
  .git { display: flex; align-items: center; gap: 10px; }
  .branch { max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  a:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  [data-tone='ok'] { color: var(--ok); }
  [data-tone='failed'] { color: var(--alert); }
  [data-tone='pending'] { color: var(--wait); }
  summary { cursor: pointer; list-style: none; color: var(--muted); }
  .list { position: fixed; bottom: var(--bar); left: 8px; z-index: 5; width: min(480px, 95vw); max-height: 60vh; overflow: auto; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--raised); white-space: normal; }
  .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  section + section { margin-top: 10px; }
  .caption { color: var(--muted); font-size: 11px; font-weight: 600; margin-bottom: 2px; }
  .pr { display: flex; flex-direction: column; gap: 2px; padding: 6px 10px; border-radius: 7px; color: var(--text); }
  .pr:hover { background: var(--border); text-decoration: none; }
  .pr[aria-current='true'] { box-shadow: inset 3px 0 var(--accent); }
  .meta { display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--muted); font-size: 11.5px; }
  .side { display: block; padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 12.5px; }
  .side .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .side .row + .row { margin-top: 6px; }
  .side section { margin-top: 8px; }
  .pill { height: 24px; padding: 0 10px; border: 1px solid var(--border); border-radius: 12px; background: none; color: var(--muted); font-size: 12px; cursor: pointer; }
  .pill.hot { border-color: color-mix(in oklab, var(--accent) 50%, var(--border)); color: var(--accent); font-weight: 600; }
  .pill[aria-expanded='true'] { background: color-mix(in oklab, var(--accent) 14%, transparent); }
  .pill:disabled { cursor: default; opacity: .6; }
  .pill:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .refresh { height: 24px; padding: 0 8px; margin-left: auto; }
  .side .branch { max-width: 100%; overflow-wrap: anywhere; }
  .side .caption { margin: 0; }
  .side p { margin: 6px 0 0; }
  .meta .mono { font-size: 11px; overflow-wrap: anywhere; }
</style>
