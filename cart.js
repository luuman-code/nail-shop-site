/* 獨立站購物車（純 localStorage，不用登入）。
   只存 SKU、尺寸、甲型與數量。另存看過的活動金額供漲價時提示，價格一律依伺服器報價。 */
(function () {
  const KEY = 'nail_shop_cart_v1';
  const MAX_QTY = 99;

  const cleanSku = (sku) => String(sku || '').trim().toUpperCase();
  const cleanSize = (size) => String(size || '').trim().slice(0, 30);
  const currentShape = value => new Map([['細狗尖','細長尖'],['细狗尖','細長尖'],['長芭蕾','長梯'],['长芭蕾','長梯'],['开心果','開心果']]).get(value) || value;
  const cleanShape = (shape) => currentShape(String(shape || '').trim().slice(0, 30));
  const cleanQty = (qty) => Math.max(1, Math.min(MAX_QTY, Math.round(Number(qty) || 1)));
  const keyOf = (item) => `${cleanSku(item.sku)}|${cleanSize(item.size)}|${cleanShape(item.shape)}`;

  function read() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const merged = new Map();
      for (const item of raw) {
        const sku = cleanSku(item?.sku);
        if (!sku) continue;
        const size = cleanSize(item?.size);
        const shape = cleanShape(item?.shape);
        const key = `${sku}|${size}|${shape}`;
        const qty = cleanQty(item?.qty);
        merged.set(key, Math.min(MAX_QTY, (merged.get(key) || 0) + qty));
      }
      return [...merged.entries()].map(([key, qty]) => {
        const [sku, size = '', ...shapeParts] = key.split('|');
        return { sku, size, shape: shapeParts.join('|'), qty };
      });
    } catch {
      return [];
    }
  }

  function write(items) {
    let ok = true;
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      ok = false;
    }
    if (ok) window.MellowPromotions?.rememberCart?.(items);
    renderBadge();
    document.dispatchEvent(new CustomEvent('nailcart:change'));
    return ok;
  }

  function add(sku, qty = 1, size = '', shape = '') {
    const key = cleanSku(sku);
    if (!key) return false;
    const clean = cleanSize(size);
    const cleanSh = cleanShape(shape);
    const items = read();
    const found = items.find((i) => i.sku === key && i.size === clean && i.shape === cleanSh);
    if (found) found.qty = Math.min(MAX_QTY, found.qty + cleanQty(qty));
    else items.push({ sku: key, size: clean, shape: cleanSh, qty: cleanQty(qty) });
    const ok = write(items);
    if (ok) window.MellowPromotions?.track?.('cart', key);
    return ok;
  }

  function setQty(sku, qty, size = '', shape = '') {
    const key = cleanSku(sku);
    const clean = cleanSize(size);
    const cleanSh = cleanShape(shape);
    const items = read();
    const item = items.find((i) => i.sku === key && i.size === clean && i.shape === cleanSh);
    if (!item) return;
    if (Number(qty) <= 0) {
      write(items.filter((i) => !(i.sku === key && i.size === clean && i.shape === cleanSh)));
      return;
    }
    item.qty = cleanQty(qty);
    write(items);
  }

  function remove(sku, size = '', shape = '') {
    const key = cleanSku(sku);
    const clean = cleanSize(size);
    const cleanSh = cleanShape(shape);
    write(read().filter((i) => !(i.sku === key && i.size === clean && i.shape === cleanSh)));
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

  // 任何頁面的「加入購物車」按鈕都走這一個事件；有尺寸的商品要先選尺寸
  document.addEventListener('click', (event) => {
    const btn = event.target && event.target.closest ? event.target.closest('[data-add-to-cart]') : null;
    if (!btn) return;
    const sku = cleanSku(btn.dataset.addToCart);
    const group = String(btn.dataset.sizeGroup || '');
    const shapeGroup = String(btn.dataset.shapeGroup || '');
    let size = cleanSize(btn.dataset.size);
    let shape = cleanShape(btn.dataset.shape);
    if (group) {
      const picker = document.querySelector(`[data-size-picker][data-size-group="${group}"]`);
      const selected = picker?.querySelector('[data-size-option][aria-checked="true"]');
      if (!selected) {
        const hint = picker?.querySelector('[data-size-hint]');
        if (hint) {
          hint.textContent = '請先選擇尺寸再加入購物車';
          hint.classList.add('size-picker__hint--warn');
          picker.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      size = cleanSize(selected.dataset.sizeOption);
      const hint = picker.querySelector('[data-size-hint]');
      if (hint) hint.classList.remove('size-picker__hint--warn');
    }
    if (shapeGroup) {
      const picker = document.querySelector(`[data-shape-picker][data-shape-group="${shapeGroup}"]`);
      const selectedShape = picker?.querySelector('[data-shape-option][aria-checked="true"]');
      if (!selectedShape) {
        const hint = picker?.querySelector('[data-shape-hint]');
        if (hint) {
          hint.textContent = '請先選擇甲型再加入購物車';
          hint.classList.add('size-picker__hint--warn');
          picker.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
      shape = cleanShape(selectedShape.dataset.shapeOption);
      const hint = picker.querySelector('[data-shape-hint]');
      if (hint) hint.classList.remove('size-picker__hint--warn');
    }
    const added = add(sku, Number(btn.dataset.qty || 1), size, shape);
    if (!added) {
      const previous = btn.textContent;
      btn.textContent = '加入失敗，請重新整理';
      btn.disabled = true;
      window.setTimeout(() => {
        btn.textContent = previous;
        btn.disabled = false;
      }, 1800);
      return;
    }
    window.MellowEngagement?.track?.('add_to_cart', {
      sku,
      size,
      shape,
      qty: Number(btn.dataset.qty || 1),
      variantId: [sku, size, shape].filter(Boolean).join('|'),
      unitPrice: Number(btn.dataset.unitPrice) || undefined,
      currency: 'TWD',
    });
    try {
      const communityCtx = window.MellowCommunityContext?.read?.();
      if (
        communityCtx &&
        communityCtx.postId &&
        communityCtx.productSlug &&
        location.pathname.replace(/\/+$/, '') === `/products/${communityCtx.productSlug}` &&
        (!communityCtx.productSku || String(communityCtx.productSku).toUpperCase() === sku)
      ) {
        window.MellowEngagement?.track?.('community_add_to_cart', {
          postId: communityCtx.postId,
          productId: communityCtx.productId || '',
          sku,
          qty: Number(btn.dataset.qty || 1),
        });
      }
    } catch {
      /* 歸因失敗不影響加入購物車 */
    }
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
