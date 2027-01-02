/* 公開活動快照和私有訂單報價。活動不改寫原價，不在瀏覽器計算成交折扣。 */
(function () {
  'use strict';
  const api = String(window.MELLOW_API_BASE || document.querySelector('meta[name="mellow-api"]')?.content || '').replace(/\/+$/, '');
  const catalogVersion = document.querySelector('meta[name="mellow-catalog"]')?.content;
  const offline = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !window.MELLOW_API_BASE && api !== location.origin;
  const sku = s => String(s || '').toUpperCase().trim();
  const money = n => 'NT$' + (n / 100).toLocaleString('zh-TW');
  const cents = n => Number.isSafeInteger(n) && n >= 0;
  const validString = t => typeof t === 'string' && t.length > 0 && t.length <= 120;
  const unavailable = () => new Error('優惠金額暫時無法確認，請連線後重試。');
  let manifest = null;
  let map = new Map();
  let active = null;
  let expire = 0;
  let offset = 0;
  let timer;
  let sequence = 0;
  const now = () => Date.now() + offset;
  const offer = (key, original) => {
    const item = map.get(sku(key));
    if (!item || now() >= Date.parse(item.endAt) || Date.now() >= expire) return null;
    if (original != null && item.baseCents !== Number(original) * 100) return null;
    return item;
  };
  const visibleAt = (row, place) => Boolean(row && (!Array.isArray(row.placements) || row.placements.includes(place)));
  const unit = (key, original) => (offer(key, original)?.publicCents / 100) || original;
  const selected = () => new URLSearchParams(location.search).get('promo') || '';
  const matches = key => {
    const filter = selected();
    if (!filter) return true;
    const entry = offer(key);
    return Boolean(entry && (filter === 'all' || entry.campaignId === filter));
  };

  async function request(path, options) {
    if (offline || !catalogVersion) throw unavailable();
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (options.signal?.aborted) abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, 9500);
    try {
      const res = await fetch(api + path, { ...options, signal: controller.signal });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.ok === false) {
        const error = unavailable();
        const detail = body?.message || body?.error;
        if (validString(detail)) error.message = detail;
        error.status = res.status;
        error.code = body?.code;
        throw error;
      }
      return { body, headers: res.headers };
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abort);
    }
  }

  function accept(data, headers) {
    if (data.catalogVersion !== catalogVersion || !validString(data.version) || !Array.isArray(data.items)) throw unavailable();
    const snapshot = new Map();
    const clock = Date.parse(data.serverTime);
    const age = Math.max(0, Number(headers.get('Age')) || 0) * 1000;
    if (!Number.isFinite(clock + age)) throw unavailable();
    offset = clock + age - Date.now();
    let ttl = Math.min(30000, Date.parse(data.validUntil) - now());
    for (const row of data.items) {
      if (!validString(row?.sku) || !validString(row.title) || !validString(row.campaignId) ||
          snapshot.has(sku(row.sku)) || !cents(row.baseCents) || !cents(row.publicCents) ||
          row.publicCents <= 0 || row.publicCents >= row.baseCents || row.publicCents % 100 || row.baseCents % 100) throw unavailable();
      ttl = Math.min(ttl, Date.parse(row.endAt) - now());
      snapshot.set(sku(row.sku), Object.freeze(row));
    }
    if (!(ttl > 0)) throw unavailable();
    expire = Date.now() + ttl;
    map = snapshot;
    manifest = data;
  }

  function broadcast() {
    sequence++;
    document.dispatchEvent(new CustomEvent('mellow:promotions', { detail: { version: manifest?.version, sequence } }));
  }

  function refresh(force = false) {
    if (active) return active;
    if (!force && manifest && Date.now() < expire) return Promise.resolve(manifest);
    clearTimeout(timer);
    const old = manifest?.version;
    let priorLost = false;
    // Expired sale labels must disappear even on a stalled mobile connection.
    const pending = old && setTimeout(() => {
      if (!manifest || Date.now() < expire) return;
      priorLost = true;
      map.clear();
      manifest = null;
      broadcast();
    }, Math.max(0,expire-Date.now()) + 250);
    active = (async () => {
      try {
        const { body, headers } = await request('/api/public/promotions?catalogVersion=' + encodeURIComponent(catalogVersion), {
          credentials: 'same-origin', cache: force ? 'reload' : 'no-cache',
        });
        accept(body.manifest || body, headers);
      } catch {
        expire = 0;
        map.clear();
        manifest = null;
      } finally {
        if (pending) clearTimeout(pending);
        if (!manifest || manifest.version !== old || priorLost) broadcast();
        if (!document.hidden && !offline) {
          const delay = manifest ? Math.max(500, expire - Date.now()) : 20000;
          timer = setTimeout(() => refresh(true), delay);
        }
        active = null;
      }
      return manifest;
    })();
    return active;
  }

  const linesFor = items => items.map(({ sku: key, qty, size, shape }, i) => ({
    lineId: 'L' + (i + 1), sku: sku(key), qty, ...(size ? { size } : {}), ...(shape ? { shape } : {}),
  }));

  function checkedQuote(data, lines, channel) {
    const bad = () => { throw unavailable(); };
    const amounts = ['goodsTwdCents','shippingTwdCents','totalTwdCents','couponDiscountTwdCents','promotionDiscountTwdCents'];
    if (!validString(data.quoteId) || data.channel !== channel || !(Date.parse(data.expiresAt) > now()) ||
        !amounts.every(key => cents(data[key])) || !Array.isArray(data.allocations) ||
        !['regular','coupon','promotion'].includes(data.winner)) bad();
    const wanted = new Map(lines.map(line => [line.lineId, line]));
    let gross = 0, promotion = 0, coupon = 0;
    const used = new Set();
    for (const u of data.allocations) {
      const line = wanted.get(u.lineId);
      const id = u.lineId + '/' + u.unitNo;
      if (!line || sku(u.sku) !== line.sku || used.has(id) || !Number.isInteger(u.unitNo) || u.unitNo < 1 || u.unitNo > line.qty ||
          ![u.baseCents,u.netCents,u.discountCents].every(cents) || !u.netCents ||
          u.baseCents - u.discountCents !== u.netCents || (u.netCents % 100) ||
          !['regular','coupon','promotion'].includes(u.source) ||
          (u.source === 'regular' ? u.discountCents !== 0 : u.source !== data.winner || !u.discountCents || !validString(u.sourceId))) bad();
      used.add(id);
      gross += u.baseCents;
      if (u.source === 'promotion') promotion += u.discountCents;
      if (u.source === 'coupon') {
        if (coupon) bad();
        coupon += u.discountCents;
      }
    }
    if (used.size !== lines.reduce((n,r) => n + r.qty,0) || gross !== data.goodsTwdCents ||
        promotion !== data.promotionDiscountTwdCents || coupon !== data.couponDiscountTwdCents ||
        gross - promotion - coupon + data.shippingTwdCents !== data.totalTwdCents ||
        data.winner !== (promotion ? 'promotion' : coupon ? 'coupon' : 'regular')) bad();
    return data;
  }

  async function quote(items, channel, signal, retry = true, pickup = {}) {
    await window.MellowEngagement?.ready;
    const current = await refresh();
    if (!current) throw unavailable();
    const lines = linesFor(items);
    try {
      const { body } = await request('/api/public/checkout-quote', {
        method: 'POST', credentials: 'include', cache: 'no-store', signal,
        headers: { 'Content-Type':'application/json', 'X-Warehouse':'1' },
        body: JSON.stringify({ ...pickup, channel, lines, catalogVersion, manifestVersion: current.version }),
      });
      return checkedQuote(body.quote || body, lines, channel);
    } catch (e) {
      if (e.status === 409 && retry && !signal?.aborted) {
        await refresh(true);
        return quote(items, channel, signal, false, pickup);
      }
      throw e;
    }
  }
  const title = q => q.winner === 'coupon' ? '驚喜盒券' : q.winner === 'promotion' ? '活動折扣' : '一般售價';
  const couponFrom = q => {
    const row = q.allocations.find(x => x.source === 'coupon');
    return row ? { id: row.sourceId, sku: row.sku, discountTwdCents: row.discountCents } : null;
  };
  const summary = q => {
    const note = Array.isArray(q.notices) && q.notices.filter(validString).join(' ');
    if (note) return note;
    if (q.winner === 'coupon') return '已選擇整單最省的盒券，只折指定商品一件。';
    if (q.winner === 'promotion') {
      const hasCoupon = window.MellowCoupons?.bestForSkus?.(q.allocations.map(u=>u.sku));
      return hasCoupon ? '整單選用活動價，未使用的驚喜盒券仍保留。' : '已自動套用活動價，整單與驚喜盒券擇優。';
    }
    return '已核對商品金額。';
  };
  function lineTotals(q) {
    const totals = new Map();
    for (const u of q.allocations) {
      const line = totals.get(u.lineId) || { base: 0, net: 0 };
      line.base += u.baseCents;
      line.net += u.netCents;
      totals.set(u.lineId,line);
    }
    return [...totals.keys()].sort((a,b) => Number(a.slice(1))-Number(b.slice(1))).map(k=>totals.get(k));
  }

  // Remember a price a buyer actually saw. It may require confirmation, never set a payable amount.
  const remembered = 'mnc:cart-seen-offers';
  function rememberCart(lines) {
    try {
      const before = JSON.parse(localStorage.getItem(remembered) || '{}');
      const visible = {};
      for (const { sku:key } of lines) {
        const amount = offer(key)?.publicCents;
        const prior = before?.[key];
        const seen = cents(prior) && prior > 0 ? Math.min(prior,amount ?? prior) : amount;
        if (seen) visible[key] = seen;
      }
      if (lines.length) localStorage.setItem(remembered,JSON.stringify(visible));
      else localStorage.removeItem(remembered);
    } catch {}
  }
  function seenPrice(q) {
    try {
      const before = JSON.parse(localStorage.getItem(remembered) || '{}');
      const seen = q.allocations.reduce((n,u) => {
        const price = before?.[u.sku];
        return n + (price && cents(price) ? Math.min(price,u.baseCents) : u.baseCents);
      },q.shippingTwdCents);
      return seen < q.totalTwdCents ? seen : null;
    } catch { return null; }
  }

  window.MellowPromotions = {
    rememberCart, seenPrice,
    now, money, unit, offer, visibleAt, selected, matches, refresh, quote, linesFor, lineTotals, title, couponFrom, summary,
    state: () => manifest,
  };
  window.MellowPromotions.ready = refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else refresh(true);
  });
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(true); });
})();
