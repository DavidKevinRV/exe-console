// Relevo de contexto: cuando un chat llega al umbral, deja un resumen en disco y otro chat sigue.
// Aquí solo viven los textos y el archivo; el momento lo decide chat.js.
import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'

const NEXT = '## Siguiente paso'
const LAST_SAID = 10 // mensajes del usuario que se copian tal cual al final del resumen

const k = (n) => `${Math.round(n / 1000)}k`

/** Un archivo por relevo, fuera del repo: nunca entra a git. */
export function handoffFile(dir, repo, chatId, now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  return path.join(dir, `${path.basename(repo)}-${stamp}-${chatId}.md`)
}

/** Último turno del chat que se va: cerrar lo crítico, dejar el estado real persistido y escribir el resumen. */
export function handoffPrompt({ file, total }) {
  return `[Relevo automático de exe-console] Llegaste a ${k(total)} tokens de contexto: este chat se va a relevar a uno nuevo que seguirá donde te quedes. No empieces trabajo nuevo.

1. Si dejaste a medias algo crítico, termínalo primero: una operación de git, una integración de diffs o worktrees, una transición de flow, una escritura en Jira o Notion, o un cierre al que le falten pocos pasos (no una task nueva). Si terminarlo requiere preguntarme algo, no preguntes: anótalo como pregunta abierta.
2. Deja el estado persistido igual al real: si trabajas con flow, que \`flow show <feature>\` refleje cada transición ocurrida (escribe con \`flow set\` las que falten; nunca inventes una). Specs, notas y cambios deben quedar en disco, no solo en esta conversación.
3. Escribe el resumen de relevo con Write en esta ruta exacta: ${file}
   Markdown, con estas secciones en este orden, todas presentes (si una no aplica, escribe "Nada"):
   ## Objetivo
   ## Estado actual — repo, rama, feature, Phase, Task y su estado en flow; qué está en staging o sin commit; worktrees vivos
   ## Hecho en esta sesión
   ## En curso o a medias — exacto: archivo, paso, qué falta
   ## Decisiones — con su porqué, y lo que se descartó
   ## Instrucciones del usuario vigentes
   ## Preguntas abiertas para el usuario
   ## Escrituras externas — qué se escribió ya en Jira, Notion, GitHub o git remoto, para no repetirlo
   ${NEXT} — el comando o acción exacta con la que debe arrancar el chat nuevo
   ## Qué verificar al retomar
   Sin datos privados: ni nombres, RFC, cuentas, montos ni texto de documentos.
4. Al terminar responde solo: RELEVO LISTO`
}

/** Primer mensaje del chat que llega. */
export function startPrompt({ file, from, claudeId, total }) {
  return `[Relevo automático de exe-console] Este chat releva a ${from} (conversación ${claudeId ?? 'sin id'}), que llegó a ${k(total)} tokens de contexto. Antes de cualquier otra cosa:

1. Lee completo el resumen de relevo: ${file}
2. Verifica el estado real: \`git status\`, \`git worktree list\` y, si hay un feature de flow en curso, \`flow show <feature>\`. Si algo no coincide con el resumen, manda el estado real y dime qué no coincidía.
3. No repitas escrituras externas (Jira, Notion, GitHub, commits, push) que el resumen marque como hechas, y confirma el estado antes de cualquiera.
4. Las aprobaciones que di en la sesión anterior no se heredan: pídelas de nuevo cuando toque.
5. Si el resumen deja preguntas abiertas para mí, házmelas primero. Si no, sigue con su "Siguiente paso".`
}

/** true si el resumen quedó completo; entonces le agrega, tal cual, lo último que dijo el usuario. */
export function finishHandoff(file, said) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return false
  }
  if (!text.includes(NEXT)) return false
  const quoted = said.slice(-LAST_SAID).map((s, i) => `### ${i + 1}\n\n${s.replace(/^/gm, '> ')}`)
  appendFileSync(file, `\n\n## Últimos mensajes del usuario (copiados tal cual por exe-console)\n\n${quoted.join('\n\n') || 'Nada'}\n`)
  return true
}
