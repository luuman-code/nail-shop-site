/* 我的甲片櫃頁：只負責渲染與對話框，資料狀態與匿名校驗在 library.js。 */
(function () {
  const AVAILABILITY_LABEL = { preorder: '預購', in_stock: '現貨', sold_out: '已售完' };
  const SORT_LABEL = { 'price-asc': '價格低到高', 'price-desc': '價格高到低', name: '名稱' };
  const track = (type, meta = {}) => window.MellowEngagement?.track?.(type, meta);
  let viewTracked = false;
  let lib = null;
  let catalogMap = new Map();
  let quickProduct = null;
  let renameTarget = '';
  let confirmAction = null;
  let activeTab = 'favorites';

  function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value == null) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'value') node.value = value;
      else if (key === 'onClick' && typeof value === 'function') node.addEventListener('click', value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    const append = (child) => {
      if (child == null) return;
      if (Array.isArray(child)) child.forEach(append);
      else node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    };
    children.forEach(append);
    return node;
  }

  function parseCatalog() {
    try {
      const raw = JSON.parse(document.getElementById('libraryCatalog')?.textContent || '[]');
      const list = Array.isArray(raw) ? raw : [];
      for (const product of list) {
        if (product?.sku) catalogMap.set(String(product.sku).toUpperCase(), product);
      }
    } catch {
      catalogMap = new Map();
    }
  }

  function formatDate(value, withTime = false) {
    const time = Number.isFinite(Number(value)) ? Number(value) : Date.parse(String(value || ''));
    if (!time) return '';
    try {
      return new Intl.DateTimeFormat('zh-TW', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
      }).format(new Date(time));
    } catch {
      return '';
    }
  }

  function productFor(entry) {
    const current = catalogMap.get(String(entry.sku || '').toUpperCase());
    if (current) {
      return {
        ...current,
        status: current.status || 'published',
        available:
          entry.available !== false &&
          current.status === 'published' &&
          current.availability !== 'sold_out',
        linkable: current.status === 'published',
      };
    }
    const product = entry.product && typeof entry.product === 'object' ? entry.product : {};
    const status = entry.status || product.status || 'missing';
    return {
      sku: entry.sku,
      name: product.name || '這款目前暫不可購買',
      slug: product.slug || '',
      image: product.image || '',
      priceTwd: Number.isInteger(product.priceTwd) ? product.priceTwd : null,
      category: product.category || '',
      status,
      availability: product.availability || '',
      primaryTags: Array.isArray(product.primaryTags) ? product.primaryTags : [],
      secondaryTags: Array.isArray(product.secondaryTags) ? product.secondaryTags : [],
      nailShapeOptions: Array.isArray(product.nailShapeOptions) ? product.nailShapeOptions : [],
      sizeOptions: Array.isArray(product.sizeOptions) ? product.sizeOptions : [],
      available: entry.available === true && status === 'published',
      linkable: false,
    };
  }

  function statusLabel(product) {
    if (product.available) return AVAILABILITY_LABEL[product.availability] || '可購買';
    if (product.status === 'published' && product.availability === 'sold_out') return '已售完';
    if (product.status === 'draft') return '已下架';
    return '目前暫不可購買';
  }

  function badgeClass(product) {
    if (product.available && product.availability === 'in_stock') return 'badge badge--stock';
    if (product.available && product.availability === 'preorder') return 'badge badge--preorder';
    if (product.availability === 'sold_out') return 'badge badge--soldout';
    if (product.status === 'draft') return 'badge badge--draft';
    return 'badge';
  }

  function similarHref(product) {
    const tag = product.primaryTags?.[0] || product.secondaryTags?.[0] || '';
    return tag ? `/shop/?primary=${encodeURIComponent(tag)}` : '/shop/';
  }

  function productLink(product, attrs = {}, ...children) {
    if (!product.linkable || !product.slug) return null;
    return h(
      'a',
      {
        href: `/products/${product.slug}/`,
        ...attrs,
      },
      ...children,
    );
  }

  function priceForDisplay(value) {
    const n = Number(value);
    return value != null && value !== '' && Number.isFinite(n) ? n : null;
  }

  function priceBlock(entry, product) {
    const list = priceForDisplay(product.priceTwd);
    if (list == null) return null;
    const notice = window.MellowPriceAlerts?.changeFor?.(product.sku);
    const offer = product.available && window.MellowPromotions?.offer?.(product.sku,list);
    const coupon = product.available && window.MellowCoupons?.bestForSku?.(product.sku);
    const money = value => 'NT$' + value.toLocaleString('zh-TW');
    const publicPrice = offer ? offer.publicCents/100 : notice?.listTwd ?? list;
    const pieces = [];
    if (notice) {
      const change = money(Math.abs(notice.effectiveDiffTwd));
      const label = notice.direction === 'ended' ? '活動已結束' : notice.unknownInitial ? '正在特價'
        : notice.direction === 'down' ? '降價 ' + change : notice.direction === 'up' ? '漲價 ' + change : '價格已更新';
      pieces.push(h('span', { class: 'library-price-change library-price-change--' + notice.direction }, label));
      if (!notice.unknownInitial && notice.direction !== 'ended') {
        pieces.push(h('span', {class:'library-price-old',text:'收藏時 '+money(notice.baselineTwd)}));
      }
    }
    pieces.push(h('strong',{class:'price library-card__price',text:money(publicPrice)}));
    if (offer) {
      pieces.push(h('span',{class:'pr-price-note',text:'原價 '+money(list)+' · 至 '+window.MellowPromotions.when(offer.endAt)}));
    }
    if (coupon && coupon.finalPriceTwdCents/100 < publicPrice) {
      pieces.push(h('span',{class:'library-price-coupon',text:'含驚喜盒折扣，單件 '+money(coupon.finalPriceTwdCents/100)}));
    }
    return h('div', {class:'library-price-block'}, ...pieces);
  }

  function buildCard(entry, kind, index) {
    const product = productFor(entry);
    const recent = kind === 'recent';
    const mediaAttrs = {
      class: 'library-card__media',
      'aria-label': product.name ? `查看 ${product.name}` : '查看商品',
      dataset: {
        sku: product.sku,
        context: recent ? 'library_recent' : 'library_favorites',
        ...(recent ? { recentLink: '1', recentSku: product.sku, recentIndex: String(index + 1) } : {}),
      },
    };
    if (product.linkable) mediaAttrs['data-product-link'] = true;
    const media = product.image
      ? h('img', {
          src: product.image,
          alt: product.name || '商品圖片',
          loading: 'lazy',
          decoding: 'async',
          width: '600',
          height: '750',
        })
      : h('div', { class: 'library-card__media--empty' }, '沒有商品圖片');
    const mediaNode = h(
      product.linkable ? 'a' : 'div',
      product.linkable ? { ...mediaAttrs, href: `/products/${product.slug}/` } : { class: mediaAttrs.class },
      media,
    );

    const title = product.linkable
      ? h(
          'a',
          {
            href: `/products/${product.slug}/`,
            ...(recent
              ? { dataset: { recentLink: '1', recentSku: product.sku, recentIndex: String(index + 1) } }
              : {}),
          },
          product.name,
        )
      : product.name;
    const date =
      kind === 'favorites'
        ? formatDate(entry.addedAt)
        : recent
          ? formatDate(entry.viewedAt, true)
          : '';
    const actions = h('div', { class: 'library-card__actions' });
    if (kind === 'favorites') {
      actions.append(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--sm btn--ghost',
            dataset: {
              favoriteSku: product.sku,
              favoriteSource: 'library_favorites',
              favoriteName: product.name,
            },
            'aria-pressed': lib.isFavorite(product.sku) ? 'true' : 'false',
          },
          '取消收藏',
        ),
      );
      if (product.available && catalogMap.has(product.sku)) {
        actions.append(
          h(
            'button',
            { type: 'button', class: 'btn btn--sm', dataset: { libraryAdd: product.sku } },
            '加入購物車',
          ),
        );
      } else if (product.linkable) {
        actions.append(
          h('a', { class: 'btn btn--sm btn--ghost', href: `/products/${product.slug}/` }, '看商品詳情'),
        );
      }
    } else if (recent) {
      if (product.available || lib.isFavorite(product.sku)) {
        actions.append(
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--sm btn--ghost',
              dataset: {
                favoriteSku: product.sku,
                favoriteSource: 'library_recent',
                favoriteName: product.name,
              },
              'aria-pressed': lib.isFavorite(product.sku) ? 'true' : 'false',
            },
            lib.isFavorite(product.sku) ? '已收藏' : '收藏',
          ),
        );
      }
    }
    if (!product.available) {
      actions.append(
        h('a', { class: 'btn btn--sm btn--ghost', href: similarHref(product) }, '看相似風格'),
      );
    }
    return h(
      'article',
      { class: 'library-card' },
      mediaNode,
      h(
        'div',
        { class: 'library-card__body' },
        h('h3', { class: 'library-card__name' }, title),
        h(
          'p',
          { class: 'library-card__meta' },
          h('span', { class: badgeClass(product), text: statusLabel(product) }),
          product.category ? h('span', { text: product.category }) : null,
        ),
        date ? h('p', { class: 'library-card__date', text: `${kind === 'favorites' ? '收藏於' : '看過於'} ${date}` }) : null,
        h(
          'div',
          { class: 'library-card__foot' },
          priceBlock(entry, product),
        ),
        actions,
      ),
    );
  }

  function emptyState(title, body, linkLabel = '去逛逛', href = '/shop/') {
    return h(
      'div',
      { class: 'library-empty' },
      h('strong', { text: title }),
      h('p', { class: 'small muted', text: body }),
      h('a', { class: 'btn btn--sm', href }, linkLabel),
    );
  }

  const dropsOnly = document.getElementById('prFavoriteFilter');
  const silence = document.getElementById('prMuteInput');
  let showDrops = new URLSearchParams(location.search).get('price') === 'down';
  dropsOnly?.addEventListener('click', () => {
    showDrops = !showDrops;
    const url = new URL(location.href);
    showDrops ? url.searchParams.set('price','down') : url.searchParams.delete('price');
    history.replaceState(null,'',url.pathname+url.search+'#favorites');
    renderFavorites();
  });
  silence?.addEventListener('change', () => window.MellowPriceAlerts?.setMuted(silence.checked));
  function renderFavorites() {
    const container = document.getElementById('libraryFavorites');
    if (!container) return;
    const alerts = window.MellowPriceAlerts;
    const summary = document.getElementById('libraryPriceSummary');
    const changes = alerts?.changes?.() || [];
    const drops = new Set(changes.filter(row=>row.direction==='down').map(row=>row.sku));
    if (silence) silence.checked = Boolean(alerts?.isMuted?.());
    if (dropsOnly) {
      dropsOnly.hidden = !showDrops && !drops.size;
      dropsOnly.setAttribute('aria-pressed',String(showDrops));
      dropsOnly.textContent = showDrops ? '看全部收藏' : '只看降價款（'+drops.size+'）';
    }
    if (summary) {
      summary.hidden = !changes.length;
      const up = changes.filter(row=>row.direction==='up').length;
      const ended = changes.filter(row=>row.direction==='ended').length;
      summary.textContent = '有 ' + changes.length + ' 款收藏價格有變動（降價 ' + drops.size + ' 款、漲價 ' + up + ' 款' +
        (ended ? '、活動結束 '+ended+' 款' : '') + '）。';
    }
    const list = lib.favorites().filter(r=>!showDrops || drops.has(r.sku));
    if (!list.length) {
      container.replaceChildren(showDrops ? emptyState('目前沒有降價款', '可切換到全部收藏，看看其他款式。')
        : emptyState('還沒有收藏的款式', '在商品卡或商品頁按愛心，就會出現在這裡。', '去逛商品', '/shop/'));
      return;
    }
    container.replaceChildren(...list.map((entry, index) => buildCard(entry, 'favorites', index)));
    if (document.visibilityState === 'visible' && window.MellowPromotions?.state()) {
      alerts?.markRead(changes.filter(c=>!showDrops || drops.has(c.sku)));
    }
  }

  function renderRecent() {
    const container = document.getElementById('libraryRecent');
    const clear = document.getElementById('libraryClearRecent');
    if (!container) return;
    const list = lib.recent();
    if (clear) clear.hidden = list.length === 0;
    if (!list.length) {
      container.replaceChildren(
        emptyState(
          '還沒有最近看過的款式',
          '看過的商品會依時間由新到舊排在這裡。',
          '去逛商品',
          '/shop/',
        ),
      );
      return;
    }
    container.replaceChildren(...list.map((entry, index) => buildCard(entry, 'recent', index)));
  }

  const searchLabels = JSON.parse(document.getElementById('libraryLabels')?.textContent || '{}');
  function searchSummary(search) {
    let params;
    try {
      params = new URLSearchParams(search.params);
    } catch {
      return [];
    }
    const labels = [];
    const q = params.get('q');
    if (q) labels.push(`搜尋：${q}`);
    if (params.get('qv') === '2') {
      try {
        const query = params.has('ai') ? JSON.parse(params.get('ai')).query : JSON.parse(params.get('q2'));
        const group = (ids, prefix = '') => {
          const list = (ids || []).map(id => searchLabels[id]).filter(name => typeof name === 'string');
          if (list.length) labels.push(prefix + list.join('／'));
        };
        if (!q && query.text) labels.push(query.text);
        const { categoryIds, shapeIds, priceMin, priceMax } = query.hard;
        group(categoryIds);
        group(shapeIds);
        if (priceMax != null && !priceMin) labels.push('NT$' + priceMax + ' 以下');
        else if (priceMin != null) labels.push('NT$' + priceMin + (priceMax == null || priceMax >= 99999 ? ' 以上' : '–' + priceMax));
        for (const f of Object.values(query.facets || {})) group(f.tags);
        for (const f of Object.values(query.exclude || {})) group(f.tags, '排除');
        if (SORT_LABEL[query.sort]) labels.push(SORT_LABEL[query.sort]);
      } catch { /* old entries still have a searchable display name */ }
      return labels;
    }
    if (params.get('category')) labels.push(`分類：${params.get('category')}`);
    if (params.get('shape')) labels.push(`甲型：${params.get('shape')}`);
    if (params.get('price')) labels.push(`價格：${params.get('price')}`);
    if (params.get('sort')) labels.push(`排序：${SORT_LABEL[params.get('sort')] || params.get('sort')}`);
    const primary = params.getAll('primary');
    const secondary = params.getAll('secondary');
    if (primary.length) labels.push(`主要：${primary.slice(0, 2).join('／')}${primary.length > 2 ? ' 等' : ''}`);
    if (secondary.length) labels.push(`次要：${secondary.slice(0, 2).join('／')}${secondary.length > 2 ? ' 等' : ''}`);
    if (params.get('ai')) labels.push('包含 AI 主次條件');
    return labels;
  }

  function renderSearches() {
    const container = document.getElementById('librarySearches');
    if (!container) return;
    const list = lib.savedSearches();
    if (!list.length) {
      container.replaceChildren(
        emptyState(
          '還沒有保存的搜尋',
          '在商品列表設定好條件後按「保存搜尋」，下次就能從這裡直接還原。',
          '去商店找款式',
          '/shop/',
        ),
      );
      return;
    }
    container.replaceChildren(
      ...list.map((search) => {
        const labels = searchSummary(search);
        return h(
          'article',
          { class: 'library-saved__item' },
          h(
            'div',
            {},
            h('h3', { class: 'library-saved__name', text: search.name }),
            h(
              'p',
              { class: 'library-saved__meta' },
              h('span', { text: search.searchType === 'ai' ? 'AI 搜尋' : '條件搜尋' }),
              h('span', { text: `${search.filterCount} 個條件` }),
              search.updatedAt ? h('span', { text: `更新於 ${formatDate(search.updatedAt, true)}` }) : null,
              ...labels.map((label) => h('span', { text: label })),
            ),
          ),
          h(
            'div',
            { class: 'library-saved__actions' },
            h(
              'a',
              {
                class: 'btn btn--sm',
                href: `/shop/?${search.params}${new URLSearchParams(search.params).get('qv') === '2' ? '#shopResults' : ''}`,
                dataset: { openSearch: search.id },
              },
              '打開',
            ),
            h(
              'button',
              { type: 'button', class: 'btn btn--sm btn--ghost', dataset: { renameSearch: search.id } },
              '改名',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn--sm btn--ghost library-delete',
                dataset: { deleteSearch: search.id },
              },
              '刪除',
            ),
          ),
        );
      }),
    );
  }

  function renderCounts() {
    const counts = {
      favorites: lib.favorites().length,
      recent: lib.recent().length,
      searches: lib.savedSearches().length,
    };
    for (const [key, count] of Object.entries(counts)) {
      document.querySelectorAll(`[data-library-count="${key}"]`).forEach((node) => {
        node.textContent = String(count);
      });
    }
  }

  let renderFrame = 0;
  function renderActive() {
    if (renderFrame) cancelAnimationFrame(renderFrame);
    renderFrame = 0;
    renderCounts();
    if (activeTab === 'recent') renderRecent();
    else if (activeTab === 'searches') renderSearches();
    else renderFavorites();
  }

  // Library, price and coupon state often settle together. Only paint the visible tab.
  function queueRender() {
    if (!renderFrame) renderFrame = requestAnimationFrame(renderActive);
  }

  function setTab(name) {
    const next = ['favorites', 'recent', 'searches'].includes(name) ? name : 'favorites';
    activeTab = next;
    document.querySelectorAll('[data-library-tab]').forEach((tab) => {
      const selected = tab.dataset.libraryTab === next;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.setAttribute('tabindex', selected ? '0' : '-1');
    });
    document.querySelectorAll('[data-library-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.libraryPanel !== next;
    });
    renderActive();
    try {
      history.replaceState(null, '', `${location.pathname}${location.search}#${next}`);
    } catch {
      /* 靜態站不支援 history 時仍可切換分頁 */
    }
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  function fillSelect(select, values) {
    if (!select) return;
    const field = select.closest('[data-quick-field]');
    const options = values.length > 1
      ? [h('option', { value: '', text: '請選擇' }), ...values.map((value) => h('option', { value, text: value }))]
      : values.map((value) => h('option', { value, text: value }));
    select.replaceChildren(
      ...options,
    );
    if (values.length === 1) select.value = values[0];
    else select.value = '';
    if (field) field.hidden = values.length === 0;
  }

  function openQuickAdd(sku) {
    const product = catalogMap.get(String(sku || '').toUpperCase());
    if (!product) {
      lib.showToast('目前無法取得這款商品的尺寸資料，請回到商品頁選購', { error: true });
      return;
    }
    quickProduct = product;
    const dialog = document.getElementById('libraryQuickAdd');
    const name = document.getElementById('libraryQuickAddName');
    const size = document.getElementById('libraryQuickSize');
    const shape = document.getElementById('libraryQuickShape');
    const error = document.getElementById('libraryQuickError');
    if (name) name.textContent = product.name || '';
    fillSelect(size, Array.isArray(product.sizeOptions) ? product.sizeOptions : []);
    fillSelect(shape, Array.isArray(product.nailShapeOptions) ? product.nailShapeOptions : []);
    if (error) error.hidden = true;
    openDialog(dialog);
  }

  function openRename(id) {
    const search = lib.savedSearches().find((item) => item.id === id);
    if (!search) return;
    renameTarget = id;
    const dialog = document.getElementById('libraryRenameDialog');
    const input = document.getElementById('libraryRenameInput');
    const error = document.getElementById('libraryRenameError');
    if (input) input.value = search.name;
    if (error) error.hidden = true;
    openDialog(dialog);
    window.setTimeout(() => input?.focus(), 0);
  }

  function openConfirm(message, action) {
    const dialog = document.getElementById('libraryConfirmDialog');
    const text = document.getElementById('libraryConfirmMessage');
    if (text) text.textContent = message;
    confirmAction = action;
    openDialog(dialog);
  }

  function bind() {
    document.querySelectorAll('[data-library-tab]').forEach((tab) => {
      tab.addEventListener('click', () => setTab(tab.dataset.libraryTab));
    });
    const tabs = Array.from(document.querySelectorAll('[data-library-tab]'));
    tabs.forEach((tab, index) => tab.addEventListener('keydown', (event) => {
      const key = event.key;
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(key)) return;
      event.preventDefault();
      const target = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 :
        (index + (key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      setTab(tabs[target].dataset.libraryTab);
      tabs[target].focus();
    }));
    document.getElementById('libraryFavorites')?.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('[data-library-add]') : null;
      if (!button) return;
      openQuickAdd(button.dataset.libraryAdd);
    });
    document.getElementById('libraryRecent')?.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('[data-recent-link]') : null;
      if (!link) return;
      track('recently_viewed_click', {
        sku: link.dataset.recentSku || '',
        rank: Number(link.dataset.recentIndex) || 0,
        source: 'library_recent',
      });
    });
    document.getElementById('librarySearches')?.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const open = target?.closest('[data-open-search]');
      if (open) {
        const search = lib.savedSearches().find((item) => item.id === open.dataset.openSearch);
        if (search) {
          track('saved_search_open', {
            savedSearchId: search.id,
            searchType: search.searchType,
          });
        }
        return;
      }
      const rename = target?.closest('[data-rename-search]');
      if (rename) {
        openRename(rename.dataset.renameSearch);
        return;
      }
      const del = target?.closest('[data-delete-search]');
      if (del) {
        const search = lib.savedSearches().find((item) => item.id === del.dataset.deleteSearch);
        if (!search) return;
        openConfirm(`刪除「${search.name}」這筆保存的搜尋？`, () => lib.deleteSearch(search.id));
      }
    });
    document.getElementById('libraryClearRecent')?.addEventListener('click', () => {
      openConfirm('清除最近看過的紀錄？這不會取消收藏或刪除保存搜尋。', () => lib.clearRecent());
    });
    document.getElementById('libraryQuickAddForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!quickProduct) return;
      if (!window.NailCart) {
        lib.showToast('購物車暫時無法使用，請稍後再試', { error: true });
        return;
      }
      const size = document.getElementById('libraryQuickSize')?.value || '';
      const shape = document.getElementById('libraryQuickShape')?.value || '';
      const sizes = Array.isArray(quickProduct.sizeOptions) ? quickProduct.sizeOptions : [];
      const shapes = Array.isArray(quickProduct.nailShapeOptions) ? quickProduct.nailShapeOptions : [];
      const error = document.getElementById('libraryQuickError');
      if ((sizes.length > 1 && !size) || (shapes.length > 1 && !shape)) {
        if (error) {
          error.hidden = false;
          error.textContent = !size ? '請先選擇尺寸' : '請先選擇甲型';
        }
        return;
      }
      if (window.NailCart.add(quickProduct.sku, 1, size, shape) === false) {
        if (error) {
          error.hidden = false;
          error.textContent = '購物車寫入失敗，請重新整理後再試';
        }
        return;
      }
      track('add_to_cart', {
        sku: quickProduct.sku,
        qty: 1,
        size,
        shape,
        source: 'library_favorites',
        variantId: [quickProduct.sku, size, shape].filter(Boolean).join('|'),
        unitPrice: Number(quickProduct.priceTwd) || undefined,
        currency: 'TWD',
      });
      lib.showToast('已加入購物車');
      closeDialog(document.getElementById('libraryQuickAdd'));
    });
    document.getElementById('libraryRenameForm')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = document.getElementById('libraryRenameInput');
      const error = document.getElementById('libraryRenameError');
      const button = event.submitter || event.currentTarget?.querySelector('button[type="submit"]');
      if (!renameTarget || !input) return;
      if (button) button.disabled = true;
      if (error) error.hidden = true;
      try {
        await lib.renameSearch(renameTarget, input.value);
        closeDialog(document.getElementById('libraryRenameDialog'));
      } catch (err) {
        if (error) {
          error.textContent = err?.message || '改名失敗，請稍後再試';
          error.hidden = false;
        }
      } finally {
        if (button) button.disabled = false;
      }
    });
    document.getElementById('libraryConfirmOk')?.addEventListener('click', async (event) => {
      if (!confirmAction) return;
      const button = event.currentTarget;
      button.disabled = true;
      const action = confirmAction;
      try {
        await action();
        confirmAction = null;
        closeDialog(document.getElementById('libraryConfirmDialog'));
      } catch (err) {
        lib.showToast(err?.message || '操作失敗，請稍後再試', { error: true });
      } finally {
        button.disabled = false;
      }
    });
    document.querySelectorAll('[data-library-close]').forEach((button) => {
      button.addEventListener('click', () => closeDialog(button.closest('dialog')));
    });
    document.querySelectorAll('.library-dialog').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
      });
    });
    window.addEventListener('hashchange', () => {
      const tab = location.hash.replace(/^#/, '');
      if (tab && tab !== activeTab) setTab(tab);
    });
  }

  function boot() {
    lib = window.MellowLibrary;
    if (!lib) {
      const notice = document.getElementById('libraryUnavailable');
      if (notice) {
        notice.hidden = false;
        notice.querySelector('button')?.addEventListener('click', () => location.reload());
      }
      return;
    }
    parseCatalog();
    const initial = location.hash.replace(/^#/, '');
    activeTab = ['favorites', 'recent', 'searches'].includes(initial) ? initial : 'favorites';
    bind();
    setTab(activeTab);
    lib.subscribe(queueRender);
    document.addEventListener('mellow:price-alerts', queueRender);
    document.addEventListener('mellow:coupons', queueRender);
    window.addEventListener('pageshow', (event) => { if (event.persisted) queueRender(); });
    if (window.MellowPriceAlerts) {
      Promise.resolve(window.MellowPriceAlerts.ready).then(queueRender).catch(() => {});
    }
    Promise.resolve(lib.ready)
      .then(() => {
        queueRender();
        if (!viewTracked) {
          viewTracked = true;
          track('favorite_page_view', { itemCount: lib.favorites().length });
        }
      })
      .catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
