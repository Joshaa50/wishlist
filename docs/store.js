// Talks to the wishlist edge function. Every request carries this phone's sign-in token, or the first list's private code.
export const API = 'https://plozffkyyqzwfmdqfttq.supabase.co/functions/v1/wishlist'

const read = (k) => { try { return localStorage[k] || '' } catch { return '' } }
const keep = (k, v) => { try { v ? (localStorage[k] = v) : localStorage.removeItem(k) } catch {} }
let code = read('wlCode')
let last = null
let changed = () => {}
let failed = () => {}

async function call(action, body = {}) {
  let r
  try {
    r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wishlist-code': code }, body: JSON.stringify({ ...body, action }) })
  } catch { throw { code: 'unavailable' } }
  if (!r.ok) {
    const why = (await r.json().catch(() => null))?.error
    throw { code: ['code', 'wait', 'login', 'taken', 'closed', 'full', 'username', 'password', 'who', 'email', 'emailused', 'nomail', 'nosend'].includes(why) ? why : 'unavailable' }
  }
  return r.json()
}

const flat = (rows) => rows.map((r) => ({ ...r.data, id: r.id }))
async function refresh() {
  const s = await call('state')
  store.vapid = s.vapid
  store.me = { username: s.username ?? '', owner: !!s.owner, email: s.email ?? '', canMail: !!s.canMail }
  const state = { items: flat(s.items), codes: flat(s.codes), limit: s.limit, sizes: s.sizes ?? {} }
  if (JSON.stringify(state) !== JSON.stringify(last)) { last = state; changed(state) }
}
const poll = () => refresh().catch((e) => failed(e))

function doc(path) {
  const [col, id] = path.split('/')
  const save = (action, data) => call(action, { col, id, data }).then(poll)
  return { id, set: (d) => save('put', d), update: (d) => save('patch', d), delete: () => save('delete') }
}

export const store = {
  vapid: null,
  me: null,
  call,
  refresh,
  poll,
  doc,
  collection: (name) => ({ doc: (id = crypto.randomUUID()) => doc(name + '/' + id) }),
  hasCode: () => !!code,
  code: () => code,
  setCode(c) { code = c.trim(); last = null; keep('wlCode', code) },
  onChange(next, error) {
    changed = next
    failed = error
    if (last) next(last)
    poll()
    setInterval(() => document.visibilityState === 'visible' && code && poll(), 60000)
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && code && poll())
  },
}
