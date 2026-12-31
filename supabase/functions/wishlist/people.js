// Rules about people's usernames, passwords, codes and phones. No database here, so they can be tested on their own.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

/** A code as it is compared: capitals, spaces and dashes don't matter. */
export const plainCode = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
/** Codes made by the site are 16 random letters and digits, so they can't be guessed. */
export const madeCode = (s) => plainCode(s).length === 16 && [...plainCode(s)].every((c) => LETTERS.includes(c))

/** Usernames ignore capitals. 3 to 20 letters, digits, dots, dashes and underscores, or null. */
export const cleanUsername = (s) => { const u = String(s ?? '').trim().toLowerCase(); return /^[a-z0-9][a-z0-9._-]{1,18}[a-z0-9]$/.test(u) ? u : null }

/** An email address as it is saved and compared, or null. Nothing that could add a line or a second address to an email gets through. */
export const cleanEmail = (s) => { const e = String(s ?? '').trim().toLowerCase(); return e.length <= 254 && /^[a-z0-9.!#$%&*+/=?^_{|}~-]+@([a-z0-9-]+\.)+[a-z]{2,}$/.test(e) ? e : null }
/** Six random digits for an email. */
export const mailCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')

const COMMON = /^(.)\1*$|^(0?123456789?0?|87654321|(qwerty|asdfgh|password|passw0rd|iloveyou|letmein|welcome|wishlist|football|princess|sunshine|abc123|1q2w3e4r|liverpool|charlie|monkey|dragon)\w{0,4})\W*$/i
/** Long enough, and not one of the first things a stranger would try. */
export function goodPassword(password, username) {
  const p = typeof password === 'string' ? password : ''
  return p.length >= 8 && p.length <= 200 && !COMMON.test(p) && !p.toLowerCase().includes(username)
}

const ROUNDS = 600000
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function stretch(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: rounds }, key, 256))
}
export async function hashPassword(password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  return `pbkdf2$${ROUNDS}$${salt}$${await stretch(password, salt, ROUNDS)}`
}
/** With nothing saved it does the same work and says no, so an answer's speed doesn't show whether a username exists. */
export async function checkPassword(password, saved) {
  const [, rounds, salt, want] = (saved ?? `x$${ROUNDS}$none$`).split('$')
  const got = await stretch(String(password ?? '').slice(0, 200), salt, Number(rounds))
  let diff = got.length ^ want.length
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i)
  return diff === 0
}

/** Alerts are only ever posted to the phone makers' own push services, never to an address somebody made up. */
export function pushUrl(s) {
  try {
    const u = new URL(s), on = (d) => u.hostname === d || u.hostname.endsWith('.' + d)
    return u.protocol === 'https:' && !u.port && !u.username && ['fcm.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'].some(on)
  } catch { return false }
}

/** The codes and sales one person sees: only for their own shops, so nobody learns where someone else shops. */
export function codesFor(person, codes, marks, itemShops) {
  const shops = new Set([...itemShops, ...(Array.isArray(person.shops) ? person.shops : [])]), mark = new Map(marks.map((m) => [m.code_id, m]))
  return codes.filter((c) => shops.has(c.data.shop)).map(({ id, data }) => {
    const m = mark.get(id), before = Date.parse(data.foundAt) < Date.parse(person.created_at)
    return { id, data: { ...data, dead: m?.dead ?? data.dead ?? false, isNew: !!data.isNew && !m?.seen && !before } }
  })
}
