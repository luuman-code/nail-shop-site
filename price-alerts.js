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

  function changeFor(sku) {
    const key = cleanSku(sku);
    const favorite = window.MellowLibrary?.favoriteOf?.(key);
    if (!favorite) return null;
    const baselineTwd = priceOf(favorite.priceAtAdd) ?? priceOf(favorite.product?.priceTwd);
    const listTwd = currentListPrice(key, favorite);
    if (baselineTwd == null || listTwd == null) return null;
    const coupon = currentCoupon(key);
    const couponIssuedAt = timeOf(coupon?.issuedAt);
    const addedAt = timeOf(favorite.addedAt);
    const couponIsNew = Boolean(
      coupon &&
        Number.isFinite(coupon.finalTwd) &&
        couponIssuedAt > addedAt &&
        addedAt > 0 &&
        coupon.finalTwd !== listTwd,
    );
    const listDiffTwd = listTwd - baselineTwd;
    const effectiveTwd = coupon ? coupon.finalTwd : listTwd;
    const effectiveDiffTwd = effectiveTwd - baselineTwd;
    const changed = listDiffTwd !== 0 || couponIsNew;
    if (!changed) return null;
    let direction = 'changed';
    if (effectiveDiffTwd < 0 || listDiffTwd < 0) direction = 'down';
    else if (effectiveDiffTwd > 0 || listDiffTwd > 0) direction = 'up';
    return {
      sku: key,
      addedAt: favorite.addedAt,
      baselineTwd,
      listTwd,
      effectiveTwd,
      listDiffTwd,
      effectiveDiffTwd,
      direction,
      coupon: coupon
        ? {
            id: coupon.id,
            discountTwd: Math.round(Number(coupon.discountTwdCents) || 0) / 100,
            finalTwd: coupon.finalTwd,
            issuedAt: coupon.issuedAt || '',
            isNew: couponIsNew,
          }
        : null,
    };
  }

  function changes() {
    return favorites()
      .map((favorite) => changeFor(favorite.sku))
      .filter(Boolean)
      .sort((a, b) => timeOf(b.addedAt) - timeOf(a.addedAt));
  }

  function updateBadges() {
    const list = changes();
    document.querySelectorAll('[data-library-price-alert]').forEach((badge) => {
      badge.hidden = list.length === 0;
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
  document.addEventListener('mellow:coupons', () => {
    notify();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refresh();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === 'mellow_library_v1') refresh();
  });
  document.addEventListener('DOMContentLoaded', () => {
    refresh();
  });
})();
