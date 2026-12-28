import test from 'node:test'
import assert from 'node:assert/strict'
import { changes, cost, freeName, outfitsOf } from '../docs/outfits.js'

const items = [
  { id: 'a', price: 42, outfits: ['Gym', 'Date'] },
  { id: 'b', price: null, outfits: ['Gym'] },
  { id: 'c', price: 45, bought: { price: 40 }, outfits: ['Gym'] },
  { id: 'd', price: 10 } ]

test('an item with no price is reported, not counted as free', () => {
  const c = cost(items.slice(0, 3))
  assert.equal(c.total, 82)
  assert.equal(c.left, 42)
  assert.deepEqual(c.missing.map((i) => i.id), ['b'])
})
test('a real price of zero is a price', () => assert.deepEqual(cost([{ id: 'x', price: 0 }]).missing, []))
test('groups items by outfit, and one item can be in several', () => {
  assert.deepEqual(outfitsOf(items).map((o) => [o.name, o.items.length]), [['Date', 1], ['Gym', 3]])
})
test('renaming and repicking changes only what it must, and can be repeated', () => {
  const list = changes(items, ['Gym'], 'Run', new Set(['a', 'd']))
  assert.deepEqual(list, [{ id: 'a', outfits: ['Date', 'Run'] }, { id: 'b', outfits: [] }, { id: 'c', outfits: [] }, { id: 'd', outfits: ['Run'] }])
  const half = items.map((i) => (i.id === 'a' ? { ...i, ...list[0] } : i))
  assert.deepEqual(changes(half, ['Gym'], 'Run', new Set(['a', 'd'])), list.slice(1))
})
test('removing an outfit leaves the others', () => {
  assert.deepEqual(changes(items, ['Gym'], 'Gym', new Set())[0], { id: 'a', outfits: ['Date'] })
})
test('suggests an unused name', () => assert.equal(freeName([{ id: 'a', outfits: ['Outfit 2'] }]), 'Outfit 3'))
