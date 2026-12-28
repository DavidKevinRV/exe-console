/** Markdown mínimo de los PRDs (`código` y **negritas**). Escapa primero: el resultado va a {@html}. */
export function md(text) {
  return String(text ?? '')
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
}
