// Works out, from the prices seen so far, whether today's price is a good one, and draws them as a small chart.
const DAY = 864e5
/** Days of checks needed before calling a price good or not. */
export const ENOUGH = 14
/** A new price counts as the usual one after this many days, and an old one only if it lasted a week. */
const SETTLED = 28, LASTED = 7, RECENT = 90

const num = (v) => typeof v === 'number' && isFinite(v)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n)
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const span = (days) => (days < 14 ? `${Math.max(1, Math.floor(days))} ${days < 2 ? 'day' : 'days'}` : days < 61 ? `${Math.floor(days / 7)} weeks` : `${Math.floor(days / 30.4)} months`)

/** The prices as spells: each one held from `from` until `to`. Only changes are stored, so the last successful check ends the last spell. */
export function spells(item) {
  const pts = (Array.isArray(item.history) ? item.history : []).map((x) => ({ p: x?.p, t: Date.parse(x?.d) })).filter((x) => num(x.p) && !isNaN(x.t)).sort((a, b) => a.t - b.t)
  const out = []
  for (const { p, t } of pts) {
    const last = out.at(-1)
    if (last) last.to = t
    if (last?.p !== p) out.push({ p, from: t, to: t })
  }
  const checked = Date.parse(item.checkedAt)
  if (out.length && checked > out.at(-1).to) out.at(-1).to = checked
  return out
}

/** The price it has held for longest lately. */
function usualPrice(list) {
  const end = list.at(-1).to, now = list.at(-1), held = new Map()
  const counted = now.to - now.from < SETTLED * DAY ? list.slice(0, -1) : list
  for (const s of counted) held.set(s.p, (held.get(s.p) ?? 0) + Math.max(0, s.to - Math.max(s.from, end - RECENT * DAY)))
  const best = [...held].sort((a, b) => b[1] - a[1])[0]
  return best && best[1] >= LASTED * DAY ? best[0] : now.p
}

/** What the prices seen so far say about today's price. Says so when there is too little to go on. */
export function verdict(item) {
  const list = spells(item)
  if (!list.length || !num(item.price)) return null
  const start = list[0].from, days = (list.at(-1).to - start) / DAY, price = item.price
  const seen = list.map((s) => s.p), low = Math.min(...seen), high = Math.max(...seen)
  const claimed = num(item.original) && item.original > price ? item.original : null
  const unseen = claimed && high < claimed
  if (!item.checkedAt) return { tone: 'early', title: "Can't tell for this one", text: 'Its price is typed in by hand, so there are no regular checks to compare it with.' }
  if (days < ENOUGH) {
    const moved = low === high ? '' : price < high ? ` It has dropped from ${gbp(high)} in that time.` : ` It has been as low as ${gbp(low)} in that time.`
    const sale = unseen ? ` The shop says it was ${gbp(claimed)}, but that was before the checks began.` : ''
    return { tone: 'early', title: 'Too early to tell', text: `Prices have only been checked since ${day(start)}.${moved}${sale} There should be enough to judge from ${day(start + ENOUGH * DAY)}.`, ready: start + ENOUGH * DAY }
  }
  const usual = usualPrice(list), time = span(days)
  if (price < usual) {
    if (price <= low) return { tone: 'good', title: 'Good price', text: `It is usually ${gbp(usual)}, and this is the lowest in ${time} of checks.` }
    return { tone: 'fair', title: 'Better than usual', text: `It is usually ${gbp(usual)}, but it has been as low as ${gbp(low)}.` }
  }
  if (price > usual) return { tone: 'wait', title: 'Higher than usual', text: `It is usually ${gbp(usual)}, so it may be worth waiting.` }
  if (unseen) return { tone: 'wait', title: 'Not much of a sale', text: `The shop says it was ${gbp(claimed)}, but it hasn't been that price in ${time} of checks.` }
  if (low < price) return { tone: 'fair', title: 'Its usual price', text: `It has been as low as ${gbp(low)} in ${time} of checks, so it may drop again.` }
  return { tone: 'fair', title: 'Its usual price', text: low === high ? `It hasn't changed in ${time} of checks.` : `It hasn't been lower in ${time} of checks.` }
}

