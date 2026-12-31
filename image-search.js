import {rerank}from'/visual-match.js';
const $=id=>document.getElementById(id);
const el=(type,text,cls)=>{const e=document.createElement(type);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const show=(id,flag=true)=>{$(id).hidden=!flag};
const img=(src,alt='')=>{const e=el('img');e.alt=alt;e.src=src;return e};
const params=new URLSearchParams(location.search);
let hard={},catalog=null,mode='all',strict=false,signals=[],payload=null,original=null,previewUrl='',sourceUrl='',ticket=0,task=null,blob=null,zone=[0,0,1,1],box=[0,0,1,1],pickStart=null;
const clip=(x,min,max)=>Math.min(max,Math.max(min,x));
const api='https://order.saas.cab/api/public/image-search';
let lastPrior='',round=0,shown,device=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
try{
 const cached=JSON.parse(sessionStorage.getItem('mellowVisualDevice'));
 if(cached?.id&&Date.now()-cached.at<1800000)device=cached.id;
 sessionStorage.setItem('mellowVisualDevice',JSON.stringify({id:device,at:Date.now()}));
}catch{}
const voted=new Map();
async function record(type,sku=''){
 if(!shown?.id||shown.seq>60)return false;
 try{
  const res=await fetch(api+'/feedback',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
   body:JSON.stringify({...shown,type,sku}),keepalive:true});
  return res.ok;
 }catch{return false}
}
function vote(sku){
 const wrap=el('div',null,'feedback');
 const trigger=el('button','這款像嗎？','bare');trigger.setAttribute('aria-label',sku+' 這款像嗎？');
 function thanks(){wrap.replaceChildren(el('small','已收到，謝謝你！'))}
 function choose(options){
  wrap.replaceChildren();
  for(const [type,title]of options){
   const b=el('button',title);wrap.append(b);
   b.onclick=async()=>{
    const id=shown?.id;
    for(const btn of wrap.children)btn.disabled=true;
    const ok=await record(type,sku);
    if(id!==shown?.id)return;
    if(!ok){wrap.replaceChildren(el('small','暫時無法送出'),trigger);return}
    voted.set(sku,type);
    if(type==='unlike')choose([['color','配色'],['design','圖案'],['shape','甲型'],['skip','略過']]);
    else thanks();
   };
   if(type==='skip')b.onclick=thanks;
  }
  if(options[0][0]==='color')wrap.prepend(el('small','哪裡不像？'));
 }
 trigger.onclick=()=>choose([['same','就是這款'],['similar','風格相近'],['unlike','不像']]);
 if(voted.has(sku))thanks();else wrap.append(trigger);
 return wrap;
}
$('noMatch').onclick=async e=>{
 const b=e.currentTarget,now=shown;
 b.disabled=true;const ok=await record('none');
 if(shown!==now)return;
 b.disabled=ok;b.textContent=ok?'收到回饋了，謝謝你！':'重送回饋';
};

function readHard(){
 const q=params.get('q2');
 let value;
 try{value=JSON.parse(q||'{}').hard}catch{}
 if(!value||typeof value!=='object')return;
 const list=k=>Array.isArray(value[k])?value[k].filter(t=>typeof t==='string').slice(0,12):[];
 hard={shapeIds:list('shapeIds'),categoryIds:list('categoryIds')};
 for(const k of ['priceMin','priceMax'])if(value[k]!=null&&value[k]!==''&&Number.isFinite(+value[k]))hard[k]=clip(+value[k],0,999999);
 if(hard.priceMin!=null&&hard.priceMax!=null&&hard.priceMin>hard.priceMax)[hard.priceMin,hard.priceMax]=[hard.priceMax,hard.priceMin];
 const shapes=hard.shapeIds.map(id=>{const item=catalog.items.find(p=>p.shapeIds.includes(id));return item?.shapes[item.shapeIds.indexOf(id)]||'指定甲型'});
 const cats=hard.categoryIds.map(id=>catalog.items.find(p=>p.categoryId===id)?.category||'指定分類');
 const text=[...cats,...shapes,hard.priceMin!=null?'NT$'+hard.priceMin+' 起':'',hard.priceMax!=null?'最高 NT$'+hard.priceMax:''].filter(Boolean);
 if(!text.length)return;
 $('back').href='/shop/?q2='+encodeURIComponent(q);
 $('hard').textContent='沿用篩選　'+text.join(' · ');
 const b=el('button','清除篩選','bare');b.onclick=()=>{hard={};show('hard',false);params.delete('q2');history.replaceState(null,'',location.pathname);$('back').href='/shop/';if(payload)draw()};$('hard').append(b);show('hard');
}

