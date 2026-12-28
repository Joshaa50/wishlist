// Works out which size an item should go by, and what to say about its stock.
const TYPES = [
  ['shoes', /\b(shoes?|trainers?|sneakers?|boots?|heels?|sandals?|loafers?|ballerinas?|slippers?|sliders?)\b/i],
  ['dresses', /\b(dress(es)?|jumpsuits?|playsuits?|unitards?|gowns?|rompers?)\b/i],
  ['bottoms', /\b(leggings?|shorts|skorts?|skirts?|trousers?|jeans|joggers?|sweatpants|pants)\b/i],
  ['tops', /\b(tops?|tank|vest|tee|t-?shirt|shirt|blouse|bra|hoodie|sweatshirt|jumper|cardigan|jacket|coat|blazer|bodysuit)\b/i],
]
const ALIAS = { small: 's', medium: 'm', large: 'l', xxs: '2xs', xxl: '2xl', xxxl: '3xl' }
const words = (s) => String(s ?? '').toLowerCase().split(/[\s\-/|,]+/).filter(Boolean).map((w) => ALIAS[w] ?? w)

/** The shop's own label for her usual size, or '' when it isn't certain. Never converts between S/M/L and numbers. */
export function usualSize(item, usual) {
  const offered = Array.isArray(item.sizes) ? item.sizes : []
  if (!offered.length || !usual || item.board === 'Skincare') return ''
  const type = TYPES.find(([, re]) => re.test(item.name ?? ''))?.[0]
  const kinds = type === 'shoes' ? ['shoes'] : [...(item.board === 'Gym kit' ? ['gym'] : []), ...(type ? [type] : [])]
  for (const kind of kinds) for (const w of words(usual[kind])) {
    if (w === 'uk' || w === 'or') continue
    const hits = offered.filter((s) => words(s).includes(w))
    if (hits.length === 1) return hits[0]
  }
  return ''
}

/** What to save when an item should take her usual size, or null to leave it. A size picked by hand always stays. */
export function fillSize(item, usual) {
  if (item.bought || item.sizeFrom === 'me' || (item.size && item.sizeFrom !== 'usual')) return null
  const size = usualSize(item, usual)
  return size && size !== item.size ? { size, sizeFrom: 'usual', sizeStock: item.levels?.[size] ?? null } : null
}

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
