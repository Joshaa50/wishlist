import postgres from 'npm:postgres@3.4.5'
import webpush from 'npm:web-push@3.6.7'
import nodemailer from 'npm:nodemailer@10.6.11'
import { betterStock, boardFor, linkIn, nameFor, newsFor, originalPrice, parseProduct, safeUrl, shopFor, shopifyUrl } from './parse.js'
import { identity, sameProduct } from './elsewhere.js'
import { codeId, codesIn, NOT_FOR_CODES, productLinks, SHOPS } from './search.js'
import { checkPassword, cleanEmail, cleanUsername, codesFor, goodPassword, hashPassword, madeCode, mailCode, plainCode, pushUrl } from './people.js'

// Deployed with verify_jwt off: apart from signing up and in, every request must carry a phone's token, a private code or the scheduler's secret.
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

type Person = { id: string; username: string | null; pass: string | null; email: string | null; code_hash: string; owner: boolean; settings: Record<string, unknown>; shops: string[]; created_at: Date }
const MAX_PEOPLE = 100, MAX_A_DAY = 25, MAX_ITEMS = 300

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
  await sql`delete from wl_doors where at < now() - interval '1 day'`
  await sql`delete from wl_mail where at < now() - interval '1 day'`
  await sql`delete from wl_sessions where seen_at < now() - interval '180 days'`
  return { checked, left: left - checked }
}

/** Which of these codes one person sees, with their own hidden and seen marks. */
async function seenBy(me: Person, codes: readonly { id: string; data: Record<string, unknown> }[]) {
  const shops = await sql`select distinct data->>'shop' shop from wl_items where person = ${me.id}`
  return codesFor(me, codes, await sql`select code_id, dead, seen from wl_code_marks where person = ${me.id}`, shops.map((s) => s.shop))
}

const from = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim()

/** Finds who is asking. A signed-in phone sends its token and the first list can send its private code.
 *  Everybody else's backup code only works in the shortcut, where it can save things but not read or change the list. */
async function access(req: Request, given: string, shortcut: boolean): Promise<Person | 'wrong' | 'wait'> {
  if (!shortcut && /^[0-9a-f]{64}$/.test(given)) {
    const hash = await sha(given)
    const [me] = await sql<Person[]>`select p.* from wl_people p join wl_sessions s on s.person = p.id where s.token_hash = ${hash} and s.seen_at > now() - interval '180 days'`
    if (!me) return 'wrong'
    await sql`update wl_sessions set seen_at = now() where token_hash = ${hash} and seen_at < now() - interval '1 day'`
    return me
  }
  const code = plainCode(given), hash = await sha(code)
  // Codes made by the site can't be guessed, so wrong tries by strangers never lock their owners out.
  if (madeCode(code)) {
    const [me] = await sql<Person[]>`select * from wl_people where code_hash = ${hash} and strong and (owner or ${shortcut})`
    if (me) return me
  }
  // For a code that somebody chose, too many wrong tries, from one place or overall, close the door for a while, even to the right code.
  const who = await sha('try:' + from(req))
  const [t] = await sql`select count(*) filter (where who = ${who} and at > now() - interval '15 minutes')::int mine, count(*)::int everyone from wl_tries where at > now() - interval '1 hour'`
  if (t.mine >= 10 || t.everyone >= 100) return 'wait'
  const [me] = code ? await sql<Person[]>`select * from wl_people where code_hash = ${hash} and owner` : []
  if (me) return me
  await sql`insert into wl_tries (who) values (${who})`
  await sql`delete from wl_tries where at < now() - interval '1 day'`
  return 'wrong'
}

