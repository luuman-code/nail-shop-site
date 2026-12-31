/* 收藏價格變動提醒（被動式）。
   基準價是收藏當下的商品價格；目前價格由正式站 /prices.json 與
   MellowCoupons 的可用驚喜盒折扣共同決定。server 只負責保存收藏基準。 */
(function () {
  const state = { prices: null, loading: null, ready: false };
  const listeners = new Set();
  const cleanSku = (value) => String(value || '').trim().toUpperCase();
  const priceOf = (value) => {
    const n = Number(value);
    return value !== '' && value != null && Number.isInteger(n) && n > 0 ? n : null;
  };
  const timeOf = (value) => {
    const n = Date.parse(String(value || ''));
    return Number.isFinite(n) ? n : 0;
  };

  function favorites() {
    try {
      return window.MellowLibrary?.favorites?.() || [];
    } catch {
      return [];
    }
  }

  function currentListPrice(sku, favorite) {
    if (state.prices && Number.isInteger(state.prices[sku])) return state.prices[sku];
    return priceOf(favorite?.product?.priceTwd);
  }

  function currentCoupon(sku) {
    const coupon = window.MellowCoupons?.bestForSku?.(sku);
    if (!coupon) return null;
    const finalTwd = Number(coupon.finalPriceTwdCents) / 100;
    if (!Number.isFinite(finalTwd) || finalTwd < 0) return null;
    const listTwd = Number(coupon.listPriceTwdCents) / 100;
    return {
      ...coupon,
      finalTwd,
      listTwd: Number.isFinite(listTwd) && listTwd > 0 ? listTwd : null,
    };
  }

  // Saved locally per SKU + original addition time, never sent as a purchase price.
  const storage = 'mnc_favorite_price_v2';
  const silent = 'mnc_favorite_price_silent';
  let records = {};
  let muted = false;
  function reload() {
    try {
      const data = JSON.parse(localStorage.getItem(storage));
      records = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
      muted = localStorage.getItem(silent) === '1';
    } catch {}
  }
  function persist() {
    try { localStorage.setItem(storage,JSON.stringify(records)); } catch {}
  }
  reload();
  function onFavorite(key) {
    const favorite = window.MellowLibrary?.favoriteOf?.(key);
    const base = favorite && (priceOf(favorite.priceAtAdd) ?? priceOf(favorite.product?.priceTwd));
    if (!base) delete records[key];
    else {
      const current = window.MellowPromotions?.offer?.(key,base);
      const publicPrice = current ? current.publicCents / 100 : base;
      const effective = Math.min(publicPrice,currentCoupon(key)?.finalTwd ?? base);
      records[key] = { addedAt:favorite.addedAt, publicPrice, effective, seen:effective, hadOffer:!!current };
    }
    persist();
  }
  function changeFor(sku) {
    const key = cleanSku(sku);
    const favorite = window.MellowLibrary?.favoriteOf?.(key);
    if (!favorite || favorite.available === false || favorite.product?.availability === 'sold_out') return null;
    const listTwd = currentListPrice(key, favorite);
    const original = priceOf(favorite.priceAtAdd) ?? priceOf(favorite.product?.priceTwd);
    if (original == null || listTwd == null) return null;
    const cached = records[key]?.addedAt === favorite.addedAt ? records[key] : null;
    const current = window.MellowPromotions?.offer?.(key, listTwd);
    const showAlert = !current || window.MellowPromotions.visibleAt(current,'library');
    const coupon = currentCoupon(key);
    const couponIsNew = timeOf(coupon?.issuedAt) > timeOf(favorite.addedAt) && timeOf(favorite.addedAt)>0;
    const oldCoupon = !couponIsNew && coupon?.finalTwd != null ? coupon.finalTwd : original;
    const publicTwd = current ? current.publicCents/100 : listTwd;
    const effectiveTwd = Math.min(publicTwd, coupon?.finalTwd ?? listTwd);
    const baselineTwd = priceOf(cached?.effective) ?? Math.min(original,oldCoupon);
    const effectiveDiffTwd = effectiveTwd - baselineTwd;
    const listDiffTwd = listTwd - original;
    const pending = !window.MellowPromotions?.state?.() && cached?.hadOffer;
    if (pending && !listDiffTwd) return null;
    if (!showAlert && !listDiffTwd && (!couponIsNew || effectiveTwd === publicTwd)) return null;
    const ended = !current && cached?.hadOffer && !listDiffTwd && effectiveTwd===listTwd;
    if (!ended && !effectiveDiffTwd && !listDiffTwd) return null;
    if (!current && !listDiffTwd && !couponIsNew && !ended && !cached?.hadOffer) return null;
    const direction = ended ? 'ended' : effectiveDiffTwd < 0 ? 'down' :
      current && !listDiffTwd ? 'changed' : effectiveDiffTwd > 0 ? 'up' : 'changed';
    return {
      sku: key, addedAt:favorite.addedAt, baselineTwd, listTwd, publicTwd, effectiveTwd, listDiffTwd,
      effectiveDiffTwd, direction, current, unknownInitial: !!current && !cached && !listDiffTwd,
      unread: !ended && cached?.seen !== effectiveTwd,
      coupon: coupon ? { ...coupon, isNew:couponIsNew } : null,
    };
  }
  function markRead(list) {
    let dirty = false;
    for (const change of list) {
      const key = change.sku;
      const prev = records[key]?.addedAt === change.addedAt ? records[key] : null;
      const version = window.MellowPromotions?.state?.()?.version;
      if (prev?.seen === change.effectiveTwd && prev?.version === version) continue;
      records[key] = { ...prev, addedAt:change.addedAt, seen:change.effectiveTwd, version,
        hadOffer:!!change.current || !!prev?.hadOffer };
      dirty = true;
    }
    if (dirty) {
      persist();
      updateBadges();
    }
  }
  function setMuted(value) {
    muted = Boolean(value);
    try { localStorage.setItem(silent, muted ? '1' : '0'); } catch {}
    notify();
  }

  function changes() {
    return favorites()
      .map((favorite) => changeFor(favorite.sku))
      .filter(Boolean)
      .sort((a, b) => timeOf(b.addedAt) - timeOf(a.addedAt));
  }

  function updateBadges() {
    const list = changes();
    const unread = list.filter(change => change.unread && change.direction === 'down');
    const host = document.getElementById('prFavorites');
    if (host) {
      host.hidden = muted || !unread.length;
      if (!host.hidden) {
        const link = document.createElement('a');
        link.textContent = '你收藏的 ' + unread.length + ' 款有優惠，前往甲片櫃 →';
        link.href = '/library/?price=down#favorites';
        link.onclick = () => window.MellowPromotions?.track?.('favorite',unread[0]?.sku);
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.textContent = '已讀';
        dismiss.onclick = () => markRead(unread);
        host.replaceChildren(link,dismiss);
      }
    }
    document.querySelectorAll('[data-library-price-alert]').forEach((badge) => {
      badge.hidden = muted || !list.length;
      badge.dataset.read = list.some(row => row.unread) ? 'no' : 'yes';
      badge.textContent = list.length > 99 ? '99+' : String(list.length);
      badge.setAttribute(
        'aria-label',
        list.length
          ? `甲片櫃有 ${list.length} 款收藏價格有變動`
          : '甲片櫃沒有收藏價格變動',
      );
      badge.title = list.length ? `${list.length} 款收藏價格有變動` : '';
    });
    return list;
  }

  function notify() {
    const list = updateBadges();
    for (const listener of [...listeners]) {
      try {
        listener(list);
      } catch {
        /* 單一訂閱者失敗不影響其他 UI */
      }
    }
    document.dispatchEvent(
      new CustomEvent('mellow:price-alerts', { detail: { changes: list } }),
    );
    return list;
  }

  async function loadPrices() {
    if (state.prices) return state.prices;
    if (state.loading) return state.loading;
    state.loading = fetch('/prices.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const prices = data?.prices && typeof data.prices === 'object' ? data.prices : {};
        const clean = {};
        for (const [sku, price] of Object.entries(prices)) {
          const n = priceOf(price);
          if (n != null) clean[cleanSku(sku)] = n;
        }
        state.prices = clean;
        return clean;
      })
      .catch(() => {
        state.prices = {};
        return state.prices;
      })
      .finally(() => {
        state.loading = null;
      });
    return state.loading;
  }

  async function refresh() {
    try {
      await window.MellowLibrary?.ready;
      await window.MellowCoupons?.ready;
      await window.MellowPromotions?.ready;
    } catch {
      /* 任一邊失敗仍用目前手上資料更新 */
    }
    if (favorites().length) await loadPrices();
    notify();
    return changes();
  }

  window.MellowPriceAlerts = {
    ready: refresh(),
    refresh,
    changes,
    changeFor,
    updateBadges,
    markRead, onFavorite, setMuted, isMuted: () => muted,
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  window.MellowLibrary?.subscribe(() => {
    const list = notify();
    if (favorites().length && !state.prices) loadPrices().then(() => notify());
    return list;
  });
  document.addEventListener('mellow:promotions', () => {
    state.prices = null;
    refresh();
  });
  document.addEventListener('mellow:coupons', () => {
    notify();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { state.prices = null; refresh(); }
  });
  window.addEventListener('storage', (event) => {
    if (event.key === storage || event.key === silent) {reload(); notify();}
    if (event.key === 'mellow_library_v1') refresh();
  });
  document.addEventListener('DOMContentLoaded', () => {
    refresh();
  });
})();
