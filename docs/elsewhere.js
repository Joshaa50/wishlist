// The same product at other shops. The backend only gives a price to a page it has matched.
const num = (v) => typeof v === 'number' && isFinite(v)
const FRESH = 3 * 864e5
const matched = (i) => (Array.isArray(i.elsewhere) ? i.elsewhere : []).filter((o) => i.same?.code && o.for === i.same.code && num(o.price) && /^https:\/\//.test(o.url || '') && Date.now() - Date.parse(o.at) < FRESH)

/** Other shops selling it for less right now, cheapest first. */
export const cheaper = (i) => (i.bought || !num(i.price) ? [] : matched(i).filter((o) => o.stock !== 'out' && o.price < i.price).sort((a, b) => a.price - b.price))

export function elsewhere(i, { esc, gbp, when }) {
  if (i.bought || !i.same?.code) return ''
  const less = cheaper(i), seen = matched(i)
  const names = [...new Set(seen.map((o) => o.shop))].join(', ')
  const rows = less.map((o) => `<li><a class="shop" href="${esc(o.url)}" target="_blank" rel="noopener">${esc(gbp(o.price))} at ${esc(o.shop)}</a><p class="soft">${esc(gbp(i.price - o.price))} less. Price from ${esc(o.shop)}'s own page, ${esc(when(o.at))}. ${o.by === 'barcode' ? 'Same barcode.' : 'Same brand, name and size.'}</p></li>`).join('')
  const none = names ? `Nowhere cheaper right now. Looked at ${names}.` : 'No match at another shop yet. Update all prices looks for one.'
  const find = `https://www.google.com/search?udm=28&q=${encodeURIComponent([i.same.brand, i.name, i.same.amount && i.size ? i.size : ''].filter(Boolean).join(' '))}`
  // Amazon doesn't allow automatic price checks, so this opens its own search.
  const amazon = `https://www.amazon.co.uk/s?k=${encodeURIComponent([i.same.name.toLowerCase().includes(i.same.brand.toLowerCase()) ? '' : i.same.brand, i.same.name].filter(Boolean).join(' '))}`
  return `<div><h3>At other shops</h3>${rows ? `<ul class="others">${rows}</ul><p class="soft">Delivery may cost extra.</p>` : `<p class="soft">${esc(none)}</p>`}<div class="acts looks"><a href="${esc(amazon)}" target="_blank" rel="noopener">Check Amazon</a><a href="${esc(find)}" target="_blank" rel="noopener">Search Google Shopping</a></div></div>`
}

/** What Update all prices found beyond the prices. `extra` is the code search's answer, then one for each item looked up. */
export function extraLine(less, [codes, ...others]) {
  const said = [less.length ? `${less.length === 1 ? less[0].name + ' is' : less.length + ' things are'} cheaper at another shop.` : others.length ? 'Nothing is cheaper at the other shops checked.' : '']
  said.push(codes.added ? `${codes.added} new ${codes.added === 1 ? 'code' : 'codes'} to try.` : codes.failed ? '' : 'No new codes.')
  if (codes.failed || others.some((o) => !o.searched)) said.push("Some searches didn't work, so try again later.")
  return ' ' + said.filter(Boolean).join(' ')
}