/** Counts a try before its answer is known, so many at once can't slip through. True when there have been too many. */
async function tooMany(kind: string, who: string, minutes: number, most: number, everyone = Infinity) {
  const hash = await sha(kind + ':' + who)
  await sql`insert into wl_doors (kind, who) values (${kind}, ${hash})`
  const [t] = await sql`select count(*) filter (where who = ${hash} and at > now() - make_interval(mins => ${minutes}::int))::int mine, count(*)::int everyone from wl_doors where kind = ${kind} and at > now() - interval '1 hour'`
  return t.mine > most || t.everyone > everyone
}
/** Wrong passwords are limited for each username and each network. Phones that are already signed in are never affected. */
const guessing = async (req: Request, username: string) => (await tooMany('net', from(req), 15, 30, 300)) || (await tooMany('user', username, 15, 10))
/** After a right answer, that username's tries and this one from the network no longer count. */
async function forgive(req: Request, username: string) {
  await sql`delete from wl_doors where kind = 'user' and who = ${await sha('user:' + username)}`
  await sql`delete from wl_doors where id = (select max(id) from wl_doors where kind = 'net' and who = ${await sha('net:' + from(req))})`
}

/** Signs a phone in and gives it its token. */
async function session(person: string) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
  await sql`insert into wl_sessions (token_hash, person) values (${await sha(token)}, ${person})`
  return reply({ token })
}

// The app's own Gmail address and an app password for it. Without them, the backup code is the only way to reset a password.
const MAIL = { user: Deno.env.get('MAIL_USER') ?? '', pass: (Deno.env.get('MAIL_PASS') ?? '').replace(/\s/g, '') }
const canMail = !!(MAIL.user && MAIL.pass)

/** Emails somebody a new code, which replaces the last one. */
async function sendCode(person: string, kind: 'confirm' | 'reset', email: string, username: string | null) {
  const code = mailCode()
  await sql`insert into wl_mail (person, kind, email, code_hash) values (${person}, ${kind}, ${email}, ${await sha(person + kind + code)})
    on conflict (person, kind) do update set email = excluded.email, code_hash = excluded.code_hash, tries = 0, at = now()`
  const what = kind === 'reset' ? 'set a new password' : 'add this email to your wishlist account'
  // Gmail over port 465, because Supabase blocks 25 and 587.
  const post = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: MAIL, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 })
  await post.sendMail({
    from: { name: 'Wishlist', address: MAIL.user }, to: email, subject: `${code} is your Wishlist code`,
    text: `Hi${username ? ' ' + username : ''},\n\nYour code to ${what} is ${code}\n\nType it into the app within 15 minutes.${kind === 'reset' && username ? ` Your username is ${username}.` : ''}\n\nIf you didn't ask for this, you can ignore it. Nothing changes without the code, so don't share it with anyone.`,
  })
}
/** The email address a code was sent to, or null when the code is wrong, old or has been tried too often. */
async function codeFits(person: string, kind: string, code: unknown) {
  // The try is counted first, so many at once can't slip through.
  const [m] = await sql`update wl_mail set tries = tries + 1 where person = ${person} and kind = ${kind} and tries < 5 and at > now() - interval '15 minutes' returning email, code_hash`
  return m && m.code_hash === (await sha(person + kind + String(code ?? '').replace(/\D/g, ''))) ? (m.email as string) : null
}

/** Forgotten passwords by email. Asking gets the same answer whether or not there is such an account or it has an email. */
async function forgotten(req: Request, body: Record<string, unknown>) {
  if (!canMail) return reply({ error: 'nomail' }, 409)
  const typed = cleanEmail(body.username) ?? cleanUsername(body.username)
  if (!typed) return reply({ error: 'who' }, 400)
  const find = async () => (await sql<Person[]>`select * from wl_people where email is not null and ${typed.includes('@') ? sql`email = ${typed}` : sql`username = ${typed}`}`)[0]
  if (body.action === 'forgot') {
    if ((await tooMany('mailnet', from(req), 60, 10)) || (await tooMany('mail', typed, 60, 4, 20))) return reply({ error: 'wait' }, 429)
    // Sent after answering, so the time it takes says nothing either.
    const send = find().then((who) => who && sendCode(who.id, 'reset', who.email!, who.username)).catch((e) => console.error('email failed', e))
    const edge = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    edge?.waitUntil(send)
    return reply({ ok: true })
  }
  if (await tooMany('net', from(req), 15, 30, 300)) return reply({ error: 'wait' }, 429)
  const who = await find()
  if (!who || (await codeFits(who.id, 'reset', body.digits)) !== who.email) return reply({ error: 'login' }, 401)
  if (!goodPassword(body.password, who.username ?? '\n')) return reply({ error: 'password' }, 400)
  return await newPassword(req, who, body.password as string)
}

