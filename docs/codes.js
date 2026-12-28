// Discount codes and shop sales: the stub on each item's card, and the list by shop.
const FIRST = /first[- ](time|order|online|purchase)|new customers?/i
const NO_SALE = /\b(not|isn't|doesn't work|excludes?|excluding)\b[^.]*\bsale items?|full[- ]price(d)? (items )?only/i
const newest = (a, b) => String(b.sharedAt || b.foundAt).localeCompare(String(a.sharedAt || a.foundAt))
const percent = (c) => +(String(c.deal || '').match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? 0)
const first = (c) => FIRST.test(`${c.deal || ''} ${c.terms || ''}`)

/** Codes and sales that haven't expired or been hidden, newest first. */
export const current = (codes, now = Date.now()) => codes.filter((c) => !c.dead && !(c.expires && Date.parse(c.expires) + 864e5 < now)).sort(newest)

const best = (a, b) => percent(b) - percent(a) || first(a) - first(b) || newest(a, b)

/** Codes that could work on this item, best first. One that anyone can use comes before a first-order one of the same size. */
export function codesFor(item, live, reduced = false) {
  if (item.bought || !item.shop) return []
  return live.filter((c) => c.code && c.shop === item.shop && !(reduced && NO_SALE.test(c.terms || ''))).sort(best)
}

const deal = (c) => [c.deal, first(c) && !/first|new/i.test(c.deal || '') ? 'first order only' : ''].filter(Boolean).join(', ')
const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>'

/** The tear-off stub under an item's card. Tapping it copies the code. */
export function stub(item, live, reduced, { esc }) {
  const [c, ...more] = codesFor(item, live, reduced)
  if (!c) return ''
  return `<button class="stub" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}${deal(c) ? ', ' + esc(deal(c)) : ''}, for ${esc(item.name)}"><span class="stubcode">${esc(c.code)}${COPY}</span><span>${esc(deal(c) || 'Code to try')}${more.length ? ` <small>+${more.length} more</small>` : ''}</span></button>`
}

/** One shop's sales and codes together. */
export function shopCard(shop, list, { esc, day }, note = '') {
  const rows = [...list.filter((c) => c.code).sort(best), ...list.filter((c) => !c.code)].map((c) => {
    const u = /^https:\/\//.test(c.url || '') ? c.url : '', n = esc(c.source || 'the web')
    const found = `Found on ${u && c.code ? `<a href="${esc(u)}" target="_blank" rel="noopener">${n}</a>` : n}, ${c.sharedAt ? `shared ${esc(day(c.sharedAt))}` : `seen ${esc(day(c.foundAt))}`}${c.who ? `, from ${esc(c.who)}` : ''}${c.expires ? `, ends ${esc(day(c.expires))}` : ''}.`
    const main = c.code
      ? `<button class="copy" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}">${esc(c.code)}${COPY}</button>`
      : u ? `<a class="copy sale" href="${esc(u)}" target="_blank" rel="noopener">See the sale</a>` : ''
    return `<li><span class="offer"><b>${esc(c.deal || (c.code ? 'Code to try' : 'Sale'))}</b>${main}</span><span class="fine"><small>${c.terms ? esc(c.terms) + ' ' : ''}${found}</small><button class="plain" data-dead="${esc(c.id)}" aria-label="${c.code ? `${esc(c.code)} didn't work` : `Hide the ${esc(shop)} sale`}">${c.code ? "Didn't work" : 'Hide'}</button></span></li>`
  }).join('')
  return `<section class="shopcodes"><h3>${esc(shop)}</h3>${note ? `<small>${esc(note)}</small>` : ''}<ul>${rows}</ul></section>`
}

/** The Codes and sales tab. Shops with something on the list come first. */
export function codesTab(live, items, tools) {
  const open = items.filter((i) => !i.bought), count = (s) => open.filter((i) => i.shop === s).length
  const shops = [...new Set(live.map((c) => c.shop))].sort((a, b) => count(b) - count(a) || String(a).localeCompare(String(b)))
  if (!shops.length) return '<div class="empty"><h2>No codes or sales right now</h2><p>New ones for your shops will show up here when they are found.</p></div>'
  return `${live.some((c) => c.code) ? '<p class="codenote">Tap a code to copy it. Codes are found online and not tested at checkout.</p>' : ''}${shops.map((s) => {
    const list = live.filter((c) => c.shop === s), n = count(s)
    return shopCard(s, list, tools, n ? `${n} ${n === 1 ? 'thing' : 'things'} on your list` : '')
  }).join('')}`
}

/** One line for everything new, so the banners don't push the list down the page. */
export function newsLine(fresh) {
  const codes = fresh.filter((c) => c.code), sales = fresh.filter((c) => !c.code)
  if (fresh.length === 1) return codes[0] ? `New ${codes[0].shop} code to try: ${codes[0].code}${codes[0].deal ? ', ' + codes[0].deal : ''}` : `${sales[0].shop} sale: ${sales[0].deal || 'now on'}`
  const say = (l, w) => (l.length ? `${l.length} new ${w}${l.length === 1 ? '' : 's'}` : '')
  return `${[say(codes, 'code'), say(sales, 'sale')].filter(Boolean).join(' and ')} at your shops`
}
