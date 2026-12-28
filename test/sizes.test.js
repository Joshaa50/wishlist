import test from 'node:test'
import assert from 'node:assert/strict'
import { fillSize, stockOf, usualSize } from '../docs/sizes.js'

const vest = { name: 'SoftMotion Halter Neck Vest', board: 'Gym kit', size: '', stock: 'in', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'], levels: { XS: 'out', S: 'out', M: 'in', L: 'in', XL: 'in', XXL: 'in' } }

test('stock goes by the picked size', () => {
  assert.deepEqual(stockOf({ ...vest, size: 'S' }), { level: 'out', text: 'Out of stock in S' })
  assert.deepEqual(stockOf({ ...vest, size: 'M' }), { level: 'in', text: 'In stock in M' })
  assert.equal(stockOf({ ...vest, size: '10' }).text, 'Stock in 10 not shown')
  assert.equal(stockOf({ ...vest, size: 'small', sizeStock: 'out' }).text, 'Out of stock in small')
})
test('with no size picked, sold-out sizes are named', () => {
  assert.equal(stockOf(vest).text, 'Sold out in XS, S')
  assert.equal(stockOf({ ...vest, levels: { S: 'out', M: 'out', L: 'low' }, stock: 'low' }).text, 'Only in L')
  assert.equal(stockOf({ stock: 'in', levels: { S: 'in' } }).text, 'In stock')
  assert.equal(stockOf({ stock: 'out', levels: { S: 'out' } }).text, 'Out of stock')
  assert.equal(stockOf({}).text, 'Stock not shown')
  assert.equal(stockOf({ stock: 'in', size: '50ml' }).text, 'In stock')
})
test('takes the usual size for that kind of thing', () => {
  assert.equal(usualSize(vest, { gym: 'S' }), 'S')
  assert.equal(usualSize(vest, { gym: '', tops: 'small / 8' }), 'S')
  assert.equal(usualSize(vest, { bottoms: 'M' }), '')
  assert.equal(usualSize(vest, { gym: '8' }), '')
  assert.equal(usualSize({ ...vest, sizes: ['2XS', 'XS'] }, { gym: 'XXS' }), '2XS')
  assert.equal(usualSize({ name: 'Leather boots', board: 'Outfits', sizes: ['UK 5', 'UK 6'] }, { shoes: 'UK 6', bottoms: '5' }), 'UK 6')
  assert.equal(usualSize({ name: 'Lip top coat', board: 'Skincare', sizes: ['S'] }, { tops: 'S' }), '')
})
test('a size picked by hand is never replaced', () => {
  assert.deepEqual(fillSize(vest, { gym: 'S' }), { size: 'S', sizeFrom: 'usual', sizeStock: 'out' })
  assert.equal(fillSize({ ...vest, size: 'M' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, sizeFrom: 'me' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, size: 'S', sizeFrom: 'usual' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, size: 'M', sizeFrom: 'usual' }, { gym: 'S' }).size, 'S')
})
