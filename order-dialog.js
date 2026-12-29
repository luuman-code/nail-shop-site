(() => {
  'use strict';
  const node=(name,cls='',text='')=>{
    const e=document.createElement(name);
    if(cls)e.className=cls;
    if(text!=='')e.textContent=String(text);
    return e;
  };
  const button=(text,fn,cls='od-btn')=>{
    const b=node('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;
  };
  const time=n=>new Date(n).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  const requestId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  const icons={
    chat:'M21 11.5a8.5 8.5 0 0 1-9 8.5 11 11 0 0 1-4-.8L3 21l1.4-4.8A8.7 8.7 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8 10h8m-8 4h5',
    bell:'M18 9a6 6 0 1 0-12 0c0 4-1 6-3 8h18c-2-2-3-4-3-8ZM10 20a2.3 2.3 0 0 0 4 0',
    back:'m14.5 5-7 7 7 7',close:'M6 6l12 12M6 18 18 6',
    shop:'M5 8h14l1 13H4ZM9 10V6a3 3 0 1 1 6 0v4',next:'m9 5 7 7-7 7',
    send:'m3 3 18 9-18 9 3-9ZM6 12h15',retry:'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
    search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5'
  };
  function icon(key){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [n,v]of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(n,v);
    const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',icons[key]);svg.append(p);return svg;
  }
  const tool=(key,label,fn)=>{
    const b=button('',fn,'od-icon');b.setAttribute('aria-label',label);b.title=label;b.append(icon(key));return b;
  };
  const status={new:'新訂單',reply:'待回覆',waiting:'等買家',closed:'已結案'};
  const statesBuyer={new:'可留言',reply:'等客服回覆',waiting:'客服已回覆',closed:'已結案'};
  function client(seller){
    const base=seller?'':String(window.MELLOW_API_BASE||document.querySelector('meta[name="mellow-api"]')?.content||location.origin).replace(/\/+$/,'');
    const prefix=base+(seller?'/api/notifications/dialogs/':'/api/public/dialogs/');
    return async(action,data={},post=false)=>{
      if (action==='thread'||action==='list') post=true;
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
      try{
        const url=prefix+action+(post?'':'?'+new URLSearchParams(data));
        const res=await fetch(url,{method:post?'POST':'GET',credentials:'include',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',headers:{'X-Warehouse':'1',...(post?{'Content-Type':'application/json'}:{})},body:post?JSON.stringify(data):undefined,signal:controller.signal});
        const payload=await res.json().catch(()=>null);
        if(!res.ok||!payload)throw Object.assign(new Error(payload?.error||'暫時無法載入，請重試。'),{status:res.status});
        return payload;
      }catch(e){if(e.status)throw e;throw Error('暫時無法連線，請稍後重試。')}
      finally{clearTimeout(timer)}
    };
  }
  const sellerPhrases=[
    ['確認缺貨','您好，這筆訂單有款式暫時缺貨，想請問您希望等候補貨，還是看看可替換的款式？'],
    ['確認交期','想跟您確認一下，這筆訂單最晚希望哪一天收到呢？'],
    ['確認尺寸','出貨前想再跟您確認一下，您選的甲型和尺寸都正確嗎？'],
    ['收到，幫您查詢','已收到您的留言，我們會先確認，再回到這裡告訴您。']
  ];
  const buyerPhrases=[
    ['確認款式','您好，想請您幫我確認這筆訂單的款式和尺寸。'],
    ['詢問到貨時間','您好，想請問這筆訂單預計什麼時候到貨？'],
    ['想更換款式','您好，想請問出貨前還能更換款式嗎？']
  ];
  const drafts=new Map();
  function conversation(root,{seller,no,back,extra,changed,closePanel}){
    const side=seller?'seller':'buyer',api=client(seller),key=side+no;
    let removed=false,busy=false,sending=false,version=0,first=true,lastRead=0,more=false,latest=0,firstId=0,thread=null,confirming=false;
    const top=node('div','od-top'),label=node('div','od-label');
    const title=node('strong','',seller?no:'Mellow Nail Club'),subtitle=node('span','',seller?'正在載入…':no);
    label.append(title,subtitle);
    const exit=tool('back','返回列表',back);
    if(seller)exit.classList.add('od-phone');
    top.append(exit,label);
    const end=button('結案',async()=>{
      if(!thread||end.disabled)return;
      if(!confirm('將這筆對話標記為已結案？買家再留言會自動重開。'))return;
      end.disabled=true;confirming=true;
      try{
        await api('close',{no,through:latest},true);
        if(removed)return;
        changed();await refresh();
      }catch(e){warn(e.message);await refresh()}
      finally{confirming=false;end.disabled=false}
    },'od-btn od-plain');
    end.hidden=true;
    if(seller)top.append(end);
    if(extra)top.append(extra);
    if(closePanel)top.append(tool('close','關閉',closePanel));
    const meta=node('div','od-meta'),metaText=node('span'),state=node('b','od-state');
    meta.append(icon('shop'),metaText,state);
    const scroll=node('div','od-scroll'),log=node('div','od-log');
    scroll.tabIndex=0;scroll.setAttribute('aria-label','對話記錄');log.setAttribute('role','log');
    const earlier=button('查看較早的訊息',loadOlder,'od-history');
    earlier.hidden=true;
    const hint=node('div','od-tip',seller?'沿用訂單回覆，私訊不會變更出貨或退款狀態。':'客服會在這裡回覆，請回到「我的訂單」查看。請勿傳送信用卡資料、驗證碼或取回碼。');
    scroll.append(hint,earlier,log);
    const pending=node('div','od-alert');pending.setAttribute('role','status');
    const connection=node('div','od-connection');
    const compose=node('div','od-compose'),quick=node('div','od-quick'),line=node('div','od-line');
    const input=node('textarea');input.rows=1;input.maxLength=600;input.placeholder=seller?'回覆這筆訂單…':'留言給客服…';input.setAttribute('aria-label',input.placeholder);
    const send=button('傳送',submit,'od-btn od-primary');send.prepend(icon('send'));
    const meter=node('small','od-meter');
    input.disabled=true;send.disabled=true;
    const draft=drafts.get(key);input.value=draft?.text||'';
    function resize(){
      input.style.height='auto';input.style.height=Math.min(input.scrollHeight,110)+'px';
      meter.textContent=input.value.length>500?input.value.length+'/600':'';
      send.disabled=sending||input.disabled||!input.value.trim();
    }
    function edit(){
      if(!sending){
        if(input.value)drafts.set(key,{text:input.value,request:requestId()});
        else drafts.delete(key);
        warn('');
      }
      resize();
    }
    input.addEventListener('input',edit);
    input.addEventListener('keydown',ev=>{
      if(ev.key==='Enter'&&!ev.isComposing&&(ev.metaKey||ev.ctrlKey)){ev.preventDefault();submit()}
    });
    for(const [short,text] of seller?sellerPhrases:buyerPhrases){
      const btn=button(short,()=>{
        if(input.disabled||sending)return;
        if(!input.value.trim())input.value=text;
        else input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');
        input.value=input.value.slice(0,600);input.focus();edit();
      },'od-phrase');
      quick.append(btn);
    }
    line.append(input,send);compose.append(pending,quick,line,meter);
    root.replaceChildren(top,meta,connection,scroll,compose);
    root.classList.add('od-conversation');
    function warn(s){pending.textContent=s}
    function add(m){
      const own=side===m.side;
      const row=node('div','od-message'+(own?' own':''));row.dataset.id=m.id;
      if(!own)row.append(node('span','od-by',seller?'買家':'Mellow 客服'));
      row.append(node('div','od-bubble',m.body),node('div','od-at',time(m.created)));return row;
    }
    function receipt(){
      const p=log.lastElementChild;
      if(!p?.classList.contains('own'))return;
      const seen=(seller?thread.buyerRead:thread.sellerRead)>=Number(p.dataset.id);
      const clock=p.querySelector('.od-at');clock.dataset.time??=clock.textContent;
      clock.textContent=clock.dataset.time+(seen?' · 已讀':' · 已送出');
    }
    // 記住鍵盤或視窗改變前的閱讀位置。正在回看舊訊息時保留原位。
    let followLatest=true;
    function bottom(){followLatest=true;scroll.scrollTop=scroll.scrollHeight}
    function nearEnd(){return scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<68}
    async function mark(){
      if(removed||document.hidden||!latest||lastRead>=latest||!nearEnd()||!root.getClientRects().length)return;
      const n=latest;lastRead=n;
      try{await api('read',{no,through:n},true);if(!removed)changed()}
      catch{lastRead=0}
    }
    scroll.onscroll=()=>{followLatest=nearEnd();mark()};
    async function loadOlder(){
      if(!more||!firstId||earlier.disabled)return;
      earlier.disabled=true;
      try{
        const data=await api('thread',{no,before:firstId});
        if(removed)return;
        const h=scroll.scrollHeight;
        log.prepend(...data.messages.map(add));firstId=data.messages[0]?.id||firstId;
        earlier.hidden=!(more=data.more);
        scroll.scrollTop+=scroll.scrollHeight-h;
      }catch(e){warn(e.message)}finally{earlier.disabled=false}
    }
    function display(data,force){
      const prev=latest;thread=data.thread;latest=thread.latest;
      const move=first||force||nearEnd();
      if(seller)subtitle.textContent=thread.state==='reply'?'買家正在等候回覆':thread.state==='waiting'?'等候買家回覆':thread.state==='closed'?'再次留言會重開':'可主動聯絡買家';
      metaText.textContent=thread.product;
      state.textContent=(seller?status:statesBuyer)[thread.state];
      state.dataset.state=thread.state;
      end.hidden=!latest||thread.state==='closed';
      if(first||prev!==latest){
        if(first||!prev||!data.messages.some(m=>m.id===prev)){
          log.replaceChildren(...data.messages.map(add));
          firstId=data.messages[0]?.id||0;earlier.hidden=!(more=data.more);
        } else {
          const old=log.lastElementChild?.querySelector('.od-at');
          if(old?.dataset.time)old.textContent=old.dataset.time;
          log.append(...data.messages.filter(m=>m.id>prev).map(add));
        }
        if(!latest)log.append(node('div','od-empty',seller?'還沒有對話。可以先告訴買家商品或交期的最新情況。':'想確認尺寸、交期或換款嗎？直接留言即可，不用再填訂單資料。'));
        if(prev!==latest&&!first)changed();
      }
      receipt();
      if(first){first=false;input.disabled=false;resize()}
      if(move)bottom();mark();
    }
    async function refresh(force=false){
      if(removed||document.hidden||!root.getClientRects().length||(!force&&(busy||sending)))return;
      busy=true;const id=++version;
      try{
        const data=await api('thread',{no});
        if(id!==version||removed)return;
        connection.replaceChildren();display(data,force);
      }catch(e){
        if(removed||id!==version)return;
        if(e.status===403){log.replaceChildren();input.disabled=true;send.disabled=true;end.hidden=true;first=true}
        connection.replaceChildren(node('span','',e.message),button('重試',()=>refresh(true),'od-link'));
      }finally{if(id===version)busy=false}
    }
    async function submit(){
      if(sending||send.disabled||confirming||!input.value.trim())return;
      const draft=drafts.get(key);
      if(!draft)return;
      sending=true;send.disabled=true;input.readOnly=true;send.textContent='傳送中';warn('');
      try{
        await api('send',{no,text:draft.text,request:draft.request,through:latest},true);
        if(drafts.get(key)===draft)drafts.delete(key);
        if(!removed){input.value='';changed();await refresh(true)}
      }catch(e){
        if(!removed){warn(e.message+' 訊息已保留。');if(e.status===409)await refresh(true)}
      }finally{
        sending=false;input.readOnly=false;send.replaceChildren(icon('send'),'傳送');resize();
      }
    }
    const timer=setInterval(()=>refresh(),5500);
    const visibility=()=>{if(!document.hidden)refresh()};
    document.addEventListener('visibilitychange',visibility);
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(!removed&&followLatest){bottom();mark()}}):null;
    observer?.observe(scroll);
    refresh();
    return {refresh,stop(){removed=true;clearInterval(timer);observer?.disconnect();document.removeEventListener('visibilitychange',visibility)}};
  }
  window.OrderDesk={node,button,icon,tool,client,time,conversation,status,statesBuyer};
})();
