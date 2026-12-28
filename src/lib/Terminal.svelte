<script>
  import { FitAddon } from '@xterm/addon-fit'
  import { Terminal } from '@xterm/xterm'
  import '@xterm/xterm/css/xterm.css'
  import { onMount } from 'svelte'
  import { scheme } from './ui.svelte.js'

  let { id, active } = $props()
  let el
  let term, fit, ws

  const post = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg))

  /** Escribe en el pty como si lo tecleara el usuario; enter = además pulsa Enter. */
  export function send(text, enter = false) {
    post({ t: 'i', d: text })
    // shortcut: Enter aparte y con retraso fijo; junto al texto, un TUI (Claude Code) lo toma como pegado y lo vuelve salto de línea. Si algún TUI tarda más en procesar, subir el retraso.
    if (enter) setTimeout(() => post({ t: 'i', d: '\r' }), 150)
    term?.focus()
  }

  function resize(redraw = false) {
    if (!el?.offsetParent) return // oculta: no hay dimensiones que medir
    fit.fit()
    post({ t: 'r', cols: term.cols, rows: term.rows, redraw })
  }

  onMount(() => {
    term = new Terminal({
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono'),
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: palette(),
    })
    fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    ws = new WebSocket(`ws://${location.host}/pty/${id}`)
    ws.onmessage = (e) => term.write(e.data)
    ws.onopen = () => resize(true)
    term.onData((d) => post({ t: 'i', d }))
    const observer = new ResizeObserver(() => resize())
    observer.observe(el)
    return () => {
      observer.disconnect()
      ws.close()
      term.dispose()
    }
  })

  /** Colores del tema actual. En claro, los ANSI blancos y amarillos de xterm no se leen: se oscurecen. */
  function palette() {
    const css = getComputedStyle(document.documentElement)
    const v = (name) => css.getPropertyValue(name).trim()
    const base = { background: v('--bg'), foreground: v('--text'), cursor: v('--accent'), selectionBackground: v('--selection') }
    return scheme() === 'light'
      ? { ...base, cursorAccent: v('--bg'), white: '#6b6760', brightWhite: '#3f3c36', yellow: '#8a5a00', brightYellow: '#a16207', brightBlack: '#8a867e' }
      : base
  }

  // al cambiar de tema; un frame después, cuando applyUi (efecto de App) ya cambió data-theme
  $effect(() => {
    scheme()
    requestAnimationFrame(() => term && (term.options.theme = palette()))
  })

  $effect(() => {
    if (active) requestAnimationFrame(() => (resize(), term?.focus()))
  })
</script>

<div class="term" bind:this={el} hidden={!active}></div>

<style>
  .term {
    position: absolute;
    inset: 12px 4px 8px 14px;
  }
  .term[hidden] {
    display: none;
  }
</style>
