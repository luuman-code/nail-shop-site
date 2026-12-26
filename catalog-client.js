/* 公開目錄 client：讀取 build 產生的 /catalog.json，版本不同才通知頁面更新。 */
(function (global) {
  'use strict';

  const catalogUrl = (cacheBust) => `/catalog.json${cacheBust ? `?ts=${Date.now()}` : ''}`;

  async function versionChanged(version) {
    if (!version) return true;
    const controller = new AbortController();
    const timer = global.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('/catalog-version.json?ts=' + Date.now(), {
        cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
      });
      // During rolling updates an older copy of the site may not have a marker.
      if (!res.ok) return true;
      const marker = await res.json();
      return marker?.version !== version;
    } catch {
      return true;
    } finally {
      global.clearTimeout(timer);
    }
  }

  async function fetchCatalog() {
    const controller = new AbortController();
    const timer = global.setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(catalogUrl(true), {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.version || !Array.isArray(data.products)) {
        throw new Error('無法讀取最新商品目錄');
      }
      return data;
    } finally {
      global.clearTimeout(timer);
    }
  }

  /**
   * 只回報版本變更；不覆蓋頁面正在輸入的搜尋條件、timeline 或目前卡片。
   * 由 mobile-deck 決定如何把新目錄套回目前畫面。
   */
  function startRevalidation({ initialVersion, onUpdate, intervalMs = 60000 } = {}) {
    if (typeof onUpdate !== 'function') return () => {};
    let stopped = false;
    let version = String(initialVersion || '');
    let lastCheck = 0;
    let inFlight = false;

    const check = async () => {
      if (stopped || inFlight || document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck < Math.min(intervalMs, 15000)) return;
      lastCheck = Date.now();
      inFlight = true;
      try {
        if (!await versionChanged(version) || stopped || document.hidden) return;
        const next = await fetchCatalog();
        if (!stopped && next.version !== version) {
          version = next.version;
          onUpdate(next);
        }
      } catch {
        /* 目錄檢查失敗不影響目前卡片；下次可見時再試。 */
      } finally {
        inFlight = false;
      }
    };

    const timer = global.setInterval(check, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const first = global.setTimeout(check, 2200);

    return () => {
      stopped = true;
      global.clearTimeout(first);
      global.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }

  global.MellowCatalogClient = { fetchCatalog, startRevalidation };
})(globalThis);
