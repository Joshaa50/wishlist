import test from 'node:test'
import assert from 'node:assert/strict'
import { newsFor, parseProduct, safeUrl, sizeMatches } from '../supabase/functions/wishlist/parse.js'

const page = (o) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`
const offer = (price, stock, cur = 'GBP') => ({ '@type': 'Offer', price, priceCurrency: cur, availability: `https://schema.org/${stock}` })
const group = { '@type': 'ProductGroup', name: 'Leggings &amp; Co | Sand', image: ['https://x.com/a.jpg'], hasVariant: [
  { '@type': 'Product', size: 'XS - Regular', offers: offer('20', 'InStock') },
  { '@type': 'Product', size: 'S - Regular', offers: offer('24', 'OutOfStock') } ] }

test('reads a product group and the wanted size', () => {
  assert.deepEqual(parseProduct(page(group), 'S'), { name: 'Leggings & Co, Sand', price: 24, image: 'https://x.com/a.jpg', stock: 'in', sizeStock: 'out', sizes: ['XS - Regular', 'S - Regular'] })
  assert.equal(parseProduct(page(group)).sizeStock, null)
})
test('reads a single product inside a graph', () => {
  assert.equal(parseProduct(page({ '@graph': [{ '@type': 'Product', name: 'Powder', offers: offer(21.5, 'InStock') }] })).price, 21.5)
})
test('ignores other currencies, broken data and pages with no product', () => {
  assert.equal(parseProduct(page({ '@type': 'Product', name: 'x', offers: offer(62, 'InStock', 'USD') })), null)
  assert.equal(parseProduct('<script type="application/ld+json">{oops</script>'), null)
})
test('sizes match whole words', () => {
  assert.ok(sizeMatches('s', 'S - Regular')); assert.ok(sizeMatches('Medium', 'M')); assert.ok(!sizeMatches('S', 'XS - Regular')); assert.ok(!sizeMatches('', 'S'))
})
test('news only for drops and restocks', () => {
  const i = { name: 'Dress', shop: 'Zara', price: 50, size: 'M', stock: 'in', sizeStock: 'out' }
  assert.match(newsFor(i, { price: 30, sizeStock: 'out' }).text, /down £20\.00 to £30\.00 at Zara/)
  assert.equal(newsFor(i, { price: 50, stock: 'in', sizeStock: 'in' }).type, 'size')
  assert.equal(newsFor(i, { price: 60, stock: 'in', sizeStock: 'out' }), null)
  assert.equal(newsFor({ name: 'New' }, { price: 10, stock: 'in' }), null)
})
test('refuses private addresses', () => {
  for (const u of ['http://shop.com/', 'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.1/', 'https://db.internal/', 'https://a.com:8080/', 'x']) assert.equal(safeUrl(u), null)
  assert.ok(safeUrl('https://www.zara.com/uk/a.html'))
})
