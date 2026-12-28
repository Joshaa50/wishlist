// Works out which size an item should go by, and what to say about its stock.
const TYPES = [
  ['shoes', /\b(shoes?|trainers?|sneakers?|boots?|heels?|sandals?|loafers?|ballerinas?|slippers?|sliders?)\b/i],
  ['dresses', /\b(dress(es)?|jumpsuits?|playsuits?|unitards?|gowns?|rompers?)\b/i],
  ['bottoms', /\b(leggings?|shorts|skorts?|skirts?|trousers?|jeans|joggers?|sweatpants|pants)\b/i],
  ['tops', /\b(tops?|tank|vest|tee|t-?shirt|shirt|blouse|bra|hoodie|sweatshirt|jumper|cardigan|jacket|coat|blazer|bodysuit)\b/i],
]
const ALIAS = { small: 's', medium: 'm', large: 'l', xxs: '2xs', xxl: '2xl', xxxl: '3xl' }
const words = (s) => String(s ?? '').toLowerCase().split(/[\s\-/|,]+/).filter(Boolean).map((w) => ALIAS[w] ?? w)

// The parts of a label that are a size, so "S - Regular" is only ever compared by its S.
const marks = (s) => words(s).filter((w) => /^(\d*x*[sml]|\d+(\.\d+)?[a-z]{0,2})$/.test(w))
export const kindOf = (item) => (item.board === 'Skincare' ? null : TYPES.find(([, re]) => re.test(item.name ?? ''))?.[0] ?? null)
const offeredBy = (item) => (Array.isArray(item.sizes) ? item.sizes : [])

/** The shop's own label for a size, or '' when it isn't certain. Never converts between S/M/L and numbers. */
function labelFor(wanted, offered) {
  const same = offered.find((s) => words(s).join(' ') === words(wanted).join(' '))
  if (same) return same
  for (const w of marks(wanted)) {
    const hits = offered.filter((s) => marks(s).includes(w))
    if (hits.length === 1) return hits[0]
  }
  return ''
}

/** Her general size for this kind of thing, from My sizes. */
export function usualSize(item, usual) {
  const type = kindOf(item)
  if (!usual || item.board === 'Skincare') return ''
  const kinds = type === 'shoes' ? ['shoes'] : [...(item.board === 'Gym kit' ? ['gym'] : []), ...(type ? [type] : [])]
  for (const kind of kinds) { const size = usual[kind] && labelFor(usual[kind], offeredBy(item)); if (size) return size }
  return ''
}

/** The size last picked by hand for the same kind of thing at the same shop, as { size, at }, or null.
 *  Items that already took that size count too, so it survives the first item being removed. */
export function shopSize(item, items) {
  const kind = kindOf(item)
  if (!kind || !item.shop) return null
  const last = items.filter((o) => o.size && (o.sizeFrom === 'me' || o.sizeFrom === 'shop') && o.shop === item.shop && kindOf(o) === kind)
    .sort((a, b) => String(b.sizeAt ?? '').localeCompare(String(a.sizeAt ?? '')) || (b.sizeFrom === 'me') - (a.sizeFrom === 'me'))[0]
  const size = last && labelFor(last.size, offeredBy(item))
  return size ? { size, at: last.sizeAt ?? null } : null
}

/** What to save when an item should start on a size, or null to leave it. Picked by hand, then same shop, then My sizes. */
export function fillSize(item, usual, items = []) {
  if (item.bought || item.sizeFrom === 'me' || (item.size && !item.sizeFrom)) return null
  const shop = shopSize(item, items), size = shop?.size ?? usualSize(item, usual)
  if (!size) return null
  const sizeFrom = shop ? 'shop' : 'usual', sizeAt = shop?.at ?? null
  if (size === item.size && sizeFrom === item.sizeFrom && sizeAt === (item.sizeAt ?? null)) return null
  return { size, sizeFrom, sizeAt, sizeStock: item.levels?.[size] ?? null }
}

/** Says where a size that filled itself in came from. */
export const sizeNote = (item) => (!item.size ? '' : item.sizeFrom === 'shop' ? `Set to ${item.size}, like your last pick for this kind of thing at ${item.shop}.` : item.sizeFrom === 'usual' ? `Set to ${item.size} from your Sizes.` : '')

const SAY = { in: 'In stock', low: 'Low stock', out: 'Out of stock' }
/** { level, text } for the stock line. With no size picked, it names the sizes that are sold out. */
export function stockOf(item) {
  const levels = item.levels ?? {}, all = Object.keys(levels)
  if (item.size) {
    const mine = levels[item.size] ?? item.sizeStock
    if (SAY[mine]) return { level: mine, text: `${SAY[mine]} in ${item.size}` }
    if (all.length && SAY[item.stock]) return { level: '', text: `Stock in ${item.size} not shown` }
  }
  if (!SAY[item.stock]) return { level: '', text: 'Stock not shown' }
  const gone = item.stock === 'out' ? [] : all.filter((s) => levels[s] === 'out')
  if (!gone.length) return { level: item.stock, text: SAY[item.stock] }
  const left = all.filter((s) => levels[s] !== 'out')
  return { level: item.stock, text: gone.length <= left.length ? `Sold out in ${gone.join(', ')}` : `Only in ${left.join(', ')}` }
}
