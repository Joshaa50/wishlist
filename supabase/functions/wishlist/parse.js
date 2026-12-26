// Reads name, price, photo and stock from a shop page's schema.org product data.
const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
const isType = (o, t) => list(o?.['@type']).includes(t)
const decode = (s) =>
  String(s ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim()

const ALIAS = { small: 's', medium: 'm', large: 'l' }
const words = (s) => String(s ?? '').toLowerCase().split(/[\s\-/|,]+/).filter(Boolean).map((w) => ALIAS[w] || w)

/** "S" matches "S - Regular" but not "XS - Regular". */
export function sizeMatches(wanted, variant) {
  const have = words(variant)
  const want = words(wanted)
  return want.length > 0 && want.every((w) => have.includes(w))
}

function products(html) {
  const found = []
  for (const [, raw] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let json
    try { json = JSON.parse(raw) } catch { continue }
    for (const top of list(json)) for (const o of list(top?.['@graph'] ?? top)) if (isType(o, 'Product') || isType(o, 'ProductGroup')) found.push(o)
  }
  return found
}

function offersOf(product) {
  return list(product.offers).flatMap((o) => (o?.offers ? list(o.offers) : [o])).filter(Boolean).map((o) => {
    const spec = list(o.priceSpecification)[0]
    const price = Number(o.price ?? o.lowPrice ?? spec?.price)
    return {
      label: [product.size, product.color, product.name, o.name].filter((x) => typeof x === 'string').join(' '),
      price: price > 0 ? price : null,
      currency: o.priceCurrency ?? spec?.priceCurrency,
      inStock: o.availability ? /InStock|LimitedAvailability|OnlineOnly/i.test(o.availability) : null,
    }
  })
}

const stockOf = (offers) => (offers.some((o) => o.inStock) ? 'in' : offers.length && offers.every((o) => o.inStock === false) ? 'out' : null)

/** Returns null unless the page has a price in pounds. */
export function parseProduct(html, size = '') {
  const all = products(html)
  const p = all.find((o) => isType(o, 'ProductGroup')) ?? all[0]
  if (!p) return null
  const variants = list(p.hasVariant).filter((v) => typeof v === 'object')
  const offers = (variants.length ? variants : [p]).flatMap(offersOf).filter((o) => o.price && o.currency === 'GBP')
  if (!offers.length) return null
  const mine = size ? offers.filter((o) => sizeMatches(size, o.label)) : []
  const pool = mine.length ? mine : offers
  const image = [p.image, variants[0]?.image].flatMap(list).map((i) => (typeof i === 'string' ? i : i?.url)).find((u) => /^https:\/\//.test(u ?? ''))
  return {
    name: decode(p.name).replace(/\s*\|\s*/g, ', '),
    price: Math.min(...pool.map((o) => o.price)),
    image: image ?? null,
    stock: stockOf(offers),
    sizeStock: mine.length ? stockOf(mine) : null,
    sizes: variants.length > 1 ? [...new Set(variants.map((v) => decode(v.size ?? v.color)).filter((s) => s && s.length <= 40))].slice(0, 30) : [],
  }
}

/** What to tell someone after a check, or null if nothing changed for the better. */
export function newsFor(item, next) {
  const gbp = (n) => '£' + n.toFixed(2)
  const at = item.shop ? ` at ${item.shop}` : ''
  if (typeof item.price === 'number' && next.price < item.price) return { type: 'drop', text: `${item.name} is down ${gbp(item.price - next.price)} to ${gbp(next.price)}${at}` }
  if (item.sizeStock === 'out' && next.sizeStock === 'in') return { type: 'size', text: `${item.name} is back in ${item.size}${at}` }
  if (item.stock === 'out' && next.stock === 'in' && next.sizeStock !== 'out') return { type: 'stock', text: `${item.name} is back in stock${at}` }
  return null
}

/** Only public shop addresses, never the server's own network. */
export function safeUrl(s) {
  try {
    const u = new URL(s)
    const ok = u.protocol === 'https:' && !u.port && !u.username && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost)$/i.test(u.hostname)
    return ok ? u.href : null
  } catch { return null }
}
