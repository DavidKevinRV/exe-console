<script>
  import { highlightCode, renderMarkdown } from './chatMarkdown.js'
  import { t } from './ui.svelte.js'

  let { block } = $props()
  let source = $state(false)
  let feedback = $state('')
  let timer
  async function copy() {
    try {
      await navigator.clipboard.writeText(block.code)
      feedback = 'Copiado'
    } catch {
      feedback = 'No se pudo copiar'
    }
    clearTimeout(timer)
    timer = setTimeout(() => feedback = '', 1800)
  }
  $effect(() => () => clearTimeout(timer))
</script>

<section>
  <header>
    <strong>{block.language || t('Código')}</strong>
    {#if block.markdown}
      <button type="button" onclick={() => source = !source}>{t(source ? 'Vista previa' : 'Ver código')}</button>
    {/if}
    <button type="button" onclick={copy} aria-live="polite">
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <rect x="6" y="6" width="8" height="8" rx="1.5"/><path d="M4 10H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v1"/>
      </svg>
      {t(feedback || 'Copiar')}
    </button>
  </header>
  {#if block.markdown && !source}
    <div class="prose">{@html renderMarkdown(block.code)}</div>
  {:else}
    <pre><code>{@html highlightCode(block.code, block.language)}</code></pre>
  {/if}
</section>

<style>
  section { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--bg); }
  header { display: flex; align-items: center; gap: 6px; padding: 5px 8px 5px 14px; background: var(--surface); border-bottom: 1px solid var(--border); color: var(--muted); }
  strong { margin-right: auto; font: 600 12px var(--mono); overflow: hidden; text-overflow: ellipsis; }
  button { display: flex; align-items: center; gap: 5px; padding: 5px 7px; border-radius: 6px; font-size: 12px; background: transparent; border: 0; cursor: pointer; white-space: nowrap; }
  button:hover { color: var(--text); background: var(--raised); }
  .prose { padding: 15px 18px; }
  pre { margin: 0; padding: 14px; overflow: auto; max-height: 60vh; tab-size: 4; }
  code { padding: 0; background: transparent; font: 13px/1.6 var(--mono); }
  code :global(:is(.hljs-attr,.hljs-title,.hljs-name)) { color: var(--active); }
  code :global(:is(.hljs-string,.hljs-addition)) { color: var(--ok); }
  code :global(:is(.hljs-keyword,.hljs-literal,.hljs-type)) { color: var(--review); }
  code :global(:is(.hljs-number,.hljs-built_in,.hljs-variable)) { color: var(--accent); }
  code :global(.hljs-comment) { color: var(--muted); }
  code :global(.hljs-deletion) { color: var(--alert); }
</style>
