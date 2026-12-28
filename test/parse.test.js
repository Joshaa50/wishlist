import test from 'node:test'
import assert from 'node:assert/strict'
import { betterStock, boardFor, linkIn, nameFor, newsFor, originalPrice, parseProduct, safeUrl, shopFor, shopifyUrl, sizeMatches } from '../supabase/functions/wishlist/parse.js'

const page = (o) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`
const offer = (price, stock, cur = 'GBP') => ({ '@type': 'Offer', price, priceCurrency: cur, availability: `https://schema.org/${stock}` })
const group = { '@type': 'ProductGroup', name: 'Leggings &amp; Co | Sand', image: ['https://x.com/a.jpg'], hasVariant: [
  { '@type': 'Product', size: 'XS - Regular', offers: offer('20', 'InStock') },
  { '@type': 'Product', size: 'S - Regular', offers: offer('24', 'OutOfStock') } ] }

test('reads a product group and the wanted size', () => {
  assert.deepEqual(parseProduct(page(group), 'S'), { name: 'Leggings & Co, Sand', price: 24, image: 'https://x.com/a.jpg', stock: 'in', sizeStock: 'out', sizes: ['XS - Regular', 'S - Regular'], levels: { 'XS - Regular': 'in', 'S - Regular': 'out' } })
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
test('finds the price before a sale', () => {
  const shop = 'https://uk.shop.com/en-gb/products/tank?x=1'
  assert.equal(shopifyUrl(shop, '<img src="//uk.shop.com/cdn/shop/a.jpg">'), 'https://uk.shop.com/en-gb/products/tank.js')
  assert.equal(shopifyUrl(shop, '<p>'), null)
  assert.equal(originalPrice('', shop, 16.2, { variants: [{ price: 1620, compare_at_price: 5400 }] }), 54)
  assert.equal(originalPrice('', shop, 16.2, { variants: [{ price: 2100, compare_at_price: 7000 }] }), null)
  assert.equal(originalPrice('', shop, 42, { variants: [{ price: 4200, compare_at_price: null }] }), null)
  const g = (h) => `"handle":"${h}","inStock":true,"price":17.5,"compareAtPrice":35,"currencyCode":"GBP"`
  assert.equal(originalPrice(g('tank'), shop, 17.5), 35)
  assert.equal(originalPrice(g('other'), shop, 17.5), null)
  const s = '"masterSku":"MUK200050865","name":"Rollerball","price":35,"priceGBP":35,"previousPriceGBP":70'
  assert.equal(originalPrice(s, 'https://www.spacenk.com/uk/a-MUK200050865.html', 35), 70)
})
test('sorts items into boards by shop, then by name', () => {
  assert.equal(boardFor('https://swtactive.com/en-gb/products/flx-micro-shorts-black', 'Micro Shorts'), 'Gym kit')
  assert.equal(boardFor('https://www.spacenk.com/uk/x.html', 'Candle'), 'Skincare')
  assert.equal(boardFor('https://www2.hm.com/en_gb/productpage.1.html', 'Sports bra'), 'Outfits')
  assert.equal(boardFor('https://www.next.co.uk/a', 'High waist leggings'), 'Gym kit')
  assert.equal(boardFor('https://www.next.co.uk/a', 'Linen midi dress'), 'Outfits')
  assert.equal(boardFor('https://www.schmidt.com/a', 'Vase'), '')
})
test('finds the link in shared text', () => {
  assert.equal(linkIn('Look at this! https://www.zara.com/uk/en/dress-p02233790.html?utm_source=app&v1=5.'), 'https://www.zara.com/uk/en/dress-p02233790.html?v1=5')
  assert.equal(linkIn('http://shop.com/products/a'), 'https://shop.com/products/a')
  for (const t of ['', null, 'no link', 'https://localhost/x']) assert.equal(linkIn(t), null)
})
test('names the shop and the item from the link', () => {
  assert.equal(shopFor('https://swtactive.com/en-gb/products/a'), 'SWT Active')
  assert.equal(shopFor('https://uk.gymshark.com/products/a'), 'Gymshark')
  assert.equal(shopFor('https://www2.hm.com/x'), 'H&M')
  assert.equal(shopFor('https://shop.mango.com/gb/en/p/bag'), 'Mango')
  assert.equal(nameFor('https://uk.gymshark.com/products/seamless-leggings-black-aw23'), 'Seamless leggings black')
  assert.equal(nameFor('https://www.zara.com/uk/en/striped-midi-dress-p02233790.html'), 'Striped midi dress')
  assert.equal(nameFor('https://www.zara.com/share/1'), 'Something from Zara')
})
test('reads stock for each size', () => {
  const found = { price: 1, stock: 'in', sizeStock: null, sizes: [], levels: {} }
  const g = '"handle":"tank","inStock":true,"price":17.5,"compareAtPrice":null,"currencyCode":"GBP","availableSizes":[{"id":1,"inStock":true,"inventoryQuantity":35,"price":17,"size":"s"},{"id":2,"inStock":true,"inventoryQuantity":4,"price":17,"size":"m"},{"id":3,"inStock":false,"inventoryQuantity":0,"price":17,"size":"l"}]'
  const r = betterStock(found, g, 'https://a.com/products/tank', 'M')
  assert.deepEqual([r.stock, r.sizeStock, r.levels], ['in', 'low', { S: 'in', M: 'low', L: 'out' }])
  const js = { options: [{ name: 'Colour' }, { name: 'Size' }], variants: [{ options: ['Red', 'S'], available: false }, { options: ['Red', 'M'], available: true }] }
  const s = betterStock(found, '', 'https://a.com/products/x', 's', js)
  assert.deepEqual([s.stock, s.sizeStock, s.sizes], ['in', 'out', ['S', 'M']])
  const nk = (n) => betterStock(found, `"availability":"IN_STOCK","stockCount":${n},"brand":"x","masterSku":"MUK200059827"`, 'https://www.spacenk.com/uk/a-MUK200059827.html').stock
  assert.deepEqual([nk(292), nk(3), nk(0)], ['in', 'low', 'out'])
  assert.equal(betterStock(found, '', 'https://a.com/x'), found)
})
test('news for targets, sales and low stock', () => {
  const i = { name: 'Dress', price: 50, original: null, target: 30, stock: 'in' }
  assert.equal(newsFor(i, { price: 40, original: 50, stock: 'in' }), null)
  assert.equal(newsFor(i, { price: 30, original: 50, stock: 'in' }).type, 'target')
  assert.equal(newsFor({ ...i, price: 29 }, { price: 28, stock: 'in' }), null)
  assert.match(newsFor({ ...i, target: null }, { price: 40, original: 50 }).text, /on sale: £40\.00, was £50\.00/)
  assert.equal(newsFor({ ...i, target: null, original: 60 }, { price: 45, original: 60 }).type, 'drop')
  assert.equal(newsFor(i, { price: 50, stock: 'low' }).type, 'low')
})
test('refuses private addresses', () => {
  for (const u of ['http://shop.com/', 'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.1/', 'https://db.internal/', 'https://a.com:8080/', 'x']) assert.equal(safeUrl(u), null)
  assert.ok(safeUrl('https://www.zara.com/uk/a.html'))
})
