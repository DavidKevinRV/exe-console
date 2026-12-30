import test from 'node:test'
import assert from 'node:assert/strict'
import { codePreview, editPreview, outputRows } from './toolPreview.js'

test('Edit conserva contexto y cuenta el bloque reemplazado', () => {
  assert.deepEqual(editPreview('a.js\n\n- x\ny\nz\n\n+ x\na\nb\nz'), {
    path: 'a.js', added: 2, removed: 1, rows: [' x', '-y', '+a', '+b', ' z'],
  })
  assert.equal(editPreview('texto sin formato'), null)
  assert.equal(editPreview('a\n\n- x\n\n+ y\n\n+ z'), null)
})

test('Bash solo colorea cambios dentro de un parche', () => {
  assert.deepEqual(outputRows('- opción\n+++ b/x\n@@ -1 +1 @@\n-old\n+new').map(x => x.change), ['', '', '', '-', '+'])
})

test('Edit no cuenta las líneas intactas entre dos cambios', () => {
  const item = { name: 'Edit', detail: 'a.js\n\n- a\nb\nc\n\n+ A\nb\nC' }
  const diff = codePreview({ ...item, state: 'ok' })
  assert.equal(diff.added, 2)
  assert.equal(diff.removed, 2)
  assert.deepEqual(diff.rows[2], { text: 'b', change: ' ' })
  for (const state of ['running', 'error']) assert.equal(codePreview({ ...item, state }), null)
})

test('Write muestra el contenido escrito, Bash requiere un diff real', () => {
  const write = codePreview({ name: 'Write', state: 'ok', detail: 'file\n\nabc\n  def\n' })
  assert.deepEqual(write.rows.map(row => row.text), ['abc', '  def'])
  const bash = result => codePreview({ state: 'ok', name: 'Bash', result })
  assert.equal(bash('ok\n+ hola'), null)
  assert.equal(bash('@@ -1 +1 @@\n-a\n+b').added, 1)
})
