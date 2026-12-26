import { API, store } from './store.js'
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),num=v=>typeof v==='number'&&isFinite(v)
const gbp=n=>num(n)?new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(n):''
const day=t=>{const d=new Date(t);return isNaN(d)?'':d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
const BASE=['Gym kit','Skincare','Outfits']
const db=store;let codes=[],items=[],limit=null,board='All',sort='drop',editing=null,viewing=null,ready=false,tt,busy=false
try{board=localStorage.wlBoard||'All';sort=localStorage.wlSort||'drop'}catch{}
$('sort').value=sort;if(!$('sort').value)$('sort').value=sort='drop'
const keep=(k,v)=>{try{localStorage[k]=v}catch{}}
const money=s=>{const v=String(s).replace(/[£,\s]/g,'');return /^\d+(\.\d{1,2})?$/.test(v)?+v:NaN}
const link=s=>{const m=String(s).match(/https?:\/\/\S+/i);try{const u=new URL(m?m[0]:/^[\w-]+(\.[\w-]+)+\//.test(s.trim())?'https://'+s.trim():'');u.protocol='https:';return u.href}catch{return''}}
const from=i=>num(i.savedPrice)?i.savedPrice:num(i.was)?i.was:null
const drop=i=>num(i.price)&&from(i)!=null?Math.max(0,from(i)-i.price):0
// The full price: the shop's own, or the price when it was saved if that was higher.
const full=i=>num(i.price)?Math.max(i.price,num(i.original)?i.original:from(i)??0):null
const off=i=>num(i.price)?full(i)-i.price:0
const prices=i=>{const d=off(i);return`<span class="pair"><small>Original price</small>${d?`<s>${esc(gbp(full(i)))}</s>`:`<b>${esc(gbp(i.price))}</b>`}</span><span class="pair"><small>${d?'Sale price':'Current price'}</small><span class="price ${d?'low':''}">${esc(gbp(i.price))}</span></span>${d?`<span class="drop wide">${esc(gbp(d))} off</span>`:''}`}
const waiting=i=>i.waitUntil&&Date.parse(i.waitUntil)>Date.now()
const waited=i=>i.waitUntil&&!waiting(i)
const boards=()=>[...new Set([...BASE,...items.map(i=>i.board).filter(Boolean)])]
const live=()=>codes.filter(c=>!c.dead&&!(c.expires&&Date.parse(c.expires)+864e5<Date.now())).sort((a,b)=>String(b.sharedAt||b.foundAt).localeCompare(String(a.sharedAt||a.foundAt)))
const spent=()=>{const n=new Date();return items.filter(i=>i.bought).reduce((a,i)=>{const d=new Date(i.bought.at);return d.getMonth()===n.getMonth()&&d.getFullYear()===n.getFullYear()&&num(i.bought.price)?a+i.bought.price:a},0)}
const stock=i=>i.sizeStock==='out'&&i.size?`${i.size} sold out`:i.stock==='out'?'Sold out':i.sizeStock==='in'&&i.size?`${i.size} in stock`:''
const when=t=>{const d=new Date(t),n=new Date();if(isNaN(d))return'';const time=d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});return d.toDateString()===n.toDateString()?`today at ${time}`:`${day(t)} at ${time}`}
// Says how fresh the price is: read from the shop, or typed in by hand.
const fresh=i=>i.checkedAt?`${i.checkNote?'Last checked':'Checked'} ${when(i.checkedAt)}`:num(i.price)?'Price you typed in':''
const pic=i=>/^https:\/\//.test(i.image||'')?`<img class="photo" src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''
const status=i=>i.bought?`Bought ${day(i.bought.at)}`:stock(i)||(waiting(i)?`Waiting until ${day(i.waitUntil)}`:'')
function draw(){
 if(!ready)return
 $('state').hidden=true;$('add').hidden=$('budget').hidden=false
 const sp=spent(),mon=new Date().toLocaleDateString('en-GB',{month:'long'})
 $('budget').innerHTML=num(limit)?`<b>${esc(gbp(Math.abs(limit-sp)))} ${sp>limit?'over':'left'}</b> for ${mon}, ${esc(gbp(sp))} of ${esc(gbp(limit))} spent<span class="bar"><i class="${sp>limit?'over':''}" style="width:${limit?Math.min(100,sp/limit*100):100}%"></i></span>`:`<u>Set a monthly budget</u>${sp?` (${esc(gbp(sp))} spent in ${mon})`:''}`
 const ns=items.filter(i=>!i.bought).flatMap(i=>[...(i.nudge?.text?[[i,i.nudge.text,'nudge']]:[]),...(waited(i)?[[i,`You waited it out. Still want ${i.name}?`,'waitUntil']]:[])])
 const nc=live().filter(c=>c.isNew).map(c=>`<div class="nudge"><button class="go" data-board="Codes">New ${esc(c.shop)} code to try: ${esc(c.code)}${c.deal?', '+esc(c.deal):''}</button><button data-seen="${esc(c.id)}" aria-label="Dismiss code ${esc(c.code)}">Got it</button></div>`).join('')
 const open=items.filter(i=>!i.bought),cut=open.reduce((a,i)=>a+drop(i),0);$('saving').hidden=!cut;$('saving').innerHTML=`<b>${esc(gbp(cut))}</b>off your wishlist since you saved it`
 $('refresh').hidden=board==='Codes'||board==='Bought'||!open.some(i=>i.url)
 $('nudges').innerHTML=nc+ns.map(([i,t,k])=>`<div class="nudge"><button class="go" data-view="${esc(i.id)}">${esc(t)}</button><button data-clear="${esc(i.id)}" data-k="${k}" aria-label="Dismiss: ${esc(t)}">Got it</button></div>`).join('')
 const tabs=['All',...boards(),'Codes','Bought'];if(!tabs.includes(board))board='All'
 $('chips').innerHTML=items.length||codes.length?tabs.map(b=>`<button data-board="${esc(b)}" aria-pressed="${b===board}">${esc(b)}</button>`).join(''):''
 if(board==='Codes'){$('sortrow').hidden=true;$('list').innerHTML=live().map(codeTag).join('')||'<div class="empty"><h2>No codes right now</h2><p>New ones for your shops will show up here when they are found.</p></div>'}else{
 const L=items.filter(i=>board==='Bought'?i.bought:!i.bought&&(board==='All'||i.board===board))
 const age=(a,b)=>String(b.addedAt).localeCompare(String(a.addedAt))
 L.sort((a,b)=>board==='Bought'?String(b.bought.at).localeCompare(String(a.bought.at)):sort==='new'?age(a,b):sort==='low'?(num(a.price)?a.price:1e9)-(num(b.price)?b.price:1e9):off(b)-off(a)||age(a,b))
 $('sortrow').hidden=!L.length;$('count').textContent=`${L.length} ${L.length===1?'thing':'things'}`
 $('list').innerHTML=L.map(tagHtml).join('')||`<div class="empty"><h2>${items.length?'Nothing here yet':'Seen something you like?'}</h2><p>${board==='Bought'?'Things you mark as bought will show up here.':'Copy its link from the shop, tap Save something, and paste it. The name, price and photo fill themselves in.'}</p></div>`}
 $('boards').innerHTML=boards().map(b=>`<option value="${esc(b)}">`).join('')
 if(viewing&&$('view').open)sheet()
}
const codeTag=c=>{const u=/^https:\/\//.test(c.url||'')?c.url:'',n=esc(c.source||'the web');return`<div class="ticket"><span><small>${esc(c.shop)}${c.who?', from '+esc(c.who):''}</small><h3 class="code">${esc(c.code)}</h3><p>${esc(c.deal||'')}</p></span><small>${c.terms?esc(c.terms)+' ':''}Found on ${u?`<a href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`:n}${c.sharedAt?', shared '+esc(day(c.sharedAt)):', seen '+esc(day(c.foundAt))}. Not tested at checkout.</small><div class="acts"><button class="main" data-copy="${esc(c.code)}">Copy code</button><button data-dead="${esc(c.id)}">Didn't work</button></div></div>`}
async function codeClick(e){const c=e.target.closest('[data-copy]'),d=e.target.closest('[data-dead]'),n=e.target.closest('[data-seen]')
 if(c)try{await navigator.clipboard.writeText(c.dataset.copy);toast('Code copied')}catch{toast('Copying is blocked here. Press and hold the code instead.')}
 if(n)write(()=>db.doc('codes/'+n.dataset.seen).update({isNew:false}))
 if(d){const r=db.doc('codes/'+d.dataset.dead);if(await write(()=>r.update({dead:true,isNew:false})))toast('Code hidden',()=>write(()=>r.update({dead:false})))}}
let checking=null,busyIds=new Set()
// Lowest price seen, once the price has actually moved.
const lowest=i=>{const h=(Array.isArray(i.history)?i.history:[]).map(x=>x.p).filter(num);return h.length>1&&num(i.price)&&i.price<=Math.min(...h)&&i.price<Math.max(...h)}
function tagHtml(i){
 return`<div class="hang"><button class="swing ${busyIds.has(i.id)?'busy':''}" data-view="${esc(i.id)}">${!i.bought&&lowest(i)?'<span class="stamp">Lowest yet</span>':''}<span class="face">${pic(i)||`<span class="blank" aria-hidden="true">${esc(i.shop||'Wishlist')}</span>`}<span><small>${esc(i.shop||'')}${i.size?', '+esc(i.size):''}</small><h3>${esc(i.name)}</h3></span><span class="foot">${i.bought?`<small class="wide">You paid</small>${num(i.bought.price)?`<span class="price">${esc(gbp(i.bought.price))}</span>`:'<span class="soft">No price saved</span>'}`:num(i.price)?prices(i):`<small class="wide">Current price</small><span class="soft">${i.checkNote?'No price yet. Tap to add it':'Not checked yet'}</span>`}${status(i)?`<small class="wide">${esc(status(i))}</small>`:''}${i.bought?'':`<small class="wide">${esc(busyIds.has(i.id)?'Checking…':fresh(i))}</small>`}</span></span></button></div>`}
const tagOf=id=>document.querySelector(`#list [data-view="${CSS.escape(id)}"]`)
const calm=matchMedia('(prefers-reduced-motion:reduce)')
function swing(id){const t=tagOf(id);if(t){t.classList.remove('busy');t.classList.add('go')}}
/** Rolls the price on a tag from the old figure to the new one. */
function roll(id,a,b){const el=tagOf(id)?.querySelector('.price');if(!el||!num(a)||!num(b)||a===b||calm.matches)return;const t0=performance.now();const step=t=>{const k=Math.min(1,(t-t0)/900),v=a+(b-a)*(1-(1-k)**3);el.textContent=gbp(k<1?v:b);if(k<1&&el.isConnected)requestAnimationFrame(step)};requestAnimationFrame(step)}
async function updateAll(){
 const todo=items.filter(i=>!i.bought&&i.url);if(busyIds.size||!todo.length)return
 const before=new Map(todo.map(i=>[i.id,i.price])),lost=new Set();busyIds=new Set(before.keys());let done=0
 $('refresh').disabled=true;$('refresh').setAttribute('aria-busy','true');$('result').hidden=true
 const label=()=>$('rlabel').textContent=`Checking ${done} of ${todo.length}`;label();draw()
 const queue=[...todo],worker=async()=>{for(let i;i=queue.shift();){try{await store.call('check',{id:i.id})}catch{lost.add(i.id)}busyIds.delete(i.id);done++;label();swing(i.id)}}
 await Promise.all([worker(),worker(),worker()])
 let ok=true;try{await store.refresh()}catch{ok=false}
 busyIds.clear();draw()
 const now=todo.map(t=>items.find(i=>i.id===t.id)).filter(Boolean),missed=now.filter(i=>lost.has(i.id)||i.checkNote),got=now.filter(i=>!missed.includes(i)),down=got.filter(i=>num(before.get(i.id))&&i.price<before.get(i.id))
 got.forEach(i=>roll(i.id,before.get(i.id),i.price))
 $('result').textContent=!ok?"Couldn't load the new prices. Check your connection and try again.":`${got.length} of ${now.length} ${now.length===1?'price':'prices'} up to date${down.length?`, ${down.length} went down`:''}.${missed.length?` Couldn't read ${missed.map(i=>i.shop?`${i.name} (${i.shop})`:i.name).join(', ')}.`:''}`
 $('result').hidden=false;$('refresh').disabled=false;$('refresh').removeAttribute('aria-busy');$('rlabel').textContent='Update all prices'
}
$('refresh').onclick=updateAll
async function recheck(i){if(checking||!i?.url||i.bought)return;checking=i.id;sheet();try{await store.call('check',{id:i.id});await store.refresh()}catch{toast("Couldn't check just now. Showing the last price.")}checking=null;if(viewing)sheet()}
function sheet(){const i=items.find(x=>x.id===viewing);if(!i)return $('view').close()
 const h=(Array.isArray(i.history)?i.history:[]).filter(x=>num(x.p)).slice(-8),mx=Math.max(...h.map(x=>x.p),1),u=/^https:\/\//.test(i.url||'')?i.url:''
 $('sheet').innerHTML=`<div><small class="soft">${esc(i.shop||'')}${i.board?', '+esc(i.board):''}</small><h2>${esc(i.name)}</h2></div>${pic(i)}<div>${i.bought?`<p class="soft">Last price</p><p class="price">${num(i.price)?esc(gbp(i.price)):'Not known'}</p>`:num(i.price)?`<p class="foot">${prices(i)}</p>`:'<p>Price not checked yet</p>'}${i.bought?'':`<p class="soft" role="status">${checking===i.id?'Checking the shop now…':esc([fresh(i),i.checkNote].filter(Boolean).join('. '))}</p>`}${!i.bought&&!num(i.price)&&i.checkNote?'<button class="main" data-act="edit" style="margin-top:8px">Add the price</button> ':''}${u&&!i.bought?`<button data-act="check" ${checking===i.id?'disabled':''} style="margin-top:8px">Check price now</button>`:''}</div>${!i.bought&&lowest(i)?'<span class="lowest">Lowest price since you saved it</span>':''}${status(i)||i.size?`<p>${esc(status(i)||'Your size: '+i.size)}</p>`:''}${u?`<a class="shop" href="${esc(u)}" target="_blank" rel="noopener">See it at ${esc(i.shop||'the shop')}</a>`:''}${h.length?`<div><h3 style="margin-bottom:10px">Price history</h3><ul class="hist">${h.map(x=>`<li><span>${esc(day(x.d))}</span><i class="${x.p===Math.min(...h.map(y=>y.p))&&x.p<mx?'min':''}" style="width:${Math.max(3,x.p/mx*100)}%"></i><b>${esc(gbp(x.p))}</b></li>`).join('')}</ul></div>`:''}${!i.bought&&live().some(c=>c.shop===i.shop)?`<h3>Codes to try</h3>${live().filter(c=>c.shop===i.shop).map(codeTag).join('')}`:''}${!i.bought&&Array.isArray(i.sizes)&&i.sizes.length?`<div><h3>Your size or shade</h3><p class="soft">Tap one to hear when it is back in stock.</p><div class="sizes">${i.sizes.map(z=>`<button data-size="${esc(z)}" aria-pressed="${z===i.size}">${esc(z)}</button>`).join('')}</div></div>`:''}${u||i.bought?'':'<p class="soft">Add a shop link to get price checks.</p>'}<div class="acts">${i.bought?'<button data-act="unbuy">Move back to wishlist</button>':'<button class="main" data-act="buy">I bought it</button><button data-act="edit">Edit</button>'}<button data-act="del">Remove</button></div><button class="plain" data-act="close">Close</button>`}
function toast(t,undo){clearTimeout(tt);$('toast').innerHTML=`<span>${esc(t)}</span>${undo?'<button>Undo</button>':''}`;$('toast').hidden=false;if(undo)$('toast').querySelector('button').onclick=()=>{$('toast').hidden=true;undo()};tt=setTimeout(()=>$('toast').hidden=true,7000)}
const fail=e=>e?.code==='invalid_argument'?"That didn't save. Close the app and open it again.":e?.code==='quota_exceeded'?'The list is full. Remove a few things first.':"That didn't save. Check your connection and try again."
async function write(fn){if(busy)return false;busy=true;try{await fn();return true}catch(e){toast(fail(e));return false}finally{busy=false}}
const ref=id=>db.doc('items/'+id),strip=({id,...r})=>JSON.parse(JSON.stringify(r))
// Adding needs only a link. The full form is for editing, or for things with no link.
function openEdit(i,byHand){editing=i?.id||null;const full=!!i||!!byHand;$('et').textContent=i?'Edit item':'Save something';$('fields').hidden=!full;$('hand').hidden=full;$('hint').hidden=full;$('url').value=i?.url||'';$('name').value=i?.name||'';$('price').value=num(i?.price)?i.price.toFixed(2):'';$('size').value=i?.size||'';$('board').value=i?.board||'';const k=$('wait').querySelector('[value=keep]');k.hidden=!i?.waitUntil;$('wait').value=i?.waitUntil?'keep':'0';$('err').hidden=true;if(!$('edit').open)$('edit').showModal();$(full?'name':'url').focus()}
$('hand').onclick=()=>{const u=$('url').value;openEdit(null,true);$('url').value=u}
/** Saves from the link alone, then fills in the name, price and photo from the shop. */
async function addLink(url){
 $('save').disabled=$('paste').disabled=true;toast('Saving it…');let r
 const ok=await write(async()=>{r=await store.call('add',{link:url})});$('save').disabled=$('paste').disabled=false
 if(!ok){if(!$('edit').open)openEdit();$('url').value=url;$('err').textContent="That didn't save. The link is still here, so try again.";$('err').hidden=false;return}
 $('edit').close();if(!r.existing)busyIds.add(r.id);await store.poll()
 const got=()=>items.find(x=>x.id===r.id)
 if(r.existing){if(got()){viewing=r.id;sheet();if(!$('view').open)$('view').showModal()}return toast('This one is already on your list')}
 if(board!=='All'&&board!==got()?.board){board='All';keep('wlBoard',board)}draw()
 try{await store.call('check',{id:r.id})}catch{}
 busyIds.delete(r.id);await store.poll();draw();swing(r.id)
 const i=got();if(i)toast(num(i.price)?`Saved at ${gbp(i.price)}`:`Saved. ${i.shop} didn't show a price, so tap it to add one.`)
}
$('f').addEventListener('submit',async e=>{e.preventDefault();const bad=(t,x)=>{$('err').textContent=t;$('err').hidden=false;$(x).focus()}
 const raw=$('url').value.trim(),url=raw?link(raw):'';if(raw&&!url)return bad("That link doesn't look right. Copy it from the shop's page again.",'url')
 if($('fields').hidden){$('err').hidden=true;return url?addLink(url):bad('Paste the link to the thing you like.','url')}
 const name=$('name').value.trim();if(!name)return bad('Give it a name so you can spot it later.','name')
 const ps=$('price').value.trim(),p=ps?money(ps):null;if(Number.isNaN(p))return bad('Write the price as a number, like 48.00.','price')
 const old=items.find(x=>x.id===editing),now=new Date().toISOString(),w=$('wait').value
 const o={name,autoName:false,url,shop:url===(old?.url||'')?old?.shop||'':'',board:$('board').value.trim(),size:$('size').value.trim(),waitUntil:w==='keep'?old?.waitUntil||null:+w?new Date(Date.now()+w*864e5).toISOString():null}
 if(!old||p!==old.price){o.price=p;if(p!=null){o.history=[...(old?.history||[]),{d:now,p}].slice(-90);if(!num(old?.savedPrice))o.savedPrice=p}}
 if(old&&url!==old.url)Object.assign(o,{checkedAt:null,checkNote:null,stock:null,sizeStock:null,nudge:null,was:null,savedPrice:p,history:p!=null?[{d:now,p}]:[]});else if(old&&o.size!==old.size)o.sizeStock=null
 if(old&&url!==old.url)Object.assign(o,{image:null,sizes:[]})
 const target=old?ref(old.id):db.collection('items').doc()
 $('save').disabled=true
 const ok=await write(()=>old?target.update(o):target.set({...o,addedAt:now}));$('save').disabled=false
 if(ok){$('edit').close();toast(old?'Changes saved':'Saved to your wishlist');if(url)store.call('check',{id:target.id}).then(()=>store.poll(),()=>{})}else bad("That didn't save. Your details are still here, so try again.",'save')})
if(navigator.clipboard?.readText)$('paste').hidden=false
$('paste').onclick=async()=>{try{$('url').value=(await navigator.clipboard.readText()).trim();if($('fields').hidden&&link($('url').value))$('f').requestSubmit()}catch{$('url').focus()}}
$('cancel').onclick=()=>$('edit').close();$('mcancel').onclick=()=>$('money').close();$('add').onclick=()=>openEdit()
$('budget').onclick=()=>{$('limit').value=num(limit)?limit:'';$('merr').hidden=true;$('money').showModal()}
$('mf').addEventListener('submit',async e=>{e.preventDefault();const s=$('limit').value.trim(),v=s?money(s):null;if(Number.isNaN(v)){$('merr').textContent='Write the amount as a number, like 150.';$('merr').hidden=false;return}if(await write(()=>db.doc('settings/main').set({limit:v})))$('money').close()})
$('sort').onchange=()=>{sort=$('sort').value;keep('wlSort',sort);draw()}
document.querySelector('main').addEventListener('click',e=>{codeClick(e);const b=e.target.closest('[data-board]'),v=e.target.closest('[data-view]'),c=e.target.closest('[data-clear]');if(v){viewing=v.dataset.view;sheet();$('view').showModal();const i=items.find(x=>x.id===viewing);if(i&&!busyIds.has(i.id)&&!i.checkNote&&!(Date.now()-Date.parse(i.checkedAt)<36e5))recheck(i)}if(b){board=b.dataset.board;keep('wlBoard',board);draw()}if(c)write(()=>ref(c.dataset.clear).update({[c.dataset.k]:null}))})
$('sheet').addEventListener('click',async e=>{codeClick(e);const z=e.target.closest('[data-size]')?.dataset.size;if(z!=null){const it=items.find(x=>x.id===viewing);if(it&&await write(()=>ref(it.id).update({size:it.size===z?'':z,sizeStock:null})))recheck(items.find(x=>x.id===viewing));return}const a=e.target.closest('[data-act]')?.dataset.act,i=items.find(x=>x.id===viewing);if(!a)return;if(a==='close')return $('view').close();if(!i)return
 if(a==='check')return recheck(i)
 if(a==='edit'){$('view').close();return openEdit(i)}
 if(a==='buy'&&await write(()=>ref(i.id).update({bought:{at:new Date().toISOString(),price:num(i.price)?i.price:null}}))){$('view').close();toast(num(i.price)?`${gbp(i.price)} added to this month`:'Marked as bought. It had no price, so the budget has not changed.',()=>write(()=>ref(i.id).update({bought:null})))}
 if(a==='unbuy'&&await write(()=>ref(i.id).update({bought:null})))$('view').close()
 if(a==='del'){const b=strip(i);if(await write(()=>ref(i.id).delete())){$('view').close();toast('Removed',()=>write(()=>ref(i.id).set(b)))}}})
$('view').addEventListener('close',()=>viewing=null)
$('gate').addEventListener('submit',async e=>{e.preventDefault();store.setCode($('code').value);$('gerr').hidden=true
 try{await store.refresh()}catch(x){store.setCode('');$('gerr').textContent=x.code==='code'?"That code isn't right. Check it and try again.":x.code==='wait'?'Too many wrong tries. Wait an hour, then try again.':"Can't reach your list right now. Check your connection and try again.";$('gerr').hidden=false;return}
 start()})
// Sharing: Android puts the installed app in its Share menu and opens it here. An iPhone needs a shortcut, which saves through the backend.
let shared=null;{const q=new URLSearchParams(location.search);if(q.has('text')||q.has('url')||q.has('title')){shared=link([q.get('url'),q.get('text'),q.get('title')].filter(Boolean).join(' '));history.replaceState(null,'',location.pathname+location.hash)}}
function takeShared(){if(shared===null)return;const u=shared;shared=null;u?addLink(u):toast("That didn't include a link. Open the item's page and share it from there.")}
const phone=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'iphone':/Android/.test(navigator.userAgent)?'android':''
const setup=()=>{$('edit').close();showPhone(phone||'iphone');$('share').showModal()}
$('howto').onclick=$('tipgo').onclick=setup
$('tipno').onclick=()=>{keep('wlTip','no');$('tip').hidden=true}
try{$('tip').hidden=localStorage.wlTip==='no'}catch{}
// An app opened from the iPhone Home Screen can't download files itself, so this one link goes to Safari.
if(navigator.standalone)$('getit').href=new URL('./get.html',location.href).href.replace('https:','x-safari-https:')
function showPhone(p){for(const k of ['iphone','android']){$('for-'+k).hidden=k!==p;$('pick-'+k).setAttribute('aria-pressed',k===p)}}
$('share').addEventListener('click',async e=>{const p=e.target.closest('[data-phone]'),c=e.target.closest('[data-give]');if(p)showPhone(p.dataset.phone);if(c)try{await navigator.clipboard.writeText(c.dataset.give==='code'?store.code():API);c.textContent='Copied';setTimeout(()=>c.textContent='Copy '+c.dataset.give,2500)}catch{toast('Copying is blocked here.')}if(e.target.closest('#shclose'))$('share').close()})
const gate=()=>{$('app').hidden=$('add').hidden=true;$('gate').hidden=false}
async function alerts(){
 const can='serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window
 let sub=null;if(can){try{sub=await(await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()}catch{}}
 $('aon').hidden=!can||!!sub||Notification.permission==='denied';$('aoff').hidden=!sub
 $('ainfo').textContent=!can?'To get alerts on an iPhone, add this page to your Home Screen from the Share menu, then open it from there and come back here.':sub?'Alerts are on for this phone. You will hear about price drops, restocks, new codes and finished waits.':Notification.permission==='denied'?"Alerts are blocked for this site. Allow notifications in your phone's settings, then come back here.":'Get a notification for price drops, restocks, new codes and finished waits.'
}
$('more').onclick=()=>{alerts();$('alerts').showModal()};$('aclose').onclick=()=>$('alerts').close()
$('aon').onclick=async()=>{try{if(await Notification.requestPermission()==='granted'){const k=Uint8Array.from(atob(store.vapid.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));const sub=await(await navigator.serviceWorker.ready).pushManager.subscribe({userVisibleOnly:true,applicationServerKey:k});await store.call('subscribe',{sub:sub.toJSON()})}}catch{toast("Alerts didn't turn on. Try again in a moment.")}alerts()}
$('aoff').onclick=async()=>{try{const sub=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(sub){await store.call('unsubscribe',{endpoint:sub.endpoint});await sub.unsubscribe()}}catch{toast("That didn't work. Try again in a moment.")}alerts()}
let begun=false
function start(){
 $('gate').hidden=true;$('app').hidden=$('more').hidden=false
 if(begun){takeShared();return store.poll()}begun=true
 store.onChange(s=>{items=s.items;codes=s.codes;limit=s.limit;ready=true;draw()},e=>{if(e.code==='code'){store.setCode('');return gate()}if(!ready){$('state').hidden=false;$('state').textContent="Can't reach your list right now. It will appear when the connection is back."}})
 takeShared()
}
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
const given=location.hash.match(/^#code=([\w-]+)$/);if(given){store.setCode(given[1]);history.replaceState(null,'',location.pathname)}
store.hasCode()?start():gate()
