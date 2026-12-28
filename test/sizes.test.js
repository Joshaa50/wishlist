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
  assert.deepEqual(fillSize(vest, { gym: 'S' }), { size: 'S', sizeFrom: 'usual', sizeAt: null, sizeStock: 'out' })
  assert.equal(fillSize({ ...vest, size: 'M' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, sizeFrom: 'me' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, size: 'S', sizeFrom: 'usual' }, { gym: 'S' }), null)
  assert.equal(fillSize({ ...vest, size: 'M', sizeFrom: 'usual' }, { gym: 'S' }).size, 'S')
})
test('a pick at one shop carries to similar things there, ahead of My sizes', () => {
  const pick = { ...vest, size: 'M', sizeFrom: 'me', sizeAt: '2026-12-28T10:00' }
  const same = { ...vest, name: 'Seamless tank', shop: 'Oner Active' }, all = [{ ...pick, shop: 'Oner Active' }]
  assert.deepEqual(fillSize(same, { gym: 'S' }, all), { size: 'M', sizeFrom: 'shop', sizeAt: '2026-12-28T10:00', sizeStock: 'in' })
  assert.equal(fillSize({ ...same, shop: 'SWT Active' }, { gym: 'S' }, all).size, 'S')
  assert.equal(fillSize({ ...same, name: 'Leggings' }, { gym: 'S' }, all).size, 'S')
  assert.equal(fillSize({ ...same, name: 'Leggings' }, {}, all), null)
  assert.equal(fillSize({ ...same, size: 'S', sizeFrom: 'usual' }, { gym: 'S' }, all).size, 'M')
  assert.equal(fillSize({ ...same, size: 'L', sizeFrom: 'me' }, { gym: 'S' }, all), null)
})
test('the newest pick wins, and lasts after the first item is removed', () => {
  const at = (size, sizeAt, sizeFrom = 'me') => ({ ...vest, shop: 'Oner Active', size, sizeAt, sizeFrom })
  const next = { ...vest, shop: 'Oner Active' }
  assert.equal(fillSize(next, {}, [at('S', '2'), at('M', '3'), at('L', '1')]).size, 'M')
  const kept = { ...next, ...fillSize(next, {}, [at('M', '3')]) }
  assert.equal(fillSize(kept, { gym: 'S' }, [kept]), null)
  assert.equal(fillSize(kept, {}, [kept, at('L', '4')]).size, 'L')
})
test('only the size part of a label is matched', () => {
  const from = (size) => [{ ...vest, shop: 'X', size, sizeFrom: 'me', sizeAt: '1' }]
  const to = (sizes) => fillSize({ ...vest, shop: 'X', sizes }, {}, from('S - Regular'))?.size
  assert.equal(to(['XS - Regular', 'S - Regular']), 'S - Regular')
  assert.equal(to(['XS - Regular']), undefined)
  assert.equal(to(['XS', 'S']), 'S')
})
