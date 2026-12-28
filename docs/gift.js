// The gift page. It has its own code and its own backend, and the wishlist never loads or mentions what is marked here.
import { fillSize, stockOf } from './sizes.js'

const API = 'https://plozffkyyqzwfmdqfttq.supabase.co/functions/v1/wishlist-gift'
const SIZES = { tops: 'Tops', bottoms: 'Bottoms', dresses: 'Dresses', gym: 'Gym wear', shoes: 'Shoes', notes: 'Notes' }

const $ = (i) => document.getElementById(i)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const num = (v) => typeof v === 'number' && isFinite(v)
const gbp = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n)
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const https = (u) => (/^https:\/\//.test(u || '') ? u : '')
const read = () => { try { return localStorage.wlGift || '' } catch { return '' } }
const keep = (v) => { try { v ? (localStorage.wlGift = v) : localStorage.removeItem('wlGift') } catch {} }

let code = read(), items = [], gifts = [], ready = false, busy = false, timer

async function call(action, body = {}) {
  let r
  try { r = await fetch(API, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-gift-code': code }, body: JSON.stringify({ ...body, action }) }) } catch { throw 'offline' }
  if (!r.ok) throw r.status === 401 ? 'code' : r.status === 429 ? 'wait' : 'offline'
  return r.json()
}

async function refresh() {
  const s = await call('state')
  const all = s.items.map((r) => ({ ...r.data, id: r.id }))
  // Shows the size the wishlist will fill in the next time it is opened.
  items = all.map((i) => ({ ...i, ...fillSize(i, s.sizes, all) }))
  gifts = s.gifts
  ready = true
  draw(s.sizes)
}

function card(i, gift) {
  const url = https(i.url), img = https(i.image)
  const stock = stockOf(i)
  const full = num(i.original) ? i.original : i.savedPrice
  const price = !num(i.price) ? '<span class="soft">No price saved</span>' : `<span class="price ${full > i.price ? 'low' : ''}">${esc(gbp(i.price))}</span>${full > i.price ? `<s>${esc(gbp(full))}</s>` : ''}`
  const note = gift ? `You got this ${day(gift.at)}${i.gone ? '. It is no longer on the wishlist' : i.bought ? '. It has also been marked as bought on the wishlist' : ''}` : ''
  return `<div class="hang"><div class="swing"><div class="face">${img ? `<img class="photo" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="blank" aria-hidden="true">${esc(i.shop || 'Wishlist')}</span>`}
<span><small>${esc(i.shop || '')}</small><h3>${esc(i.name)}</h3></span>
<span class="foot">${price}${i.size ? `<b class="wide">Size or shade: ${esc(i.size)}</b>` : ''}${gift ? '' : `<span class="wide"><span class="stock ${stock.level}">${esc(stock.text)}</span></span>`}${note ? `<small class="wide">${esc(note)}</small>` : ''}</span>
<div class="acts">${url ? `<a class="shop" href="${esc(url)}" target="_blank" rel="noopener">See it</a>` : ''}${gift ? `<button data-unmark="${esc(i.id)}">Undo</button>` : `<button data-mark="${esc(i.id)}">I got this</button>`}</div></div></div></div>`
}

function draw(sizes) {
  $('state').hidden = true
  if (sizes) $('sizes').innerHTML = Object.entries(SIZES).filter(([k]) => sizes[k]).map(([k, label]) => `<div class="${k === 'notes' ? 'long' : ''}"><dt>${label}</dt><dd>${esc(sizes[k])}</dd></div>`).join('') || '<div class="long"><dt>Sizes</dt><dd>None added yet</dd></div>'
  const got = new Set(gifts.map((g) => g.id))
  const open = items.filter((i) => !i.bought && !got.has(i.id)).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)))
  const mine = [...gifts].sort((a, b) => String(b.at).localeCompare(String(a.at))).map((g) => card(items.find((i) => i.id === g.id) ?? { ...g.data, id: g.id, gone: true }, g))
  const section = (title, cards) => (cards.length ? `<h2>${title}</h2><section class="grid">${cards.join('')}</section>` : '')
  const favs = open.filter((i) => i.fav), rest = open.filter((i) => !i.fav)
  $('lists').innerHTML = section('Favourites', favs.map((i) => card(i))) + section(favs.length ? 'Everything else' : 'On the wishlist', rest.map((i) => card(i))) + section('You got these', mine) || '<div class="empty"><h2>Nothing here yet</h2><p>Things saved to the wishlist show up here.</p></div>'
}

function toast(text) {
  clearTimeout(timer)
  $('toast').textContent = text
  $('toast').hidden = false
  timer = setTimeout(() => ($('toast').hidden = true), 5000)
}

function failed(e) {
  if (e === 'code') { code = ''; keep(''); return gate() }
  if (!ready) { $('state').hidden = false; $('state').textContent = e === 'wait' ? 'Too many wrong tries. Wait an hour, then try again.' : "Can't reach the list right now. Check your connection and open this again." }
}

function gate() { $('app').hidden = true; $('gate').hidden = false }
function start() { $('gate').hidden = true; $('app').hidden = false; if (!ready) refresh().catch(failed) }

$('lists').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mark],[data-unmark]')
  if (!b || busy) return
  const mark = b.dataset.mark
  busy = b.disabled = true
  try {
    await call(mark ? 'mark' : 'unmark', { id: mark || b.dataset.unmark })
    await refresh()
    toast(mark ? 'Marked. Only this page shows it.' : 'Moved back')
  } catch { b.disabled = false; toast("That didn't save. Check your connection and try again.") } finally { busy = false }
})

$('gate').addEventListener('submit', async (e) => {
  e.preventDefault()
  code = $('code').value.trim()
  $('gerr').hidden = true
  try { await refresh(); keep(code); start() } catch (x) {
    code = ''
    $('gerr').textContent = x === 'code' ? "That code isn't right. Check it and try again." : x === 'wait' ? 'Too many wrong tries. Wait an hour, then try again.' : "Can't reach the list right now. Check your connection and try again."
    $('gerr').hidden = false
  }
})

document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && code && ready && !busy && refresh().catch(failed))
const given = location.hash.match(/^#code=([\w-]+)$/)
if (given) { code = given[1]; keep(code); history.replaceState(null, '', location.pathname) }
code ? start() : gate()
