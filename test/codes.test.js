import test from 'node:test'
import assert from 'node:assert/strict'
import { codesFor, codesTab, current, newsLine, shopCard, stub } from '../docs/codes.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'), day = () => '27 Dec'
const code = (code, more) => ({ id: code, code, shop: 'SWT Active', deal: '10% off', foundAt: '2026-12-27T18:26:00Z', source: 'HotDeals', ...more })
const welcome = code('WELCOME10', { terms: 'Listed for first-time customers.' }), take = code('TAKE10')
const nk = code('FIRST15', { shop: 'Space NK', deal: '15% off your first online order', terms: 'Log in first. Not for sale items, gift cards or value sets.' })
const top = { name: 'Tank', shop: 'SWT Active' }
const names = (l) => l.map((c) => c.code)

test('leaves out expired and hidden codes, and keeps one through its last day', () => {
  const now = Date.parse('2027-01-10T20:00:00Z')
  assert.deepEqual(names(current([code('A', { expires: '2027-01-10' }), code('B', { expires: '2027-01-08' }), code('C', { dead: true })], now)), ['A'])
})
test("shows a shop's codes on its own items only, usable by anyone first", () => {
  assert.deepEqual(names(codesFor(top, [welcome, take, nk])), ['TAKE10', 'WELCOME10'])
  assert.deepEqual(codesFor({ name: 'Bag', shop: 'Mango' }, [take]), [])
  assert.deepEqual(codesFor({ ...top, bought: {} }, [take]), [])
})
test('a sale with no code never goes on a card', () => assert.equal(stub(top, [code('', { deal: 'Up to 50% off' })], false, { esc }), ''))
test('skips a code on a reduced item when its terms rule out sale items', () => {
  const mist = { name: 'Mist', shop: 'Space NK' }
  assert.deepEqual(names(codesFor(mist, [nk], false)), ['FIRST15'])
  assert.deepEqual(codesFor(mist, [nk], true), [])
  assert.deepEqual(names(codesFor(top, [take], true)), ['TAKE10'])
})
test('the card says when a code is for a first order, and how many more there are', () => {
  assert.match(stub(top, [welcome], false, { esc }), /10% off, first order only/)
  assert.match(stub(top, [welcome, take], false, { esc }), /TAKE10.*\+1 more/)
})
test('the list names the source, says codes are untested, and escapes what it shows', () => {
  const html = codesTab([take, code('<b>', { shop: 'Zara' })], [top], { esc, day })
  assert.match(html, /not tested at checkout/)
  assert.match(html, /Found on HotDeals, seen 27 Dec/)
  assert.ok(html.indexOf('SWT Active') < html.indexOf('Zara'))
  assert.ok(!html.includes('<b><'))
  assert.ok(!shopCard('X', [code('A', { url: 'javascript:1' })], { esc, day }).includes('javascript'))
})
test('new codes and sales share one line', () => {
  assert.equal(newsLine([take, welcome, code('')]), '2 new codes and 1 new sale at your shops')
  assert.equal(newsLine([take]), 'New SWT Active code to try: TAKE10, 10% off')
})
