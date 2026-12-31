/* 每日驚喜盒／優惠券前端共用。server 才是資格、金額、券狀態的權威。 */
(function () {
  const meta = document.querySelector('meta[name="mellow-api"]');
  const apiBase = String(window.MELLOW_API_BASE || meta?.content || 'https://order.saas.cab').replace(/\/+$/, '');
  // 本機靜態預覽（沒有明確指定 API base）不要把請求打到正式站；
  // 需要在本機測優惠時，請在測試／預覽明確設定 window.MELLOW_API_BASE。
  const localWithoutApi =
    /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(location.hostname) && !window.MELLOW_API_BASE;
  let current = null;
  let inflight = null;

  const cleanSku = (sku) => String(sku || '').trim().toUpperCase();
  const nowMs = () => Date.now();
  async function requestState() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`${apiBase}/api/public/coupons/state`, {
        credentials: 'include',
        headers: { 'X-Warehouse': '1' },
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok || data?.ok === false || !data) {
        const error = new Error(data?.error || `優惠讀取失敗（${res.status}）`);
        error.status = res.status;
        error.code = data?.code || '';
        throw error;
      }
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function refresh() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        if (localWithoutApi) {
          current = { campaign: null, boxes: [], coupons: [], dailyUsed: 0, dailyRemaining: 0, unopened: 0, today: '' };
          updateBadges();
          document.dispatchEvent(new CustomEvent('mellow:coupons', { detail: current }));
          return current;
        }
        const initialVisitor = String(window.MellowEngagement?.visitorId || '');
        const data = await requestState();
        current = data;
        updateBadges();
        document.dispatchEvent(new CustomEvent('mellow:coupons', { detail: current }));
        // 先用本機 visitor 立刻取券；若背景 visits API 把訪客合併成另一個 ID，
        // 再補一次 refresh，不讓第一批券／盒子被 identity 的裝置指紋計算拖住。
        if (initialVisitor) {
          Promise.resolve(window.MellowEngagement?.ready)
            .then(() => {
              const after = String(window.MellowEngagement?.visitorId || '');
              if (after && after !== initialVisitor) window.setTimeout(() => refresh(), 0);
            })
            .catch(() => {});
        }
        return current;
      } catch (error) {
        current = null;
        updateBadges();
        document.dispatchEvent(new CustomEvent('mellow:coupons-error', { detail: error }));
        return null;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  function updateBadges() {
    const usable = current?.coupons?.filter(isUsable).length || 0;
    const unopened = Number(current?.unopened) || 0;
    const campaign = current?.campaign;
    const claimable =
      campaign?.active && Number(campaign.budgetAvailableTwdCents) > 0
        ? Math.max(
            0,
            Math.min(
              Number(current?.dailyRemaining) || 0,
              (Number(campaign.maxUnopened) || 0) - unopened,
            ),
          )
        : 0;
    const count = (Number(current?.totalUnopened ?? unopened) || 0) + usable + claimable;
    document.querySelectorAll('[data-coupon-badge]').forEach((badge) => {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = count <= 0;
    });
  }

  const isUsable = (coupon) =>
    Boolean(coupon) &&
    (coupon.status === 'active' || coupon.status === 'restored') &&
    (coupon.usable === undefined || coupon.usable === true) &&
    (!coupon.expiresAt || Date.parse(coupon.expiresAt) > nowMs());

  const usableCoupons = () => (current?.coupons || []).filter(isUsable);

  function bestForSkus(skus) {
    const wanted = new Set([...(skus || [])].map(cleanSku).filter(Boolean));
    if (!wanted.size) return null;
    return (
      usableCoupons()
        .filter((coupon) => wanted.has(cleanSku(coupon.sku)))
        .sort((a, b) => {
          const discount = (Number(b.discountTwdCents) || 0) - (Number(a.discountTwdCents) || 0);
          if (discount) return discount;
          return String(a.expiresAt || '').localeCompare(String(b.expiresAt || ''));
        })[0] || null
    );
  }

  const bestForSku = (sku) => bestForSkus([sku]);

  const formatTwd = (cents) => `NT$${Math.round((Number(cents) || 0) / 100).toLocaleString('zh-TW')}`;
  const formatDate = (iso) => {
    if (!iso) return '—';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '—';
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  };

  const track = (type, detail = {}) => {
    try {
      window.MellowEngagement?.track?.(type, detail);
    } catch {}
  };

  window.MellowCoupons = {
    apiBase,
    ready: refresh(),
    refresh,
    state: () => current,
    usableCoupons,
    bestForSku,
    bestForSkus,
    formatTwd,
    formatDate,
    track,
    updateBadges,
  };
  document.addEventListener('DOMContentLoaded', updateBadges);
})();