/** Sets a new password, signs every phone out, and signs this one in. */
async function newPassword(req: Request, who: Person, password: string) {
  await sql`update wl_people set pass = ${await hashPassword(password)} where id = ${who.id}`
  await sql`delete from wl_sessions where person = ${who.id}`
  await sql`delete from wl_mail where person = ${who.id}`
  await forgive(req, who.username!)
  return await session(who.id)
}

/** Adds an email to an account. It only counts once the code sent to it comes back, so a typing slip can't hand the account to a stranger. */
async function email(req: Request, me: Person, body: Record<string, unknown>, given: string) {
  if (body.action === 'noemail') {
    await sql`update wl_people set email = null where id = ${me.id}`
    await sql`delete from wl_mail where person = ${me.id}`
    return reply({ ok: true })
  }
  if (!canMail) return reply({ error: 'nomail' }, 409)
  if (body.action === 'emailcode') {
    const to = await codeFits(me.id, 'confirm', body.digits)
    if (!to) return reply({ error: 'login' }, 401)
    const [taken] = await sql`select 1 from wl_people where email = ${to} and id <> ${me.id}`
    if (taken) return reply({ error: 'emailused' }, 409)
    await sql`update wl_people set email = ${to} where id = ${me.id}`
    await sql`delete from wl_mail where person = ${me.id}`
    return reply({ ok: true })
  }
  const to = cleanEmail(body.email)
  if (!to) return reply({ error: 'email' }, 400)
  // An email can reset the password, so a phone left lying around isn't enough. The first list's private code can already do that.
  if (!me.username || !me.pass) return reply({ error: 'request' }, 400)
  if (/^[0-9a-f]{64}$/.test(given)) {
    if (await guessing(req, me.username)) return reply({ error: 'wait' }, 429)
    if (!(await checkPassword(body.current, me.pass))) return reply({ error: 'login' }, 401)
    await forgive(req, me.username)
  }
  if ((await tooMany('mail', me.id, 60, 4, 20))) return reply({ error: 'wait' }, 429)
  try { await sendCode(me.id, 'confirm', to, me.username) } catch (e) { console.error('email failed', e); return reply({ error: 'nosend' }, 502) }
  return reply({ ok: true })
}

/** Signing up, signing in, and setting a new password with the backup code. */
async function enter(req: Request, body: Record<string, unknown>) {
  const username = cleanUsername(body.username), password = body.password
  if (body.action === 'signup') {
    if (!username) return reply({ error: 'username' }, 400)
    if (!goodPassword(password, username)) return reply({ error: 'password' }, 400)
    if (!madeCode(body.backup)) return reply({ error: 'request' }, 400)
    if (await tooMany('signup', from(req), 60, 20, 200)) return reply({ error: 'wait' }, 429)
    const [n] = await sql`select count(*)::int total, count(*) filter (where created_at > now() - interval '1 day')::int today, count(*) filter (where username = ${username})::int taken from wl_people`
    if (n.taken) return reply({ error: 'taken' }, 409)
    if (n.total >= MAX_PEOPLE || n.today >= MAX_A_DAY) return reply({ error: 'closed' }, 409)
    const id = crypto.randomUUID()
    const made = await sql`insert into wl_people (id, name, username, pass, code_hash) values (${id}, ${username}, ${username}, ${await hashPassword(password as string)}, ${await sha(plainCode(body.backup))}) on conflict do nothing returning id`
    return made.length ? await session(id) : reply({ error: 'taken' }, 409)
  }
  if (!username) return reply({ error: 'login' }, 401)
  if (await guessing(req, username)) return reply({ error: 'wait' }, 429)
  const [who] = await sql<Person[]>`select * from wl_people where username = ${username}`
  if (body.action === 'login') {
    if (!(await checkPassword(password, who?.pass)) || !who) return reply({ error: 'login' }, 401)
  } else {
    if (!who || !plainCode(body.backup) || (await sha(plainCode(body.backup))) !== who.code_hash) return reply({ error: 'login' }, 401)
    if (!goodPassword(password, username)) return reply({ error: 'password' }, 400)
    return await newPassword(req, who, password as string)
  }
  await forgive(req, username)
  return await session(who.id)
}

