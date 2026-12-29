(() => {
  'use strict';
  if(!window.OrderDesk||window.MellowChat)return;
  const {node,button,icon,tool,client,time,conversation,statesBuyer}=window.OrderDesk;
  const api=client(false);
  let dialog,active=null,mode='',dock,banner,dockText,reference,revision=0,activeNo='',page=1,saveOverflow='';
  const labels=new Map();
  const personalize=no=>{try{localStorage.setItem('mnc-order-dialog','1')}catch{}};
  function fit(){
    if(!dialog?.open)return;
    const v=window.visualViewport;
    if(!v)return;
    dialog.style.setProperty('--od-y',v.offsetTop+'px');
    dialog.style.setProperty('--od-h',v.height+'px');
  }
  function stop(){active?.stop();active=null;mode='';activeNo='';revision++}
  function init(){
    if(dialog)return;
    dialog=node('dialog','od od-dialog');dialog.setAttribute('aria-label','訂單留言');
    document.body.append(dialog);
    dialog.onclose=()=>{stop();dialog.replaceChildren();document.documentElement.style.overflow=saveOverflow;update()};
    dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX<dialog.getBoundingClientRect().left)dialog.close()});
    window.visualViewport?.addEventListener('resize',fit);
    window.visualViewport?.addEventListener('scroll',fit);
  }
  function openScreen(name){
    init();stop();mode=name;
    const frame=node('div','od-screen');
    dialog.replaceChildren(frame);
    if(!dialog.open){saveOverflow=document.documentElement.style.overflow;dialog.showModal();document.documentElement.style.overflow='hidden'}
    fit();return frame;
  }
  function header(frame,title,back){
    const bar=node('div','od-top');
    const text=node('strong','od-label',title);
    if(back)bar.append(tool('back','返回',back));
    bar.append(text,tool('close','關閉',()=>dialog.close()));frame.append(bar);
  }
  function renderDock(counts){
    if(counts.all)personalize();
    if(dockText)dockText.textContent=counts.unread?'客服有 '+counts.unread+' 筆新回覆':'我的訂單留言';
    if(banner){
      banner.hidden=!counts.unread;
      banner.querySelector('span').textContent='客服有 '+counts.unread+' 筆新回覆，查看訊息';
    }
  }
  let updateId=0;
  async function update(force=false){
    if(document.hidden)return;
    if(!force&&!dock&&!dialog?.open&&!document.querySelector('.od-contact')){
      try{if(!localStorage.getItem('mnc-order-dialog'))return}catch{return}
    }
    const id=++updateId;
    try{
      const {counts,rows}=await api('list');
      if(id!==updateId)return;
      renderDock(counts);labels.clear();rows.forEach(t=>labels.set(t.no,t));
      for(const block of document.querySelectorAll('.od-contact')){
        const r=labels.get(block.dataset.no);
        if(block.closest('.mc-status-target')&&!r&&!counts.all){
          block.querySelector('.od-extra').textContent='按下方按鈕開啟對話。會員訂單請先登入，舊單可用原裝置或核對後取回。';
          block.querySelector('strong').textContent='需要聯絡客服嗎？';
        }
        block.querySelector('.od-go').textContent=r?.unread?'查看客服新回覆':r?.latest?'繼續訂單對話':'直接留言給客服';
      }
    }catch{ /* Existing customer service alternatives remain available. */ }
  }
  async function showList(n=1){
    const frame=openScreen('list');page=n;
    header(frame,'我的訂單留言');
    const list=node('div','od-picker'),foot=node('div','od-code-foot');
    list.append(node('div','od-empty','載入中…'));
    foot.append(button('換了裝置？使用取回碼',()=>restore(),'od-link'));
    frame.append(list,foot);await fillList(list,n);
  }
  async function fillList(list,n){
    const id=++revision;
    try{
      const {rows,counts,more}=await api('list',{page:n});
      if(revision!==id||!list.isConnected)return;
      renderDock(counts);
      const sig=JSON.stringify(rows);if(list.dataset.snapshot===sig)return;
      list.dataset.snapshot=sig;
      list.replaceChildren();
      if(!rows.length)list.append(node('div','od-empty','這個瀏覽器還沒有訂單留言。完成下單後可直接在這裡聯絡客服。若在其他瀏覽器下單，請回原瀏覽器或使用取回碼。'));
      for(const t of rows){
        const row=button('',()=>showChat(t.no),'od-pick');
        const text=node('div','od-label');
        text.append(node('strong','',t.product),node('span','',t.no+' · '+time(t.updated)),node('span','',t.preview||statesBuyer[t.state]));
        row.append(text);
        if(t.unread)row.append(node('span','od-badge',t.unread));
        row.append(icon('next'));list.append(row);
      }
      if(n>1||more){
        const controls=node('div','od-page');
        if(n>1)controls.append(button('上一頁',()=>showList(n-1)));
        if(more)controls.append(button('下一頁',()=>showList(n+1)));
        list.append(controls);
      }
    }catch(e){
      if(id!==revision)return;
      list.replaceChildren(node('div','od-empty',e.message),button('重新整理',()=>showList(n)));
    }
  }
  function showChat(no){
    const frame=openScreen('thread');activeNo=no;
    const extra=button('取回碼',()=>recovery(no),'od-btn od-plain');
    const root=node('div');frame.append(root);
    active=conversation(root,{seller:false,no,extra,back:()=>showList(),closePanel:()=>dialog.close(),changed:()=>update(true)});
  }
  async function enter(no){
    const frame=openScreen('checking');
    header(frame,'訂單留言',()=>showList());const id=revision;
    frame.append(node('div','od-empty','載入中…'));
    try{
      try{await api('thread',{no})}
      catch(err){
        if(err.status!==403||!window.OrderCare?.resume||!document.getElementById('care-access'))throw err;
        // On a new device only the order service may grant a chat after checking the signed-in member.
        try{await window.OrderCare.resume(no)}catch{throw err}
        await api('thread',{no});
      }
      if(id===revision&&frame.isConnected){personalize();showChat(no)}
    }catch(e){
      if(id!==revision)return;
      if(e.status===403)return restore(no);
      frame.lastChild.textContent=e.message;
      frame.append(button('重試',()=>enter(no)));
    }
  }
  function recovery(no){
    const frame=openScreen('issue');
    header(frame,'換裝置查看訂單',()=>showChat(no));
    const panel=node('div','od-form'),msg=node('p','od-note');
    const create=button('產生單次取回碼',async()=>{
      create.disabled=true;
      try{
        const {code,until}=await api('issue',{no},true);
        if(!frame.isConnected)return;
        const field=node('input');field.value=code;field.readOnly=true;field.setAttribute('aria-label','單次取回碼');
        field.onclick=()=>field.select();
        const copy=button('複製取回碼',async()=>{
          try{await navigator.clipboard.writeText(code);msg.textContent='已複製。請另外保存訂單編號。'}
          catch{field.focus();field.select();msg.textContent='請長按選取並複製取回碼。'}
        },'od-btn od-primary');
        create.replaceWith(field,copy);
        msg.textContent='可用一次，有效至 '+time(until)+'（台灣時間）。';
      }catch(e){msg.textContent=e.message;create.disabled=false}
    },'od-btn od-primary');
    panel.append(node('strong','',no),node('p','','保存訂單編號與取回碼，在另一個瀏覽器開啟「我的訂單 → 我的訂單留言」，即可取回這筆對話。'),
      node('p','','七天內可使用一次。重新產生會使上一組失效，原裝置仍可查看。請勿交給他人，客服不會向你索取。'),create,msg);frame.append(panel);
  }
  function restore(no=''){
    const frame=openScreen('restore');header(frame,'取回訂單留言',()=>showList());
    const panel=node('div','od-form'),msg=node('p','od-note');
    const number=node('input'),code=node('input');
    number.value=no;number.placeholder='訂單編號';code.placeholder='單次取回碼';
    for(const field of [number,code]){
      field.setAttribute('aria-label',field.placeholder);field.autocomplete='off';field.spellcheck=false;field.autocapitalize='off';field.maxLength=80;
    }
    code.type='password';
    const submit=button('取回對話',async()=>{
      submit.disabled=true;
      try{
        const target=number.value.trim().toUpperCase();
        await api('restore',{no:target,code:code.value.trim()},true);
        if(!frame.isConnected)return;
        code.value='';personalize();showChat(target);update(true);
      }catch(e){msg.textContent=e.message;submit.disabled=false}
    },'od-btn od-primary');
    panel.append(node('p','','請在原下單瀏覽器打開這筆對話，點右上角「取回碼」產生。光憑手機號碼無法閱讀留言。'),number,code,submit,msg,
      node('p','od-note','若無法使用原裝置，請改用 Facebook 或客服信箱聯絡我們。'));frame.append(panel);
  }
  function mount(box,no){
    if(!box||box.querySelector('.od-contact'))return;
    const panel=node('div','od od-contact');panel.dataset.no=no;
    const cta=button('',()=>enter(no),'od-btn od-primary od-contact-btn');
    cta.append(icon('chat'),node('span','od-go','直接留言給客服'));
    panel.append(node('strong','','這筆訂單，隨時可以問我們'),node('div','od-extra','遇到缺貨、換款或交期變動，我們會在這裡留言。'),cta,
      node('div','od-note','請回「我的訂單」查看回覆。一般留言不另寄信。需要你確認時，會視情況寄送提醒到已驗證信箱。'));
    const old=node('details','od-other');old.append(node('summary','','改用 Facebook 私訊或 Email'));
    for(const child of [...box.children]){
      if(child.matches('b'))continue;
      if(child.matches('p')&&!child.className)continue;
      old.append(child);
    }
    box.replaceChildren(panel,old);box.setAttribute('aria-label','訂單聯絡方式');
    personalize();clearTimeout(reference);reference=setTimeout(()=>update(true),100);
  }
  function boot(){
    const parent=document.getElementById('osApp');
    if(parent){
      dock=node('div','od od-dock');
      const b=button('',()=>showList(),'od-btn od-primary');dockText=node('span','','我的訂單留言');b.append(icon('chat'),dockText);
      dock.append(b,button('使用取回碼',()=>restore(),'od-link'));parent.prepend(dock);
    }
    banner=node('div','od od-banner');banner.hidden=true;
    const b=button('',()=>showList(),'od-btn od-primary');b.append(icon('chat'),node('span'));banner.append(b);document.body.prepend(banner);
    for(const el of document.querySelectorAll('[data-order-chat]'))mount(el,el.dataset.orderChat);
    update();
    setInterval(()=>{
      if(document.hidden)return;
      if(mode==='list')fillList(dialog.querySelector('.od-picker'),page);
      else if(!activeNo)update();
    },24000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()});
    window.addEventListener('pageshow',event=>{if(event.persisted)update()});
    window.addEventListener('pagehide',()=>{if(dialog?.open)dialog.close()});
  }
  window.MellowChat={mount,showList,enter};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
