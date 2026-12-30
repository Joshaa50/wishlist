import postgres from 'npm:postgres@3.4.5'
import webpush from 'npm:web-push@3.6.7'
import { betterStock, boardFor, linkIn, nameFor, newsFor, originalPrice, parseProduct, safeUrl, shopFor, shopifyUrl } from './parse.js'
import { identity, sameProduct } from './elsewhere.js'
import { codeId, codesIn, NOT_FOR_CODES, productLinks, SHOPS } from './search.js'
import { cleanName, codesFor, madeCode, plainCode, pushUrl } from './people.js'

// Deployed with verify_jwt off: every request must carry a person's private code, an unused invite or the scheduler's secret.
// Every query on wl_items, wl_subs or wl_code_marks must say whose rows it means. test/people.test.js checks that.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-wishlist-code', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } })
const now = () => new Date().toISOString()

const config = async (key: string) => (await sql`select value from wl_config where key = ${key}`)[0]?.value
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')

async function vapid() {
  if (!(await config('vapid'))) await sql`insert into wl_config values ('vapid', ${sql.json(webpush.generateVAPIDKeys())}) on conflict do nothing`
  return await config('vapid')
}

type Person = { id: string; name: string; owner: boolean; settings: Record<string, unknown>; shops: string[]; created_at: Date }
const MAX_PEOPLE = 30, MAX_ITEMS = 300

/** Sends an alert to one person's phones, or to just one of them. */
async function push(person: string, text: string, only?: string) {
  const subs = await sql`select endpoint, sub from wl_subs where person = ${person} ${only ? sql`and endpoint = ${only}` : sql``}`
  if (!subs.length) return 0
  let sent = 0
  const k = await vapid()
  webpush.setVapidDetails('https://github.com', k.publicKey, k.privateKey)
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification(s.sub, JSON.stringify({ title: 'Wishlist', body: text })); sent++ } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await sql`delete from wl_subs where person = ${person} and endpoint = ${s.endpoint}`
      else console.error('push failed', status)
    }
  }))
  return sent
}

const get = (url: string) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { accept: 'text/html', 'accept-language': 'en-GB', 'user-agent': 'WishlistPriceCheck/1.0' } })

/** Shopify's own data for the product, which holds the price before a sale. Missing data is fine. */
async function shopifyData(url: string, html: string) {
  const at = shopifyUrl(url, html)
  if (!at) return null
  try { const r = await get(at); if (r.ok) return await r.json(); await r.body?.cancel() } catch { /* the page's own price still counts */ }
  return null
}

/** A shop's page, following its redirects, or a note saying why it can't be read. */
async function open(url: string): Promise<{ url: string; html: string; note?: undefined } | { note: string }> {
  let next = safeUrl(url)
  for (let hop = 0; next && hop < 5; hop++) {
    const r = await get(next)
    const to = r.headers.get('location')
    if (r.status >= 300 && r.status < 400 && to) { await r.body?.cancel(); next = safeUrl(new URL(to, next).href); continue }
    if (!r.ok) { await r.body?.cancel(); return { note: r.status === 404 || r.status === 410 ? "The shop's page has gone, so it may be discontinued." : "This shop blocks automatic price checks, so have a look on its site." } }
    return { url: next, html: await r.text() }
  }
  return { note: "That link can't be checked." }
}

async function readShop(url: string, size: string) {
  const page = await open(url)
  if (page.note !== undefined) return { note: page.note }
  const { html, url: at } = page, found = parseProduct(html, size)
  if (!found) return { note: "Couldn't find a price on the shop's page." }
  const own = await shopifyData(at, html)
  return { url: at, same: identity(html, shopFor(at), found.price, size), found: { ...betterStock(found, html, at, size, own), original: originalPrice(html, at, found.price, own) } }
}