function clear(){
 $('file').value='';$('camera').value='';
 ++ticket;task?.abort();task=null;
 if(sourceUrl)URL.revokeObjectURL(sourceUrl);if(previewUrl)URL.revokeObjectURL(previewUrl);
 original=null;sourceUrl=previewUrl='';blob=null;payload=null;zone=[0,0,1,1];
 for(const k of ['source','preview','zoomImg'])$(k).removeAttribute('src');
 for(const k of ['session','errorBox','progress','result'])show(k,false);
 $('matches').replaceChildren();$('tags').replaceChildren();show('intro');window.scrollTo({top:0,behavior:'instant'});
}
function failure(msg){show('progress',false);show('errorBox');$('error').textContent=msg;show('retry',!!blob);$('crop').disabled=!original}
function start(){clear();show('intro',false);show('session');show('progress');$('progress').textContent='正在準備照片…';$('crop').disabled=true;return ticket}
async function read(file,seq=start()){
 try{
 if(!file||file.size>24*1024*1024)throw Error('照片太大，請選擇 24 MB 以內的照片。');
 if(file.type&&!/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(file.type))throw Error('請選一張相簿照片或 JPG、PNG、WebP 圖片。');
 if(seq!==ticket)return;
 const pic=img(URL.createObjectURL(file));sourceUrl=pic.src;await pic.decode();
 if(seq!==ticket)return;
 if(Math.min(pic.naturalWidth,pic.naturalHeight)<48)throw Error('圖片太小了，請改用清晰的照片。');
 original=pic;$('source').src=sourceUrl;$('crop').disabled=false;
 const raw=file.size<6*1024*1024&&/^image\/(jpeg|png|webp)$/.test(file.type)&&Math.max(pic.naturalWidth,pic.naturalHeight)<=1800;
 await submit(raw?file:await cropToBlob(zone),seq);
 }catch(e){if(seq===ticket)failure(e.name==='EncodingError'?'這張照片無法讀取，請改用相簿截圖或 JPG 照片。':e.message||'讀取失敗，請換一張照片。')}
}
async function cropToBlob(rect){
 const [x,y,u,v]=rect,canvas=el('canvas'),w=original.naturalWidth,h=original.naturalHeight,sw=w*(u-x),sh=h*(v-y);
 const scale=Math.min(1,1600/Math.max(sw,sh));canvas.width=Math.round(sw*scale);canvas.height=Math.round(sh*scale);
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(original,x*w,y*h,sw,sh,0,0,canvas.width,canvas.height);
 const file=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.95));canvas.width=canvas.height=0;
 if(!file)throw Error('無法處理照片，請改用截圖。');return file;
}
async function submit(file,seq,prior=""){
 lastPrior=prior;
 if(seq!==ticket)return;
 blob=file;
 if(previewUrl)URL.revokeObjectURL(previewUrl);
 $('preview').src=previewUrl=URL.createObjectURL(file);payload=null;
 show('result',false);show('errorBox',false);show('progress');$('progress').textContent='正在比對甲面、配色和圖案…';
 const abort=task=new AbortController(),timer=setTimeout(()=>abort.abort(),40000);
 const queued=setTimeout(()=>{if(ticket===seq)$('progress').textContent='正在依序辨識照片，請稍候，不用重複上傳。'},1800);
 try{
  const res=await fetch(api,{method:'POST',credentials:'omit',headers:{'Content-Type':file.type,'Idempotency-Key':device+(prior?'.'+prior:'')},body:file,signal:abort.signal});
  const data=await res.json().catch(()=>null);
  if(seq!==ticket)return;
  if(!res.ok||!data?.catalog?.items||data.catalog.items.length!==data.scores?.length)throw Error(data?.error||'服務暫時忙碌，請稍候再試。');
  catalog=data.catalog;readHard();round=0;voted.clear();
  payload=data;mode='all';strict=false;signals=data.signals.map(s=>[...s]);show('progress',false);show('result');draw();
 }catch(e){if(seq===ticket)failure(e.name==='AbortError'?'等得有點久，請重試或使用文字搜尋。':e.name==='TypeError'?'連線中斷，請重試。':e.message)}
 finally{clearTimeout(timer);clearTimeout(queued);if(task===abort)task=null}
}
for(const [button,input]of [['choose','file'],['take','camera'],['replace','file']])$(button).onclick=()=>{$(input).value='';$(input).click()};
for(const id of ['file','camera'])$(id).onchange=e=>{const f=e.target.files?.[0];if(f)read(f)};
$('retry').onclick=()=>{if(blob)submit(blob,++ticket,lastPrior)};
$('clear').onclick=clear;
$('enlarge').onclick=()=>{if(previewUrl){$('zoomImg').src=previewUrl;$('zoom').showModal()}};

