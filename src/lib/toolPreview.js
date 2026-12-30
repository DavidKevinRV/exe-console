// Edit llega como ruta, bloque anterior y bloque nuevo. No hay números de línea del archivo.
export function editPreview(detail) {
  const text = detail.replaceAll('\r\n', '\n')
  const start = text.indexOf('\n\n- ')
  const split = text.indexOf('\n\n+ ', start + 4)
  if (start < 1 || split < 0 || text.indexOf('\n\n+ ', split + 4) !== -1) return null
  const lines = value => value ? value.replace(/\n$/, '').split('\n') : []
  const before = lines(text.slice(start + 4, split))
  const after = lines(text.slice(split + 4))
  let i = 0
  while (i < before.length && before[i] === after[i]) i++
  let a = before.length, b = after.length
  while (a > i && b > i && before[a - 1] === after[b - 1]) { a--; b-- }
  if (a === i && b === i) return null
  // Alinear las líneas comunes entre ediciones separadas. Limitar memoria en bloques enormes.
  const width = b - i + 1
  const cells = (a - i + 1) * width
  if (cells > 1000000 && a > i && b > i) return null
  const common = new Uint32Array(cells)
  const index = (x, y) => (x - i) * width + y - i
  for (let x = a - 1; x >= i; x--) {
    for (let y = b - 1; y >= i; y--) {
      common[index(x, y)] = before[x] === after[y]
        ? 1 + common[index(x + 1, y + 1)]
        : Math.max(common[index(x + 1, y)], common[index(x, y + 1)])
    }
  }
  const changes = []
  let x = i, y = i
  while (x < a || y < b) {
    if (x < a && y < b && before[x] === after[y]) {
      changes.push(' ' + before[x++])
      y++
    } else if (y === b || (x < a && common[index(x + 1, y)] >= common[index(x, y + 1)])) {
      changes.push('-' + before[x++])
    } else {
      changes.push('+' + after[y++])
    }
  }
  return {
    path: text.slice(0, start),
    added: b - i - common[0], removed: a - i - common[0],
    rows: [
      ...before.slice(Math.max(0, i - 2), i).map(s => ' ' + s),
      ...changes,
      ...after.slice(b, b + 2).map(s => ' ' + s),
    ],
  }
}

export function outputRows(output) {
  let patch = false
  return output.trimEnd().split(/\r?\n/).map(text => {
    if (text.startsWith('diff --git ')) patch = false
    if (text.startsWith('@@ ')) patch = true
    const change = patch && /^[+-]/.test(text) ? text[0] : ''
    return { text, change }
  })
}

export function codePreview({ state, name, detail = '', result = '' }) {
  if (state !== 'ok') return null
  if (name === 'Edit') {
    const edit = editPreview(detail)
    if (!edit) return null
    return { ...edit, rows: edit.rows.map(line => ({ change: line[0], text: line.slice(1) })) }
  }
  if (name === 'Write') {
    const split = detail.indexOf('\n\n')
    if (split < 1 || !detail.slice(split + 2)) return null
    const lines = detail.slice(split + 2).replace(/\r?\n$/, '').split(/\r?\n/)
    return { written: true, rows: lines.map(text => ({ text, change: '+' })) }
  }
  if (name === 'Bash' && /^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(result)) {
    const rows = outputRows(result)
    const added = rows.filter(row => row.change === '+').length
    const removed = rows.filter(row => row.change === '-').length
    if (!added && !removed) return null
    return { added, removed, rows: rows.map(({ text, change }) => ({ change, text: change ? text.slice(1) : text })) }
  }
  return null
}
