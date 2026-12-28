<script>
  import { onMount } from 'svelte'
  import { locale, t } from './ui.svelte.js'

  let { repo, onopen, onclose } = $props()

  const PAGE = 50
  let list = $state([])
  let filter = $state('')
  let loading = $state(false)
  let more = $state(false)
  let error = $state('')
  let input

  let shown = $derived(list.filter((s) => s.title.toLowerCase().includes(filter.trim().toLowerCase())))

  async function load() {
    loading = true
    error = ''
    try {
      const res = await fetch(`/api/history?repo=${encodeURIComponent(repo)}&offset=${list.length}&limit=${PAGE}`)
      const out = await res.json()
      if (!res.ok) throw new Error(out.error)
      list.push(...out.sessions)
      more = out.sessions.length === PAGE
    } catch (e) {
      error = t('No se pudo leer el historial: {e}', { e: e.message })
    } finally {
      loading = false
    }
  }

  const when = (ms) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })

  onMount(() => {
    load()
    input.focus()
  })
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<section class="history" aria-label={t('Historial de chats')}>
  <div class="head">
    <input bind:this={input} bind:value={filter} placeholder={t('Buscar por título')} aria-label={t('Buscar en el historial')} />
    <button class="btn ghost" onclick={onclose}>{t('Cerrar')}</button>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <ul>
    {#each shown as s (s.id)}
      <li>
        <button onclick={() => onopen(s.id)}>
          <span class="title">{s.title}</span>
          <span class="muted">{when(s.at)}{s.branch ? ` · ${s.branch}` : ''}</span>
        </button>
      </li>
    {:else}
      {#if !loading && !error}<li class="muted empty">{t(list.length ? 'Nada coincide.' : 'Este repo aún no tiene conversaciones.')}</li>{/if}
    {/each}
  </ul>
  {#if loading}<p class="muted empty" role="status">{t('Leyendo…')}</p>{/if}
  {#if more}<button class="btn more" disabled={loading} onclick={load}>{t('Cargar más')}</button>{/if}
</section>

<style>
  .history { position: absolute; inset: 0; z-index: 3; overflow-y: auto; padding: 12px 14px; background: var(--bg); }
  .head { display: flex; gap: 8px; margin-bottom: 10px; }
  input { flex: 1; min-width: 0; padding: 7px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: inherit; font: inherit; }
  input:focus-visible, li button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  ul { margin: 0; padding: 0; list-style: none; }
  li button { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 9px 10px; border: 0; border-bottom: 1px solid var(--border); background: none; text-align: left; cursor: pointer; }
  li button:hover { background: var(--raised); }
  li .muted { font-size: 12px; }
  .title { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .empty { padding: 12px 10px; }
  .error { color: var(--alert); }
  .more { margin-top: 10px; }
</style>
