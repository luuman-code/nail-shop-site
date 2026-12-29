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
 let channel='email',done='',until=0;
 const email=$('buyerEmail');
 window.OrderCare={channel:()=>channel,confirmAction,ready(){
   const paypal=document.querySelector('input[name="pay"]:checked')?.value==='paypal';
   if(channel==='member'||(channel==='phone'&&!paypal))return true;
   if(channel==='email'&&done&&done===email.value.trim().toLowerCase()&&Date.now()<until)return true;
   if(done&&Date.now()>=until)window.OrderCare.reset?.();const notice=$('care-verify-error');
   if(notice){notice.textContent=paypal?'付款前請先完成 Email 驗證。':'請先驗證聯絡信箱，或選擇電話回撥。';notice.scrollIntoView({block:'center',behavior:'smooth'})}
   return false;
 }};
 function checkout(){
   const wrapper=email.parentElement,host=node('div','care-panel');
   wrapper.after(host);wrapper.hidden=true;wrapper.style.display='none';
   const title=node('h3','','訂單聯絡方式'),description=line('遇到缺貨或交期調整時使用，無需註冊。');
   const tabs=node('div','care-row care-tabs'),emailPanel=node('div','care-verify'),note=line(),alert=msg();alert.id='care-verify-error';
   let mailTab,phoneTab,memberTab;
   email.setAttribute('aria-label','訂單聯絡信箱');email.classList.add('care-input');
   host.append(title,description,tabs,emailPanel,note,alert);
   const show=mode=>{
     channel=mode;alert.textContent='';
     const phone=mode==='phone',member=mode==='member';emailPanel.hidden=phone||member;email.disabled=phone||member;
     for(const [k,el] of Object.entries({email:mailTab,phone:phoneTab,member:memberTab}))el?.setAttribute('aria-pressed',String(mode===k));
     note.textContent=phone?'先登記，店主將致電核對。確認前不會安排備貨。':member?'使用目前登入的已驗證信箱接收訂單通知。':'';
   };
   mailTab=button('Email 驗證',()=>show('email'));phoneTab=button('電話回撥',()=>show('phone'));tabs.append(mailTab,phoneTab);
   const content=node('div','care-card light');emailPanel.append(content);
   const success=node('div','care-ok','✓ 信箱已驗證');success.hidden=true;
   const part=otp(content,()=>{
     if(!email.value.trim()||!email.validity.valid){email.focus();throw Error('請輸入正確的 Email。')}
     return {purpose:'checkout',email:email.value.trim().toLowerCase()}
   },d=>{
     if(d.email!==email.value.trim().toLowerCase())throw Error('信箱已變更，請重新驗證。');
     done=d.email;until=Date.now()+14*60000;alert.textContent='';success.hidden=false;part.row.hidden=part.send.hidden=part.tip.hidden=true;
   });
   content.insertBefore(btnRow(email,part.send),part.tip);content.append(success);
   function resetVerification(){
     done='';success.hidden=true;part.pin.value='';part.row.hidden=part.send.hidden=part.tip.hidden=false;
   }
   window.OrderCare.reset=resetVerification;
   document.addEventListener('visibilitychange',()=>{if(done&&Date.now()>=until)resetVerification()});
   email.addEventListener('input',()=>{done='';success.hidden=true;part.pin.value='';part.row.hidden=part.send.hidden=part.tip.hidden=false;part.notice.textContent='';part.tip.textContent=''});
   const adapt=()=>{
    const pp=document.querySelector('input[name="pay"]:checked')?.value==='paypal';
    phoneTab.hidden=pp;if(pp&&channel==='phone')show('email');
    description.textContent=pp?'付款前請驗證信箱。':'缺貨或交期變動時使用，不需要加入會員。';
   };
   document.querySelectorAll('[name="pay"]').forEach(r=>r.addEventListener('change',adapt));
   show('email');adapt();
   api('init').then(data=>{
     if(data.member){memberTab=button('使用 '+data.member,()=>show('member'));tabs.prepend(memberTab)}
   }).catch(e=>alert.textContent=e.message);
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
   form.append(line('舊單沒有驗證過信箱時，請選「電話核對碼」，由店主回撥原手機確認。'));
   panel.append(form);
 }
 const statusNames={scheduled:'等待未讀提醒',read:'已讀，略過寄信',accepted:'郵件服務已接受',delivered:'已送達',failed:'寄送失敗',retry:'準備重寄',call:'需電話聯絡',stopped:'已停止提醒',sending:'寄送中'};
 async function access(){
   try{sessionStorage.removeItem('buyerPhone')}catch{}
   const host=$('care-access');host.className='care-panel';
   const recoverArea=node('div');recoverArea.hidden=true;recover(recoverArea);
   const toggle=button('換手機或取回舊單',()=>{recoverArea.hidden=!recoverArea.hidden;if(!recoverArea.hidden)recoverArea.querySelector('input').focus()});
   const banner=node('div','care-heading');banner.append(node('h3','','可查看的訂單'),toggle);
   host.append(banner,recoverArea);
   const data=await api('init');
   if(!data.orders.length){host.append(line('這個瀏覽器還沒有訂單。換過手機或瀏覽器？請選「換手機或取回舊單」。'));return}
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
 if(email)checkout();
 if($('care-access'))access().catch(e=>$('care-access').append(line(e.message)));
 if($('od-hub')){
    fetch('/api/whoami',{cache:'no-store',headers:{'X-Warehouse':'1'}})
      .then(r=>r.ok?r.json():null).then(info=>{if(info?.role==='owner')operations()}).catch(()=>{});
 }
})();
