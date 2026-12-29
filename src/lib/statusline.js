// Barras de la status line (ctx / 5h / 7d): mismo ancho, color por nivel.
export const WIDTH = 12
export const WARN = 60
export const ALERT = 85

/** Porcentaje -> barra de texto; sin dato, barra vacía. */
export function bar(pct, width = WIDTH) {
  const full = pct == null ? 0 : Math.min(width, Math.max(0, Math.round((pct / 100) * width)))
  return '█'.repeat(full) + '░'.repeat(width - full)
}

export const level = (pct) => (pct == null ? 'none' : pct >= ALERT ? 'alert' : pct >= WARN ? 'warn' : 'ok')

/** Segundos unix del reinicio -> "↻ 15h" / "↻ 40m"; '' si no hay dato. */
export function untilReset(resetsAt, now = Date.now()) {
  if (!resetsAt) return ''
  const min = Math.max(0, Math.round((resetsAt * 1000 - now) / 60000))
  return min >= 60 ? `↻ ${Math.floor(min / 60)}h` : `↻ ${min}m`
}
