import postgres from 'npm:postgres@3.4.5'

// The gift page's own backend, with its own code. It reads the first list, and nobody else's, but never writes to it, so nothing done here shows in the wishlist.
// Deployed with verify_jwt off: every request must carry the gift code.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, prepare: false })
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-gift-code', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })

const LIST = 'first'
const config = async (key: string) => (await sql`select value from wl_config where key = ${key}`)[0]?.value
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Checks the gift code. Too many wrong tries close the door for a while, even to the right code. */
async function access(req: Request): Promise<'ok' | 'wrong' | 'wait'> {
  const who = await sha('gift:' + (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim())
  const [t] = await sql`select count(*) filter (where who = ${who} and at > now() - interval '15 minutes')::int mine, count(*)::int everyone from wl_gift_tries where at > now() - interval '1 hour'`
  if (t.mine >= 10 || t.everyone >= 100) return 'wait'
  const code = (req.headers.get('x-gift-code') ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (code && (await sha(code)) === (await config('gift_hash'))) return 'ok'
  await sql`insert into wl_gift_tries (who) values (${who})`
  await sql`delete from wl_gift_tries where at < now() - interval '1 day'`
  return 'wrong'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)
  try {
    const door = await access(req)
    if (door !== 'ok') return reply({ error: door }, door === 'wait' ? 429 : 401)
    const body = await req.json()
    const id = String(body.id ?? '')
    if (body.action === 'state') {
      return reply({
        items: await sql`select id, data from wl_items where person = ${LIST}`,
        gifts: await sql`select item_id as id, data, at from wl_gifts`,
        sizes: (await sql`select settings from wl_people where id = ${LIST}`)[0]?.settings?.sizes ?? {},
      })
    }
    if (body.action === 'mark') {
      // Keeps its own copy of the basics, so the gift is still listed if the item is later removed from the wishlist.
      const r = await sql`insert into wl_gifts (item_id, data)
        select id, jsonb_build_object('name', data->'name', 'shop', data->'shop', 'image', data->'image', 'url', data->'url', 'price', data->'price', 'size', data->'size')
        from wl_items where person = ${LIST} and id = ${id} on conflict (item_id) do nothing returning item_id`
      return reply({ ok: true, added: r.length })
    }
    if (body.action === 'unmark') {
      await sql`delete from wl_gifts where item_id = ${id}`
      return reply({ ok: true })
    }
    return reply({ error: 'request' }, 400)
  } catch (e) {
    console.error(e)
    return reply({ error: 'server' }, 500)
  }
})
