import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bar, level, untilReset } from './statusline.js'

test('bar llena en proporción y nunca se sale del ancho', () => {
  assert.equal(bar(null), '░'.repeat(12))
  assert.equal(bar(50), '██████░░░░░░')
  assert.equal(bar(140), '█'.repeat(12))
})

test('level cambia en 60 y 85; sin dato no es 0', () => {
  assert.deepEqual([null, 59, 60, 85].map(level), ['none', 'ok', 'warn', 'alert'])
})

test('untilReset en horas o minutos', () => {
  const now = 1_000_000_000_000
  assert.equal(untilReset(now / 1000 + 15 * 3600 + 120, now), '↻ 15h')
  assert.equal(untilReset(now / 1000 + 40 * 60, now), '↻ 40m')
  assert.equal(untilReset(now / 1000 - 5, now), '↻ 0m')
  assert.equal(untilReset(null, now), '')
})
