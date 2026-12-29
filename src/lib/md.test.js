import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codeMarks, md, openCode } from './md.js'

test('md enlaza URLs sueltas y links markdown sin abrir HTML', () => {
  assert.equal(
    md('ve https://github.com/a/b/pull/2.'),
    've <a href="https://github.com/a/b/pull/2" target="_blank" rel="noopener noreferrer">https://github.com/a/b/pull/2</a>.',
  )
  assert.equal(
    md('[PR](https://x.dev/p)'),
    '<a href="https://x.dev/p" target="_blank" rel="noopener noreferrer">PR</a>',
  )
  assert.ok(!md('https://x.dev/"onmouseover="x').includes('"onmouseover'))
  assert.equal(md('[x](javascript:alert(1))'), '[x](javascript:alert(1))')
})

test('openCode distingue ` y ``` sin cerrar', () => {
  assert.equal(openCode('mira ```js\nconst a = 1'), 'triple')
  assert.equal(openCode('```js\na\n``` y `x'), 'single')
  assert.equal(openCode('`a` y ```b``` listo'), null)
  assert.equal(openCode('```\n`suelto`\n'), 'triple')
})

test('codeMarks marca ` y ``` (aunque el triple siga abierto) y escapa', () => {
  assert.equal(codeMarks('di `Hola` <b>'), 'di <mark>`Hola`</mark> &#60;b&#62;')
  assert.equal(codeMarks('a ```js\nx'), 'a <mark>```js\nx</mark>')
  assert.equal(codeMarks('`sin cerrar'), '`sin cerrar')
})
