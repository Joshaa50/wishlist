// Signing up, signing in, and the Account window.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
/** A new backup code, like abcd-efgh-jkmn-pqrs. Made on the phone, so a lost connection can't lose it. */
export function makeCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  let s = ''
  // Bytes past the last full set of letters are skipped, so every letter is equally likely.
  while (s.length < 16) for (const b of random(32)) if (b < 256 - (256 % LETTERS.length) && s.length < 16) s += LETTERS[b % LETTERS.length]
  return s.match(/.{4}/g).join('-')
}

const SAY = {
  username: 'Usernames are 3 to 20 letters or numbers. Dots, dashes and underscores can go in the middle.',
  password: "That password is too easy to guess. Use at least 8 characters, and don't include your username.",
  taken: 'Somebody already has that username. Try another one.',
  closed: 'No more people can join right now. Try again tomorrow.',
  wait: 'Too many tries. Wait a while, then try again.',
  unavailable: "Can't connect right now. Check your connection and try again.",
}

export function setUpPeople({ store, toast, esc, start, stopAlerts }) {
  const $ = (i) => document.getElementById(i)
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Code copied') } catch { toast('Copying is blocked here. Press and hold the code instead.') } }
  const user = (value = '') => `<label for="user">Username<input id="user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" value="${esc(value)}"></label>`
  const pass = (id, label, kind) => `<label for="${id}">${label}<span class="paste"><input id="${id}" name="${id}" type="password" autocomplete="${kind}" maxlength="200"><button type="button" data-peek="${id}" aria-label="Show password">Show</button></span></label>`
  const peek = (e) => { const b = e.target.closest('[data-peek]'); if (!b) return; const i = $(b.dataset.peek), hide = i.type === 'text'; i.type = hide ? 'password' : 'text'; b.textContent = hide ? 'Show' : 'Hide'; b.setAttribute('aria-label', hide ? 'Show password' : 'Hide password') }

  // ---- Getting in
  const FORMS = {
    up: { title: 'Make your wishlist', text: 'Save things you like from any shop, and hear when the price drops.', go: 'Create account', body: () => user() + pass('pass', 'Password <small>At least 8 characters</small>', 'new-password'), links: [['in', 'I already have an account']], foot: "The app never shows your list to anyone else, but whoever runs the app can reach the database it is kept in. Your password is stored scrambled, so they can't read it. You can delete your account whenever you like." },
    in: { title: 'Wishlist', text: 'Sign in to open your list. You only need to do this once on each phone.', go: 'Sign in', body: (u) => user(u) + pass('pass', 'Password', 'current-password'), links: [['up', 'New here? Create an account', 1], ['back', 'Forgot your password?'], ['code', 'Use a private code']], wrong: "That username and password don't match. Check them and try again." },
    back: { title: 'Set a new password', text: 'You need the backup code you got when you signed up. Other phones will be signed out.', go: 'Save and open my list', body: (u) => `${user(u)}<label for="backup">Backup code<input id="backup" autocomplete="off" autocapitalize="none" spellcheck="false"></label>${pass('pass', 'New password <small>At least 8 characters</small>', 'new-password')}`, links: [['in', 'Back to signing in']], wrong: "That username and backup code don't match. Check them and try again." },
    code: { title: 'Wishlist', text: 'Enter the private code for your list.', go: 'Open my list', body: () => '<label for="code">Private code<input id="code" autocomplete="off" autocapitalize="none" spellcheck="false"></label>', links: [['in', 'Sign in with a username']], wrong: "That code isn't right. If it is a backup code, go back and tap Forgot your password." },
  }
  let mode = 'in', going = false, backup = ''
  function gate(next = 'in') {
    mode = next
    const f = FORMS[mode], typed = $('user')?.value ?? ''
    $('gate').hidden = false
    $('gate').innerHTML = `<h1>${f.title}</h1><p>${f.text}</p>${f.body(typed)}<p id="gerr" role="alert" class="drop" hidden></p><button class="main">${f.go}</button><div class="links">${f.links.map(([to, label, big]) => `<button type="button" class="${big ? 'big' : 'plain'}" data-to="${to}">${label}</button>`).join('')}</div>${f.foot ? `<p class="soft">${f.foot}</p>` : ''}`
    scrollTo(0, 0)
  }
  $('gate').addEventListener('click', (e) => { peek(e); const to = e.target.closest('[data-to]')?.dataset.to; if (to && !going) gate(to) })
  async function submit() {
    const username = $('user')?.value.trim(), password = $('pass')?.value
    if (mode === 'code') { store.setCode($('code').value); return await store.refresh() }
    const signIn = async (action, more = {}) => { store.setCode((await store.call(action, { username, password, ...more })).token); await store.refresh() }
    if (mode === 'in') return await signIn('login')
    if (mode === 'back') return await signIn('reset', { backup: $('backup').value })
    // Kept for a second try, in case the account was made just before the connection dropped.
    const again = !!backup
    backup ||= makeCode()
    try { await signIn('signup', { backup }) } catch (x) {
      if (x.code !== 'taken' || !again) { if (x.code !== 'unavailable') backup = ''; throw x }
      await signIn('login').catch((y) => { if (y.code === 'login') { backup = ''; throw x } throw y })
    }
  }
  $('gate').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (going) return
    if (mode === 'done') return start()
    going = true
    const button = $('gate').querySelector('.main')
    button.disabled = true
    $('gerr').hidden = true
    try {
      await submit()
      if (mode === 'up') showBackup()
      else start()
    } catch (x) {
      store.setCode('')
      $('gerr').textContent = (['code', 'login'].includes(x.code) && FORMS[mode].wrong) || SAY[x.code] || SAY.unavailable
      $('gerr').hidden = false
    }
    button.disabled = going = false
  })
  function showBackup() {
    mode = 'done'
    const code = backup
    backup = ''
    $('gate').innerHTML = `<h1>Save your backup code</h1><p>If you forget your password, this is the only way back in. There is no email reset. Keep it in your notes or with your passwords.</p><p class="mycode">${esc(code)}</p><button type="button" id="bcopy">Copy code</button><button class="main">I've saved it, open my list</button><p class="soft">It also sets up sharing from shops on an iPhone. You can make a new one under Account, the person icon at the top.</p>`
    $('bcopy').onclick = () => copy(code)
    scrollTo(0, 0)
  }

  // ---- Account
  let sure = '', made = '', changing = false, shown = false, busy = false
  const ask = (key, label, really) => `<button data-do="${key}">${sure === key ? really : label}</button>`
  function draw() {
    const { owner, username } = store.me ?? {}, byCode = !/^[0-9a-f]{64}$/.test(store.code())
    const login = changing
      ? `<form id="pwf" novalidate>${username ? `<input hidden autocomplete="username" value="${esc(username)}">` + pass('current', 'Current password', 'current-password') : user()}${pass('pass', `${username ? 'New password' : 'Password'} <small>At least 8 characters</small>`, 'new-password')}<p id="perr" role="alert" class="drop" hidden></p><button class="main">Save</button></form>`
      : `<button data-do="change">${username ? 'Change password' : 'Add a username and password'}</button>`
    $('acct').innerHTML = `<div class="acctpart"><h3>${username ? `Signed in as ${esc(username)}` : 'Username and password'}</h3>${username ? '' : '<p class="soft">Add these to sign in without the private code. The code carries on working.</p>'}${login}</div>
${owner ? (byCode ? `<div class="acctpart"><h3>Your private code</h3><p class="soft">Opens this list on another phone and in the iPhone shortcut. Anyone who has it can see and change your list.</p><p class="mycode">${shown ? esc(store.code()) : '••••••••'}</p><div class="acts"><button data-do="show">${shown ? 'Hide' : 'Show'}</button><button data-do="copy">Copy</button></div></div>` : '')
    : `<div class="acctpart"><h3>Backup code</h3><p class="soft">Gets you back in if you forget your password, and sets up the iPhone shortcut.</p>${made ? `<p class="mycode">${esc(made)}</p><button data-do="copy">Copy</button><p class="soft">Save it now. It isn't shown again.</p>` : ask('newcode', 'Make a new backup code', 'Stop the old one working?')}</div>`}
<div class="acctpart"><h3>Tell a friend</h3><p class="soft">Anyone can make their own wishlist. They can't see yours.</p><button data-do="tell">${navigator.share ? 'Share the app' : 'Copy the link'}</button></div>
<div class="acts">${ask('out', 'Sign out on this phone', byCode ? 'Got your code? Tap to sign out' : 'Tap again to sign out')}${owner ? '' : ask('leave', 'Delete my account', 'Delete everything for good?')}</div>`
  }
  const bye = () => { store.setCode(''); location.reload() }
  const DO = {
    show: () => { shown = !shown },
    change: () => { changing = true },
    copy: () => copy(made || store.code()),
    async tell() {
      const url = new URL('./', location.href).href
      try { navigator.share ? await navigator.share({ text: 'Make your own wishlist:', url }) : (await navigator.clipboard.writeText(url), toast('Link copied')) } catch (e) { if (e?.name !== 'AbortError') toast(`The link is ${url}`) }
    },
    async newcode() { const code = makeCode(); await store.call('newcode', { newCode: code }); made = code },
    async out() { await stopAlerts(); await store.call('signout').catch(() => {}); bye() },
    async leave() { await store.call('leave'); await stopAlerts(); bye() },
  }
  $('acct').addEventListener('click', async (e) => {
    peek(e)
    const what = e.target.closest('[data-do]')?.dataset.do
    if (!what || busy) return
    // Anything that can't be taken back needs a second tap.
    if (['out', 'newcode', 'leave'].includes(what) && sure !== what) { sure = what; return draw() }
    sure = ''
    busy = true
    try { await DO[what]() } catch { toast(SAY.unavailable) } finally { busy = false }
    if ($('account').open && what !== 'copy' && what !== 'tell') draw()
    if (what === 'change') $(store.me?.username ? 'current' : 'user').focus()
  })
  $('acct').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (busy) return
    busy = true
    $('perr').hidden = true
    try {
      const had = store.me?.username
      await store.call('account', { username: $('user')?.value, current: $('current')?.value, password: $('pass').value })
      await store.refresh().catch(() => {})
      changing = false
      draw()
      toast(had ? 'Password changed. Other phones are signed out.' : 'Saved. You can sign in with these on any phone.')
    } catch (x) {
      $('perr').textContent = x.code === 'login' ? "That isn't your current password." : SAY[x.code] ?? SAY.unavailable
      $('perr').hidden = false
    } finally { busy = false }
  })
  $('who').onclick = () => { shown = changing = false; sure = made = ''; draw(); $('account').showModal() }

  return { gate: () => gate() }
}