type Found = { url: string; title: string; content: string }
/** Searches the web with Tavily, which needs no account for light use. Only product and shop names are sent. Null when it is busy. */
async function search(query: string, more: Record<string, unknown>): Promise<Found[] | null> {
  const key = Deno.env.get('TAVILY_API_KEY')
  try {
    const r = await fetch('https://api.tavily.com/search', { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : { 'x-tavily-access-mode': 'keyless' }) }, body: JSON.stringify({ query, search_depth: 'basic', ...more }) })
    if (r.ok) return (await r.json()).results ?? []
    console.error('search failed', r.status)
    await r.body?.cancel()
  } catch (e) { console.error('search failed', e) }
  return null
}

type Other = { url: string; for?: string; at?: string; price?: number; stock?: string | null; by?: string; shop?: string; why?: string }
const HOUR = 36e5
/** Looks for an item at other shops: a web search once a week, then each page found, at most once an hour. */
async function others(id: string) {
  const item = (await sql`select data from wl_items where id = ${id}`)[0]?.data, same = item?.same
  if (!same?.code || item.bought) return { searched: true }
  let searched = true
  if (item.elsewhereFor !== same.code || !(Date.now() - Date.parse(item.elsewhereSearched ?? '') < 7 * 24 * HOUR)) {
    const found = await search(`${same.brand} ${same.name.replace(same.brand, '').trim()} UK`, { include_domains: SHOPS, max_results: 15 })
    searched = !!found
    if (found) {
      const had: Other[] = Array.isArray(item.elsewhere) ? item.elsewhere : [], shops = new Set(had.map((o) => shopFor(o.url)))
      const fresh = productLinks(found, same, item.shop).filter((url) => !shops.has(shopFor(url))).map((url) => ({ url }))
      await patchItem(id, { elsewhere: [...had, ...fresh].slice(0, 6), elsewhereSearched: now(), elsewhereFor: same.code })
    }
  }
  await readOthers(id, same)
  return { searched }
}

/** Looks for new codes at the shops on this person's list, each at most every six hours. */
async function findCodes(me: Person) {
  const shops = (await sql`select distinct data->>'shop' shop from wl_items where person = ${me.id} and data->>'bought' is null and data->>'shop' <> ''`).map((r) => r.shop as string).slice(0, 8)
  const seen = (await config('code_search')) ?? {}, due = shops.filter((s) => !(Date.now() - Date.parse(seen[s] ?? '') < 6 * HOUR))
  const known = new Set((await sql`select data->>'shop' shop, data->>'code' code from wl_codes`).map((c) => codeId(c.shop, c.code ?? '')))
  let added = 0, failed = 0
  await Promise.all(due.map(async (shop) => {
    const found = await search(`${shop} discount code UK ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`, { exclude_domains: NOT_FOR_CODES, max_results: 8, time_range: 'month' })
    if (!found) { failed++; return }
    seen[shop] = now()
    for (const c of codesIn(found, shop)) {
      const key = codeId(shop, c.code)
      if (known.has(key)) continue
      const data = { shop, ...c, terms: null, who: null, sharedAt: null, foundAt: now(), expires: null, isNew: true }
      added += (await sql`insert into wl_codes (id, data, notified) values (${key}, ${sql.json(data)}, true) on conflict do nothing returning id`).length
    }
  }))
  await sql`insert into wl_config values ('code_search', ${sql.json(seen)}) on conflict (key) do update set value = excluded.value`
  return { added, failed }
}

/** Reads the other shops' links saved for an item. Only a page that sells the same product gets a price; the rest stay blank. */
async function readOthers(id: string, same: NonNullable<ReturnType<typeof identity>>) {
  const saved = (await sql`select data->'elsewhere' e from wl_items where id = ${id}`)[0]?.e
  const all: Other[] = (Array.isArray(saved) ? saved : []).filter((o) => safeUrl(o?.url)).slice(0, 6)
  const due = (o: Other) => o.for !== same.code || !(Date.now() - Date.parse(o.at ?? '') < HOUR)
  if (!all.some(due)) return
  const next = await Promise.all(all.map(async (o) => {
    if (!due(o)) return o
    const blank = { url: o.url, shop: shopFor(o.url), for: same.code, at: now() }
    try {
      const page = await open(o.url), hit = page.note === undefined ? sameProduct(page.html, same) : null
      return hit ? { ...blank, ...hit } : { ...blank, why: page.note === undefined ? 'no match' : 'not readable' }
    } catch { return { ...blank, why: 'not readable' } }
  }))
  await patchItem(id, { elsewhere: next })
}