/** The price line's geometry, in percent of the plot. Prices hold until they change, so it is drawn in steps. */
export function plot(item) {
  const list = spells(item)
  if (!list.length) return null
  const start = list[0].from, end = list.at(-1).to, to = Math.max(end, start + ENOUGH * DAY)
  const seen = list.map((s) => s.p), low = Math.min(...seen), high = Math.max(...seen)
  // At least a quarter of the price from top to bottom, so a small change doesn't look like a big one.
  const range = Math.max((high - low) * 1.8, high * 0.25, 0.01), mid = (high + low) / 2
  const x = (t) => ((t - start) / (to - start)) * 100, y = (p) => 50 - ((p - mid) / range) * 100
  return { list, start, end, to, low, high, x, y, path: 'M' + list.map((s) => `${x(s.from).toFixed(2)} ${y(s.p).toFixed(2)}H${x(s.to).toFixed(2)}`).join('V').replace(/V[\d.]+ /g, 'V') }
}

/** The whole section for an item: the verdict, the chart and the list of changes. */
export function historyHtml(item) {
  const g = plot(item)
  if (!g) return ''
  const v = item.bought ? null : verdict(item), last = g.list.at(-1)
  const { list, x, y } = g, waiting = g.to > g.end && v?.ready
  const said = `Price from ${day(g.start)} to ${day(g.end)}. ${g.low === g.high ? `${gbp(g.low)} throughout.` : `Lowest ${gbp(g.low)}, highest ${gbp(g.high)}, latest ${gbp(last.p)}.`}`
  const chart = item.checkedAt ? `<div class="ph-plot" data-ph role="img" aria-label="${esc(said)}">${waiting ? `<span class="ph-gap" style="left:${x(g.end)}%"></span>` : ''}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${g.path}" vector-effect="non-scaling-stroke"/></svg>${g.high > g.low ? `<span class="ph-y" style="top:${y(g.high)}%">${esc(gbp(g.high))}</span><span class="ph-y under" style="top:${y(g.low)}%">${esc(gbp(g.low))}</span>` : `<span class="ph-y" style="top:${y(g.low)}%">${esc(gbp(g.low))}</span>`}<i class="ph-dot" style="left:${x(g.end)}%;top:${y(last.p)}%"></i><i class="ph-line" hidden></i></div><div class="ph-x"><span>${esc(day(g.start))}</span><output class="ph-read"></output><span>${waiting ? `${esc(day(g.to))}, enough to judge` : esc(day(g.to))}</span></div>` : ''
  const changes = list.length > 1 ? `<details><summary>Every price change</summary><ul class="ph-list">${[...list].reverse().map((s) => `<li><span>${esc(day(s.from))}</span><b>${esc(gbp(s.p))}</b></li>`).join('')}</ul></details>` : ''
  return `<section class="ph"><h3>${v ? 'Is it a good price?' : 'Price history'}</h3>${v ? `<p class="ph-say ${v.tone}"><b>${esc(v.title)}</b> ${esc(v.text)}</p>` : ''}${chart}${changes}</section>`
}

/** Touching or hovering over the chart shows the price on that day. */
export function watchChart(root, itemNow) {
  const clear = () => root.querySelectorAll('[data-ph]').forEach((el) => { el.querySelector('.ph-line').hidden = true; el.nextElementSibling.querySelector('.ph-read').textContent = '' })
  const show = (e) => {
    const el = e.target.closest?.('[data-ph]'), item = el && itemNow(), g = item && plot(item)
    if (!g) return clear()
    const box = el.getBoundingClientRect(), t = Math.min(g.end, g.start + Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (g.to - g.start))
    const s = g.list.findLast((q) => q.from <= t) ?? g.list[0], line = el.querySelector('.ph-line')
    line.hidden = false
    line.style.left = g.x(t) + '%'
    el.nextElementSibling.querySelector('.ph-read').textContent = `${day(t)}: ${gbp(s.p)}`
  }
  root.addEventListener('pointermove', show)
  root.addEventListener('pointerdown', show)
  root.addEventListener('pointerleave', clear)
}
