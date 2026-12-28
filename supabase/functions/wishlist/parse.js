// Reads name, price, photo and stock from a shop page's schema.org product data.
export const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
const isType = (o, t) => list(o?.['@type']).includes(t)
export const decode = (s) =>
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

export function products(html) {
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
      size: decode(product.size ?? product.color),
      level: !o.availability ? null : /Limited/i.test(o.availability) ? 'low' : /InStock|OnlineOnly|PreOrder|BackOrder/i.test(o.availability) ? 'in' : 'out',
    }
  })
}

// One answer for several sizes: in stock if any size is, sold out only if every size is.
const overall = (levels) => ['in', 'low'].find((l) => levels.includes(l)) ?? (levels.length && levels.every((l) => l === 'out') ? 'out' : null)
const LOW = 10
const fromCount = (n) => (n <= 0 ? 'out' : n <= LOW ? 'low' : 'in')

/** Stock as { S: 'in', M: 'low', L: 'out' }, from pairs of size and level. */
function bySize(pairs) {
  const sizes = {}
  for (const [size, level] of pairs) if (size && size.length <= 40 && level) sizes[size] = overall([sizes[size], level].filter(Boolean))
  return Object.fromEntries(Object.entries(sizes).slice(0, 30))
}
const withStock = (found, levels, size, stock = overall(Object.values(levels))) => {
  const mine = size ? Object.keys(levels).filter((s) => sizeMatches(size, s)).map((s) => levels[s]) : []
  return { ...found, stock, levels, sizeStock: mine.length ? overall(mine) : null, sizes: Object.keys(levels).length ? Object.keys(levels) : found.sizes }
}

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
    stock: overall(offers.map((o) => o.level)),
    sizeStock: mine.length ? overall(mine.map((o) => o.level)) : null,
    levels: variants.length > 1 ? bySize(offers.map((o) => [o.size, o.level])) : {},
    sizes: variants.length > 1 ? [...new Set(variants.map((v) => decode(v.size ?? v.color)).filter((s) => s && s.length <= 40))].slice(0, 30) : [],
  }
}

const productPath = (url) => new URL(url).pathname.match(/^(.*\/products\/([^/]+?))\/?$/)

/** Shopify shops publish each product as data at its own address plus ".js". */
export function shopifyUrl(url, html) {
  const m = productPath(url)
  return m && /cdn\.shopify\.com|\/cdn\/shop\//.test(html) ? new URL(url).origin + m[1] + '.js' : null
}

/** The full price before a sale, or null when the shop doesn't show one. `shopify` is the data at shopifyUrl, if any. */
export function originalPrice(html, url, price, shopify = null) {
  const seen = []
  for (const p of products(html)) for (const o of [p, ...list(p.hasVariant)].flatMap((v) => list(v?.offers))) {
    for (const s of list(o?.priceSpecification)) if (/ListPrice|StrikethroughPrice/i.test(s?.priceType ?? '') && s.priceCurrency === 'GBP') seen.push(Number(s.price))
  }
  // Shopify prices are in pence. A variant at today's price also proves the data is in the same currency.
  for (const v of list(shopify?.variants)) if (v?.price === Math.round(price * 100)) seen.push(v.compare_at_price / 100)
  const handle = productPath(url)?.[2]
  if (handle) for (const m of html.matchAll(/"handle":"([^"]+)"[^{}[\]]{0,120}?"price":([\d.]+),"compareAtPrice":([\d.]+),"currencyCode":"GBP"/g)) if (m[1] === handle) seen.push(Number(m[3]))
  const sku = url.match(/M?UK\d{6,}/)?.[0]
  if (sku) for (const m of html.matchAll(/"masterSku":"([^"]+)"[^{}[\]]{0,400}?"priceGBP":([\d.]+),"previousPriceGBP":([\d.]+)/g)) if (m[1] === sku && Number(m[2]) === price) seen.push(Number(m[3]))
  const higher = seen.filter((n) => n > price)
  return higher.length ? Math.max(...higher) : null
}

/** Sharper stock than the page's basic data, from the shop's own counts or its Shopify data when there are any. */
export function betterStock(found, html, url, size = '', shopify = null) {
  const handle = productPath(url)?.[2]
  if (handle) for (const m of html.matchAll(/"handle":"([^"]+)"[^{}[\]]{0,200}?"availableSizes":\[([^\]]*)\]/g)) {
    if (m[1] !== handle) continue
    const counts = [...m[2].matchAll(/"inventoryQuantity":(-?\d+)[^{}]*?"size":"([^"]+)"/g)].map((c) => [c[2].toUpperCase(), fromCount(Number(c[1]))])
    if (counts.length) return withStock(found, bySize(counts), size)
  }
  const at = list(shopify?.options).findIndex((o) => /size/i.test(o?.name ?? o))
  if (shopify?.variants?.length && at >= 0) return withStock(found, bySize(shopify.variants.map((v) => [String(v.options?.[at] ?? ''), v.available ? 'in' : 'out'])), size)
  const sku = url.match(/M?UK\d{6,}/)?.[0]
  if (sku && found.sizes.length < 2) for (const m of html.replace(/&quot;/g, '"').matchAll(/"availability":"(\w+)","stockCount":(\d+)[^{}[\]]{0,400}?"masterSku":"([^"]+)"/g)) {
    if (m[3] === sku) return { ...found, stock: /OUT/.test(m[1]) ? 'out' : fromCount(Number(m[2])) }
  }
  return found
}

