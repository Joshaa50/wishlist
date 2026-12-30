import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanName, codesFor, madeCode, plainCode, pushUrl } from '../supabase/functions/wishlist/people.js'
import { linkFor, makeCode, readLink } from '../docs/people.js'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('a code made on the phone is one the backend accepts as unguessable', () => {
  const codes = new Set(Array.from({ length: 500 }, () => makeCode()))
  assert.equal(codes.size, 500)
  for (const c of codes) assert.ok(madeCode(c), c)
  assert.equal(plainCode(' ABCD-efgh '), 'abcdefgh')
  for (const c of ['', 'short', 'alicecode1', '0000000000000000', null]) assert.ok(!madeCode(c))
})

test('invite links survive the trip and nothing else is taken for one', () => {
  const token = 'ab'.repeat(20)
  assert.deepEqual(readLink(new URL(linkFor(token, false, 'https://x.io/wishlist/index.html?a#b')).hash), { again: false, token })
  assert.deepEqual(readLink(new URL(linkFor(token, true, 'https://x.io/wishlist/')).hash), { again: true, token })
  for (const h of ['', '#code=abc', '#join=abc', '#join=' + token + '"']) assert.equal(readLink(h), null)
})

test('every query on private rows says whose they are', () => {
  // These run for one item whose owner was checked first, or for everybody in the scheduled check.
  const known = [/^select data from wl_items where id = /, /^select data->'elsewhere' e from wl_items where id = /, /^update wl_items set data = data \|\| \$\{sql\.json\(patch/, /^select id, person, data from wl_items where data->>'bought'/]
  const src = read('supabase/functions/wishlist/index.ts')
  for (const [, q] of src.matchAll(/sql(?:<[^`]*>)?`([^`]*\b(?:wl_items|wl_subs|wl_code_marks)\b[^`]*)/g)) assert.ok(/person = \$\{(me\.id|person)|\((?:id|endpoint|person), (?:person|code_id)|\(person, code_id/.test(q) || known.some((k) => k.test(q)), q)
  for (const [, q] of read('supabase/functions/wishlist-gift/index.ts').matchAll(/sql`([^`]*\bwl_items\b[^`]*)/g)) assert.match(q, /person = \$\{LIST\}/)
})

test('people only see codes for their own shops, with their own marks', () => {
  const codes = [{ id: 'a', data: { shop: 'Zara', isNew: true, foundAt: '2026-12-29' } }, { id: 'b', data: { shop: 'Mango', isNew: true, foundAt: '2026-12-29' } }]
  const me = { shops: [], created_at: '2026-12-01' }
  assert.deepEqual(codesFor(me, codes, [], ['Zara']).map((c) => c.id), ['a'])
  assert.equal(codesFor({ ...me, shops: ['Mango'] }, codes, [], ['Zara']).length, 2)
  assert.deepEqual(codesFor(me, codes, [{ code_id: 'a', dead: true, seen: true }], ['Zara'])[0].data, { ...codes[0].data, dead: true, isNew: false })
  assert.equal(codesFor({ ...me, created_at: '2026-12-30' }, codes, [], ['Zara'])[0].data.isNew, false)
})

test('alerts only go to push services, and names are plain text', () => {
  for (const u of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/x']) assert.ok(pushUrl(u), u)
  for (const u of ['http://web.push.apple.com/x', 'https://evil.com/', 'https://push.apple.com.evil.com/', 'https://evilpush.apple.com.io', 'https://notfcm.googleapis.com.x', undefined]) assert.ok(!pushUrl(u), String(u))
  assert.equal(cleanName('  <b>Sam\n Lee '), 'b Sam Lee')
})
