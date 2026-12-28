import test from 'node:test'
import assert from 'node:assert/strict'
import { codeId, codesIn, productLinks } from '../supabase/functions/wishlist/search.js'

const same = { brand: "Kiehl's", name: "Kiehl's Creamy Eye Treatment With Avocado 14ml" }
const hit = (url, title = "Kiehl's Creamy Eye Treatment with Avocado") => ({ url, title })
test('keeps one likely product page for each known shop', () => {
  assert.deepEqual(productLinks([
    hit('https://www.boots.com/kiehls-creamy-eye-treatment-with-avocado-1?x=1'),
    hit('https://www.boots.com/kiehls-range', "Kiehl's"),
    hit('https://www.cultbeauty.co.uk/c/brands/kiehls/'),
    hit('https://www.spacenk.com/uk/a.html'),
    hit('https://www.amazon.co.uk/dp/B008KMZ8FC'),
    hit('https://notboots.com/kiehls-creamy-eye-treatment-with-avocado'),
    hit('http://www.johnlewis.com/x'),
  ], same, 'Space NK'), ['https://www.boots.com/kiehls-creamy-eye-treatment-with-avocado-1'])
})
const code = (content, title = 'SWT Active discount codes', url = 'https://www.deals.com/swt') => codesIn([{ url, title, content }], 'SWT Active').map((c) => `${c.code} ${c.deal}`)
test('finds codes spelled out with what they take off', () => {
  assert.deepEqual(code('Use code WELCOME10 for 10% off your order. More below.'), ['WELCOME10 10% off'])
  assert.deepEqual(code('£5 off with promo code: "SWT5"'), ['SWT5 £5 off'])
})
test('skips anything unclear', () => {
  for (const bad of ['Use code WELC*** for 10% off', 'Use code WELC... for 10% off', 'Code HERE for 20% off', 'Use code TAKE10', '10% off or 20% off with code TAKE10', 'Expired: code TAKE10 for 10% off', 'use code at checkout for 10% off', 'code TEN90 for 90% off']) assert.deepEqual(code(bad), [], bad)
  assert.deepEqual(code('Code GYM10 for 10% off', 'Gymshark codes'), [])
  assert.deepEqual(code('Code GYM10 for 10% off', undefined, 'https://www.tiktok.com/@a'), [])
})
test('code ids match the ones already saved', () => assert.equal(codeId('SWT Active', 'WELCOME10'), 'swt-active-welcome10'))
