function cells(line) {
  if (!line?.includes('|')) return []
  const row = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  return row.split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'))
}

export function chatBlocks(text, fences = true) {
  const lines = String(text ?? '').split(/\r?\n/)
  const blocks = []
  let plain = []
  function flush() {
    if (plain.length) blocks.push({ text: plain.join('\n') })
    plain = []
  }

  for (let i = 0; i < lines.length;) {
    // Aceptar también el formato de pegado con dos acentos al inicio y uno al final.
    const fence = fences && lines[i].match(/^ {0,3}(`{3,}|~{3,}|``(?=(?:markdown|md|json)\s*$))\s*(.*)$/i)
    if (fence) {
      const [, marker, info] = fence
      const language = info.split(/\s+/)[0].toLowerCase()
      const markdown = language === 'markdown' || language === 'md'
      const close = new RegExp('^ {0,3}' + marker[0] + '{' + (marker.length === 2 ? 1 : marker.length) + ',}\\s*$')
      let end = i + 1
      while (end < lines.length && !close.test(lines[end])) end++
      // Compatibilidad con tablas antiguas cuyos delimitadores tocan la primera o última fila.
      const tableStart = !info || markdown || info.startsWith('|')
      if (tableStart && end === lines.length) {
        const tail = lines.findIndex((line, j) => j > i && line.trimEnd().endsWith('|' + marker))
        if (tail > i) end = tail
      }
      const body = lines.slice(i + 1, end)
      if (info.startsWith('|')) body.unshift(info)
      if (end < lines.length && !close.test(lines[end])) body.push(lines[end].trimEnd().slice(0, -marker.length))
      const code = body.join('\n')
      const inner = tableStart && code.trimStart().startsWith('|') ? chatBlocks(code.trim(), false) : []
      flush()
      if (inner.length === 1 && inner[0].headers) blocks.push(inner[0])
      else blocks.push({ code, language: info.startsWith('|') ? '' : language, markdown })
      i = end + 1
      continue
    }
    const headers = cells(lines[i])
    const divider = cells(lines[i + 1])
    if (headers.length < 2 || headers.length !== divider.length ||
        !divider.every(cell => /^:?-{3,}:?$/.test(cell))) {
      plain.push(lines[i++])
      continue
    }
    flush()
    i += 2
    const rows = []
    while (i < lines.length) {
      const row = cells(lines[i])
      if (row.length !== headers.length) break
      rows.push(row)
      i++
    }
    const align = divider.map(cell => cell.endsWith(':') ? (cell.startsWith(':') ? 'center' : 'right') : 'left')
    blocks.push({ headers, rows, align })
  }
  flush()
  return blocks
}
