/* 商店網站共用：匿名訪客識別、訪問紀錄與公開 API 位址。
   同一個瀏覽器只會產生一個 visitorId；每次頁面載入仍會送一次訪問時間。
   本機、預覽站不計入正式流量，避免測試或後台預覽污染統計。 */
(function () {
  const meta = document.querySelector('meta[name="mellow-api"]');
  const apiBase = String(meta?.content || 'https://order.saas.cab').replace(/\/+$/, '');
  const STORAGE_KEY = 'mellow_visitor_id_v1';
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(location.hostname);
  const isPreview = location.pathname.startsWith('/preview');
  const enabled = !isLocal && !isPreview && /^https?:$/.test(location.protocol);

  const makeId = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  };

  let visitorId = '';
  try {
    visitorId = localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    visitorId = '';
  }
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(visitorId)) {
    visitorId = makeId();
    try {
      localStorage.setItem(STORAGE_KEY, visitorId);
    } catch {
      /* 無痕模式或停用 storage：這次仍可用，但重新整理後會是新訪客 */
    }
  }

  window.MellowEngagement = { apiBase, visitorId, enabled, isPreview };

  if (!enabled) return;
  try {
    fetch(`${apiBase}/api/public/visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
      body: JSON.stringify({
        visitorId,
        path: location.pathname,
        referrer: document.referrer,
        language: navigator.language || '',
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* 統計失敗不影響購物 */
  }
})();
