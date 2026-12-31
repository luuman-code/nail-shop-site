(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const node=(tag,cls='',txt='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=txt;return n};
 function button(text,fn,style=''){
   const b=node('button','care-btn '+style,text);b.type='button';b.onclick=async()=>{
     if(b.disabled)return;b.disabled=true;
     try{await fn(b)}catch(e){error(b,e.message)}finally{if(!b.dataset.waiting)b.disabled=false}
   };return b
 }
 const field=(label,ph,kind='text')=>{const i=node('input','care-input');i.setAttribute('aria-label',label);i.placeholder=ph;i.type=kind;return i};
 const line=(v='')=>node('p','care-note',v);
 const msg=()=>{const n=node('div','care-error');n.setAttribute('role','status');return n};
 function error(b,s){
   const host=b.closest('.care-card, .care-modal, .care-panel')||b.parentElement;
   let p=host.querySelector('.care-error');if(!p){p=msg();host.append(p)}
   p.textContent=s;p.scrollIntoView({block:'nearest'});
 }
 const endpoint=String(window.MELLOW_API_BASE||document.querySelector('meta[name="mellow-api"]')?.content||location.origin).replace(/\/+$/,'');
 async function api(action,body={},owner=false){
   const r=await fetch(owner?'/api/notifications/care':endpoint+'/api/public/order-care',{method:'POST',credentials:'include',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json','X-Warehouse':'1'},body:JSON.stringify({...body,action}),signal:AbortSignal.timeout(20000)});
   const v=await r.json().catch(()=>({}));
   if(!r.ok)throw Error(v.error||'請稍後重試。');
   return v
 }
 const seller=(a,b)=>api(a,b,true);
 const purposes={restore:'取回訂單',cancel:'申請取消',refund:'申請退款',revoke:'移除其他裝置'};
 function select(options){
   const sel=node('select','care-input');for(const [k,v] of Object.entries(options))sel.add(new Option(v,k));return sel;
 }
 const fmt=t=>new Date(t).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Taipei'});
 const btnRow=(...args)=>{const p=node('div','care-row');p.append(...args);return p};
 function otp(panel,details,verified){
   const pin=field('驗證碼','輸入 6 位驗證碼','text');pin.maxLength=8;pin.autocomplete='one-time-code';pin.inputMode='numeric';
   const tip=line(),notice=msg();
   const send=button('寄送驗證碼',async b=>{
     notice.textContent='';const d=details();if(!d)return;
     b.textContent='寄送中…';
     try{
       const result=await api('send',d);
       tip.textContent=d.purpose==='restore'?'若編號及已驗證信箱相符，你將收到驗證碼。':'請查看信箱，驗證碼 10 分鐘內有效。';
       pin.focus();let n=result.wait;
       b.dataset.waiting='1';b.textContent=n+' 秒後重寄';
       const timer=setInterval(()=>{n--;b.textContent=n+' 秒後重寄';if(n<=0||!b.isConnected){clearInterval(timer);delete b.dataset.waiting;b.disabled=false;b.textContent='重寄驗證碼'}},1000);
     }catch(e){b.textContent='重新寄送';throw e}
   });
   const check=button('完成驗證',async()=>{
     notice.textContent='';const d=details();if(!d)return;
     if(!/^\d{6,8}$/.test(pin.value.trim())){pin.focus();throw Error('請輸入完整驗證碼。')}
     await api('verify',{...d,code:pin.value.trim()});pin.value='';await verified(d);
   },'primary');
   pin.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();check.click()}};
   const row=btnRow(pin,check);
   panel.append(send,tip,row,notice);
   return {send,pin,tip,notice,row,phone(on){
     pin.value='';pin.placeholder=on?'輸入 8 位電話核對碼':'輸入 6 位驗證碼';notice.textContent='';
     send.hidden=on;tip.textContent=on?'店主回撥原手機核對後，會口頭提供本次專用代碼。請勿把信箱驗證碼告訴任何人。':'';
   }};
 }
 function modal(title){
   const dialog=node('dialog','care-modal');const head=node('div','care-heading');
   head.append(node('h2','',title),button('關閉',()=>dialog.close(),'quiet'));
   dialog.append(head);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();return dialog
 }
 function confirmAction(no,purpose){
   return new Promise((resolve,reject)=>{
     const d=modal(purposes[purpose]+'前再確認');
     let passed=false;
     d.addEventListener('close',()=>{if(!passed)reject(Error('尚未送出，請先驗證。'))});
     d.append(line('訂單 '+no+'，驗證後將送出本次操作。'));
     api('init').then(data=>{
        const o=data.orders.find(x=>x.no===no.toUpperCase());
        if(!o)throw Error('請先取回這筆訂單。');
        const phone=o.contact!=='email';
        d.append(line(phone?'使用下單手機由店主回撥核對。':'驗證信箱 '+o.hint));
        const part=otp(d,()=>({purpose,no,channel:phone?'phone':'email'}),()=>{passed=true;d.close();resolve()});
        part.phone(phone);
     }).catch(e=>d.append(line(e.message)));
   })
 }
 const checkoutHost=$('checkoutMember'), isDirect=location.pathname==='/order.html';
 const purchasePage=checkoutHost?(isDirect?'direct':'checkout'):'orders';
 const authBase=endpoint+'/api/public/community/auth/';
 const returnResult=new URLSearchParams(location.search).get('google')||window.mncLoginResult;
 const embedded=/FBAN|FBAV|FB_IAB|Instagram|Line\/|; wv\)/i.test(navigator.userAgent);
 let account=null,hit=0;
 function setCheckoutAccount(info){
   const old=account?.memberKey; account=info;
   if(checkoutHost&&old!==info?.memberKey)document.dispatchEvent(new CustomEvent('mellow:checkout-member'));
 }
 async function auth(action,data,csrf=''){
   const response=await fetch(authBase+action,{method:'POST',credentials:'include',cache:'no-store',redirect:'error',
     headers:{'Content-Type':'application/json','X-Warehouse':'1',...(csrf?{'X-Community-CSRF':csrf}:{})},
     body:JSON.stringify(data),signal:AbortSignal.timeout(22000)});
   const result=await response.json().catch(()=>null);
   if(!response.ok||!result)throw Error(result?.error||'暫時無法登入，請稍後再試。');
   return result;
 }
 const report=(el,e)=>{el.textContent=e instanceof TypeError||e?.name==='TimeoutError'?'連線中斷，請稍後重試。':e.message};
 function saveCart(){
   if(!checkoutHost)return;
   const query=new URLSearchParams(),current=new URLSearchParams(location.search);
   for(const key of ['items','source','pay','sku','qty','size','shape'])if(current.has(key))query.set(key,current.get(key));
   if(isDirect){
     const items=Array.from(document.querySelectorAll('#items .pub__item'),row=>
       ['sku','size','qty','shape'].map(k=>row.querySelector('.item-'+k)?.value||''));
     if(items.length)query.set('items',items.filter(r=>r[0]).map(r=>r.join('|')).join(','));
   }
   const pay=document.querySelector('input[name=pay]:checked')?.value;if(pay)query.set('pay',pay);
   const fields={};
   for(const id of ['platform','storeCode','storeName','buyerName','buyerPhone','note'])if($(id))fields[id]=$(id).value;
   try{
     sessionStorage.setItem('mnc-checkout-return',JSON.stringify({at:Date.now(),path:location.pathname,query:query.toString(),fields}));
   }catch{throw Error('瀏覽器無法暫存結帳資料，請使用 Email 驗證碼。')}
 }
 function notice(text,url){
   const a=node('a','',text);a.href=url;a.target='_blank';a.rel='noopener';return a;
 }
 function accountBox(host,info){
   const msgBox=msg();msgBox.id='care-verify-error';
   const header=node('div','care-heading');
   host.replaceChildren(header);
   if(info.member&&info.memberKey){
     header.append(node('strong','care-identity','✓ '+info.member),button('切換帳號',async()=>{
       if(!confirm('登出目前的會員並切換帳號？'))return;
       await auth('logout',{},info.csrf);
       setCheckoutAccount(null);
       if(!checkoutHost){location.replace('/order-status/');return}
       await loadAccount(host);
     },'quiet'));
     host.append(line(checkoutHost?'已登入，訂單和重要通知會連結此信箱。':'已登入，可查看此會員的訂單。'),msgBox);
     return;
   }
   header.append(node('h3','',checkoutHost?'驗證聯絡信箱':'登入查看會員訂單'));
   const hint=line('首次驗證會自動加入會員，下次可直接使用。');
   if(checkoutHost)hint.textContent='接收缺貨、交期等重要通知。首次驗證會自動建立會員。';
   host.append(hint);
   if(info.google&&!embedded){
     const google=button('使用 Google 帳戶登入',async()=>{
       msgBox.textContent='';
       try{
         saveCart();
         const {url}=await auth('google/start',{page:purchasePage});
         if(new URL(url).origin!=='https://accounts.google.com')throw Error('Google 登入暫時無法使用。');
         location.assign(url);
       }catch(e){try{sessionStorage.removeItem('mnc-checkout-return')}catch{}report(msgBox,e)}
     },'member-google');
     const mark=node('img');mark.width=20;mark.height=20;mark.alt='';mark.src='/google-g.svg';
     google.prepend(mark);host.append(google);
   }
   if(info.google&&embedded)host.append(line('可直接使用 Email 驗證碼。想用 Google 登入，請在 Safari 或 Chrome 開啟。'));
   if(info.email){
     if(info.google&&!embedded)host.append(node('div','member-divider','或使用 Email'));
     const form=node('div','member-otp'),mail=field('聯絡信箱','常用 Email','email');
     mail.id='buyerEmail';mail.autocomplete='email';mail.autocapitalize='none';mail.maxLength=200;mail.spellcheck=false;
     const pin=field('會員登入驗證碼','輸入 6 位驗證碼');pin.autocomplete='one-time-code';pin.inputMode='numeric';pin.maxLength=6;
     const tip=line('');tip.setAttribute('role','status');
     let sent='',working=false;
     const verify=button('完成驗證',async()=>{
       if(working)return;
       const code=pin.value.trim();msgBox.textContent='';
       if(sent!==mail.value.trim().toLowerCase()||!/^\d{6}$/.test(code)){msgBox.textContent='請輸入信件中的 6 位驗證碼。';pin.focus();return}
       working=true;mail.readOnly=pin.readOnly=true;
       try{
         await auth('verify-code',{email:sent,code});
         pin.value='';
         if(!checkoutHost){location.replace('/order-status/');return}
         await loadAccount(host,true);
       }catch(e){report(msgBox,e)}finally{working=false;mail.readOnly=pin.readOnly=false}
     },'primary');
     const row=btnRow(pin,verify);row.hidden=true;
     const send=button('寄送驗證碼',async b=>{
       if(working)return;
       msgBox.textContent='';
       const email=mail.value.trim().toLowerCase();
       if(!email||!mail.validity.valid||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msgBox.textContent='請確認 Email 格式。';mail.focus();return}
       working=true;mail.readOnly=true;b.textContent='寄送中…';
       try{
         await auth('request-code',{email});sent=email;row.hidden=false;pin.value='';
         tip.textContent='請查看信箱，驗證碼 10 分鐘內有效。';pin.focus();
         b.dataset.waiting='1';
         let seconds=60;b.textContent='60 秒後重寄';
         const timer=setInterval(()=>{
           if(!b.isConnected||--seconds<=0){clearInterval(timer);delete b.dataset.waiting;b.disabled=false;b.textContent='重新寄送';return}
           b.textContent=seconds+' 秒後重寄';
         },1000);
       }catch(e){report(msgBox,e);b.textContent='重新寄送'}finally{mail.readOnly=false;working=false}
     });
     mail.oninput=()=>{if(sent&&mail.value.trim().toLowerCase()!==sent){row.hidden=true;pin.value='';tip.textContent='信箱已變更，請重新寄送驗證碼。';sent=''}};
     for(const [i,b] of [[mail,send],[pin,verify]])i.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();b.click()}};
     form.append(btnRow(mail,send),tip,row);host.append(form);
   }else if(!info.google||embedded)msgBox.textContent='目前無法在此瀏覽器登入，請稍後重試或使用其他瀏覽器。';
   const terms=line('繼續即表示同意');const root=isDirect?'https://shop.saas.cab':'';
   terms.append(notice('會員條款',root+'/terms/'),'及',notice('隱私權政策',root+'/privacy/'),'，並在此瀏覽器保持登入。');
   host.append(msgBox,terms);
 }
 async function loadAccount(host,verified=false){
   const seq=++hit;
   try{
     const info=await api('checkout-session');
     if(seq!==hit)return;
     setCheckoutAccount(info);accountBox(host,info);
     const google=window.mncLoginResult||returnResult;
     if(!info.member&&(verified||google)){
       host.querySelector('.care-error').textContent=google==='cancel'&&!verified?'已取消 Google 登入，可改用 Email。':verified||google==='ok'?'無法保存登入，請允許 Cookie 後重試。':'登入未完成，請重新登入或改用 Email。';
     }
   }catch(e){
     if(seq!==hit)return;setCheckoutAccount(null);
     host.replaceChildren(line('暫時無法確認登入狀態，請檢查網路。'),button('重新連線',()=>loadAccount(host)));
   }
 }
 window.OrderCare={confirmAction,contact:()=>({contactChannel:'member',memberKey:account?.memberKey||''}),
   resume:no=>api('resume',{no}),
   reset:()=>{if(checkoutHost){setCheckoutAccount(null);return loadAccount(checkoutHost)}},
   ready(){
     if(account?.memberKey&&account.member)return true;
     const box=$('care-verify-error');if(box)box.textContent='請先用 Google 或 Email 驗證碼登入。';
     checkoutHost?.scrollIntoView({block:'center',behavior:'smooth'});return false;
   }};
 if(checkoutHost){
   loadAccount(checkoutHost);
   window.addEventListener('pageshow',e=>{if(e.persisted)window.OrderCare.reset()});
   document.addEventListener('visibilitychange',()=>{if(!document.hidden&&account?.memberKey)api('checkout-session').then(info=>{
      if(info.memberKey!==account?.memberKey)window.OrderCare.reset();
   }).catch(()=>{})});
 }
 function recover(panel){
   const form=node('div','care-card'),no=field('登記編號','完整登記編號'),mail=field('原訂單聯絡信箱','下單時已驗證的信箱','email');
   const choice=select({email:'寄到原本已驗證的信箱',phone:'使用電話核對碼'});
   choice.setAttribute('aria-label','取回方式');
   form.append(node('h3','','取回一筆訂單'),no,choice,mail);
   const part=otp(form,()=>{
     if(!no.value.trim())throw Error('請填寫完整登記編號。');
     return {no:no.value.trim(),channel:choice.value,email:mail.value.trim(),purpose:'restore'};
   },()=>location.reload());
   choice.onchange=()=>{const on=choice.value==='phone';mail.hidden=on;part.phone(on)};
   form.append(line('新訂單請登入下單會員。舊單若無已驗證信箱，請選「使用電話核對碼」，由店主回撥原留手機。'));
   panel.append(form);
 }
 const statusNames={scheduled:'等待未讀提醒',read:'已讀，略過寄信',accepted:'郵件服務已接受',delivered:'已送達',failed:'寄送失敗',retry:'準備重寄',call:'需電話聯絡',stopped:'已停止提醒',sending:'寄送中'};
 async function access(){
   try{sessionStorage.removeItem('buyerPhone')}catch{}
   const host=$('care-access');host.className='care-panel';
   const recoverArea=node('div');recoverArea.hidden=true;recover(recoverArea);
   const toggle=button('換手機或取回舊單',()=>{recoverArea.hidden=!recoverArea.hidden;if(!recoverArea.hidden)recoverArea.querySelector('input').focus()});
   const banner=node('div','care-heading');banner.append(node('h3','','可查看的訂單'),toggle);
   const login=node('div','member-area');
   const openLogin=button('登入查看會員訂單',async()=>{openLogin.hidden=true;await loadAccount(login)});
   host.append(banner,recoverArea,openLogin,login);
   if(returnResult){openLogin.hidden=true;await loadAccount(login)}

   const data=await api('init');
   if(data.member&&!returnResult){openLogin.hidden=true;await loadAccount(login)}
   if(!data.orders.length){host.append(line(data.member?'此帳號目前沒有可查看的訂單。':'會員訂單請先登入。舊單可選「換手機或取回舊單」。'));return}
   for(const o of data.orders){
     const card=node('section','care-card'),t=o.request;
     card.append(node('b','',o.no),line(o.product));
     if(o.contact==='pending'&&!o.closed)card.append(line('待回撥確認。接到店主電話後，請用上方「取回舊單」輸入電話核對碼。'));
     if(t&&!t.ended){
       card.append(node('h3','','請確認 · '+t.reason),line('請在 '+fmt(t.deadline)+' 前回覆，若要改款請先與客服討論。'));
       card.append(btnRow(...['可以等候','想換款','請客服聯絡我'].map(answer=>button(answer,async()=>{
         await api('answer',{no:o.no,id:t.id,answer});location.reload()
       }))));
     }else if(t?.answer)card.append(line('已處理 · '+t.answer));
     card.append(btnRow(button('訂單留言',async()=>{await api('resume',{no:o.no});window.MellowChat.enter(o.no)},'primary'),button('移除其他裝置',async()=>{
        await api('resume',{no:o.no});await confirmAction(o.no,'revoke');await api('revoke',{no:o.no});card.append(line('其他裝置已移除。'))
     },'quiet')));
     host.append(card);
   }
   host.append(button('清除本機訂單授權',async()=>{
     if(!confirm('清除後須重新驗證才能取回。若使用會員登入，也請在會員中心登出。'))return;
     await api('forget');location.reload();
   },'quiet'));
 }
 function operations(){
   const hub=$('od-hub');
   const panel=node('section','care-panel care-ops'),bar=node('div','care-row');
   const insights=node('div','care-list'),filters=select({all:'所有訂單',call:'待致電',review:'待客服處理',late:'已逾期',wait:'待回覆確認',fail:'聯絡失敗',old:'未開通對話'});
   filters.setAttribute('aria-label','聯絡狀態');
   const q=field('篩選訂單','搜尋編號或商品');q.value=new URLSearchParams(location.search).get('order')||'';let rows=[],last='';
   const link=button('聯絡追蹤',()=>{panel.hidden=!panel.hidden;hub.hidden=!panel.hidden;if(!panel.hidden)return load()});
   const back=button('返回通知',()=>{panel.hidden=true;hub.hidden=false},'quiet');
   const header=node('div','care-heading');header.append(node('h2','','聯絡追蹤'),back);
   hub.querySelector('.hub-title').after(link);
   const tip=line('確認買家身分後再開通舊單。一般留言不會寄信。');
   panel.append(header,tip,btnRow(q,filters,button('更新',()=>load())),insights);
   hub.before(panel);
   const set=()=>{panel.hidden=!new URLSearchParams(location.search).has('care');hub.hidden=!panel.hidden};
   set();
   function needs(o,f){
     const r=o.request,active=r&&!r.ended;
     if(f==='old')return !o.dialog;
     if(f==='review')return r?.needsReview;
     if(f==='call')return !o.closed&&(o.contact==='pending'||r?.needsReview||active&&(['failed','call'].includes(r.mail)||r.urgent));
     if(f==='late')return active&&r.urgent;
     if(f==='fail')return active&&r.mail==='failed';
     if(f==='wait')return active;
     return true
   }
   function draw(){
     insights.replaceChildren();
     const todo=rows.filter(o=>needs(o,'call')).length;
     link.textContent='聯絡追蹤 · 待致電 '+todo;
     tip.textContent='待致電 '+todo+' 筆　·　等待確認 '+rows.filter(o=>needs(o,'wait')).length+' 筆　·　聯絡失敗 '+rows.filter(o=>needs(o,'fail')).length+' 筆';
     for(const o of rows.filter(o=>needs(o,filters.value)&&(o.no+' '+o.product).toLowerCase().includes(q.value.trim().toLowerCase()))){
       const card=node('article','care-card'),t=o.request,active=t&&!t.ended;
       const top=node('div','care-heading');top.append(node('b','',o.no),node('span','care-pill',o.closed?'已完成':!o.dialog?'舊單待核對':o.contact==='pending'?'待電話確認':o.hint||'電話已確認'));
       card.append(top,line(fmt(o.at)+'　'+o.product));
       if(t)card.append(node('div','care-summary',t.reason+'　·　'+(t.answer|| (t.urgent?'已逾期':t.seen?'已讀，未確認':'尚未讀取'))+'\n'+statusNames[t.mail]+(!active?'':'　·　期限 '+fmt(t.deadline))));
       const actions=btnRow();
       if(o.dialog)actions.append(button('訂單留言',()=>{location.assign('/notifications.html?no='+encodeURIComponent(o.no))}));
       else card.append(line('這筆訂單尚未開通留言。請先致電原留手機，核對後開通。'));
       actions.append(button('回撥核對',async()=>{
         const contact=await seller('original-phone',{no:o.no});
         const d=modal('回撥原留手機'),p=select(o.dialog?purposes:{restore:'開通舊單並取回'});
         p.setAttribute('aria-label','電話核對用途');
         const box=node('input');box.type='checkbox';
         const consent=node('label','care-consent');consent.append(box,document.createTextNode('已主動回撥原號碼並核對本人及本次用途'));
         d.append(line('請買家在「我的訂單」選「換手機或取回舊單」，輸入下方登記編號並選擇電話核對。'),line(o.no),node('h3','',contact.phone),line('只在通話中告知買家，不向買家索取任何驗證碼。'),p,consent,button('產生電話核對碼',async b=>{
           if(!box.checked)throw Error('請先完成電話核對。');
           const v=await seller('callback',{no:o.no,purpose:p.value,checked:true});
           b.hidden=true;p.disabled=true;d.querySelector('.care-error')?.remove();
           d.append(node('strong','care-code',v.code),line('10 分鐘內限用一次。請買家在「我的訂單」輸入，完成後再更新。'));
         },'primary'));
       },'quiet'));
       if(t?.needsReview)card.append(line('買家希望換款或聯絡。核對處理結果後，再解除出貨暫停。'));
       if(o.dialog&&!o.closed&&!active&&!t?.needsReview)actions.append(button('需要買家確認',()=>{
         const d=modal('發送確認請求'),reason=select({stock:'款式缺貨',delay:'交期調整',size:'尺寸確認',other:'其他訂單事項'});reason.setAttribute('aria-label','確認原因');
         const urgent=node('input');urgent.type='checkbox';const label=node('label','care-consent');label.append(urgent,document.createTextNode('急件，立即寄出提醒'));
         d.append(line(o.no),reason);
         if(o.hint)d.append(label,line('一般件未讀 '+'30 分鐘'+' 後提醒。已讀不等於同意。'));
         else d.append(line('沒有已驗證信箱，請另行致電。'));
         d.append(button('發送確認請求',async()=>{await seller('ask',{no:o.no,reason:reason.value,urgent:urgent.checked});d.close();await load()},'primary'));
       },'primary'));
       if(active||t?.needsReview)actions.append(button('已人工處理',async()=>{
         if(confirm('確認已與買家核對？將停止待發提醒。')){await seller('finish',{no:o.no,id:t.id});await load()}
       },'quiet'));
       card.append(actions);insights.append(card);
     }
     if(!insights.children.length)insights.append(line('沒有符合條件的訂單。'));
   }
   async function load(){
     const data=await seller('queue');rows=data.orders;
     const next=JSON.stringify(rows);if(next!==last){last=next;draw()}
   }
   q.oninput=filters.onchange=draw;
   load().catch(e=>error(link,e.message));
   setInterval(()=>{if(!document.hidden&&!panel.hidden)load().catch(()=>tip.textContent='連線中斷，請更新。')},6000);
 }

 if($('care-access'))access().catch(e=>$('care-access').append(line(e.message)));
 if($('od-hub')){
    fetch('/api/whoami',{cache:'no-store',headers:{'X-Warehouse':'1'}})
      .then(r=>r.ok?r.json():null).then(info=>{if(info?.role==='owner')operations()}).catch(()=>{});
 }
})();