/** Adds a username and password to the first list, or changes a password. Other phones are signed out; this one stays in. */
async function account(req: Request, me: Person, body: Record<string, unknown>, token: string) {
  const username = me.username ?? cleanUsername(body.username)
  if (!username) return reply({ error: 'username' }, 400)
  if (!goodPassword(body.password, username)) return reply({ error: 'password' }, 400)
  if (me.pass) {
    if (await guessing(req, username)) return reply({ error: 'wait' }, 429)
    if (!(await checkPassword(body.current, me.pass))) return reply({ error: 'login' }, 401)
    await forgive(req, username)
  }
  const [taken] = await sql`select 1 from wl_people where username = ${username} and id <> ${me.id}`
  if (taken) return reply({ error: 'taken' }, 409)
  await sql`update wl_people set username = ${username}, pass = ${await hashPassword(body.password as string)} where id = ${me.id}`
  await sql`delete from wl_sessions where person = ${me.id} and token_hash <> ${await sha(token)}`
  return reply({ ok: true })
}

const SIZES = ['tops', 'bottoms', 'dresses', 'gym', 'shoes', 'notes']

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
    if (['signup', 'login', 'reset'].includes(body.action)) return await enter(req, body)
    if (['forgot', 'mailreset'].includes(body.action)) return await forgotten(req, body)
    // The shortcut sends the code with the link, because that takes fewer steps to set up than a header.
    const given = req.headers.get('x-wishlist-code') ?? ''
    const me = await access(req, String(body.code || given), !!body.code)
    if (me === 'wait') return body.code ? new Response('Too many wrong codes. Try again in an hour.', { status: 429 }) : reply({ error: 'wait' }, 429)
    if (me === 'wrong') return body.code ? new Response("The wishlist code in this shortcut isn't right.", { status: 401 }) : reply({ error: 'code' }, 401)
    if (body.code) return new Response(await share(me, linkIn(body.link)), { headers: { 'content-type': 'text/plain; charset=utf-8' } })
    const id = String(body.id ?? '')
    if (['put', 'patch', 'delete'].includes(body.action) && body.col !== 'settings' && (!['items', 'codes'].includes(body.col) || !/^[\w-]{1,80}$/.test(id))) return reply({ error: 'request' }, 400)
    if (JSON.stringify(body.data ?? {}).length > 40000) return reply({ error: 'request' }, 400)
    if (['check', 'others'].includes(body.action) && !(await sql`select 1 from wl_items where person = ${me.id} and id = ${id}`).length) return reply({ error: 'request' }, 400)
    switch (body.action) {
      case 'state': {
        const { limit = null, sizes = {} } = me.settings
        return reply({
          items: await sql`select id, data from wl_items where person = ${me.id}`,
          codes: await seenBy(me, await sql<{ id: string; data: Record<string, unknown> }[]>`select id, data from wl_codes`),
          limit, sizes, username: me.username, email: me.email, canMail, owner: me.owner, vapid: (await vapid()).publicKey,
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
      case 'account':
        return await account(req, me, body, given)
      case 'email':
      case 'emailcode':
      case 'noemail':
        return await email(req, me, body, given)
      case 'signout':
        await sql`delete from wl_sessions where person = ${me.id} and token_hash = ${await sha(given)}`
        return reply({ ok: true })
      case 'newcode':
        // The first list's code was chosen by hand and is in use on several phones, so it isn't replaced from here.
        if (me.owner || !madeCode(body.newCode)) return reply({ error: 'request' }, 400)
        await sql`update wl_people set code_hash = ${await sha(plainCode(body.newCode))}, strong = true where id = ${me.id}`
        return reply({ ok: true })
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
