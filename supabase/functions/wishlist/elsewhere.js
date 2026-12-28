// Finds out whether another shop's page sells the very same product, and for how much.
import { decode, list, products, sizeMatches } from './parse.js'

const checks = (d) => [...d].reverse().reduce((a, n, i) => a + n * (i % 2 ? 3 : 1), 0) % 10 === 0

/** A barcode without its leading zeros, or null when its check digit is wrong. */
export function barcode(raw) {
  const d = String(raw ?? '').replace(/\D/g, '')
  return (d.length >= 8 && d.length <= 14 && checks(d) && d.replace(/^0+/, '')) || null
}
/** Space NK sometimes pads a 12-digit barcode with a 0 at the end, where other shops put it at the front. */
export const sameCode = (a, b) => !!a && !!b && (a === b || [[a, b], [b, a]].some(([x, y]) => x.length === 13 && x === y + '0' && checks(y)))

/** "14ML" and "14g" both give "14", because shops use either for the same tube. */
const amount = (s) => String(s ?? '').match(/(\d+(?:\.\d+)?)\s?(?:ml|g)\b/i)?.[1] ?? null
const brandOf = (p) => decode(typeof p?.brand === 'string' ? p.brand : p?.brand?.name)
const plain = (s) => decode(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '')

/** Everything a page sells in pounds, one row for each size. */
function rows(html) {
  return products(html).flatMap((p) => {
    const variants = list(p.hasVariant).filter((v) => v && typeof v === 'object')
    return (variants.length ? variants : [p]).flatMap((v) => list(v.offers).flatMap((o) => (o?.offers ? list(o.offers) : [o])).filter(Boolean).map((o) => {
      const price = Number(o.price ?? list(o.priceSpecification)[0]?.price)
      const code = [o, v, ...(variants.length ? [] : [p])].flatMap((x) => [x.gtin13, x.gtin, x.gtin12, x.gtin14, x.gtin8]).map(barcode).find(Boolean) ?? null
      return {
        name: decode(v.name ?? p.name), brand: brandOf(v) || brandOf(p), code, price, currency: o.priceCurrency ?? list(o.priceSpecification)[0]?.priceCurrency,
        amount: amount(v.size) ?? amount(o.name) ?? amount(v.name) ?? amount(p.name), label: [v.size, v.color, v.name, o.name].filter((x) => typeof x === 'string').join(' '),
        stock: !o.availability ? null : /InStock|Limited|OnlineOnly/i.test(o.availability) ? 'in' : 'out',
      }
    }))
  }).filter((r) => r.price > 0 && r.currency === 'GBP')
}

/** What exactly is being priced, or null when it can't be compared: no barcode, or the shop's own brand. */
export function identity(html, shop, price, size = '') {
  const all = rows(html), mine = size ? all.filter((r) => sizeMatches(size, r.label)) : []
  const r = (mine.length ? mine : all).find((x) => x.price === price && x.code)
  const brand = plain(r?.brand).replace(/\W/g, ''), seller = plain(shop).replace(/\W/g, '')
  if (!r || !brand || !seller || brand.includes(seller) || seller.includes(brand)) return null
  return { code: r.code, brand: r.brand, name: r.name, amount: r.amount }
}

const FILLER = new Set(['with', 'the', 'and', 'a', 'of', 'in', 'for', 'ml', 'g'])
const words = (r) => new Set(plain(`${r.brand} ${r.name}`).replace(/\d+(\.\d+)?\s?(ml|g)\b/g, ' ').split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w)))

/** The same product on another shop's page. A barcode decides it. Without one, the brand, name and size must all agree. */
export function sameProduct(html, same) {
  const all = rows(html), hit = all.filter((r) => sameCode(r.code, same.code))
  const cheapest = (rs) => rs.sort((a, b) => (a.stock === 'out') - (b.stock === 'out') || a.price - b.price)[0]
  if (hit.length) return { ...pick(cheapest(hit)), by: 'barcode' }
  const want = words(same)
  const named = all.filter((r) => !r.code && r.brand && r.amount && r.amount === same.amount && ((w) => w.size === want.size && [...w].every((x) => want.has(x)))(words(r)))
  return named.length ? { ...pick(cheapest(named)), by: 'name' } : null
}
const pick = ({ price, stock }) => ({ price, stock })
