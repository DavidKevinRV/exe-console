<script>
  import { chatBlocks } from './chatBlocks.js'
  import CodeBlock from './CodeBlock.svelte'
  import { renderMarkdown } from './chatMarkdown.js'
  import { md } from './md.js'
  import { t } from './ui.svelte.js'
  let { text, user } = $props()
  let blocks = $derived(chatBlocks(text))
</script>

<div class="message" class:user class:wide={blocks.some(block => block.headers || block.code !== undefined)}>
  {#each blocks as block}
    {#if block.headers}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (Permite desplazar la tabla con el teclado.) -->
      <div class="scroll" role="region" aria-label={t('Tabla del mensaje')} tabindex="0">
        <table>
          <thead>
            <tr>
              {#each block.headers as header, i}
                <th scope="col" style:text-align={block.align[i]}>{@html md(header)}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as row}
              <tr>
                {#each row as cell, i}
                  <td style:text-align={block.align[i]}>{@html md(cell)}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if block.code !== undefined}
      <CodeBlock {block} />
    {:else if user}
      <p>{block.text}</p>
    {:else}
      <div class="prose">{@html renderMarkdown(block.text)}</div>
    {/if}
  {/each}
</div>

<style>
  .message { margin-bottom: 12px; }
  .user { padding: 8px 11px; border-radius: 10px; background: var(--raised); }
  .user:not(.wide) { margin-left: 15%; }
  p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
  .message :global(a) { color: var(--accent); text-underline-offset: 2px; }
  .message > :global(* + *) { margin-top: 10px; }
  .message :global(.prose) { overflow-wrap: anywhere; line-height: 1.6; }
  .message :global(.prose > :first-child) { margin-top: 0; }
  .message :global(.prose > :last-child) { margin-bottom: 0; }
  .message :global(.prose :is(h1,h2,h3,h4,h5,h6)) { margin: 1.1em 0 .5em; line-height: 1.35; font-weight: 650; }
  .message :global(.prose h1) { font-size: 1.45em; }
  .message :global(.prose h2) { font-size: 1.25em; }
  .message :global(.prose h3) { font-size: 1.12em; }
  .message :global(.prose :is(p,ol,ul)) { margin: .6em 0; }
  .message :global(.prose :is(ul,ol)) { padding-left: 1.65em; }
  .message :global(.prose li + li) { margin-top: .45em; }
  .message :global(.prose li::marker) { color: var(--accent); }
  .message :global(.prose blockquote) { margin: .7em 0; padding-left: 1em; border-left: 3px solid var(--accent); color: var(--muted); }
  .message :global(.prose pre) { overflow: auto; padding: 10px; background: var(--raised); border-radius: 6px; }
  .message :global(.prose .table-wrap) { overflow-x: auto; }
  .scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; }
  .scroll:focus-visible { outline: 2px solid var(--accent); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.55; background: var(--bg); }
  th, td { padding: 10px 12px; vertical-align: top; overflow-wrap: break-word; max-width: 32ch; }
  th { background: var(--raised); color: var(--accent); font-weight: 600; }
  td { border-top: 1px solid var(--border); }
  td:not(:first-child) { min-width: 15ch; }
  td:first-child { font-variant-numeric: tabular-nums; }
  tr:nth-child(even) { background: var(--surface); }
  tbody tr:hover { background: var(--raised); }
  th + th, td + td { border-left: 1px solid var(--border); }
</style>