const patchItem = (id: string, patch: Record<string, unknown>) => sql`update wl_items set data = data || ${sql.json(patch as never)}, updated_at = now() where id = ${id}`

/** Checks one saved item and returns its news, if any. */
async function check(id: string) {
  const item = (await sql`select data from wl_items where id = ${id}`)[0]?.data
  if (!item?.url || item.bought) return null
  let res
  try { res = await readShop(item.url, item.size ?? '') } catch { res = { note: "The shop's page didn't load last time." } }
  // A link shared from a shop's app can be a short one that leads to the real page, so keep the real one.
  const moved = item.autoName && res.found && new URL(res.url).hostname !== new URL(item.url).hostname
  const url = moved ? res.url : item.url
  const sorted: Record<string, unknown> = { ...(moved && { url }), ...((moved || !item.shop) && { shop: shopFor(url) }), ...(!item.board && { board: boardFor(url, res.found?.name ?? item.name) }) }
  if (!res.found) { await patchItem(id, { ...sorted, checkNote: res.note }); return null }
  const f = res.found, news = newsFor(item, f), history = Array.isArray(item.history) ? item.history : []
  const patch: Record<string, unknown> = { ...sorted, price: f.price, original: f.original, stock: f.stock, sizeStock: f.sizeStock, levels: f.levels, image: f.image ?? item.image ?? null, sizes: f.sizes, checkedAt: now(), checkNote: null }
  if (item.autoName && f.name) Object.assign(patch, { name: f.name, autoName: false })
  if (typeof item.savedPrice !== 'number') patch.savedPrice = f.price
  if (item.price !== f.price || !history.length) patch.history = [...history, { d: now(), p: f.price }].slice(-90)
  if (news) patch.nudge = { ...news, at: now() }
  patch.same = res.same ?? null
  await patchItem(id, patch)
  return news
}

const full = async (me: Person) => (await sql`select count(*)::int n from wl_items where person = ${me.id}`)[0].n >= MAX_ITEMS

/** Saves an item from its link. One that is already on the list is left as it is. */
async function add(me: Person, link: string) {
  const same = (await sql`select id from wl_items where person = ${me.id} and data->>'url' = ${link} and data->>'bought' is null limit 1`)[0]
  if (same) return { id: same.id, existing: true }
  if (await full(me)) return { full: true }
  const id = crypto.randomUUID(), name = nameFor(link)
  const item = { name, autoName: true, url: link, shop: shopFor(link), board: boardFor(link, name), size: '', waitUntil: null, addedAt: now() }
  await sql`insert into wl_items (id, person, data) values (${id}, ${me.id}, ${sql.json(item)})`
  return { id, existing: false }
}

/** For the iPhone shortcut: saves the shared link, reads the shop, and answers in words to show on the phone. */
async function share(me: Person, link: string | null) {
  if (!link) return "That didn't include a link to an item. Open the item's page and share it from there."
  const { id, existing } = await add(me, link)
  if (!id) return 'Your wishlist is full. Remove a few things first.'
  if (!existing) await check(id)
  const item = (await sql`select data from wl_items where id = ${id}`)[0]?.data
  if (existing) return `${item.name} is already on your wishlist`
  return typeof item.price === 'number' ? `Saved ${item.name} at £${item.price.toFixed(2)}` : `Saved ${item.name}. ${item.shop} didn't show a price, so add it in the wishlist.`
}

