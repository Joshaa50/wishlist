// Each person's own way in: opening an invite, seeing or changing their code, and, on the first list, inviting people.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
/** A new private code, like abcd-efgh-jkmn-pqrs. Made on the phone, so a lost connection can't lose the list. */
export function makeCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  let s = ''
  // Bytes past the last full set of letters are skipped, so every letter is equally likely.
  while (s.length < 16) for (const b of random(32)) if (b < 256 - (256 % LETTERS.length) && s.length < 16) s += LETTERS[b % LETTERS.length]
  return s.match(/.{4}/g).join('-')
}
export const linkFor = (token, again, base) => `${new URL('./', base).href}#${again ? 'renew' : 'join'}=${token}`
export const readLink = (hash) => { const m = String(hash).match(/^#(join|renew)=([0-9a-f]{40})$/); return m && { again: m[1] === 'renew', token: m[2] } }

export function setUpPeople({ store, toast, esc, day, start, stopAlerts }) {
  const $ = (i) => document.getElementById(i)
  const get = (k) => { try { return JSON.parse(localStorage[k] || 'null') } catch { return null } }
  const put = (k, v) => { try { v ? (localStorage[k] = JSON.stringify(v)) : localStorage.removeItem(k) } catch {} }
  const copy = async (text, said) => { try { await navigator.clipboard.writeText(text); toast(said) } catch { toast('Copying is blocked here. Press and hold it instead.') } }
  const offline = "That didn't work. Check your connection and try again."

  // ---- Opening an invite
  const link = readLink(location.hash)
  addEventListener('hashchange', () => readLink(location.hash) && location.reload())
  function showJoin() {
    const had = store.code(), again = link.again
    $('gate').hidden = $('app').hidden = $('add').hidden = true
    const el = $('join')
    el.hidden = false
    el.innerHTML = `<h1>${again ? 'Get back into your wishlist' : 'Your own wishlist'}</h1>
<p>${again ? 'This gives you a new private code. Everything you saved is still there.' : 'Save things you like from any shop, and hear when the price drops. Only you can see your list in the app.'}</p>
${had ? '<p><b>This phone already has a wishlist open.</b> Carry on and it switches to the new one. The other list stays safe, and its code opens it again.</p>' : ''}
<p id="jerr" role="alert" class="drop" hidden></p>
<button class="main">${again ? 'Get my new code' : 'Start my wishlist'}</button>
${had ? '<button type="button" id="jkeep">Keep the one that is open</button>' : ''}
<p class="soft">Your list is stored online by the person who invited you, who looks after this app. They can't open it in the app, but they do run the database it is kept in. You can delete it whenever you like.</p>`
    if (had) $('jkeep').onclick = () => { history.replaceState(null, '', location.pathname); el.hidden = true; start() }
    el.onsubmit = async (e) => {
      e.preventDefault()
      const button = el.querySelector('.main'), pending = get('wlJoin')
      const code = pending?.token === link.token ? pending.code : makeCode()
      put('wlJoin', { token: link.token, code })
      button.disabled = true
      $('jerr').hidden = true
      let why = null
      try { await store.call('join', { invite: link.token, newCode: code }) } catch (x) { why = x.code }
      // The invite may have worked just before the connection dropped, so the code decides.
      if (!why || why === 'invite') try { store.setCode(code); await store.refresh(); why = null } catch (x) { store.setCode(had); why ??= x.code }
      button.disabled = false
      if (why) { $('jerr').textContent = why === 'invite' ? 'This link has been used already or is more than a week old. Ask for a new one.' : offline; $('jerr').hidden = false; return }
      put('wlJoin', null)
      history.replaceState(null, '', location.pathname)
      showCode(code)
    }
  }
  function showCode(code) {
    const el = $('join')
    el.innerHTML = `<h1>Keep this code</h1><p>It is the only way into your list on another phone, or from the Home Screen on an iPhone. Save it somewhere safe, like your notes or passwords.</p>
<p class="mycode">${esc(code)}</p><button type="button" id="jcopy">Copy my code</button><button class="main">Open my wishlist</button><p class="soft">You can see it again under Account.</p>`
    $('jcopy').onclick = () => copy(code, 'Code copied')
    el.onsubmit = (e) => { e.preventDefault(); el.hidden = true; start() }
    scrollTo(0, 0)
  }

  // ---- Account
  let list = null, shown = false, sure = '', fresh = null, busy = false
  const ask = (key, label, really) => `<button data-do="${key}">${sure === key ? really : label}</button>`
  function draw() {
    const owner = store.me?.owner
    const row = (p) => {
      const waiting = list.invites.find((i) => i.person === p.id)
      return `<li><span><b>${esc(p.name)}</b> <small>Joined ${esc(day(p.joined))}${waiting ? '. New code link not used yet' : ''}</small></span><span class="acts">${ask('renew ' + p.id, 'New code', 'Make a new code link?')}${ask('remove ' + p.id, 'Remove', 'Delete their list for good?')}</span></li>`
    }
    const people = !owner ? '' : `<section class="people"><h3>People</h3><p class="soft">Everyone gets a separate list with a separate code. You can't see theirs and they can't see yours.</p>
${fresh ? `<div class="fresh"><b>${fresh.again ? `New code link for ${esc(fresh.name)}` : `Invite for ${esc(fresh.name)}`}</b><p>Send this link only to them. It works once, within a week.</p><p class="link">${esc(fresh.url)}</p><button class="main" data-do="send">${navigator.share ? 'Send link' : 'Copy link'}</button></div>` : ''}
<form id="inv" class="paste"><input id="iname" maxlength="40" autocomplete="off" placeholder="Their name" aria-label="Name of the person to invite"><button>Invite</button></form>
${!list ? '<p class="soft">Loading…</p>' : list === 'failed' ? `<p class="soft">Can't load the names right now.</p>` : `<ul>${list.people.map(row).join('')}${list.invites.filter((i) => !i.person).map((i) => `<li><span><b>${esc(i.name)}</b> <small>Invited, link ends ${esc(day(i.ends))}</small></span><span class="acts"><button data-do="uninvite ${esc(i.id)}">Cancel invite</button></span></li>`).join('')}</ul>`}</section>`
    const typed = $('iname')?.value ?? '', focused = document.activeElement?.id === 'iname'
    $('acct').innerHTML = `<h2 id="act">Account</h2>
<div><h3>Your private code</h3><p class="soft">Opens this list on another phone and in the iPhone shortcut. Anyone who has it can see and change your list.</p><p class="mycode">${shown ? esc(store.code()) : '••••••••'}</p><div class="acts"><button data-do="show">${shown ? 'Hide' : 'Show'}</button><button data-do="copy">Copy</button></div></div>
${people}
<div class="acts">${ask('out', 'Sign out on this phone', 'Got your code? Tap to sign out')}${owner ? '' : ask('newcode', 'Change my code', 'Stop the old code everywhere?')}</div>
${owner ? '' : `<div class="acts">${ask('leave', 'Delete my wishlist', 'Delete everything for good?')}</div>`}
<button class="plain" data-do="close">Close</button>`
    if (typed) $('iname').value = typed
    if (focused) $('iname').focus()
  }
  async function load() { try { list = await store.call('people') } catch { list = 'failed' } if ($('account').open) draw() }
  async function send(name, action, data, again) {
    const { token } = await store.call(action, data)
    fresh = { name, again, url: linkFor(token, again, location.href) }
    await load()
  }
  const DO = {
    show: () => { shown = !shown },
    copy: () => copy(store.code(), 'Code copied'),
    close: () => $('account').close(),
    async send() {
      if (!navigator.share) return copy(fresh.url, 'Link copied')
      try { await navigator.share({ text: fresh.again ? 'Here is a new link to your wishlist:' : 'Here is your own wishlist:', url: fresh.url }) } catch (e) { if (e?.name !== 'AbortError') await copy(fresh.url, 'Link copied') }
    },
    renew: (id) => send(list.people.find((p) => p.id === id).name, 'renew', { id }, true),
    async uninvite(id) { await store.call('uninvite', { id }); fresh = null; await load(); toast('Invite cancelled') },
    async remove(id) { await store.call('remove', { id }); fresh = null; await load(); toast('Removed') },
    async out() { await stopAlerts(); store.setCode(''); location.reload() },
    async newcode() {
      const old = store.code(), code = makeCode()
      await store.call('newcode', { newCode: code }).catch(() => {})
      // The answer can get lost on the way back, so whichever code opens the list is the right one.
      store.setCode(code)
      try { await store.refresh() } catch (e) { if (e.code === 'code') store.setCode(old); throw e }
      shown = true
      toast('Your code has changed. Save the new one.')
    },
    async leave() { await stopAlerts(); await store.call('leave'); store.setCode(''); location.reload() },
  }
  $('acct').addEventListener('click', async (e) => {
    const key = e.target.closest('[data-do]')?.dataset.do
    if (!key || busy) return
    const [what, id] = key.split(' ')
    // Anything that can't be taken back needs a second tap.
    if (['renew', 'remove', 'out', 'newcode', 'leave'].includes(what) && sure !== key) { sure = key; return draw() }
    sure = ''
    busy = true
    try { await DO[what](id) } catch { toast(offline) } finally { busy = false }
    if ($('account').open) draw()
  })
  $('acct').addEventListener('submit', async (e) => {
    e.preventDefault()
    const name = $('iname').value.trim()
    if (!name || busy) return $('iname').focus()
    busy = true
    try { await send(name, 'invite', { name }, false); $('iname').value = '' } catch (x) { toast(x.code === 'full' ? 'That is as many people as this app is set up for.' : offline) } finally { busy = false }
    draw()
  })
  $('who').onclick = () => { shown = false; sure = ''; fresh = null; list = null; draw(); $('account').showModal(); if (store.me?.owner) load() }

  return { joining: () => !!link, showJoin }
}
