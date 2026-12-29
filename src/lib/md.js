/** Markdown mínimo (`código`, **negritas** y links http/https). Escapa primero: el resultado va a {@html}. */
export function md(text) {
  return String(text ?? '')
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)<]+)\)|https?:\/\/[^\s<]*[^\s<.,:!?)\]]/g,
      (url, label, href) => `<a href="${href ?? url}" target="_blank" rel="noopener noreferrer">${label ?? url}</a>`,
    )
}

/** Código sin cerrar en lo que se escribe: 'triple' (```), 'single' (`) o null. */
export function openCode(text) {
  const parts = String(text ?? '').split('```')
  if (parts.length % 2 === 0) return 'triple'
  return parts.filter((_, i) => i % 2 === 0).join('').split('`').length % 2 === 0 ? 'single' : null
}

/** Texto de la caja con los tramos de código marcados, para el espejo resaltado detrás del textarea. */
export function codeMarks(text) {
  return String(text ?? '')
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/)
    .map((part, i) => {
      const safe = part.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
      return i % 2 ? `<mark>${safe}</mark>` : safe
    })
    .join('')
}
