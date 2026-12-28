import test from 'node:test'
import assert from 'node:assert/strict'
import { barcode, identity, sameCode, sameProduct } from '../supabase/functions/wishlist/elsewhere.js'
import { cheaper, elsewhere, extraLine } from '../docs/elsewhere.js'

const page = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`
const offer = (price, stock = 'InStock', cur = 'GBP') => ({ '@type': 'Offer', price, priceCurrency: cur, availability: `https://schema.org/${stock}` })
const brand = { '@type': 'Brand', name: "Kiehl's" }
const home = page({ '@type': 'ProductGroup', name: 'Creamy Eye Treatment with Avocado', brand, hasVariant: [
  { '@type': 'Product', name: "Kiehl's Creamy Eye Treatment With Avocado 14ml", gtin13: '3700194714413', size: '14ML', offers: offer('30.00') },
  { '@type': 'Product', name: "Kiehl's Creamy Eye Treatment with Avocado 28ml", gtin13: '3605970236915', size: '28ML', offers: offer('49.00') } ] })
const same = identity(home, 'Space NK', 30)
const other = (o) => sameProduct(page({ '@type': 'Product', brand, offers: offer('22.50'), ...o }), same)

test('cleans barcodes', () => {
  assert.equal(barcode('3700194714413'), '3700194714413')
  assert.ok(sameCode(barcode('8100836829140'), barcode('0810083682914')))
  assert.ok(!sameCode('3700194714413', '3605970236915')); assert.ok(!sameCode(null, null))
  assert.equal(barcode('0810083682914'), '810083682914')
  assert.equal(barcode('1234567890123'), null)
  assert.equal(barcode(''), null)
})
test('knows which size is being priced', () => {
  assert.equal(same.code, '3700194714413'); assert.equal(same.amount, '14')
  assert.equal(identity(home, 'Space NK', 49, '28ML').code, '3605970236915')
})
test("skips a shop's own brand and pages with no barcode", () => {
  assert.equal(identity(home, "Kiehl's", 30), null)
  assert.equal(identity(page({ '@type': 'Product', name: 'Shorts', brand: 'SWT', offers: offer(42) }), 'Shop', 42), null)
})
test('matches by barcode, whatever the name', () => {
  assert.deepEqual(other({ name: 'Avocado eye cream', gtin13: '3700194714413' }), { price: 22.5, stock: 'in', by: 'barcode' })
  assert.equal(other({ name: "Kiehl's Creamy Eye Treatment with Avocado 14ml", gtin13: '3605970236915' }), null)
})
test('without a barcode, needs the same brand, name and size', () => {
  assert.equal(other({ name: "Kiehl's Creamy Eye Treatment with Avocado - 14g" }).by, 'name')
  assert.equal(other({ name: "Kiehl's Creamy Eye Treatment with Avocado 28ml" }), null)
  assert.equal(other({ name: "Kiehl's Creamy Eye Treatment with Avocado Duo 14ml" }), null)
  assert.equal(other({ name: "Kiehl's Creamy Eye Treatment with Avocado" }), null)
  assert.equal(other({ name: 'Creamy Eye Treatment with Avocado 14ml', brand: 'Dupe' }), null)
})
test('ignores other currencies', () => assert.equal(other({ gtin13: '3700194714413', offers: offer(20, 'InStock', 'EUR') }), null))

const at = new Date().toISOString(), o = { url: 'https://x.co.uk/a', shop: 'X', for: same.code, at, price: 22.5, stock: 'in', by: 'barcode' }
const item = { name: 'Eye <b>', shop: 'Space NK', price: 30, same, elsewhere: [o] }
const tools = { esc: (s) => String(s).replace(/</g, '&lt;'), gbp: (n) => '£' + n.toFixed(2), when: () => 'today' }
test('shows only cheaper, fresh, in-stock matches for the right size', () => {
  assert.equal(cheaper(item).length, 1)
  for (const bad of [{ price: 30 }, { stock: 'out' }, { for: '1' }, { at: '2026-01-01' }, { price: undefined }, { url: 'javascript:1' }]) assert.equal(cheaper({ ...item, elsewhere: [{ ...o, ...bad }] }).length, 0)
  assert.match(elsewhere(item, tools), /£22\.50 at X[\s\S]*£7\.50 less[\s\S]*Same barcode/)
  assert.match(elsewhere({ ...item, price: 20 }, tools), /Nowhere cheaper/)
  assert.equal(elsewhere({ ...item, same: null }, tools), '')
})
test('sums up what else the button found', () => {
  assert.equal(extraLine([item], [{ added: 2, failed: 0 }, { searched: true }]), ' Eye <b> is cheaper at another shop. 2 new codes to try.')
  assert.equal(extraLine([], [{ added: 0, failed: 0 }]), ' No new codes.')
  assert.match(extraLine([], [{ failed: 1 }, { searched: false }]), /try again later/)
})
test('links to Amazon search', () => assert.match(elsewhere(item, tools), /amazon\.co\.uk\/s\?k=Kiehl's%20Creamy/))
