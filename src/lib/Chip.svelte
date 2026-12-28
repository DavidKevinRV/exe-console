<script>
  import { label, tone } from './states.js'
  let { kind, state } = $props()
</script>

<!-- key: el chip vuelve a entrar cuando el agente cambia el estado, y eso es lo que jala la vista -->
{#key state}
  <span class="chip" data-tone={tone(kind, state)}>{label(kind, state)}</span>
{/key}

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    line-height: 16px;
    white-space: nowrap;
    color: var(--tone);
    background: color-mix(in oklab, var(--tone) 14%, transparent);
    animation: chip-in 200ms var(--ease-out);
  }
  .chip::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }
  @keyframes chip-in {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    @keyframes chip-in {
      from {
        opacity: 0;
      }
    }
  }
</style>
