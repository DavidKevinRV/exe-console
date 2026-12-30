import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatBlocks } from './chatBlocks.js'

const table = '| Orden | Acción |\n|---:|---|\n| 1 | A \\| B |'
test('separa tablas y párrafos, con alineación y barras escapadas', () => {
  const [before, block, after] = chatBlocks('Inicio\n' + table + '\nFin')
  assert.equal(before.text, 'Inicio')
  assert.deepEqual(block.rows, [['1', 'A | B']])
  assert.deepEqual(block.align, ['right', 'left'])
  assert.equal(after.text, 'Fin')
})
test('admite una tabla entre triples acentos', () => {
  for (const prefix of ['```', '```markdown\n']) {
    assert.deepEqual(chatBlocks(prefix + table + '```'), chatBlocks(table))
  }
})
test('conserva texto con barras y filas incompletas', () => {
  assert.deepEqual(chatBlocks('a | b'), [{text: 'a | b'}])
  assert.equal(chatBlocks(table + '\n| 2 |')[1].text, '| 2 |')
})

test('acepta Markdown pegado con delimitadores incompletos junto a JSON', () => {
  const [md, text, json] = chatBlocks('``markdown\n### Quality gates\n- Diff size\n  continued\n`\no los\n```json\n{}\n```')
  assert.equal(md.markdown, true)
  assert.equal(md.code, '### Quality gates\n- Diff size\n  continued')
  assert.equal(text.text, 'o los')
  assert.deepEqual(json, { language: 'json', code: '{}', markdown: false })
})

test('no pierde la última línea mientras llega código y no procesa tablas dentro de código', () => {
  for (const end of ['', '\n```']) {
    const [block] = chatBlocks('```python\n  print(1)\n' + table + end)
    assert.equal(block.code, '  print(1)\n' + table)
    assert.equal(block.language, 'python')
  }
  assert.equal(chatBlocks('~~~~md\n```json\n{}\n```\n~~~~')[0].code, '```json\n{}\n```')
})
