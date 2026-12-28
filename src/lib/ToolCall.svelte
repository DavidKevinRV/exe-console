<script>
  import Icon from './Icon.svelte'
  import { t } from './ui.svelte.js'
  let { item } = $props()
  let bash = $derived(item.name === 'Bash')
  let mcp = $derived(/^mcp__(.+?)__(.+)$/.exec(item.name))
  let state = $derived(t(({ ok: 'Completado', running: 'En curso', error: 'Error' })[item.state] ?? item.state))

  function preview(detail) {
    const text = (detail ?? '').trim()
    if (bash || !text.startsWith('{')) return text.split('\n')[0]
    try {
      const args = JSON.parse(text)
      const fields = ['query', 'prompt', 'pattern', 'url', 'file_path', 'path', 'libraryName', 'libraryId']
      const key = fields.find(k => typeof args[k] === 'string' && args[k].trim())
      if (key) return args[key]
      const keys = Object.keys(args)
      return keys.length ? keys.join(' · ') : t('Sin parámetros')
    } catch {
      return t('Ver parámetros')
    }
  }
  let snippet = $derived(preview(item.detail))
</script>

<details>
  <summary>
    <span class="heading">
      {#if bash}
        <Icon name="shell" size={16} />
      {:else if mcp}
        <span class="badge">MCP</span>
      {/if}
      <strong title={item.name}>{mcp ? mcp[1] + ' / ' + mcp[2] : item.name}</strong>
      {#if item.mine}<span class="badge mine" title={t('Comando que escribiste con !')}>{t('tú')}</span>{/if}
      <span class="state" data-state={item.state}>{state}</span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.6"/></svg>
    </span>
    {#if snippet}<span class="preview" class:bash>{snippet}</span>{/if}
  </summary>
  {#if item.detail}<pre>{item.detail}</pre>{/if}
  {#if item.result}<div class="result">{t('Resultado')}</div><pre>{item.result}</pre>{/if}
</details>

<style>
  details { margin: 0 0 9px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; font-size: 12.5px; }
  summary { display: block; cursor: pointer; padding: 9px 12px; border-radius: inherit; }
  summary::-webkit-details-marker { display: none; }
  summary:hover { background: var(--raised); }
  .heading { display: flex; align-items: center; gap: 8px; color: var(--accent); white-space: nowrap; }
  .heading :global(svg) { flex: none; }
  strong { color: var(--text); overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
  details[open] strong { white-space: normal; overflow-wrap: anywhere; }
  .badge { color: var(--active); background: color-mix(in oklab, var(--active) 16%, transparent); padding: 1px 5px; border-radius: 4px; font: 600 10px/16px var(--mono); }
  .state { margin-left: auto; display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 11px; }
  .state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--faint); }
  [data-state=ok]::before { background: var(--ok); }
  [data-state=running]::before { background: var(--active); }
  [data-state=error]::before { background: var(--alert); }
  .mine { color: var(--wait); background: color-mix(in oklab, var(--wait) 16%, transparent); }
  .heading > svg { color: var(--muted); }
  details[open] .heading > svg { transform: rotate(180deg); }
  .preview { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 5px; color: var(--muted); overflow-wrap: anywhere; }
  .bash { word-break: break-all; font: 12px/1.6 var(--mono); white-space: pre-wrap; }
  details[open] .preview { display: none; }
  pre { margin: 0; border-top: 1px solid var(--border); background: var(--bg); padding: 10px 12px; overflow: auto; max-height: 260px; white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.6 var(--mono); }
  pre:last-child { border-radius: 0 0 10px 10px; }
  .result { padding: 6px 12px; color: var(--muted); }
</style>
