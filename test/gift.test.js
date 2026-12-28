import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('the wishlist never touches gift marks or mentions the gift page', () => {
  for (const f of ['supabase/functions/wishlist/index.ts', 'docs/app.js', 'docs/store.js', 'docs/index.html', 'docs/sw.js', 'docs/manifest.webmanifest']) assert.doesNotMatch(read(f), /gift/i, f)
})

test('the gift backend never changes the wishlist', () => {
  assert.doesNotMatch(read('supabase/functions/wishlist-gift/index.ts'), /(update|insert into|delete from)\s+(wl_items|wl_config|wl_codes|wl_subs|wl_tries)\b/i)
})