document.addEventListener('paste',e=>{if(e.clipboardData?.files?.length)read(e.clipboardData.files[0])});
document.addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('over')});
document.addEventListener('dragleave',()=>$('drop').classList.remove('over'));
document.addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('over');const f=e.dataTransfer.files[0];if(f)read(f)});
function card(r,first){
 const {p}=r,a=el('article',null,'rec'),link=()=>{const b=el('a');b.href='/products/'+encodeURIComponent(p.slug)+'/';return b};
 const frame=el('div',null,'pic'),photo=link(),cover=img(p.cover,p.name);if(first){photo.className='pair';photo.append(img(previewUrl,'參考圖'))}
 photo.append(cover);frame.append(photo);
 if(p.worn){const swap=el('button','看實戴');swap.setAttribute('aria-label','切換'+p.name+'封面和實戴照');let on=false;swap.onclick=()=>{on=!on;cover.src=on?p.worn:p.cover;swap.textContent=on?'看封面':'看實戴'};frame.append(swap)}
 const info=link();info.className='info';
 const priceTag=el('strong','NT$'+p.price.toLocaleString('zh-TW'));
 if(p.price<p.basePrice) {
   priceTag.classList.add('pr-sale');
   priceTag.append(el('del','NT$'+p.basePrice.toLocaleString('zh-TW')));
   window.MellowPromotions?.observe(a,p.sku);
 }
 info.append(el('b',p.name),priceTag,el('small',p.sku+' · '+p.shapes.slice(0,2).join('／')+(p.shapes.length>2?' 等':'')));
 if(r.notes.length)info.append(el('p',r.notes.slice(0,3).join(' · ')));
 for(const link of [photo,info])link.addEventListener('click',()=>{
  window.MellowPromotions?.track?.('open',p.sku);
  record('click',p.sku);
  try{sessionStorage.setItem('mellowVisualHit',JSON.stringify({...shown,sku:p.sku,at:Date.now()}))}catch{}
 });
 a.append(frame,info);if(shown.id)a.append(vote(p.sku));return a;
}
document.addEventListener('mellow:promotions',()=>{if(catalog && payload && !$('matches').hidden) draw()});
function draw(){
 const promotions=window.MellowPromotions;
 const displayCatalog={...catalog,items:catalog.items.map(p=>{
   const base=p.basePrice??p.price;
   return {...p,basePrice:base,price:promotions?.unit(p.sku,base)??p.price};
 })};
 const matches=rerank(displayCatalog,payload,{signals,mode,strict,hard,requireAll:strict});
 shown={id:payload.id,mode,seq:++round,skus:matches.map(x=>x.p.sku)};
 record('view');show('noMatch',!!shown.id);$('noMatch').disabled=false;$('noMatch').textContent='沒有想要的款式';
 const tags=$('tags');tags.replaceChildren();
 for(const [i,[label]]of signals.entries()){const b=el('button',label);b.setAttribute('aria-label','移除'+label);b.append(el('span','×'));b.onclick=()=>{signals.splice(i,1);draw()};tags.append(b)}
 if(!signals.length)tags.append(el('small','可以加上顏色或圖案'));
 for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
 const container=$('matches');container.replaceChildren();
 if(!matches.length){container.append(el('h2','還沒找到足夠接近的款式'),el('p',payload.count<3?'這張照片的指甲不太清楚，試著靠近一點，或調整取景範圍。':strict||!$('hard').hidden?'試試放寬已選特徵或商品篩選。':'可以換一張實戴照再試一次。'));return}
 // Keep the experimental confidence label off until independently validated.
 if(matches[0].best.exact===2){
   container.append(el('h2','找到相同圖片'),el('small','左邊是參考圖，右邊是商品。請再核對價格、甲型與細節。'));
   while(matches[0]?.best.exact===2)container.append(card(matches.shift(),true));
 }
 if(matches.length){const grid=el('div',null,'choices');grid.append(...matches.map(m=>card(m,false)));container.append(el('h2','相似設計'),grid)}
}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;draw()};
for(const b of document.querySelectorAll('[data-dismiss]'))b.onclick=()=>b.closest('dialog').close();
const facets=[['color','主色'],['color','配色'],['motif','圖案'],['motif','裝飾'],['technique','工藝'],['finish','光澤'],['length','長度']];
$('filters').onclick=()=>{
 const fields=$('fields');fields.replaceChildren();const rest=[...signals];
 for(const [kind,title]of facets){
   const row=el('label',title),sel=el('select');sel.dataset.kind=kind;sel.add(new Option('不限',''));
   const options=kind==='length'?['短甲','長甲']:Object.keys(catalog.labels).filter(k=>catalog.labels[k]===kind);
   for(const v of options)sel.add(new Option(v,v));const i=rest.findIndex(s=>s[1]===kind);if(i>=0)sel.value=rest.splice(i,1)[0][0];row.append(sel);fields.append(row)
 }
 $('strict').checked=strict;$('filterDlg').showModal()
};
$('empty').onclick=()=>{for(const s of $('fields').querySelectorAll('select'))s.value='';$('strict').checked=false};
$('apply').onclick=()=>{
 const next=[];for(const s of $('fields').querySelectorAll('select'))if(s.value&&!next.some(t=>t[0]===s.value))next.push([s.value,s.dataset.kind,1,true]);
 signals=next;strict=$('strict').checked;$('filterDlg').close();draw()
};
function paint(r){
 box=r;const [x,y,a,b]=r;
 Object.assign($('box').style,{left:x*100+'%',top:y*100+'%',width:(a-x)*100+'%',height:(b-y)*100+'%'})
}
function auto(){
 const focus=payload?.count>=3?payload.box:null;
 if(!focus){paint([.1,.1,.9,.9]);return}
 const [x,y,a,b]=zone;paint(focus.map((z,i)=>i%2?y+z*(b-y):x+z*(a-x)));
}
function move(dx,dy,edge,start){
 let [x,y,a,b]=start;
 if(!edge){dx=clip(dx,-x,1-a);dy=clip(dy,-y,1-b);paint([x+dx,y+dy,a+dx,b+dy]);return}
 if(edge.includes('w'))x=clip(x+dx,0,a-.14);else a=clip(a+dx,x+.14,1);
 if(edge.includes('n'))y=clip(y+dy,0,b-.14);else b=clip(b+dy,y+.14,1);
 paint([x,y,a,b])
}
$('box').onpointerdown=e=>{e.preventDefault();pickStart={x:e.clientX,y:e.clientY,b:box,edge:e.target.dataset.edge};$('box').setPointerCapture(e.pointerId)};
$('box').onpointermove=e=>{if(!pickStart)return;const {x,y,b,edge}=pickStart;move((e.clientX-x)/$('editor').clientWidth,(e.clientY-y)/$('editor').clientHeight,edge,b)};
$('box').onlostpointercapture=$('box').onpointercancel=$('box').onpointerup=()=>{pickStart=null};
$('box').onkeydown=e=>{const d={ArrowUp:[0,-.02],ArrowDown:[0,.02],ArrowLeft:[-.02,0],ArrowRight:[.02,0]}[e.key];if(d){e.preventDefault();move(...d,null,box)}};
$('smaller').onclick=()=>{if(box[2]-box[0]>.24&&box[3]-box[1]>.24)paint(box.map((z,i)=>z+(i<2?.04:-.04)))};
$('larger').onclick=()=>paint(box.map((z,i)=>clip(z+(i<2?-.05:.05),0,1)));
$('full').onclick=()=>paint([0,0,1,1]);$('auto').onclick=auto;
$('crop').onclick=$('redo').onclick=()=>{if(!original)return;auto();$('cropDlg').showModal()};
$('confirmCrop').onclick=async()=>{
 $('cropDlg').close();zone=box;task?.abort();const t=++ticket;window.scrollTo({top:0,behavior:'instant'});
 try{await submit(await cropToBlob(zone),t,payload?.id||lastPrior)}catch(e){if(t===ticket)failure(e.message)}
};
