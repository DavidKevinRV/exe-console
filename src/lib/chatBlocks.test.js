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
