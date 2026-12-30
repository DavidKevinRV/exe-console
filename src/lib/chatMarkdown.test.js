import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, highlightCode } from './chatMarkdown.js'

test('renderiza encabezados y listas con continuaciones y código en línea', () => {
  const html = renderMarkdown('### Quality gates\n- Diff size: run `git diff --stat`\n  before returning\n- **CI parity**')
  assert.match(html, /<h3>Quality gates<\/h3>/)
  assert.equal(html.match(/<li>/g).length, 2)
  assert.match(html, /<code>git diff --stat<\/code>/)
  assert.match(html, /<strong>CI parity<\/strong>/)
})

test('no inserta HTML, imágenes externas ni enlaces ejecutables', () => {
  const html = renderMarkdown('<script>x</script> ![a](https://example.org/img) [x](javascript:alert(1))')
  assert.doesNotMatch(html, /<script|<img|href="javascript:/)
  assert.match(renderMarkdown('https://example.org'), /rel="noopener noreferrer"/)
})

test('resalta JSON y escapa código desconocido', () => {
  assert.match(highlightCode('{"ok":true}', 'json'), /hljs-attr/)
  assert.equal(highlightCode('<button>', 'otro'), '&lt;button&gt;')
  assert.doesNotMatch(highlightCode('{"x":"<script>"}', 'json'), /<script>/)
})
