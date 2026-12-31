/* 活動橫幅、單品售價和曝光。原始售價保留作為收藏比較基準。 */
(() => {
  const promo = window.MellowPromotions;
  if (!promo) return;
  const delivered = new Set();
  const api = String(window.MELLOW_API_BASE || document.querySelector('meta[name="mellow-api"]')?.content || '').replace(/\/+$/, '');
  const focusId = promo.selected();
  const when = iso => new Intl.DateTimeFormat('zh-TW', { timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23' }).format(new Date(iso));
  const link = (title,href) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = title;
    return a;
  };
  function track(kind, sku) {
    const row = promo.offer(sku);
    const version = promo.state()?.version;
    if (!row || !version) return;
    const id = [version, kind, row.campaignId, row.sku].join('/');
    if (delivered.has(id)) return;
    delivered.add(id);
    fetch(api + '/api/public/promotions/event', {
      method: 'POST', credentials: 'include', keepalive:true, cache: 'no-store',
      headers: { 'Content-Type':'application/json','X-Warehouse':'1' },
      body: JSON.stringify({ kind, sku: row.sku, campaignId: row.campaignId, version }),
    }).catch(() => {});
  }
  const observing = 'IntersectionObserver' in window && new IntersectionObserver(list => {
    if (document.hidden) return;
    list.forEach(item => {
      if (item.isIntersecting && item.intersectionRatio >= .4) {
        track('view',item.target.dataset.prSku);
        observing.unobserve(item.target);
      }
    });
  }, { threshold:[.4] });
  function observe(host,sku) {
    host.dataset.prSku = sku;
    if (observing) observing.observe(host);
  }
  function paintPrice(price, row, compact = false) {
    if (!price) return;
    if (!row) {
      if (price.dataset.prOriginal != null) {
        price.textContent = price.dataset.prOriginal;
        delete price.dataset.prOriginal;
        price.classList.remove('pr-sale');
      }
      return;
    }
    if (price.dataset.prOriginal == null) price.dataset.prOriginal = price.textContent;
    price.classList.add('pr-sale');
    price.textContent = promo.money(row.publicCents);
    if (!compact) {
      const prior = document.createElement('del');
      prior.textContent = promo.money(row.baseCents);
      price.append(prior);
    }
  }
  function decorate(card) {
    if (!card?.dataset?.sku) return;
    const row = promo.offer(card.dataset.sku, card.dataset.prList || null);
    const foot = card.querySelector('.product-card__foot');
    if (!foot) return;
    paintPrice(foot.querySelector('.price'), row);
    foot.classList.toggle('pr-foot', !!row);
    const media = card.querySelector('.product-card__media');
    if (!media) return;
    const label = media.querySelector('.pr-badge');
    if (promo.visibleAt(row, 'catalog')) {
      if (!label) {
        const tag = document.createElement('span');
        tag.className = 'pr-badge';
        tag.textContent = '活動價';
        media.append(tag);
      }
      observe(card,row.sku);
    } else {
      label?.remove();
      if (observing) observing.unobserve(card);
    }
  }
  function detail() {
    const info = document.getElementById('productPromotion');
    if (!info) return;
    const sku = info.dataset.sku;
    const item = promo.offer(sku,info.dataset.prList);
    paintPrice(document.querySelector('.buybox__price .price'), item);
    paintPrice(document.querySelector('.buybar__price'), item, true);
    info.replaceChildren();
    info.hidden = !promo.visibleAt(item, 'detail');
    if (info.hidden) return;
    const title = document.createElement('strong');
    title.textContent = item.title + ' · 每件省 ' + promo.money(item.baseCents - item.publicCents);
    const sub = document.createElement('span');
    sub.textContent = '至 ' + when(item.endAt) + '（台灣時間）· 結帳自動擇優，額度用完為止';
    info.append(title, sub, link('更多活動款 →', '/shop/?promo=' + encodeURIComponent(item.campaignId)));
    observe(info,sku);
    track('open',sku);
  }
  function activeCampaigns(place) {
    const campaigns = new Map();
    for (const row of promo.state()?.items || []) {
      if (promo.offer(row.sku) && (!place || promo.visibleAt(row,place)) && !campaigns.has(row.campaignId)) campaigns.set(row.campaignId,row);
    }
    return [...campaigns.values()];
  }
  function home() {
    const host = document.getElementById('prHome');
    if (!host) return;
    const campaigns = activeCampaigns('hero');
    const current = campaigns[0];
    host.hidden = !current;
    if (!current) return;
    const key = 'mnc:closed-promo:' + promo.state().version;
    try { if (sessionStorage.getItem(key)) {host.hidden=true;return;} } catch {}
    const href = '/shop/?promo=' + (campaigns.length === 1 ? encodeURIComponent(current.campaignId) : 'all');
    const button = link('', href);
    const title = document.createElement('strong');
    const caption = document.createElement('small');
    title.textContent = campaigns.length === 1 ? current.title : '精選活動款';
    caption.textContent = '結帳自動折' + (campaigns.length === 1 ? ' · 至 ' + when(current.endAt) : ' · 額度用完為止');
    const copy = document.createElement('span');
    copy.append(title, caption);
    const action = document.createElement('span');
    action.textContent = '看活動款 →';
    button.append(copy,action);
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label','收起活動提示');
    close.textContent = '×';
    close.onclick = () => {
      host.hidden=true;
      try { sessionStorage.setItem(key,'1'); } catch {}
    };
    host.replaceChildren(button, close);
    observe(button,current.sku);
  }
  function filters() {
    const holder = document.getElementById('prShop');
    if (!holder) return;
    const campaigns = activeCampaigns();
    holder.hidden = !campaigns.length && !focusId;
    holder.replaceChildren();
    if (holder.hidden) return;
    const url = new URL(location.href);
    url.searchParams.delete('page');
    url.searchParams.delete('promo');
    url.hash='shopResults';
    const all = link('全部款式',url.href);
    if (!focusId) all.setAttribute('aria-current','page');
    holder.append(all);
    const append = (id,title) => {
      url.searchParams.set('promo',id);
      const a = link(title,url.href);
      if (focusId===id) a.setAttribute('aria-current','page');
      holder.append(a);
    };
    if (campaigns.length) append('all','只看活動款');
    if (campaigns.length > 1 || (focusId && focusId!=='all')) {
      for (const row of campaigns) append(row.campaignId,row.title);
    }
    if (focusId && !campaigns.some(row=>focusId==='all' || focusId===row.campaignId)) {
      const ended = document.createElement('span');
      ended.textContent = promo.state() ? '活動已結束或額度已用完，歡迎逛逛其他款式。' : '正在確認優惠，請稍後重試。';
      holder.append(ended);
    }
  }
  function update() {
    const main = document.querySelector('main');
    if (main && document.querySelector('#prHome,#prShop,#productPromotion,#prFavoriteTools')) {
      let status = main.querySelector('#prStatus');
      if (promo.state()) status?.remove();
      else if (!status) {
        status = document.createElement('aside');
        status.id = 'prStatus';
        status.className = 'container pr-checkout';
        status.setAttribute('role','status');
        status.textContent = '優惠確認中，暫時顯示原價。確認金額後才能送出訂單。';
        main.prepend(status);
      }
    }
    home();
    filters();
    detail();
    document.querySelectorAll('.product-card[data-sku]').forEach(decorate);
  }
  Object.assign(promo, { track, observe, decorate, when });
  document.addEventListener('mellow:promotions', update);
  if (promo.state()) update();
  document.addEventListener('click', event => {
    const card = event.target.closest('a[data-pr-sku],a[data-sku]');
    if (card) track(card.dataset.context === 'library_favorites' ? 'favorite' : 'open',card.dataset.prSku || card.dataset.sku);
  }, true);
})();