/** Checks everybody's items, the longest unchecked first. What doesn't fit in one run is left for the next, a few minutes later. */
async function daily() {
  const until = Date.now() + 100_000
  const items = await sql`select id, person, data from wl_items where data->>'bought' is null and coalesce(data->>'triedAt', '') < ${new Date(Date.now() - 2 * HOUR).toISOString()} order by data->>'triedAt' nulls first`
  const left = items.length
  let checked = 0
  const worker = async () => {
    for (let row; Date.now() < until && (row = items.shift());) {
      const { id, person, data } = row
      // One item that goes wrong must not stop everybody else's.
      try {
        await patchItem(id, { triedAt: now() })
        const news = await check(id)
        checked++
        if (news) await push(person, news.text)
        if (data.waitUntil && Date.parse(data.waitUntil) <= Date.now() && data.waitNotified !== data.waitUntil) {
          await patchItem(id, { waitNotified: data.waitUntil })
          await push(person, `You waited it out. Still want ${data.name}?`)
        }
      } catch (e) { console.error('check failed', id, e) }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  const fresh = await sql<{ id: string; data: Record<string, unknown> }[]>`update wl_codes set notified = true where not notified and data->>'dead' is distinct from 'true' returning id, data`
  if (fresh.length) for (const person of await sql<Person[]>`select * from wl_people`) {
    for (const c of await seenBy(person, fresh)) await push(person.id, c.data.code ? `New ${c.data.shop} code to try: ${c.data.code}${c.data.deal ? ', ' + c.data.deal : ''}` : `${c.data.shop} sale: ${c.data.deal}`)
  }
  return { checked, left: left - checked }
}

/** Which of these codes one person sees, with their own hidden and seen marks. */
async function seenBy(me: Person, codes: readonly { id: string; data: Record<string, unknown> }[]) {
  const shops = await sql`select distinct data->>'shop' shop from wl_items where person = ${me.id}`
  return codesFor(me, codes, await sql`select code_id, dead, seen from wl_code_marks where person = ${me.id}`, shops.map((s) => s.shop))
}

/** Finds whose code this is. Codes made by the site can't be guessed, so wrong tries by strangers never lock their owners out.
 *  For a code that somebody chose, too many wrong tries, from one place or overall, close the door for a while, even to the right code. */
async function access(req: Request, given: unknown): Promise<Person | 'wrong' | 'wait'> {
  const code = plainCode(given), hash = await sha(code)
  if (madeCode(code)) {
    const [me] = await sql<Person[]>`select * from wl_people where code_hash = ${hash} and strong`
    if (me) return me
  }
  const who = await sha('try:' + (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim())
  const [t] = await sql`select count(*) filter (where who = ${who} and at > now() - interval '15 minutes')::int mine, count(*)::int everyone from wl_tries where at > now() - interval '1 hour'`
  if (t.mine >= 10 || t.everyone >= 100) return 'wait'
  const [me] = code ? await sql<Person[]>`select * from wl_people where code_hash = ${hash}` : []
  if (me) return me
  await sql`insert into wl_tries (who) values (${who})`
  await sql`delete from wl_tries where at < now() - interval '1 day'`
  return 'wrong'
}

/** Uses up an invite: starts a new list, or gives the person it was made for a new code. The phone makes the code, so a lost answer can't lose the list. */
async function join(token: unknown, code: unknown) {
  if (!madeCode(code) || typeof token !== 'string') return reply({ error: 'request' }, 400)
  const token_hash = await sha(token), code_hash = await sha(plainCode(code))
  const ok = await sql.begin(async (tx) => {
    const [invite] = await tx`delete from wl_invites where token_hash = ${token_hash} and expires_at > now() returning name, person`
    if (!invite) return false
    if (invite.person) await tx`update wl_people set code_hash = ${code_hash}, strong = true where id = ${invite.person}`
    else await tx`insert into wl_people (id, name, code_hash) values (${crypto.randomUUID()}, ${invite.name}, ${code_hash})`
    return true
  })
  return ok ? reply({ ok: true }) : reply({ error: 'invite' }, 410)
}

/** Makes a link's secret part. Only its hash is kept. */
async function invite(name: string, person: string | null) {
  const token = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('')
  await sql`insert into wl_invites (token_hash, name, person) values (${await sha(token)}, ${name}, ${person})`
  return reply({ token })
}

/** Inviting and removing people. Only the owner gets here, and it never returns anything from anybody's list. */
async function people(me: Person, body: Record<string, unknown>) {
  const id = String(body.id ?? '')
  await sql`delete from wl_invites where expires_at < now()`
  switch (body.action) {
    case 'people':
      return reply({
        people: await sql`select id, name, created_at as joined from wl_people where id <> ${me.id} order by created_at`,
        invites: await sql`select left(token_hash, 16) as id, name, person, expires_at as ends from wl_invites order by created_at`,
      })
    case 'invite': {
      const name = cleanName(body.name)
      if (!name) return reply({ error: 'request' }, 400)
      const [n] = await sql`select (select count(*) from wl_people)::int + (select count(*) from wl_invites where person is null)::int as n`
      return n.n >= MAX_PEOPLE ? reply({ error: 'full' }, 409) : await invite(name, null)
    }
    case 'renew': {
      const [who] = await sql`select id, name from wl_people where id = ${id} and not owner`
      if (!who) return reply({ error: 'request' }, 400)
      await sql`delete from wl_invites where person = ${id}`
      return await invite(who.name, id)
    }
    case 'uninvite':
      await sql`delete from wl_invites where left(token_hash, 16) = ${id}`
      return reply({ ok: true })
    case 'remove':
      await sql`delete from wl_people where id = ${id} and not owner`
      return reply({ ok: true })
  }
  return reply({ error: 'request' }, 400)
}

const SIZES = ['tops', 'bottoms', 'dresses', 'gym', 'shoes', 'notes']
const PEOPLE = ['people', 'invite', 'renew', 'uninvite', 'remove']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)
  try {
    const raw = await req.text()
    if (raw.length > 60000) return reply({ error: 'request' }, 400)
    const body = JSON.parse(raw)
    if (body.action === 'daily') {
      const s = req.headers.get('x-cron-secret')
      if (!s || s !== (await config('cron_secret'))) return reply({ error: 'code' }, 401)
      return reply(await daily())
    }
    if (body.action === 'join') return await join(body.invite, body.newCode)
    // The shortcut sends the code with the link, because that takes fewer steps to set up than a header.
    const me = await access(req, req.headers.get('x-wishlist-code') ?? body.code)
    if (me === 'wait') return body.code ? new Response('Too many wrong codes. Try again in an hour.', { status: 429 }) : reply({ error: 'wait' }, 429)
    if (me === 'wrong') return body.code ? new Response("The wishlist code in this shortcut isn't right.", { status: 401 }) : reply({ error: 'code' }, 401)
    if (body.code) return new Response(await share(me, linkIn(body.link)), { headers: { 'content-type': 'text/plain; charset=utf-8' } })
    const id = String(body.id ?? '')
    if (['put', 'patch', 'delete'].includes(body.action) && body.col !== 'settings' && (!['items', 'codes'].includes(body.col) || !/^[\w-]{1,80}$/.test(id))) return reply({ error: 'request' }, 400)
    if (JSON.stringify(body.data ?? {}).length > 40000) return reply({ error: 'request' }, 400)
    if (['check', 'others'].includes(body.action) && !(await sql`select 1 from wl_items where person = ${me.id} and id = ${id}`).length) return reply({ error: 'request' }, 400)
    if (PEOPLE.includes(body.action)) return me.owner ? await people(me, body) : reply({ error: 'request' }, 403)
    switch (body.action) {
      case 'state': {
        const { limit = null, sizes = {} } = me.settings
        return reply({
          items: await sql`select id, data from wl_items where person = ${me.id}`,
          codes: await seenBy(me, await sql<{ id: string; data: Record<string, unknown> }[]>`select id, data from wl_codes`),
          limit, sizes, name: me.name, owner: me.owner, vapid: (await vapid()).publicKey,
        })
      }
      case 'put':
        if (body.col === 'settings') {
          // Only the settings that were sent change, so saving the budget keeps the sizes and the other way round.
          const d = body.data ?? {}, next: Record<string, unknown> = {}
          if ('limit' in d) next.limit = typeof d.limit === 'number' ? d.limit : null
          if ('sizes' in d) next.sizes = Object.fromEntries(SIZES.map((k) => [k, String(d.sizes?.[k] ?? '').trim().slice(0, k === 'notes' ? 300 : 40)]))
          await sql`update wl_people set settings = settings || ${sql.json(next as never)} where id = ${me.id}`
        } else if (body.col === 'items' && body.data && typeof body.data === 'object' && !Array.isArray(body.data)) {
          if (await full(me)) return reply({ error: 'full' }, 409)
          // An id that is already on somebody else's list is refused, never overwritten.
          const saved = await sql`insert into wl_items (id, person, data) values (${id}, ${me.id}, ${sql.json(body.data)})
            on conflict (id) do update set data = excluded.data, updated_at = now() where wl_items.person = ${me.id} returning id`
          if (!saved.length) return reply({ error: 'request' }, 400)
        } else return reply({ error: 'request' }, 400)
        return reply({ ok: true })
      case 'patch':
        if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) return reply({ error: 'request' }, 400)
        if (body.col === 'items') await sql`update wl_items set data = data || ${sql.json(body.data)} where person = ${me.id} and id = ${id} and length(data::text) < 100000`
        else if (body.col === 'codes') {
          // The code itself is shared, so only this person's view of it changes.
          const { dead, isNew } = body.data, flag = (v: unknown) => (typeof v === 'boolean' ? v : null)
          await sql`insert into wl_code_marks (person, code_id, dead, seen) select ${me.id}, id, ${flag(dead)}::boolean, ${isNew === false ? true : null}::boolean from wl_codes where id = ${id}
            on conflict (person, code_id) do update set dead = coalesce(excluded.dead, wl_code_marks.dead), seen = coalesce(excluded.seen, wl_code_marks.seen)`
        } else return reply({ error: 'request' }, 400)
        return reply({ ok: true })
      case 'delete':
        if (body.col !== 'items') return reply({ error: 'request' }, 400)
        await sql`delete from wl_items where person = ${me.id} and id = ${id}`
        return reply({ ok: true })
      case 'newcode': {
        // Phones and shortcuts with the old code stop working, so this also shuts out anyone who got hold of it.
        if (!madeCode(body.newCode)) return reply({ error: 'request' }, 400)
        await sql`update wl_people set code_hash = ${await sha(plainCode(body.newCode))}, strong = true where id = ${me.id}`
        return reply({ ok: true })
      }
      case 'leave':
        if (me.owner) return reply({ error: 'request' }, 400)
        await sql`delete from wl_people where id = ${me.id}`
        return reply({ ok: true })
      case 'preview': {
        try { return reply(await readShop(String(body.url), String(body.size ?? ''))) } catch { return reply({ note: "The shop's page didn't load." }) }
      }
      case 'add': {
        const link = linkIn(body.link)
        return link ? reply(await add(me, link)) : reply({ error: 'request' }, 400)
      }
      case 'check':
        await check(id)
        return reply({ ok: true })
      case 'others':
        return reply(await others(id))
      case 'codes':
        return reply(await findCodes(me))
      case 'subscribe':
        if (!pushUrl(body.sub?.endpoint)) return reply({ error: 'request' }, 400)
        await sql`insert into wl_subs (endpoint, person, sub) values (${body.sub.endpoint}, ${me.id}, ${sql.json(body.sub)}) on conflict (endpoint) do update set sub = excluded.sub, person = excluded.person`
        return reply({ ok: true })
      case 'testpush':
        return reply({ sent: await push(me.id, 'Alerts are working. You will hear about price drops, sales and codes here.', String(body.endpoint)) })
      case 'unsubscribe':
        await sql`delete from wl_subs where person = ${me.id} and endpoint = ${String(body.endpoint)}`
        return reply({ ok: true })
    }
    return reply({ error: 'request' }, 400)
  } catch (e) {
    console.error(e)
    return reply({ error: 'server' }, 500)
  }
})
