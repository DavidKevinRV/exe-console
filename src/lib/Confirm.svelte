<script>
  import { pending } from './confirm.svelte.js'
  import { t } from './ui.svelte.js'

  let dialog
  let req = $derived(pending.current)

  $effect(() => {
    if (req && !dialog.open) dialog.showModal() // el navegador enfoca el botón con autofocus
  })

  function answer(ok) {
    req?.resolve(ok)
    pending.current = null
    dialog.close()
  }
</script>

<!-- Esc o clic fuera = cancelar -->
<dialog bind:this={dialog} aria-labelledby="confirm-title" aria-describedby="confirm-message"
  onclose={() => req && answer(false)} onclick={(e) => e.target === dialog && answer(false)}>
  {#if req}
    <h2 id="confirm-title">{req.title}</h2>
    {#if req.message}<p id="confirm-message">{req.message}</p>{/if}
    <div class="actions">
      <button class="btn" onclick={() => answer(false)}>{t('Cancelar')}</button>
      <!-- svelte-ignore a11y_autofocus (Enter confirma, Esc cancela, como en las alertas de macOS) -->
      <button class="btn primary" class:danger={req.danger} autofocus onclick={() => answer(true)}>{req.action}</button>
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(380px, calc(100vw - 48px)); padding: 20px 20px 16px;
    border: 1px solid var(--border); border-radius: 14px;
    background: var(--bg); color: var(--text);
    box-shadow: 0 0 0 1px #0002, 0 24px 64px -12px #0007;
    transition: opacity 150ms var(--ease-out), transform 150ms var(--ease-out);
  }
  dialog::backdrop { background: #0007; transition: opacity 150ms ease; }
  @starting-style {
    dialog[open] { opacity: 0; transform: scale(0.97); }
    dialog[open]::backdrop { opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    @starting-style { dialog[open] { transform: none; } }
  }
  h2 { margin: 0; font-size: 15px; font-weight: 600; }
  p { margin: 8px 0 0; color: var(--muted); line-height: 1.55; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
  .primary.danger { background: var(--alert); border-color: var(--alert); color: #fff; }
  @media (hover: hover) and (pointer: fine) {
    .primary.danger:hover:not(:disabled) { background: color-mix(in oklab, var(--alert) 88%, var(--text)); }
  }
</style>
