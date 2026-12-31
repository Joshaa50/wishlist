import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkPassword, cleanEmail, cleanUsername, codesFor, goodPassword, hashPassword, madeCode, mailCode, plainCode, pushUrl } from '../supabase/functions/wishlist/people.js'
import { makeCode } from '../docs/people.js'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('a code made on the phone is one the backend accepts as unguessable', () => {
  const codes = new Set(Array.from({ length: 500 }, () => makeCode()))
  assert.equal(codes.size, 500)
  for (const c of codes) assert.ok(madeCode(c), c)
  assert.equal(plainCode(' ABCD-efgh '), 'abcdefgh')
  for (const c of ['', 'short', 'alicecode1', '0000000000000000', null]) assert.ok(!madeCode(c))
})

test('usernames ignore capitals and keep to plain characters', () => {
  assert.equal(cleanUsername(' Sam.Lee_1 '), 'sam.lee_1')
  for (const u of ['', 'ab', '.sam', 'sam-', 'sam lee', '<b>sam', 'sаm', 'a'.repeat(21), null]) assert.equal(cleanUsername(u), null, String(u))
})

test('an email is one plain address, in small letters', () => {
  assert.equal(cleanEmail(' Sam.Lee+x@Mail.Example.co.uk '), 'sam.lee+x@mail.example.co.uk')
  for (const e of ['', 'sam', 'sam@x', 'a@b.com, c@d.com', 'a@b.com\nBcc: c@d.com', '<a@b.com>', '"a"@b.com', 'a@b..com', 'a'.repeat(250) + '@b.com', null, ['a@b.com', 'c@d.com']]) assert.equal(cleanEmail(e), null, String(e))
  for (let i = 0; i < 200; i++) assert.match(mailCode(), /^\d{6}$/)
})

test('easy passwords are refused', () => {
  for (const p of ['', 'short1!', 'password', 'Password1!', '12345678', 'aaaaaaaaaa', 'qwerty123', 'xxsamleexx', undefined, 'a'.repeat(201)]) assert.ok(!goodPassword(p, 'samlee'), String(p))
  for (const p of ['blue kettle river', 'tR7!pq2zz', 'passwords are hard to pick']) assert.ok(goodPassword(p, 'samlee'), p)
})

test('passwords are salted and only the right one matches', async () => {
  const [a, b] = await Promise.all([hashPassword('blue kettle river'), hashPassword('blue kettle river')])
  assert.notEqual(a, b)
  assert.ok(!a.includes('kettle'))
  assert.deepEqual(await Promise.all([checkPassword('blue kettle river', a), checkPassword('Blue kettle river', a), checkPassword('', a), checkPassword('x', null), checkPassword('', undefined)]), [true, false, false, false, false])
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

test('alerts only go to push services', () => {
  for (const u of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/x']) assert.ok(pushUrl(u), u)
  for (const u of ['http://web.push.apple.com/x', 'https://evil.com/', 'https://push.apple.com.evil.com/', 'https://evilpush.apple.com.io', 'https://notfcm.googleapis.com.x', undefined]) assert.ok(!pushUrl(u), String(u))
})
