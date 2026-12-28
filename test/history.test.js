import test from 'node:test'
import assert from 'node:assert/strict'
import { historyHtml, plot, spells, verdict } from '../docs/history.js'

const START = Date.parse('2026-12-26T21:00:00Z'), at = (d) => new Date(START + d * 864e5).toISOString()
/** An item with [day, price] changes, last checked on day `checked`. */
const item = (changes, checked, more = {}) => ({ price: changes.at(-1)[1], checkedAt: at(checked), history: changes.map(([d, p]) => ({ d: at(d), p })), ...more })
const title = (...a) => verdict(item(...a)).title

test('spells run until the next change, and the last until the last check', () => {
  assert.deepEqual(spells(item([[0, 42], [3, 42], [5, 30]], 9)).map((s) => [s.p, (s.to - s.from) / 864e5]), [[42, 5], [30, 4]])
  assert.deepEqual(spells({ history: 'x' }), [])
})
test('says it is too early before 14 days', () => {
  assert.equal(title([[0, 42]], 2), 'Too early to tell')
  const v = verdict(item([[0, 42], [1, 30]], 13, { original: 60 }))
  assert.equal(v.title, 'Too early to tell')
  assert.match(v.text, /dropped from £42\.00.*says it was £60\.00.*9 Jan/)
})
test('judges once there is enough', () => {
  assert.equal(title([[0, 42], [20, 30]], 22), 'Good price')
  assert.equal(title([[0, 42], [15, 25], [18, 42], [30, 35]], 32), 'Better than usual')
  assert.equal(title([[0, 42], [20, 50]], 22), 'Higher than usual')
  assert.equal(title([[0, 42]], 20), 'Its usual price')
})
test('a sale price that never changes is not much of a sale', () => {
  assert.equal(title([[0, 42]], 20, { original: 60 }), 'Not much of a sale')
  assert.equal(title([[0, 60], [10, 42]], 60, { original: 60 }), 'Its usual price')
})
test('a price held for only a day is not the usual one', () => {
  assert.equal(title([[0, 60], [1, 42]], 20), 'Its usual price')
})
test('typed prices are never judged', () => {
  const typed = item([[0, 42], [30, 30]], 0, { checkedAt: null })
  assert.equal(verdict(typed).title, "Can't tell for this one")
  assert.doesNotMatch(historyHtml(typed), /ph-plot/)
})
test('draws nothing without a price, and steps between prices', () => {
  assert.equal(historyHtml({ name: 'x' }), '')
  assert.equal(verdict({ price: 5 }), null)
  assert.match(plot(item([[0, 42], [10, 30]], 20)).path, /^M0\.00 [\d.]+H50\.00V[\d.]+H100\.00$/)
})
