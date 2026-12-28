<script>
  import Appearance from './Appearance.svelte'
  import Devices from './Devices.svelte'
  import Icon from './Icon.svelte'
  import Settings from './Settings.svelte'
  import { t } from './ui.svelte.js'

  // tab: 'appearance' | 'devices' | 'settings'. instant: se abrió con teclado (⌘,), sin animación
  let { tab = $bindable(), instant = false, remote, sessions, call, onremote, onchange, onclose } = $props()
  let dialog

  $effect(() => {
    dialog.showModal()
    dialog.focus() // sin esto el navegador enfoca la primera pestaña y pinta su anillo al abrir
  })

  const tabs = [
    { id: 'appearance', label: 'Apariencia', icon: 'palette' },
    { id: 'devices', label: 'Dispositivos', icon: 'phone' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ]
</script>

<!-- Esc cierra el <dialog> solo; clic en el fondo también -->
<dialog bind:this={dialog} class:instant tabindex="-1" aria-labelledby="prefs-title" onclose={onclose}
  onclick={(e) => e.target === dialog && dialog.close()}>
  <nav role="tablist" aria-label={t('Secciones')}>
    <span class="kicker">{t('Preferencias')}</span>
    {#each tabs as tb (tb.id)}
      <button role="tab" aria-selected={tab === tb.id} onclick={() => (tab = tb.id)}>
        <Icon name={tb.icon} size={16} /> {t(tb.label)}
      </button>
    {/each}
  </nav>
  <div class="body">
    <header>
      <h2 id="prefs-title">{t(tabs.find((tb) => tb.id === tab).label)}</h2>
      <button class="close" aria-label={t('Cerrar')} title={t('Cerrar (Esc)')} onclick={() => dialog.close()}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" /></svg>
      </button>
    </header>
    <div class="panel" role="tabpanel">
      {#if tab === 'appearance'}
        <Appearance />
      {:else if tab === 'devices'}
        <Devices status={remote} {call} onchange={onremote} />
      {:else}
        <Settings {sessions} {call} {onchange} />
      {/if}
    </div>
  </div>
</dialog>

<style>
  dialog {
    display: grid; grid-template-columns: 176px minmax(0, 1fr);
    width: min(760px, calc(100vw - 48px)); height: min(560px, calc(100vh - 64px));
    padding: 0; overflow: hidden; outline: none;
    border: 1px solid var(--border); border-radius: 14px;
    background: var(--bg); color: var(--text);
    box-shadow: 0 0 0 1px #0002, 0 24px 64px -12px #0007;
    transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out);
  }
  dialog::backdrop { background: #0007; transition: opacity 180ms ease; }
  @starting-style {
    dialog[open] { opacity: 0; transform: scale(0.97); }
    dialog[open]::backdrop { opacity: 0; }
  }
  dialog.instant, dialog.instant::backdrop { transition: none; }
  @media (prefers-reduced-motion: reduce) {
    dialog { transition: opacity 180ms ease; }
    @starting-style { dialog[open] { transform: none; } }
  }

  nav { display: flex; flex-direction: column; gap: 2px; padding: 16px 10px; background: var(--surface); border-right: 1px solid var(--border); }
  .kicker { margin: 0 10px 10px; color: var(--faint); font: 600 11px var(--sans); text-transform: uppercase; letter-spacing: .08em; }
  [role=tab] {
    display: flex; align-items: center; gap: 9px; height: 32px; padding: 0 10px;
    border: 0; border-radius: 7px; background: none; color: var(--muted); text-align: left; cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }
  [role=tab][aria-selected=true] { background: var(--raised); color: var(--text); }
  [role=tab][aria-selected=true] :global(svg) { color: var(--accent); }
  [role=tab]:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (hover: hover) and (pointer: fine) {
    [role=tab]:hover:not([aria-selected=true]) { color: var(--text); }
    .close:hover { background: var(--raised); color: var(--text); }
  }

  .body { display: flex; flex-direction: column; min-height: 0; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 14px 6px 18px; }
  h2 { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; }
  .close {
    display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 7px;
    background: none; color: var(--muted); cursor: pointer;
    transition: transform 160ms var(--ease-out), background-color 120ms ease;
  }
  .close:active { transform: scale(0.94); }
  .close:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .close path { stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
  .panel { flex: 1; overflow-y: auto; padding: 12px 18px 18px; }
</style>
