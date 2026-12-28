// Picks useful things out of web search results: shops' pages for a product, and discount codes.
import { shopFor, safeUrl } from './parse.js'

/** Established UK shops. Amazon is left out because its terms don't allow automatic price checks. */
export const SHOPS = ['boots.com', 'lookfantastic.com', 'cultbeauty.co.uk', 'sephora.co.uk', 'johnlewis.com', 'escentual.com', 'selfridges.com', 'superdrug.com', 'beautybay.com', 'allbeauty.com', 'harveynichols.com', 'libertylondon.com', 'asos.com', 'next.co.uk', 'very.co.uk', 'zalando.co.uk']
export const NOT_FOR_CODES = ['instagram.com', 'tiktok.com', 'facebook.com', 'pinterest.com', 'amazon.co.uk', 'amazon.com']

const on = (host, domain) => host === domain || host.endsWith('.' + domain)
const words = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d+(ml|g)$/.test(w))

/** One likely product page for each shop, best match first. The page itself is still checked before any price is shown. */
export function productLinks(results, same, ownShop) {
  const want = [...new Set(words(`${same.brand} ${same.name}`))], best = new Map()
  for (const r of results ?? []) {
    const url = safeUrl(r?.url)
    if (!url) continue
    const u = new URL(url), shop = shopFor(url)
    if (!SHOPS.some((d) => on(u.hostname, d)) || shop === ownShop || /\/(c|brands?|blog|advice|search|shop|browse|inspiration)\//i.test(u.pathname)) continue
    const has = new Set(words(`${r.title} ${u.pathname}`)), score = want.filter((w) => has.has(w)).length / want.length
    if (score >= 0.7 && score > (best.get(shop)?.score ?? 0)) best.set(shop, { score, url: u.origin + u.pathname })
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 6).map((b) => b.url)
}

const NOT_CODES = /^(CODES?|HERE|FREE|SALE|SALES|DEALS?|OFFERS?|SHOP|SAVE|GET|USE|NOW|TODAY|WITH|FROM|YOUR|THIS|THAT|WHEN|NEW|OFF|EXTRA|ONLINE|CHECKOUT|APPLIED|NEEDED|REQUIRED|VERIFIED|EXPIRED|COUPONS?|PROMO|VOUCHERS?|DISCOUNTS?|STUDENTS?|JANUARY|FEBRUARY|MARCH|APRIL|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|UK|USA)$/
const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Codes that a page about this shop spells out in full, next to what they take off. Half-hidden and ended ones are skipped. */
export function codesIn(results, shop) {
  const found = new Map()
  for (const r of results ?? []) {
    const url = safeUrl(r?.url)
    if (!url || !squash(r.title).includes(squash(shop)) || NOT_FOR_CODES.some((d) => on(new URL(url).hostname, d))) continue
    for (const part of String(r.content ?? '').split(/[\n|•]|[.!?](?=\s)/)) {
      const off = [...part.matchAll(/(\d{1,2}\s?%|£\d{1,3})\s+off/gi)]
      const codes = [...part.matchAll(/\b(?:[Cc]ode|CODE)\b[\s:"'“‘(]*([A-Z][A-Z0-9]{3,19})(?![\w*…]|\.{2})/g)].map((m) => m[1]).filter((c) => !NOT_CODES.test(c))
      // Two offers in one sentence can't be told apart, so only clear ones count.
      if (off.length !== 1 || codes.length !== 1 || /expired|no longer|ended/i.test(part) || parseInt(off[0][1]) > 60 && off[0][1].includes('%')) continue
      if (!found.has(codes[0])) found.set(codes[0], { code: codes[0], deal: off[0][1].replace(/\s/g, '') + ' off', url, source: shopFor(url) })
    }
  }
  return [...found.values()].slice(0, 3)
}

export const codeId = (shop, code) => `${shop} ${code}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')
