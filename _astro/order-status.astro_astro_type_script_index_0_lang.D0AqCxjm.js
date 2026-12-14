(()=>{let e=document.getElementById(`osApp`);if(!e)return;let t=String(e.dataset.api||``).replace(/\/+$/,``),n=e.dataset.fb||`#`,r=e=>document.getElementById(e),i=r(`phone`),a=r(`no`),o=r(`lookupForm`),s=r(`err`),c=r(`results`),l=r(`summary`),u=``,d=``,f=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),p=e=>`NT$${Math.round((e||0)/100).toLocaleString(`zh-TW`)}`,m=e=>e?new Date(e).toLocaleString(`zh-TW`,{month:`2-digit`,day:`2-digit`,hour:`2-digit`,minute:`2-digit`}):`—`,h=e=>e===`PICKED_UP`?`ok`:e===`REJECTED`||e===`CANCELLED`||e===`REFUNDED`?`err`:`warn`,g=e=>e===`completed`?`ok`:e===`rejected`?`err`:`warn`;function _(e){s.textContent=e,s.hidden=!1}function v(){s.hidden=!0,s.textContent=``}function y(e){let t=e.refund;if(!t)return e.canRequestRefund?`<div class="os-refund-actions"><button class="btn os-btn" type="button" data-refund="${f(e.intakeNo)}">申請退款</button></div>`:``;let r=[];t.reason&&r.push(`<div class="os-refund-line">申請原因：${f(t.reason)}</div>`),t.decisionReason&&r.push(`<div class="os-refund-line">審核說明：${f(t.decisionReason)}</div>`);let i=[];t.requestedAt&&i.push(`申請 ${f(m(t.requestedAt))}`),t.decidedAt&&i.push(`審核 ${f(m(t.decidedAt))}`),t.completedAt&&i.push(`完成 ${f(m(t.completedAt))}`),i.length&&r.push(`<div class="os-refund-line" style="color:var(--muted);font-size:.76rem">${i.join(`・`)}</div>`),t.status===`rejected`&&r.push(`<div class="os-refund-line" style="margin-top:.35rem">如仍有疑問，請 <a class="os-link" href="${f(n)}" target="_blank" rel="noopener">私訊 Facebook 客服</a>。</div>`);let a=e.canRequestRefund?`<div class="os-refund-actions"><button class="btn os-btn" type="button" data-refund="${f(e.intakeNo)}">重新申請退款</button></div>`:``;return`<div class="os-refund os-refund--${g(t.status)}">
        <strong>退款：${f(t.statusLabel||t.status)}</strong>
        ${r.join(``)}
        ${a}
      </div>`}function b(e){let t=(e.items||[]).map(e=>`${f(e.name)}×${f(e.qty)}`).join(`、`),n=(e.timeline||[]).map(e=>`<li>${f(e.label||e.status)}${e.remark?`<span class="os-remark">${f(e.remark)}</span>`:``}<time>${f(m(e.at))}</time></li>`).join(``);return`<section class="os-card-order">
        <div class="os-head">
          <span class="os-no">${f(e.intakeNo)}</span>
          <span class="os-badge os-badge--${h(e.status)}">${f(e.statusLabel||e.status)}</span>
        </div>
        <dl class="os-meta">
          ${e.buyerName?`<dt>收件人</dt><dd>${f(e.buyerName)}</dd>`:``}
          <dt>登記時間</dt><dd>${f(m(e.createdAt))}</dd>
          <dt>取件門市</dt><dd>${f((e.pickupPlatform===`fami`?`全家 `:`7-11 `)+(e.pickupStore||``))}</dd>
          <dt>商品</dt><dd>${t||`—`}</dd>
          <dt>金額</dt><dd>${f(p(e.totalTwdCents))}（取貨時付款）</dd>
          ${e.tracking?`<dt>寄件編號</dt><dd>${f(e.tracking)}</dd>`:``}
        </dl>
        ${y(e)}
        <details class="os-details">
          <summary>看進度（${(e.timeline||[]).length} 步）</summary>
          <ul class="os-steps">${n}</ul>
        </details>
      </section>`}function x(){c.querySelectorAll(`[data-refund]`).forEach(e=>{e.addEventListener(`click`,()=>{let n=e.closest(`.os-card-order`);if(!n||n.querySelector(`.os-refund-form`))return;let r=document.createElement(`div`);r.className=`os-refund`,r.innerHTML=`<form class="os-refund-form">
            <label for="reason-${f(e.dataset.refund)}" style="display:block;font-size:.84rem;margin-bottom:.35rem">退款原因（請盡量說明商品或訂單狀況）</label>
            <textarea id="reason-${f(e.dataset.refund)}" name="reason" required minlength="2" maxlength="500" placeholder="例如：收到商品有瑕疵／款式寄錯／想取消訂單…"></textarea>
            <div class="os-form-actions">
              <button class="btn os-btn" type="button" data-cancel-refund>取消</button>
              <button class="btn btn--primary os-btn" type="submit">送出退款申請</button>
            </div>
            <div class="notice notice--red" hidden></div>
          </form>`;let i=n.querySelector(`.os-details`);i?n.insertBefore(r,i):n.append(r);let a=r.querySelector(`form`),o=r.querySelector(`.notice`);r.querySelector(`[data-cancel-refund]`).addEventListener(`click`,()=>r.remove()),a.addEventListener(`submit`,async n=>{n.preventDefault(),v();let i=(a.querySelector(`textarea`)?.value||``).trim();if(i.length<2){o.textContent=`請填寫退款原因（至少 2 個字）`,o.hidden=!1;return}let s=a.querySelector(`button[type="submit"]`);s.disabled=!0;try{let n=await fetch(`${t}/api/public/refund-request`,{method:`POST`,headers:{"Content-Type":`application/json`,"X-Warehouse":`1`},body:JSON.stringify({intakeNo:e.dataset.refund,phone:u,reason:i})}),a=await n.json().catch(()=>({}));if(!n.ok)throw Error(a.error||`送出失敗（${n.status}）`);r.remove();let o=a.message||``;await S(u,d),o&&(l.textContent=o)}catch(e){o.textContent=e.message||`送出失敗，請稍後再試`,o.hidden=!1,s.disabled=!1}})})})}async function S(e,n){v(),u=e,d=n||``,l.textContent=`查詢中…`,c.innerHTML=``;let r=`${t}/api/public/order-status?phone=${encodeURIComponent(e)}${n?`&no=${encodeURIComponent(n)}`:``}`;try{let e=await fetch(r),t=await e.json().catch(()=>({}));if(!e.ok)throw Error(t.error||`查不到訂單`);let n=t.orders||[];if(!n.length)throw Error(`查不到這個號碼的訂單`);l.textContent=`找到 ${n.length} 筆訂單`,c.innerHTML=n.map(b).join(``),x(),c.scrollIntoView({behavior:`smooth`,block:`start`})}catch(e){l.textContent=``,c.innerHTML=``,_(e.message||`查詢失敗，請稍後再試`)}}o.addEventListener(`submit`,async e=>{e.preventDefault(),v();let t=i.value.replace(/\D/g,``);if(!/^09\d{8}$/.test(t)&&!/^9\d{8}$/.test(t)){_(`請輸入手機號碼（09 開頭 10 碼）`);return}try{sessionStorage.setItem(`buyerPhone`,t)}catch{}let n=r(`go`);n.disabled=!0;try{await S(t,a.value.trim())}finally{n.disabled=!1}});let C=new URLSearchParams(location.search);C.get(`no`)&&(a.value=C.get(`no`));let w=``;try{w=sessionStorage.getItem(`buyerPhone`)||``}catch{}w&&(i.value=w,setTimeout(()=>{S(w,a.value.trim())},100))})();