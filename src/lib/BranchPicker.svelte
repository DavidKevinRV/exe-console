<script>
  import { t } from './ui.svelte.js'
  // locked: Claude está trabajando; cambiar de rama a medio turno le movería los archivos
  let { repo, branch, locked = false, onswitch } = $props()

  let open = $state(false)
  let list = $state([])
  let filter = $state('')
  let cursor = $state(0)
  let busy = $state(false)
  let error = $state('')
  let root = $state()

  let shown = $derived(list.filter((b) => b.toLowerCase().includes(filter.trim().toLowerCase())))
  const url = () => `/api/branches?repo=${encodeURIComponent(repo)}`

  async function call(init) {
    busy = true
    error = ''
    try {
      const res = await fetch(url(), init)
      const out = await res.json()
      if (!res.ok) throw new Error(out.error)
      list = out.branches
      onswitch(out.branch)
      return true
    } catch (e) {
      error = e.message || t('Sin conexión con la consola')
      return false
    } finally {
      busy = false
    }
  }

  function toggle() {
    open = !open
    if (!open) return
    filter = ''
    cursor = 0
    call()
  }

  async function pick(name) {
    if (!name || busy || locked) return
    if (name === branch) return (open = false)
    if (await call({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branch: name }) })) open = false
  }

  function keydown(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step && shown.length) cursor = (cursor + step + shown.length) % shown.length
    else if (e.key === 'Enter') pick(shown[cursor])
    else if (e.key === 'Escape') open = false
    else return
    e.preventDefault()
    e.stopPropagation() // que el Esc no llegue al chat
  }

  function autofocus(node) {
    node.focus()
  }
</script>

<svelte:window onpointerdown={(e) => open && !root?.contains(e.target) && (open = false)} />

<span class="picker" bind:this={root}>
  <button type="button" class="branch" title={t('Cambiar de rama')} aria-haspopup="listbox" aria-expanded={open} onclick={toggle}>
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="4" cy="3.5" r="1.8"/><circle cx="4" cy="12.5" r="1.8"/><circle cx="12" cy="5" r="1.8"/>
      <path d="M4 5.3v5.4M12 6.8c0 3-8 2-8 3.9"/>
    </svg>
    <span class="name">{branch}</span>
    <svg class="chevron" width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 10 4-4 4 4" stroke="currentColor" fill="none" stroke-width="1.8"/></svg>
  </button>
  {#if open}
    <div class="menu">
      <input use:autofocus bind:value={filter} oninput={() => (cursor = 0)} onkeydown={keydown}
        placeholder={t('Buscar rama')} aria-label={t('Buscar rama')} aria-controls="{repo}-branches" />
      {#if locked}<p class="note">{t('Claude está trabajando: espera a que termine para cambiar de rama.')}</p>{/if}
      {#if error}<p class="note error" role="alert">{error}</p>{/if}
      <ul id="{repo}-branches" role="listbox" aria-label={t('Ramas locales')} aria-busy={busy}>
        {#each shown as b, i (b)}
          <li role="option" aria-selected={i === cursor} aria-current={b === branch}>
            <button type="button" disabled={busy || locked} onclick={() => pick(b)} onpointerenter={() => (cursor = i)}>
              <span class="check" aria-hidden="true">{b === branch ? '✓' : ''}</span>{b}
            </button>
          </li>
        {:else}
          <li class="note">{t(busy ? 'Consultando…' : 'Sin ramas que coincidan.')}</li>
        {/each}
      </ul>
    </div>
  {/if}
</span>

<style>
  .picker { position: relative; margin-left: auto; min-width: 0; display: flex; }
  .branch { display: flex; align-items: center; gap: 5px; min-width: 0; height: 22px; padding: 0 7px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); color: var(--text); font: 11.5px var(--mono); cursor: pointer; }
  .branch:hover, .branch[aria-expanded='true'] { border-color: var(--accent); background: var(--raised); }
  .chevron { color: var(--muted); }
  .branch[aria-expanded='true'] .chevron { transform: rotate(180deg); }
  .branch:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  svg { flex: none; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menu { position: absolute; bottom: calc(100% + 6px); right: 0; z-index: 10; width: min(380px, 85vw); padding: 6px; border: 1px solid var(--border); border-radius: 10px; background: var(--raised); box-shadow: 0 8px 24px #0004; }
  input { width: 100%; box-sizing: border-box; height: 28px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--text); font: 12.5px var(--sans); }
  input:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  ul { list-style: none; margin: 6px 0 0; padding: 0; max-height: 260px; overflow-y: auto; }
  li button { display: flex; width: 100%; gap: 6px; padding: 5px 8px; border: 0; border-radius: 6px; background: none; color: var(--text); font: 12px var(--mono); text-align: left; cursor: pointer; overflow-wrap: anywhere; }
  li[aria-selected='true'] button { background: var(--border); }
  li[aria-current='true'] button { color: var(--accent); font-weight: 600; }
  li button:disabled { cursor: default; opacity: .7; }
  .check { flex: none; width: 12px; }
  .note { margin: 6px 4px 0; color: var(--muted); font-size: 12px; }
  .error { color: var(--alert); overflow-wrap: anywhere; }
</style>
