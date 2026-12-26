import { store } from './store.js'
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),num=v=>typeof v==='number'&&isFinite(v)
const gbp=n=>num(n)?new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(n):''
const day=t=>{const d=new Date(t);return isNaN(d)?'':d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
const BASE=['Gym kit','Skincare','Outfits'],SHOPS={spacenk:['Space NK','Skincare'],zara:['Zara','Outfits'],oneractive:['Oner Active','Gym kit'],gymshark:['Gymshark','Gym kit'],lululemon:['Lululemon','Gym kit'],sweatybetty:['Sweaty Betty','Gym kit'],asos:['ASOS','Outfits'],boots:['Boots','Skincare'],hm:['H&M','Outfits'],sephora:['Sephora','Skincare']}
const db=store;let codes=[],items=[],limit=null,board='All',sort='drop',editing=null,viewing=null,ready=false,tt,busy=false
try{board=localStorage.wlBoard||'All';sort=localStorage.wlSort||'drop'}catch{}
$('sort').value=sort;if(!$('sort').value)$('sort').value=sort='drop'
const keep=(k,v)=>{try{localStorage[k]=v}catch{}}
const money=s=>{const v=String(s).replace(/[£,\s]/g,'');return /^\d+(\.\d{1,2})?$/.test(v)?+v:NaN}
const link=s=>{const m=String(s).match(/https?:\/\/\S+/i);try{const u=new URL(m?m[0]:/^[\w-]+(\.[\w-]+)+\//.test(s.trim())?'https://'+s.trim():'');u.protocol='https:';return u.href}catch{return''}}
function guess(href){const u=new URL(href),h=u.hostname.replace(/^www\d?\./,'').split('.'),k=h.find(x=>SHOPS[x]);const base=h.length>2&&h[0].length<=3?h[1]:h[0]
 let bits=u.pathname.split('/').filter(Boolean).map(x=>{try{return decodeURIComponent(x)}catch{return x}}),i=bits.indexOf('products'),s=i>=0?bits[i+1]:bits.filter(x=>/[a-z]+-[a-z]+/i.test(x)).pop()
 s=(s||'').replace(/\.html?$/,'').replace(/-(p\d{6,}|M?UK\d{6,}|\d{6,})$/i,'').replace(/-(ss|aw)\d\d$/i,'').replace(/[-_]+/g,' ').trim()
 return{shop:k?SHOPS[k][0]:base[0].toUpperCase()+base.slice(1),board:k?SHOPS[k][1]:'',name:s&&s[0].toUpperCase()+s.slice(1)}}
const from=i=>num(i.savedPrice)?i.savedPrice:num(i.was)?i.was:null
const drop=i=>num(i.price)&&from(i)!=null?Math.max(0,from(i)-i.price):0
const waiting=i=>i.waitUntil&&Date.parse(i.waitUntil)>Date.now()
const waited=i=>i.waitUntil&&!waiting(i)
const boards=()=>[...new Set([...BASE,...items.map(i=>i.board).filter(Boolean)])]
const live=()=>codes.filter(c=>!c.dead&&!(c.expires&&Date.parse(c.expires)+864e5<Date.now())).sort((a,b)=>String(b.sharedAt||b.foundAt).localeCompare(String(a.sharedAt||a.foundAt)))
const spent=()=>{const n=new Date();return items.filter(i=>i.bought).reduce((a,i)=>{const d=new Date(i.bought.at);return d.getMonth()===n.getMonth()&&d.getFullYear()===n.getFullYear()&&num(i.bought.price)?a+i.bought.price:a},0)}
const stock=i=>i.sizeStock==='out'&&i.size?`${i.size} sold out`:i.stock==='out'?'Sold out':i.sizeStock==='in'&&i.size?`${i.size} in stock`:''
const pic=i=>/^https:\/\//.test(i.image||'')?`<img class="photo" src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''
const status=i=>i.bought?`Bought ${day(i.bought.at)}`:stock(i)||(waiting(i)?`Waiting until ${day(i.waitUntil)}`:'')
function draw(){
 if(!ready)return
 $('state').hidden=true;$('add').hidden=$('budget').hidden=false
 const sp=spent(),mon=new Date().toLocaleDateString('en-GB',{month:'long'})
 $('budget').innerHTML=num(limit)?`<b>${esc(gbp(Math.abs(limit-sp)))} ${sp>limit?'over':'left'}</b> for ${mon}, ${esc(gbp(sp))} of ${esc(gbp(limit))} spent<span class="bar"><i class="${sp>limit?'over':''}" style="width:${limit?Math.min(100,sp/limit*100):100}%"></i></span>`:`<u>Set a monthly budget</u>${sp?` (${esc(gbp(sp))} spent in ${mon})`:''}`
 const ns=items.filter(i=>!i.bought).flatMap(i=>[...(i.nudge?.text?[[i,i.nudge.text,'nudge']]:[]),...(waited(i)?[[i,`You waited it out. Still want ${i.name}?`,'waitUntil']]:[])])
 const nc=live().filter(c=>c.isNew).map(c=>`<div class="nudge"><button class="go" data-board="Codes">New ${esc(c.shop)} code to try: ${esc(c.code)}${c.deal?', '+esc(c.deal):''}</button><button data-seen="${esc(c.id)}" aria-label="Dismiss code ${esc(c.code)}">Got it</button></div>`).join('')
 $('nudges').innerHTML=nc+ns.map(([i,t,k])=>`<div class="nudge"><button class="go" data-view="${esc(i.id)}">${esc(t)}</button><button data-clear="${esc(i.id)}" data-k="${k}" aria-label="Dismiss: ${esc(t)}">Got it</button></div>`).join('')
 const tabs=['All',...boards(),'Codes','Bought'];if(!tabs.includes(board))board='All'
 $('chips').innerHTML=items.length||codes.length?tabs.map(b=>`<button data-board="${esc(b)}" aria-pressed="${b===board}">${esc(b)}</button>`).join(''):''
 if(board==='Codes'){$('sortrow').hidden=true;$('list').innerHTML=live().map(codeTag).join('')||'<div class="empty"><h2>No codes right now</h2><p>New ones for your shops will show up here when they are found.</p></div>'}else{
 const L=items.filter(i=>board==='Bought'?i.bought:!i.bought&&(board==='All'||i.board===board))
 const age=(a,b)=>String(b.addedAt).localeCompare(String(a.addedAt))
 L.sort((a,b)=>board==='Bought'?String(b.bought.at).localeCompare(String(a.bought.at)):sort==='new'?age(a,b):sort==='low'?(num(a.price)?a.price:1e9)-(num(b.price)?b.price:1e9):drop(b)-drop(a)||age(a,b))
 $('sortrow').hidden=!L.length;$('count').textContent=`${L.length} ${L.length===1?'thing':'things'}`
 $('list').innerHTML=L.map(i=>{const d=!i.bought&&drop(i),p=i.bought?i.bought.price:i.price;return`<button class="tag ${pic(i)?'pic':''}" data-view="${esc(i.id)}"><span><small>${esc(i.shop||'')}${i.size?', '+esc(i.size):''}</small><h3>${esc(i.name)}</h3></span><span class="foot">${num(p)?`<span class="price ${d?'low':''}">${esc(gbp(p))}</span>`:'<span class="soft">Price not checked yet</span>'}${d?`<s>${esc(gbp(from(i)))}</s><span class="drop">${esc(gbp(d))} off</span>`:''}<small>${esc(status(i))}</small></span>${pic(i)}</button>`}).join('')||`<div class="empty"><h2>${items.length?'Nothing here yet':'Seen something you like?'}</h2><p>${board==='Bought'?'Things you mark as bought will show up here.':'Copy its link from the shop, tap Save something, and paste it in. This list will show you when the price drops.'}</p></div>`}
 $('boards').innerHTML=boards().map(b=>`<option value="${esc(b)}">`).join('')
 if(viewing&&$('view').open)sheet()
}
const codeTag=c=>{const u=/^https:\/\//.test(c.url||'')?c.url:'',n=esc(c.source||'the web');return`<div class="tag"><span><small>${esc(c.shop)}${c.who?', from '+esc(c.who):''}</small><h3 class="code">${esc(c.code)}</h3><p>${esc(c.deal||'')}</p></span><small>${c.terms?esc(c.terms)+' ':''}Found on ${u?`<a href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`:n}${c.sharedAt?', shared '+esc(day(c.sharedAt)):', seen '+esc(day(c.foundAt))}. Not tested at checkout.</small><div class="acts"><button class="main" data-copy="${esc(c.code)}">Copy code</button><button data-dead="${esc(c.id)}">Didn't work</button></div></div>`}
async function codeClick(e){const c=e.target.closest('[data-copy]'),d=e.target.closest('[data-dead]'),n=e.target.closest('[data-seen]')
 if(c)try{await navigator.clipboard.writeText(c.dataset.copy);toast('Code copied')}catch{toast('Copying is blocked here. Press and hold the code instead.')}
 if(n)write(()=>db.doc('codes/'+n.dataset.seen).update({isNew:false}))
 if(d){const r=db.doc('codes/'+d.dataset.dead);if(await write(()=>r.update({dead:true,isNew:false})))toast('Code hidden',()=>write(()=>r.update({dead:false})))}}
function sheet(){const i=items.find(x=>x.id===viewing);if(!i)return $('view').close()
 const h=(Array.isArray(i.history)?i.history:[]).filter(x=>num(x.p)).slice(-8),mx=Math.max(...h.map(x=>x.p),1),u=/^https:\/\//.test(i.url||'')?i.url:'',d=!i.bought&&drop(i)
 $('sheet').innerHTML=`<div><small class="soft">${esc(i.shop||'')}${i.board?', '+esc(i.board):''}</small><h2>${esc(i.name)}</h2></div>${pic(i)}<p class="foot">${num(i.price)?`<span class="price ${d?'low':''}">${esc(gbp(i.price))}</span>`:'<span>Price not checked yet</span>'}${d?`<s>${esc(gbp(from(i)))}</s><span class="drop">${esc(gbp(d))} off</span>`:''}</p>${status(i)||i.size?`<p>${esc(status(i)||'Your size: '+i.size)}</p>`:''}${u?`<a class="shop" href="${esc(u)}" target="_blank" rel="noopener">See it at ${esc(i.shop||'the shop')}</a>`:''}${h.length?`<div><h3 style="margin-bottom:10px">Price history</h3><ul class="hist">${h.map(x=>`<li><span>${esc(day(x.d))}</span><i style="width:${Math.max(3,x.p/mx*100)}%"></i><b>${esc(gbp(x.p))}</b></li>`).join('')}</ul></div>`:''}${!i.bought&&live().some(c=>c.shop===i.shop)?`<h3>Codes to try</h3>${live().filter(c=>c.shop===i.shop).map(codeTag).join('')}`:''}<p class="soft">${i.checkNote?esc(i.checkNote)+' ':''}${i.checkedAt?'Last checked '+esc(day(i.checkedAt))+'.':u?'Waiting for its first price check.':'Add a shop link to get price checks.'}</p><div class="acts">${i.bought?'<button data-act="unbuy">Move back to wishlist</button>':'<button class="main" data-act="buy">I bought it</button><button data-act="edit">Edit</button>'}<button data-act="del">Remove</button></div><button class="plain" data-act="close">Close</button>`}
function toast(t,undo){clearTimeout(tt);$('toast').innerHTML=`<span>${esc(t)}</span>${undo?'<button>Undo</button>':''}`;$('toast').hidden=false;if(undo)$('toast').querySelector('button').onclick=()=>{$('toast').hidden=true;undo()};tt=setTimeout(()=>$('toast').hidden=true,7000)}
const fail=e=>e?.code==='invalid_argument'?"That didn't save. Close the app and open it again.":e?.code==='quota_exceeded'?'The list is full. Remove a few things first.':"That didn't save. Check your connection and try again."
async function write(fn){if(busy)return false;busy=true;try{await fn();return true}catch(e){toast(fail(e));return false}finally{busy=false}}
const ref=id=>db.doc('items/'+id),strip=({id,...r})=>JSON.parse(JSON.stringify(r))
function openEdit(i){look++;seen=null;$('found').hidden=true;editing=i?.id||null;$('et').textContent=i?'Edit item':'Save something';$('url').value=i?.url||'';$('name').value=i?.name||'';$('price').value=num(i?.price)?i.price.toFixed(2):'';$('size').value=i?.size||'';$('board').value=i?.board||(BASE.includes(board)?board:'');const k=$('wait').querySelector('[value=keep]');k.hidden=!i?.waitUntil;$('wait').value=i?.waitUntil?'keep':'0';$('err').hidden=true;$('edit').showModal();$(i?'name':'url').focus()}
let seen=null,look=0
$('url').addEventListener('input',async()=>{const h=link($('url').value),n=++look;seen=null;$('found').hidden=true;if(!h)return;const g=guess(h);if(!$('name').value)$('name').value=g.name;if(!$('board').value)$('board').value=g.board
 $('found').hidden=false;$('found').textContent='Looking up the price…'
 let r;try{r=await store.call('preview',{url:h})}catch{r={note:"Couldn't look it up just now. You can still save it."}}
 if(n!==look||!$('edit').open)return
 if(r.found){seen={url:h,image:r.found.image};if($('name').value===g.name)$('name').value=r.found.name;if(!$('price').value)$('price').value=r.found.price.toFixed(2)}
 $('found').textContent=r.found?`Found it at ${gbp(r.found.price)}.`:r.note+' Type the price in yourself.'})
$('f').addEventListener('submit',async e=>{e.preventDefault();const bad=(t,x)=>{$('err').textContent=t;$('err').hidden=false;$(x).focus()}
 const raw=$('url').value.trim(),url=raw?link(raw):'';if(raw&&!url)return bad("That link doesn't look right. Copy it from the shop's page again.",'url')
 const name=$('name').value.trim();if(!name)return bad('Give it a name so you can spot it later.','name')
 const ps=$('price').value.trim(),p=ps?money(ps):null;if(Number.isNaN(p))return bad('Write the price as a number, like 48.00.','price')
 const old=items.find(x=>x.id===editing),now=new Date().toISOString(),w=$('wait').value
 const o={name,url,shop:url?guess(url).shop:old?.shop||'',board:$('board').value.trim(),size:$('size').value.trim(),waitUntil:w==='keep'?old?.waitUntil||null:+w?new Date(Date.now()+w*864e5).toISOString():null}
 if(!old||p!==old.price){o.price=p;if(p!=null){o.history=[...(old?.history||[]),{d:now,p}].slice(-90);if(!num(old?.savedPrice))o.savedPrice=p}}
 if(old&&url!==old.url)Object.assign(o,{checkedAt:null,checkNote:null,stock:null,sizeStock:null,nudge:null,was:null,savedPrice:p,history:p!=null?[{d:now,p}]:[]});else if(old&&o.size!==old.size)o.sizeStock=null
 if(seen?.url===url)o.image=seen.image;else if(old&&url!==old.url)o.image=null
 const target=old?ref(old.id):db.collection('items').doc()
 $('save').disabled=true
 const ok=await write(()=>old?target.update(o):target.set({...o,addedAt:now}));$('save').disabled=false
 if(ok){$('edit').close();toast(old?'Changes saved':'Saved to your wishlist');if(url)store.call('check',{id:target.id}).then(()=>store.poll(),()=>{})}else bad("That didn't save. Your details are still here, so try again.",'save')})
$('cancel').onclick=()=>$('edit').close();$('mcancel').onclick=()=>$('money').close();$('add').onclick=()=>openEdit()
$('budget').onclick=()=>{$('limit').value=num(limit)?limit:'';$('merr').hidden=true;$('money').showModal()}
$('mf').addEventListener('submit',async e=>{e.preventDefault();const s=$('limit').value.trim(),v=s?money(s):null;if(Number.isNaN(v)){$('merr').textContent='Write the amount as a number, like 150.';$('merr').hidden=false;return}if(await write(()=>db.doc('settings/main').set({limit:v})))$('money').close()})
$('sort').onchange=()=>{sort=$('sort').value;keep('wlSort',sort);draw()}
document.querySelector('main').addEventListener('click',e=>{codeClick(e);const b=e.target.closest('[data-board]'),v=e.target.closest('[data-view]'),c=e.target.closest('[data-clear]');if(v){viewing=v.dataset.view;sheet();$('view').showModal()}if(b){board=b.dataset.board;keep('wlBoard',board);draw()}if(c)write(()=>ref(c.dataset.clear).update({[c.dataset.k]:null}))})
$('sheet').addEventListener('click',async e=>{codeClick(e);const a=e.target.closest('[data-act]')?.dataset.act,i=items.find(x=>x.id===viewing);if(!a)return;if(a==='close')return $('view').close();if(!i)return
 if(a==='edit'){$('view').close();return openEdit(i)}
 if(a==='buy'&&await write(()=>ref(i.id).update({bought:{at:new Date().toISOString(),price:num(i.price)?i.price:null}}))){$('view').close();toast(num(i.price)?`${gbp(i.price)} added to this month`:'Marked as bought. It had no price, so the budget has not changed.',()=>write(()=>ref(i.id).update({bought:null})))}
 if(a==='unbuy'&&await write(()=>ref(i.id).update({bought:null})))$('view').close()
 if(a==='del'){const b=strip(i);if(await write(()=>ref(i.id).delete())){$('view').close();toast('Removed',()=>write(()=>ref(i.id).set(b)))}}})
$('view').addEventListener('close',()=>viewing=null)
$('gate').addEventListener('submit',async e=>{e.preventDefault();store.setCode($('code').value);$('gerr').hidden=true
 try{await store.refresh()}catch(x){store.setCode('');$('gerr').textContent=x.code==='code'?"That code isn't right. Check it and try again.":"Can't reach your list right now. Check your connection and try again.";$('gerr').hidden=false;return}
 start()})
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
 if(begun)return store.poll();begun=true
 store.onChange(s=>{items=s.items;codes=s.codes;limit=s.limit;ready=true;draw()},e=>{if(e.code==='code'){store.setCode('');return gate()}if(!ready){$('state').hidden=false;$('state').textContent="Can't reach your list right now. It will appear when the connection is back."}})
}
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
const given=location.hash.match(/^#code=([\w-]+)$/);if(given){store.setCode(given[1]);history.replaceState(null,'',location.pathname)}
store.hasCode()?start():gate()
