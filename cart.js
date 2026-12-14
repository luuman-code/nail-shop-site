/* 獨立站購物車（純 localStorage，不用登入）。
   只存 SKU 與數量；價格、名稱、圖片都由購物車頁用當次建置的商品資料重新對照，
   避免舊價格留在瀏覽器裡。送出到超商登記頁時用 ?items=SKU:數量,SKU:數量 帶過去，
   所以 shop.saas.cab 與 order.saas.cab 不同網域也能帶入。 */
(function () {
  const KEY = 'nail_shop_cart_v1';
  const MAX_QTY = 20;

  const cleanSku = (sku) => String(sku || '').trim().toUpperCase();
  const cleanQty = (qty) => Math.max(1, Math.min(MAX_QTY, Math.round(Number(qty) || 1)));

  function read() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const merged = new Map();
      for (const item of raw) {
        const sku = cleanSku(item?.sku);
        if (!sku) continue;
        const qty = cleanQty(item?.qty);
        merged.set(sku, Math.min(MAX_QTY, (merged.get(sku) || 0) + qty));
      }
      return [...merged.entries()].map(([sku, qty]) => ({ sku, qty }));
    } catch {
      return [];
    }
  }

  function write(items) {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {}
    renderBadge();
    document.dispatchEvent(new CustomEvent('nailcart:change'));
  }

  function add(sku, qty = 1) {
    const key = cleanSku(sku);
    if (!key) return;
    const items = read();
    const found = items.find((i) => i.sku === key);
    if (found) found.qty = Math.min(MAX_QTY, found.qty + cleanQty(qty));
    else items.push({ sku: key, qty: cleanQty(qty) });
    write(items);
  }

  function setQty(sku, qty) {
    const key = cleanSku(sku);
    const items = read();
    const item = items.find((i) => i.sku === key);
    if (!item) return;
    if (Number(qty) <= 0) {
      write(items.filter((i) => i.sku !== key));
      return;
    }
    item.qty = cleanQty(qty);
    write(items);
  }

  function remove(sku) {
    const key = cleanSku(sku);
    write(read().filter((i) => i.sku !== key));
  }

  function clear() {
    write([]);
  }

  function count() {
    return read().reduce((sum, i) => sum + i.qty, 0);
  }

  function renderBadge() {
    const n = count();
    document.querySelectorAll('[data-cart-count]').forEach((el) => {
      el.textContent = n > 99 ? '99+' : String(n);
      el.hidden = n === 0;
    });
  }

  // 任何頁面的「加入購物車」按鈕都走這一個事件
  document.addEventListener('click', (event) => {
    const btn = event.target && event.target.closest ? event.target.closest('[data-add-to-cart]') : null;
    if (!btn) return;
    add(btn.dataset.addToCart, Number(btn.dataset.qty || 1));
    const oldText = btn.textContent;
    btn.textContent = '已加入購物車 ✓';
    btn.disabled = true;
    window.setTimeout(() => {
      btn.textContent = oldText;
      btn.disabled = false;
    }, 1300);
  });

  window.addEventListener('storage', (event) => {
    if (event.key === KEY) renderBadge();
  });

  renderBadge();
  document.addEventListener('DOMContentLoaded', renderBadge);

  window.NailCart = { read, add, setQty, remove, clear, count, items: read };
})();
