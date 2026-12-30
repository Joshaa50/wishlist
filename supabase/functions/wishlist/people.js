// Rules about people's codes, names and phones. No database here, so they can be tested on their own.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

/** A code as it is compared: capitals, spaces and dashes don't matter. */
export const plainCode = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
/** Codes made by the site are 16 random letters and digits, so they can't be guessed. */
export const madeCode = (s) => plainCode(s).length === 16 && [...plainCode(s)].every((c) => LETTERS.includes(c))
export const cleanName = (s) => String(s ?? '').replace(/[\p{C}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)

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
