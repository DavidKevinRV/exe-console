<script>
  import { chatBlocks } from './chatBlocks.js'
  import { md } from './md.js'
  import { t } from './ui.svelte.js'
  let { text, user } = $props()
  let blocks = $derived(chatBlocks(text))
</script>

<div class="message" class:user class:wide={blocks.some(block => block.headers)}>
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
    {:else if user}
      <p>{block.text}</p>
    {:else}
      <p>{@html md(block.text)}</p>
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
