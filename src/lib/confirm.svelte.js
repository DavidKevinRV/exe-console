// Confirmación propia: el confirm() nativo no aparece en la app de Mac (WKWebView sin ese delegado responde «no»).
export const pending = $state({ current: null }) // { title, message, action, danger, resolve }

/** Abre la ventana de confirmación; resuelve true si el usuario acepta. Una a la vez: la anterior se cancela. */
export function ask({ title, message = '', action, danger = false }) {
  pending.current?.resolve(false)
  return new Promise((resolve) => (pending.current = { title, message, action, danger, resolve }))
}