const SHOP_BOARD = [
  [/gym|active|sport|fitness|lululemon|sweatybetty|athlet|yoga|^alo$/i, 'Gym kit'],
  [/spacenk|boots|sephora|cultbeauty|lookfantastic|beauty|skin/i, 'Skincare'],
  [/zara|asos|^hm$|mango|bershka|pullandbear|stradivarius|riverisland|newlook|prettylittlething|houseofcb/i, 'Outfits'],
]
const WORD_BOARD = [
  [/\b(leggings?|sports? bras?|gym|workout|training|running|yoga|pilates|activewear|sportswear|seamless|joggers?|unitards?)\b/i, 'Gym kit'],
  [/\b(serum|moisturi[sz]er|cleanser|toner|spf|sunscreen|skincare|face mask|eye cream|cream|balm|lotion|makeup|mascara|lipstick|lip|foundation|concealer|blush|bronzer|powder|perfume|fragrance|parfum|shampoo|conditioner)\b/i, 'Skincare'],
  [/\b(dress|jeans|trousers|skirt|shirt|blouse|t-?shirt|top|tee|tank|shorts|jacket|coat|blazer|jumper|cardigan|knit|boots|heels|shoes|trainers|sandals|bag|bikini|swimsuit|jumpsuit)\b/i, 'Outfits'],
]
/** Picks a board from the shop first, then from what the item is called. Empty when neither says. */
export function boardFor(url, text = '') {
  const host = new URL(url).hostname.split('.').slice(0, -1)
  const shop = SHOP_BOARD.find(([re]) => host.some((part) => re.test(part)))
  const words = `${text} ${new URL(url).pathname.replace(/[-_/]+/g, ' ')}`
  return (shop ?? WORD_BOARD.find(([re]) => re.test(words)))?.[1] ?? ''
}

const SHOP_NAME = { spacenk: 'Space NK', oneractive: 'Oner Active', swtactive: 'SWT Active', sweatybetty: 'Sweaty Betty', asos: 'ASOS', hm: 'H&M', lookfantastic: 'LOOKFANTASTIC', cultbeauty: 'Cult Beauty', johnlewis: 'John Lewis', beautybay: 'Beauty Bay' }
/** The shop's name, from its web address. */
export function shopFor(url) {
  const host = new URL(url).hostname.replace(/^(www\d?|shop|store|m)\.(?=.+\.)/, '').split('.')
  const known = host.find((h) => SHOP_NAME[h])
  const base = host.length > 2 && host[0].length <= 3 ? host[1] : host[0]
  return known ? SHOP_NAME[known] : base[0].toUpperCase() + base.slice(1)
}

/** A first name for an item, from its link. The shop's own name replaces it when the page can be read. */
export function nameFor(url) {
  const bits = new URL(url).pathname.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x) } catch { return x } })
  const at = bits.indexOf('products')
  const slug = (at >= 0 ? bits[at + 1] : bits.filter((x) => /[a-z]+-[a-z]+/i.test(x)).pop()) ?? ''
  const name = slug.replace(/\.html?$/, '').replace(/-(p\d{6,}|M?UK\d{6,}|\d{6,})$/i, '').replace(/-(ss|aw)\d\d$/i, '').replace(/[-_]+/g, ' ').trim()
  return name ? name[0].toUpperCase() + name.slice(1) : `Something from ${shopFor(url)}`
}

/** Finds the link in whatever a phone shares, such as "Look at this! https://…", and drops tracking codes. */
export function linkIn(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s"'<>]+/i)?.[0].replace(/[).,!]+$/, '').replace(/^http:/i, 'https:')
  const safe = found && safeUrl(found)
  if (!safe) return null
  const u = new URL(safe)
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|pr_|gclid|fbclid|srsltid|igsh|_pos|_sid|_ss|_psq)/i.test(k)) u.searchParams.delete(k)
  return u.href
}

/** What to tell someone after a check, or null if nothing changed for the better. */
export function newsFor(item, next) {
  const gbp = (n) => '£' + n.toFixed(2)
  const at = item.shop ? ` at ${item.shop}` : ''
  const had = typeof item.price === 'number'
  // With a target set, only reaching it counts. Smaller drops on the way stay quiet.
  if (typeof item.target === 'number') {
    if (next.price <= item.target && !(had && item.price <= item.target)) return { type: 'target', text: `${item.name} is ${gbp(next.price)}${at}. You wanted it at ${gbp(item.target)} or less` }
  } else if (had && item.original === null && next.original > next.price) return { type: 'sale', text: `${item.name} is on sale${at}: ${gbp(next.price)}, was ${gbp(next.original)}` }
  else if (had && next.price < item.price) return { type: 'drop', text: `${item.name} is down ${gbp(item.price - next.price)} to ${gbp(next.price)}${at}` }
  const back = (was, is) => was === 'out' && (is === 'in' || is === 'low')
  if (back(item.sizeStock, next.sizeStock)) return { type: 'size', text: `${item.name} is back in ${item.size}${at}` }
  if (back(item.stock, next.stock) && next.sizeStock !== 'out') return { type: 'stock', text: `${item.name} is back in stock${at}` }
  if (item.sizeStock ? item.sizeStock === 'in' && next.sizeStock === 'low' : item.stock === 'in' && next.stock === 'low') return { type: 'low', text: `${item.name} is running low${item.sizeStock ? ' in ' + item.size : ''}${at}` }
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
