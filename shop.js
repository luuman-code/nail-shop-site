/* 商店列表：搜尋、標籤／分類／甲型／價格篩選、排序、分頁 */
(function () {
  const grid = document.getElementById('shopGrid');
  if (!grid) return;

  const PAGE_SIZE = 12;
  const items = [...grid.querySelectorAll('.shop-item')];
  const total = items.length;
  const tagGroup = new Map();
  document.querySelectorAll('[data-tag][data-group]').forEach((btn) => tagGroup.set(btn.dataset.tag, btn.dataset.group));

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) node.setAttribute(k, v);
    }
    for (const child of children.flat()) if (child != null) node.append(child.nodeType ? child : document.createTextNode(String(child)));
    return node;
  };

  const input = {
    search: document.getElementById('shopSearch'),
    category: document.getElementById('shopCategory'),
    shape: document.getElementById('shopShape'),
    price: document.getElementById('shopPrice'),
    sort: document.getElementById('shopSort'),
  };
  const state = {
    q: '',
    category: '',
    shape: '',
    price: '',
    sort: 'featured',
    tags: new Set(),
    page: 1,
  };

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    state.category = params.get('category') || '';
    state.shape = params.get('shape') || '';
    state.price = params.get('price') || '';
    state.sort = params.get('sort') || 'featured';
    state.tags = new Set(params.getAll('tag').flatMap((value) => value.split('|')).filter(Boolean));
    state.page = Math.max(1, Number(params.get('page')) || 1);
    if (input.search) input.search.value = state.q;
    if (input.category) input.category.value = state.category;
    if (input.shape) input.shape.value = state.shape;
    if (input.price) input.price.value = state.price;
    if (input.sort) input.sort.value = state.sort;
    if (document.getElementById('shopTagPanel')) {
      document.getElementById('shopTagPanel').open = state.tags.size > 0;
    }
  }

  function syncUrl() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category) params.set('category', state.category);
    if (state.shape) params.set('shape', state.shape);
    if (state.price) params.set('price', state.price);
    if (state.sort !== 'featured') params.set('sort', state.sort);
    for (const tag of state.tags) params.append('tag', tag);
    if (state.page > 1) params.set('page', String(state.page));
    const query = params.toString();
    history.replaceState(null, '', query ? `${location.pathname}?${query}` : location.pathname);
  }

  function matches(item) {
    if (state.category && item.dataset.category !== state.category) return false;
    if (state.shape) {
      const shapes = String(item.dataset.shapes || '').split('|');
      if (!shapes.includes(state.shape)) return false;
    }
    if (state.price) {
      const [min, max] = state.price.split('-').map(Number);
      const price = Number(item.dataset.price || 0);
      if (price < min || price > max) return false;
    }
    if (state.q) {
      const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.every((term) => String(item.dataset.search || '').includes(term))) return false;
    }
    if (state.tags.size) {
      const itemTags = new Set(String(item.dataset.tags || '').split('|').filter(Boolean));
      const byGroup = new Map();
      for (const tag of state.tags) {
        const group = tagGroup.get(tag) || 'custom';
        if (!byGroup.has(group)) byGroup.set(group, []);
        byGroup.get(group).push(tag);
      }
      for (const tags of byGroup.values()) {
        if (!tags.some((tag) => itemTags.has(tag))) return false;
      }
    }
    return true;
  }

  function sortItems(list) {
    return list.slice().sort((a, b) => {
      if (state.sort === 'price-asc') return Number(a.dataset.price) - Number(b.dataset.price);
      if (state.sort === 'price-desc') return Number(b.dataset.price) - Number(a.dataset.price);
      if (state.sort === 'name') return String(a.dataset.name || '').localeCompare(String(b.dataset.name || ''), 'zh-Hant-TW');
      return Number(a.dataset.order) - Number(b.dataset.order);
    });
  }

  function hasActiveFilters() {
    return Boolean(state.q || state.category || state.shape || state.price || state.tags.size || state.sort !== 'featured');
  }

  function paintTagButtons() {
    document.querySelectorAll('[data-tag], [data-quick-tag]').forEach((btn) => {
      const tag = btn.dataset.tag || btn.dataset.quickTag;
      btn.setAttribute('aria-pressed', String(state.tags.has(tag)));
    });
  }

  function renderSelectedTags() {
    const box = document.getElementById('shopSelected');
    if (!box) return;
    box.innerHTML = '';
    if (!state.tags.size) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.append(el('span', { class: 'small muted' }, '已選標籤：'));
    for (const tag of state.tags) {
      box.append(
        el(
          'button',
          {
            type: 'button',
            class: 'tag-chip tag-chip--selected',
            'aria-label': `移除標籤 ${tag}`,
            onclick: () => {
              state.tags.delete(tag);
              state.page = 1;
              render();
            },
          },
          `${tag} ×`,
        ),
      );
    }
  }

  function renderPager(total, totalPages) {
    const pager = document.getElementById('shopPager');
    if (!pager) return;
    pager.innerHTML = '';
    if (!total) return;
    const go = (page) => {
      state.page = page;
      render();
      document.getElementById('shopGrid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    pager.append(
      el('button', {
        type: 'button',
        class: 'btn btn--sm',
        disabled: state.page <= 1,
        onclick: () => go(state.page - 1),
      }, '← 上一頁'),
      el('span', { class: 'small muted', 'aria-current': 'page' }, `第 ${state.page} / ${Math.max(1, totalPages)} 頁`),
      el('button', {
        type: 'button',
        class: 'btn btn--sm',
        disabled: state.page >= totalPages,
        onclick: () => go(state.page + 1),
      }, '下一頁 →'),
    );
  }

  function render() {
    const filtered = sortItems(items.filter(matches));
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), totalPages);

    // 重新排序 DOM，讓價格／名稱排序真的反映在畫面上；非符合條件的項目先隱藏。
    items.forEach((item) => {
      item.hidden = true;
    });
    filtered.forEach((item) => grid.append(item));
    const start = (state.page - 1) * PAGE_SIZE;
    filtered.slice(start, start + PAGE_SIZE).forEach((item) => {
      item.hidden = false;
    });

    const empty = document.getElementById('shopEmpty');
    if (empty) empty.hidden = filtered.length > 0;
    grid.hidden = filtered.length === 0;
    if (document.getElementById('shopCount')) {
      document.getElementById('shopCount').textContent = hasActiveFilters()
        ? `找到 ${filtered.length} 款／共 ${total} 款`
        : `共 ${total} 款`;
    }
    const clear = document.getElementById('shopClear');
    if (clear) clear.hidden = !hasActiveFilters();
    paintTagButtons();
    renderSelectedTags();
    renderPager(filtered.length, totalPages);
    syncUrl();
  }

  function clearFilters() {
    state.q = '';
    state.category = '';
    state.shape = '';
    state.price = '';
    state.sort = 'featured';
    state.tags = new Set();
    state.page = 1;
    if (input.search) input.search.value = '';
    if (input.category) input.category.value = '';
    if (input.shape) input.shape.value = '';
    if (input.price) input.price.value = '';
    if (input.sort) input.sort.value = 'featured';
    render();
  }

  input.search?.addEventListener('input', () => {
    state.q = input.search.value;
    state.page = 1;
    render();
  });
  input.category?.addEventListener('change', () => {
    state.category = input.category.value;
    state.page = 1;
    render();
  });
  input.shape?.addEventListener('change', () => {
    state.shape = input.shape.value;
    state.page = 1;
    render();
  });
  input.price?.addEventListener('change', () => {
    state.price = input.price.value;
    state.page = 1;
    render();
  });
  input.sort?.addEventListener('change', () => {
    state.sort = input.sort.value;
    state.page = 1;
    render();
  });
  document.querySelectorAll('[data-tag], [data-quick-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag || btn.dataset.quickTag;
      if (!tag) return;
      if (state.tags.has(tag)) state.tags.delete(tag);
      else state.tags.add(tag);
      state.page = 1;
      render();
    });
  });
  document.getElementById('shopClear')?.addEventListener('click', clearFilters);
  document.getElementById('shopEmptyClear')?.addEventListener('click', clearFilters);

  readUrl();
  render();
})();
