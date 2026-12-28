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
    const fence = fences && lines[i].trim().match(/^```(.*)$/)
    if (fence) {
      let end = i + 1
      while (end < lines.length && !lines[end].trimEnd().endsWith('```')) end++
      const raw = lines.slice(i, end + 1).join('\n')
      const body = raw.trimEnd().slice(3 + raw.indexOf('```'), -3).replace(/^(?:md|markdown)?\s*\n/i, '').trim()
      const inner = end < lines.length ? chatBlocks(body, false) : []
      if (inner.length === 1 && inner[0].headers) {
        flush()
        blocks.push(inner[0])
      } else plain.push(raw)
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
