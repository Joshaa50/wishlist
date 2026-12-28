// Outfits: saved items put together, with what they cost in total.
// Each item carries the names of the outfits it is in, the same way it carries its board, so an outfit exists while something is in it.
const num = (v) => typeof v === 'number' && isFinite(v)
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
const inside = (i) => (Array.isArray(i.outfits) ? i.outfits : [])
const paid = (i) => (i.bought ? i.bought.price : i.price)

export const TAB = 'Outfit builder'

export const outfitsOf = (items) => [...new Set(items.flatMap(inside))].sort((a, b) => a.localeCompare(b))
  .map((name) => ({ name, items: items.filter((i) => inside(i).includes(name)) }))

/** Adds up an outfit. Items with no price are listed in `missing`, never counted as free. */
export function cost(items) {
  const known = items.filter((i) => num(paid(i))), sum = (l) => l.reduce((a, i) => a + paid(i), 0)
  return { total: sum(known), left: sum(known.filter((i) => !i.bought)), anyBought: items.some((i) => i.bought), known: known.length, missing: items.filter((i) => !known.includes(i)) }
}

/** The changes that turn the outfits named in `olds` into one called `name` holding exactly `ids`. Safe to repeat if one of them fails. */
export function changes(items, olds, name, ids) {
  const out = []
  for (const i of items) {
    const had = inside(i), rest = had.filter((n) => !olds.includes(n) && n !== name), next = ids.has(i.id) ? [...rest, name] : rest
    if ([...had].sort().join('\n') !== [...next].sort().join('\n')) out.push({ id: i.id, outfits: next })
  }
  return out
}

export function freeName(items) {
  const used = outfitsOf(items).map((o) => o.name)
  let n = used.length + 1
  while (used.some((u) => same(u, `Outfit ${n}`))) n++
  return `Outfit ${n}`
}

const listed = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1))

/** Connects the tab and the builder to the page. Returns the function that draws the tab. */
export function setUpOutfits({ getItems, store, write, toast, esc, gbp }) {
  const $ = (id) => document.getElementById(id)
  // `tried` is every name a half-finished save may have left behind, so trying again tidies them up.
  let old = null, tried = [], picked = new Set(), shown = []
  const thumb = (i) => (/^https:\/\//.test(i.image || '') ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="nopic" aria-hidden="true">${esc(i.shop || 'Wishlist')}</span>`)
  const tag = (i) => (num(paid(i)) ? `<b>${esc(gbp(paid(i)))}</b>` : '<b class="none">No price</b>')

  function totalHtml(items) {
    const c = cost(items), gone = c.missing.length
    return `<p class="total"><span>${gone && c.known ? 'Total so far' : 'Total'}</span><b>${c.known ? esc(gbp(c.total)) : items.length ? 'No prices yet' : esc(gbp(0))}</b></p>${gone && c.known ? `<p class="none">Doesn't include ${esc(listed(c.missing.map((i) => i.name)))}, which ${gone === 1 ? 'has' : 'have'} no price yet.</p>` : ''}${c.anyBought && c.known ? `<p class="soft">${c.left ? `${esc(gbp(c.left))} left to buy` : gone ? 'Some of it is already bought' : 'All bought'}</p>` : ''}`
  }
  const card = (o) => `<article class="outfit"><div class="row"><h2>${esc(o.name)}</h2><button data-outfit="${esc(o.name)}" aria-label="Edit ${esc(o.name)}">Edit</button></div><div class="pieces">${o.items.map((i) => `<button class="piece" data-view="${esc(i.id)}">${thumb(i)}<span>${esc(i.name)}</span>${tag(i)}${i.bought ? '<small>Bought</small>' : ''}</button>`).join('')}</div><div>${totalHtml(o.items)}</div></article>`

  function drawTab() {
    const all = getItems(), outfits = outfitsOf(all)
    return outfits.length ? `<button class="main newoutfit" data-outfit="">Make an outfit</button>${outfits.map(card).join('')}`
      : `<div class="empty"><h2>Put an outfit together</h2><p>${all.length ? 'Pick things from your wishlist and see what they cost all together.' : 'Save a few things first, then pick the ones that go together.'}</p>${all.length ? '<button class="main" data-outfit="">Make an outfit</button>' : ''}</div>`
  }

  const chosen = () => getItems().filter((i) => picked.has(i.id))
  const showTotal = () => { $('ototal').innerHTML = totalHtml(chosen()) }
  const problem = (text) => { $('oerr').textContent = text; $('oerr').hidden = !text }

  function open(name) {
    old = name || null
    tried = old ? [old] : []
    const all = getItems()
    picked = new Set(all.filter((i) => old && inside(i).includes(old)).map((i) => i.id))
    shown = all.filter((i) => !i.bought || picked.has(i.id)).sort((a, b) => picked.has(b.id) - picked.has(a.id) || String(a.board || '').localeCompare(String(b.board || '')))
    $('ot').textContent = old ? 'Edit outfit' : 'Make an outfit'
    $('oname').value = old || ''
    $('oname').placeholder = freeName(all)
    $('odel').hidden = !old
    $('opick').innerHTML = shown.map((i) => `<button type="button" class="piece" data-pick="${esc(i.id)}" aria-pressed="${picked.has(i.id)}">${thumb(i)}<span>${esc(i.name)}</span>${tag(i)}</button>`).join('')
    problem('')
    showTotal()
    $('outfit').showModal()
    $('outfit').scrollTop = 0
  }

  /** Saves every change, then reloads once. */
  async function apply(list) {
    const done = await Promise.allSettled(list.map((c) => store.call('patch', { col: 'items', id: c.id, data: { outfits: c.outfits } })))
    await store.poll()
    const bad = done.find((d) => d.status === 'rejected')
    if (bad) throw bad.reason
  }

  $('list').addEventListener('click', (e) => { const b = e.target.closest('[data-outfit]'); if (b) open(b.dataset.outfit) })
  $('opick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]')
    if (!b) return
    const id = b.dataset.pick, on = !picked.has(id)
    on ? picked.add(id) : picked.delete(id)
    b.setAttribute('aria-pressed', on)
    problem('')
    showTotal()
  })
  $('ocancel').onclick = () => $('outfit').close()
  $('of').addEventListener('submit', async (e) => {
    e.preventDefault()
    const all = getItems(), name = $('oname').value.trim() || old || freeName(all)
    if (!chosen().length) return problem('Pick at least one thing for this outfit.')
    if (outfitsOf(all).some((o) => !tried.includes(o.name) && same(o.name, name))) return problem(`You already have an outfit called ${name}. Try another name.`)
    $('osave').disabled = true
    const ok = await write(() => apply(changes(all, tried, name, picked)))
    $('osave').disabled = false
    if (!ok) {
      tried.push(name)
      return problem("Some of that didn't save. Your picks are still here, so try again.")
    }
    $('outfit').close()
    toast(old ? 'Changes saved' : `${name} saved`)
  })
  $('odel').onclick = async () => {
    const name = old, names = tried, ids = new Set(getItems().filter((i) => inside(i).includes(name)).map((i) => i.id))
    if (!(await write(() => apply(changes(getItems(), names, name, new Set()))))) return problem("That didn't work. Try again in a moment.")
    $('outfit').close()
    toast('Outfit removed. Your things are still on your list.', () => write(() => apply(changes(getItems(), [], name, ids))))
  }
  return drawTab
}
