/* 商店列表 Query V2：分面篩選、AI 找款、相近款與補款入口。
   舊的 ?primary= / ?secondary= / ?q= / ?ai= 連結仍交給 shop.js 的 V1 相容路徑。 */
(function () {
  const grid = document.getElementById('shopGrid');
  if (!grid) return;

  const params = new URLSearchParams(location.search);
  // A one-time landing target. Keeping it in history can move the viewport
  // back to the first result on a later return from the product page.
  const landOnResults = location.hash === '#shopResults';
  const legacyKeys = ['q', 'category', 'shape', 'price', 'sort', 'primary', 'secondary', 'tag', 'ai'];
  const isV2 = window.MellowSearchEngine?.isStyleLink?.(params) ||
    params.get('qv') === '2' ||
    (params.get('qv') !== '1' && !legacyKeys.some((key) => params.has(key)));
  if (!isV2) return;

  const catalogEl = document.getElementById('shopSearchCatalog');
  let catalog = null;
  try {
    catalog = catalogEl ? JSON.parse(catalogEl.textContent || '') : null;
  } catch {
    catalog = null;
  }
  if (!catalog?.products || !window.MellowSearchEngine) return;

  const track = (type, meta = {}) => window.MellowEngagement?.track?.(type, meta);
  const PAGE_SIZE = 12;
  const browse = window.MellowBrowse;
  const shuffle = document.getElementById('browseShuffle');
  let pageEntries = [];
  let resumeSku = '';
  let firstLoad = true;
  let lastMarked;
  const SIMILAR_LIMIT = Math.max(1, Number(catalog.config?.similarLimit) || 6);
  const SPARSE_LIMIT = Math.max(0, Number(catalog.config?.sparseLimit) || 3);
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (value !== false && value != null) node.setAttribute(key, value);
    }
    for (const child of children.flat()) if (child != null) node.append(child.nodeType ? child : document.createTextNode(String(child)));
    return node;
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const items = [...grid.querySelectorAll('.shop-item')];
  const itemBySku = new Map(items.map((item) => [item.dataset.sku, item]));
  const mounted = new Set(items.slice(0, PAGE_SIZE));
  items.slice(PAGE_SIZE).forEach(item => { item.hidden = true; });
  function itemFor(entry) {
    const item = itemBySku.get(entry.sku);
    window.MellowTiles?.fill(item, entry.item);
    return item;
  }
  const taxonomy = catalog.taxonomy || {};
  const facets = catalog.facets || [];
  const facetById = new Map(facets.map((facet) => [facet.id, facet]));
  const tagById = new Map();
  for (const tag of taxonomy.tags || []) tagById.set(tag.id, tag);
  for (const family of taxonomy.colorFamilies || []) {
    if (!tagById.has(family.id)) tagById.set(family.id, { id: family.id, label: family.label, facet: 'color' });
  }
  const shapePicker = window.NailShapePicker.create(taxonomy.shapes);
  const shapeById = new Map((taxonomy.shapes || []).map((shape) => [shape.id, shape]));
  const categoryById = new Map((taxonomy.categories || []).map((category) => [category.id, category]));
  const families = (taxonomy.colorFamilies || []).slice();
  const ai = {
    button: document.getElementById('shopAiButton'),
    label: document.getElementById('shopAiLabel'),
    count: document.getElementById('shopAiCount'),
    help: document.getElementById('shopAiHelp'),
    result: document.getElementById('shopAiResult'),
    explain: document.getElementById('shopAiExplain'),
    tags: document.getElementById('shopAiTags'),
    clear: document.getElementById('shopAiClear'),
  };
  const input = {
    search: document.getElementById('shopSearch'),
    category: document.getElementById('shopCategory'),
    shape: document.getElementById('shopShape'),
    price: document.getElementById('shopPrice'),
    sort: document.getElementById('shopSort'),
  };
  const engine = window.MellowSearchEngine.createEngine({
    tagGroups: taxonomy.groups || [],
    taxonomy,
    products: catalog.products,
    categories: (taxonomy.categories || []).map((category) => category.label),
    shapes: (taxonomy.shapes || []).map((shape) => shape.label),
    allowUnapprovedProfiles: false,
  });
  const allEntries = catalog.products.map((product, order) =>
    engine.entryFrom({
      item: product,
      product,
      order,
      shapes: product.shapes || [],
      searchText: product.searchText || '',
    }),
  );
  const promos = window.MellowPromotions;
  function priced() {
    return allEntries.filter(row => !promos || promos.matches(row.sku)).map(row => {
      row.price = promos?.unit(row.sku,row.item.price) ?? row.item.price;
      return row;
    });
  }
  let entries = priced();
  const entryBySku = new Map(allEntries.map((entry) => [entry.sku, entry]));
  const emptyFacets = () =>
    Object.fromEntries(['color', 'style', 'motif', 'technique', 'finish', 'occasion'].map((facet) => [
      facet,
      { tags: [], match: 'any', mode: facet === 'color' ? 'dominant' : 'any' },
    ]));
  const emptyQuery = () => ({
    version: 2,
    hard: { categoryIds: [], shapeIds: [], priceMin: null, priceMax: null },
    facets: emptyFacets(),
    exclude: {},
    text: '',
    sort: 'featured',
  });
  const state = {
    query: emptyQuery(),
    q: '',
    aiInfo: null,
    page: 1,
    showSimilar: false,
  };
  let shopEmpty = document.getElementById('shopEmpty');
  let extras = document.getElementById('shopV2Extras');
  let tagPicker = null;
  let facetDialog = null;
  let facetDialogTitle = null;
  let facetDialogSummary = null;
  let facetDialogBody = null;
  let activeFacetId = '';
  let aiQuota = null;
  let aiLoading = false;
  let aiNotice = '';
  let aiSetup = false;
  let aiResetTimer = 0;
  let restockDialog = null;
  let restockMessage = null;
  let restockButton = null;
  let searchTimer = 0;
  let editVersion = 0;
  let coverWarmToken = 0;
  let coverWarmTimer = 0;
  let lastResultCount = 0;
  let lastSparseReport = '';
  let lastSimilarReport = '';
  let activeIframeSource = 'shop_list';

  const facetLabel = (id) => facetById.get(id)?.label || id;
  const tagLabel = (id) => tagById.get(id)?.label || id;
  const shapeLabel = (id) => shapeById.get(id)?.label || id;
  const categoryLabel = (id) => categoryById.get(id)?.label || id;
  const labelFor = (id) => tagLabel(id) || shapeLabel(id) || categoryLabel(id) || id;

  function priceRange(query) {
    const min = query.hard?.priceMin;
    const max = query.hard?.priceMax;
    if (min == null && max == null) return '';
    return `${min ?? 0}-${max ?? 999999}`;
  }

  function priceRangeLabel(value) {
    if (!value) return '全部價格';
    const [min, max] = String(value).split('-').map(Number);
    if (min === 0 && max >= 999999) return '全部價格';
    if (min === 0) return `NT$${max} 以下`;
    if (max >= 99999) return `NT$${min} 以上`;
    return `NT$${min}–${max}`;
  }

  function hasQueryConditions(query) {
    if (!query) return false;
    if (query.text) return true;
    if (query.hard.categoryIds.length || query.hard.shapeIds.length) return true;
    if (query.hard.priceMin != null || query.hard.priceMax != null) return true;
    if (Object.keys(query.exclude || {}).length) return true;
    return Object.values(query.facets || {}).some((facet) => facet.tags.length > 0);
  }

  function hardForImageLink(query) {
    return {
      categoryIds: [...(query.hard?.categoryIds || [])],
      shapeIds: [...(query.hard?.shapeIds || [])],
      priceMin: query.hard?.priceMin ?? null,
      priceMax: query.hard?.priceMax ?? null,
    };
  }

  function syncImageSearchLink() {
    const link = document.getElementById('shopImageSearchLink');
    if (!link) return;
    const hard = hardForImageLink(state.query);
    const params = new URLSearchParams();
    if (hard.categoryIds.length || hard.shapeIds.length || hard.priceMin != null || hard.priceMax != null) {
      params.set('q2', JSON.stringify({ version: 2, hard }));
    }
    params.set('from', 'shop');
    link.href = `/image-search/${params.toString() ? `?${params.toString()}` : ''}`;
  }

  function hasActiveState() {
    return Boolean(state.aiInfo || state.q || hasQueryConditions(state.query) || state.query.sort !== 'featured');
  }

  function looksLikePii(value) {
    const text = String(value || '').normalize('NFKC');
    return (
      /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(text) ||
      /(?:^|\D)(?:\+?886[-\s]?|0)?9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/.test(text) ||
      /(?:^|\D)\d{9,}(?!\d)/.test(text)
    );
  }

  function normalizeQuery(query = state.query) {
    return engine.normalizeQueryV2(query) || emptyQuery();
  }

  function markManual() {
    editVersion++;
    state.aiInfo = null;
    state.showSimilar = false;
    aiNotice = '';
  }

  function conditionChips(query) {
    const chips = [];
    for (const id of query.hard?.categoryIds || []) chips.push(`分類：${categoryLabel(id)}`);
    for (const row of shapePicker.chips(query.hard?.shapeIds)) chips.push('甲型：' + row.label);
    if (query.hard?.priceMin != null || query.hard?.priceMax != null) chips.push(`價格：${priceRange(query)}`);
    for (const facet of facets) {
      const spec = query.facets?.[facet.id];
      if (!spec?.tags?.length) continue;
      const mode = facet.id === 'color' && spec.mode === 'any' ? '（含搭配色）' : '';
      const match = spec.match === 'all' ? '（都要具備）' : '（任選）';
      chips.push(`${facet.label}${mode}${match}：${spec.tags.map(tagLabel).join('、')}`);
    }
    for (const [facet, spec] of Object.entries(query.exclude || {})) {
      if (!spec.tags?.length) continue;
      chips.push(`排除${facetLabel(facet)}：${spec.tags.map(tagLabel).join('、')}`);
    }
    if (query.text) chips.push(`關鍵字：${query.text}`);
    if (query.sort && query.sort !== 'featured') {
      chips.push(`排序：${input.sort?.querySelector(`option[value="${query.sort}"]`)?.textContent || query.sort}`);
    }
    return chips;
  }

  function renderAiResult() {
    if (!ai.result) return;
    const active = Boolean(state.aiInfo);
    ai.result.hidden = !active;
    if (!active) return;
    if (ai.explain) {
      const note = state.aiInfo.unresolved?.length
        ? `（有 ${state.aiInfo.unresolved.length} 個詞彙未能對應，已忽略）`
        : '';
      ai.explain.textContent = `${state.aiInfo.explanation || '已將你的描述轉成搜尋條件。'}${note}`;
    }
    if (!ai.tags) return;
    ai.tags.replaceChildren(
      ...conditionChips(state.query).map((label) => el('span', { class: 'tag-chip shop-ai-condition' }, label)),
    );
    ai.tags.hidden = !ai.tags.childElementCount;
  }

  function aiApiBase() {
    return String(
      window.MellowEngagement?.apiBase ||
        document.querySelector('meta[name="mellow-api"]')?.content ||
        'https://order.saas.cab',
    ).replace(/\/+$/, '');
  }

  function aiQuotaMessage() {
    if (!aiQuota) return '正在確認今日 AI 次數…';
    if (!aiQuota.available) return 'AI 搜尋目前無法使用。';
    if (!aiQuota.allowed) {
      if (aiQuota.reason === 'network') return '此網路今天的 AI 搜尋次數已用完，明天再試。';
      if (aiQuota.reason === 'global') return '今日 AI 搜尋總量已滿，請明天再試。';
      return '今天的 AI 搜尋次數已用完，明天 00:00 重置。';
    }
    return '描述你想搭配的穿著或場合，每天可用 2 次。';
  }

  function paintAiButton() {
    if (!ai.button) return;
    const engaged = Boolean(window.MellowEngagement?.enabled && window.MellowEngagement?.visitorId);
    const active = Boolean(engaged && aiQuota?.available && aiQuota?.allowed && !aiLoading);
    ai.button.disabled = !active;
    ai.button.dataset.loading = aiLoading ? 'true' : 'false';
    if (aiLoading) ai.button.setAttribute('aria-busy', 'true');
    else ai.button.removeAttribute('aria-busy');
    if (ai.label) ai.label.textContent = aiLoading ? 'AI 理解中…' : 'AI 幫我找';
    if (ai.count) {
      ai.count.textContent =
        engaged && aiQuota?.available && Number.isFinite(Number(aiQuota.remaining))
          ? `${Math.max(0, Number(aiQuota.remaining))}/${aiQuota.limit || 2}`
          : '';
    }
    if (ai.help) {
      ai.help.closest('.shop-assist').classList.toggle('show-notice',Boolean(aiNotice || aiLoading || aiQuota?.allowed===false));
      if (aiNotice) ai.help.textContent = aiNotice;
      else if (aiLoading) ai.help.textContent = 'AI 正在理解你的描述…';
      else if (!engaged) ai.help.textContent = 'AI 搜尋只在正式商店提供。';
      else ai.help.textContent = aiQuotaMessage();
    }
    ai.button.title = ai.help?.textContent || '';
  }

  function scheduleAiReset(resetAt) {
    window.clearTimeout(aiResetTimer);
    const delay = Number(resetAt) - Date.now() + 1000;
    if (!Number.isFinite(delay) || delay <= 0 || delay >= 2147483000) return;
    aiResetTimer = window.setTimeout(() => refreshAiQuota(), delay);
  }

  function updateAiQuota(usage) {
    if (!usage) return;
    aiQuota = { ...usage, available: true };
    scheduleAiReset(usage.resetAt);
  }

  async function refreshAiQuota() {
    const eng = window.MellowEngagement;
    if (!eng?.enabled || !eng?.visitorId) {
      aiQuota = null;
      paintAiButton();
      return;
    }
    try {
      const res = await fetch(
        `${aiApiBase()}/api/public/ai-search/quota?visitorId=${encodeURIComponent(eng.visitorId)}`,
        {
          credentials: 'include',
          headers: { 'X-Warehouse': '1' },
          cache: 'no-store',
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '無法取得 AI 搜尋次數');
      aiQuota = data;
      aiNotice = '';
      scheduleAiReset(data.resetAt);
    } catch {
      aiQuota = { available: false, allowed: false };
      aiNotice = '目前無法確認 AI 搜尋次數，請稍後重新整理。';
    }
    paintAiButton();
  }

  function applyAiResult(result, usage, rawQuery) {
    const query = result?.query ? engine.normalizeQueryV2(result.query) : null;
    if (!result?.applied || !query || !hasQueryConditions(query)) {
      updateAiQuota(usage);
      aiNotice = String(result?.explanation || 'AI 沒有找到可對應的搜尋條件，請換個說法試試。').slice(0, 200);
      paintAiButton();
      track('ai_search_failure', { query: rawQuery, errorType: 'no_filter' });
      return;
    }
    state.query = query;
    state.q = rawQuery;
    state.showSimilar = false;
    state.aiInfo = {
      explanation: String(result.explanation || '').slice(0, 400),
      unresolved: Array.isArray(result.unresolved) ? result.unresolved.slice(0, 8) : [],
    };
    state.page = 1;
    aiNotice = '';
    if (input.search) input.search.value = rawQuery;
    updateAiQuota(usage);
    syncInputs();
    render();
    track('ai_search', { query: rawQuery, results: lastResultCount, contractVersion: 2 });
  }

  async function runAiSearch() {
    if (aiLoading) return;
    const eng = window.MellowEngagement;
    if (!eng?.enabled || !eng?.visitorId) {
      aiNotice = 'AI 搜尋只在正式商店提供。';
      paintAiButton();
      return;
    }
    if (!aiQuota?.available || !aiQuota?.allowed) {
      aiNotice = aiQuotaMessage();
      paintAiButton();
      return;
    }
    const rawQuery = String(input.search?.value || '').trim();
    if (looksLikePii(rawQuery)) {
      aiNotice = '請移除電話或 Email，再用款式、顏色或預算搜尋。';
      paintAiButton();
      return;
    }
    const length = [...rawQuery].length;
    if (length < 2) {
      aiNotice = '請先輸入至少 2 個字的商品描述。';
      paintAiButton();
      input.search?.focus();
      return;
    }
    if (length > 80) {
      aiNotice = 'AI 搜尋最多 80 個字。';
      paintAiButton();
      return;
    }
    const version = editVersion;
    aiLoading = true;
    aiNotice = '';
    paintAiButton();
    track('ai_search_start', { query: rawQuery, quotaRemaining: Number(aiQuota.remaining) || undefined });
    let res;
    let raw = '';
    try {
      res = await fetch(`${aiApiBase()}/api/public/ai-search`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({ visitorId: eng.visitorId, query: rawQuery, contractVersion: 2 }),
      });
      raw = await res.text();
    } catch {
      aiLoading = false;
      if (version === editVersion) aiNotice = 'AI 搜尋連線失敗，可繼續使用一般搜尋。';
      paintAiButton();
      track('ai_search_failure', { query: rawQuery, errorType: 'network' });
      return;
    }
    let data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }
    if (data.usage) updateAiQuota(data.usage);
    if (version !== editVersion) { aiLoading = false; paintAiButton(); return; }
    if (!res.ok) {
      track('ai_search_failure', {
        query: rawQuery,
        errorType: 'http',
        httpStatus: res.status,
        quotaRefunded: Boolean(data.usage?.refunded),
      });
      aiNotice = data.error || 'AI 搜尋暫時無法使用，請稍後再試。';
    } else if (!data.result) {
      track('ai_search_failure', { query: rawQuery, errorType: 'empty_result' });
      aiNotice = 'AI 沒有回傳可用的搜尋條件，請換個說法試試。';
    } else {
      try {
        applyAiResult(data.result, data.usage, rawQuery);
      } catch (error) {
        console.error('[AI 搜尋] 套用條件失敗', error);
        aiNotice = 'AI 搜尋結果無法套用，請稍後再試。';
      }
    }
    aiLoading = false;
    paintAiButton();
  }

  function setupAiSearch() {
    if (aiSetup || !ai.button) return;
    aiSetup = true;
    ai.button.addEventListener('click', runAiSearch);
    ai.clear?.addEventListener('click', clearFilters);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && aiQuota?.resetAt && Date.now() >= Number(aiQuota.resetAt)) refreshAiQuota();
    });
    const eng = window.MellowEngagement;
    if (!eng?.enabled) {
      paintAiButton();
      return;
    }
    paintAiButton();
    Promise.resolve(eng.ready).catch(() => {}).then(() => refreshAiQuota());
  }

  function searchParams(forSaving = false) {
    const next = new URLSearchParams(forSaving ? '' : location.search);
    for (const key of ['qv', 'q', 'q2', 'ai', 'page']) next.delete(key);
    const active = hasActiveState();
    if (!forSaving && state.page > 1) next.set('page', String(state.page));
    if (active) {
      next.set('qv', '2');
      const display = state.q && !looksLikePii(state.q) ? state.q : '';
      if (display) next.set('q', display);
      if (state.aiInfo && !looksLikePii(JSON.stringify([state.aiInfo, state.query.text]))) {
        next.set(
          'ai',
          JSON.stringify({
            version: 2,
            query: state.query,
            explanation: state.aiInfo.explanation || '',
            unresolved: state.aiInfo.unresolved || [],
          }),
        );
      } else {
        const queryForUrl = { ...state.query };
        if (looksLikePii(queryForUrl.text)) queryForUrl.text = '';
        // The library API requires a structured query. A plain URL can use q alone.
        const needsText = forSaving || queryForUrl.text !== display.trim();
        if (hasQueryConditions({ ...queryForUrl, text: needsText && queryForUrl.text }) || queryForUrl.sort !== 'featured') {
          next.set('q2', JSON.stringify(queryForUrl));
        }
      }
    }
    return next;
  }

  function syncUrl() {
    const next = searchParams();
    const encoded = next.toString();
    const hash = location.hash === '#shopResults' ? '' : location.hash;
    const url = location.pathname + (encoded ? '?' + encoded : '') + hash;
    if (url !== location.pathname + location.search + location.hash) {
      try { history.replaceState(history.state, '', url); } catch { /* Safari can rate-limit history writes. */ }
    }
    const cardLink = document.getElementById('shopCardEntry');
    if (cardLink) {
      const cardParams = new URLSearchParams(next);
      cardParams.delete('view');
      cardParams.delete('page');
      if (browse && !hasActiveState() && pageEntries.some(e => e.sku === browse.sku)) {
        cardParams.set('card', browse.sku);
      }
      cardLink.href = `/shop/cards/${cardParams.toString() ? `?${cardParams.toString()}` : ''}`;
    }
    syncImageSearchLink();
  }

  function readUrl() {
    state.page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
    state.showSimilar = false;
    state.q = (params.get('q') || '').slice(0,80);
    state.aiInfo = null;
    let query = emptyQuery();
    const q2 = params.get('q2');
    const aiRaw = params.get('ai');
    if (q2) {
      try {
        query = engine.normalizeQueryV2(JSON.parse(q2)) || query;
      } catch {
        query = emptyQuery();
      }
    } else if (aiRaw) {
      try {
        const parsed = JSON.parse(aiRaw);
        if (parsed?.version === 2) {
          query = engine.normalizeQueryV2(parsed.query) || query;
          state.aiInfo = {
            explanation: String(parsed.explanation || '').slice(0, 400),
            unresolved: Array.isArray(parsed.unresolved) ? parsed.unresolved.slice(0, 8) : [],
          };
        }
      } catch {
        state.aiInfo = null;
      }
    } else if (state.q) {
      query.text = state.q.trim().slice(0, 80);
    }
    state.query = query;
    if (!state.q && query.text) state.q = query.text;
  }

  function syncInputs() {
    if (input.search && input.search.value !== state.q) input.search.value = state.q;
    shapePicker.sync(state.query.hard.shapeIds);
    if (input.sort) input.sort.value = state.query.sort || 'featured';
    if (input.price) {
      input.price.querySelectorAll('option[data-custom-price]').forEach((option) => option.remove());
      const value = priceRange(state.query);
      const hasOption = [...input.price.options].some((option) => option.value === value);
      if (value && !hasOption) {
        const option = new Option(priceRangeLabel(value), value);
        option.dataset.customPrice = '1';
        input.price.append(option);
      }
      input.price.value = value;
    }
  }

  function setupShapeOptions() {
    if (!input.shape) return;
    shapePicker.attach(input.shape, (ids, value) => {
      state.query.hard.shapeIds = ids;
      markManual();
      state.page = 1;
      render();
      track('filter', { dimension:'shape', value, contractVersion:2 });
    });
    const label = input.category?.closest('.shop-filter');
    if (label) { label.style.display = 'none'; label.parentElement.classList.add('is-v2'); }
  }

  function setupLegacyUiHidden() {
    document.querySelectorAll('.shop-quick-tags').forEach((node) => (node.style.display = 'none'));
    document.querySelectorAll('.shop-tag-panel').forEach((node) => (node.style.display = 'none'));
    const mobile = document.querySelector('.shop-tag-mobile');
    if (mobile) mobile.style.display = 'none';
    document.querySelectorAll('.shop-tag-dialog').forEach((node) => (node.style.display = 'none'));
  }

  function countForQuery(query) {
    return engine.searchV2(entries, query).length;
  }

  function facetTagButton(facetId, id, { family = false } = {}) {
    return el(
      'button',
      {
        type: 'button',
        class: 'tag-chip shop-facet-chip',
        'data-facet-tag': id,
        'data-facet-id': facetId,
        ...(family ? { 'data-family': '1' } : {}),
        'aria-pressed': 'false',
        title: tagLabel(id),
      },
      tagLabel(id),
      el('span', { class: 'tag-chip__count', 'data-facet-count': '1' }, '…'),
    );
  }

  function facetTagsNode(facet) {
    const tags = el('div', { class: 'shop-facet-tags shop-facet-dialog-tags' });
    if (facet.id === 'color') {
      families.forEach((family) => tags.append(facetTagButton('color', family.id, { family: true })));
    }
    facet.tags.forEach((tag) => tags.append(facetTagButton(facet.id, tag.id)));
    return tags;
  }

  function colorModeControl() {
    return el(
      'div',
      { class: 'shop-color-mode' },
      el(
        'div',
        { class: 'shop-color-mode__head' },
        el('strong', {}, '顏色比對模式'),
        el('p', { class: 'small muted' }, '先選擇顏色要比對到什麼程度；這會影響上方顏色標籤的篩選結果。'),
      ),
      el(
        'div',
        { class: 'shop-color-mode__buttons' },
        el(
          'button',
          { type: 'button', class: 'shop-color-mode__btn', 'data-color-mode': 'dominant', 'aria-pressed': 'false' },
          el('strong', {}, '只看主色'),
          el('span', {}, '只比對商品主色'),
        ),
        el(
          'button',
          { type: 'button', class: 'shop-color-mode__btn', 'data-color-mode': 'any', 'aria-pressed': 'false' },
          el('strong', {}, '含搭配色'),
          el('span', {}, '也包含搭配的顏色'),
        ),
      ),
    );
  }

  function buildFacetDialog() {
    facetDialogTitle = el('strong', { id: 'shopFacetDialogTitle' }, '標籤');
    facetDialogSummary = el('p', { class: 'small muted', 'data-facet-dialog-summary': '' }, '選擇想要的標籤，可複選。');
    facetDialogBody = el('div', { class: 'shop-v2-dialog__body shop-facet-dialog__body' });
    facetDialog = el(
      'dialog',
      { class: 'shop-tag-dialog shop-v2-dialog shop-facet-dialog', id: 'shopFacetDialog', 'aria-labelledby': 'shopFacetDialogTitle' },
      el(
        'div',
        { class: 'shop-tag-dialog__bar' },
        el('div', {}, facetDialogTitle, facetDialogSummary),
        el('button', { type: 'button', class: 'btn btn--sm', 'data-v2-dialog-close': '1' }, '完成'),
      ),
      facetDialogBody,
    );
    facetDialog.addEventListener('click', (event) => {
      if (event.target === facetDialog || event.target.closest('[data-v2-dialog-close]')) facetDialog.close?.();
    });
    facetDialog.addEventListener('close', () => {
      document.documentElement.classList.remove('is-tag-dialog-open');
      activeFacetId = '';
    });
    document.body.append(facetDialog);
  }

  function openFacetDialog(facetId) {
    const facet = facetById.get(facetId);
    if (!facet || !facetDialog || !facetDialogBody) return;
    activeFacetId = facet.id;
    facetDialogTitle.textContent = facet.label;
    facetDialogSummary.textContent = facet.id === 'color' ? '先選顏色比對模式，再選顏色標籤。' : '選擇想要的標籤，可複選。';
    const body = el('div', { class: 'shop-facet-dialog__content' });
    if (facet.id === 'color') body.append(colorModeControl());
    body.append(facetTagsNode(facet));
    facetDialogBody.replaceChildren(body);
    paintFacets(lastResultCount);
    if (typeof facetDialog.showModal === 'function') {
      if (!facetDialog.open) facetDialog.showModal();
    } else {
      facetDialog.setAttribute('open', '');
    }
    document.documentElement.classList.add('is-tag-dialog-open');
  }

  function onFacetClick(event) {
    const clearAll = event.target.closest('[data-facet-clear-all]');
    if (clearAll) {
      clearFilters();
      return;
    }
    const open = event.target.closest('[data-open-facet]');
    if (open) {
      openFacetDialog(open.dataset.openFacet);
      return;
    }
    const mode = event.target.closest('[data-color-mode]');
    if (mode) {
      state.query.facets.color.mode = mode.dataset.colorMode === 'any' ? 'any' : 'dominant';
      markManual();
      state.page = 1;
      render();
      track('filter', { dimension: 'color.mode', value: state.query.facets.color.mode });
      return;
    }
    const tag = event.target.closest('[data-facet-tag]');
    if (!tag) return;
    const facet = tag.dataset.facetId;
    const value = tag.dataset.facetTag;
    const list = state.query.facets[facet].tags;
    const index = list.indexOf(value);
    if (index >= 0) list.splice(index, 1);
    else list.push(value);
    state.query = normalizeQuery(state.query);
    markManual();
    state.page = 1;
    render();
    track('tag_filter', {
      tag: value,
      facet,
      selected: state.query.facets[facet].tags.includes(value),
      contractVersion: 2,
    });
  }

  function paintFacets(strictCount) {
    const counts = activeFacetId ? engine.facetCountsV2(entries, state.query, activeFacetId) : null;
    const getCount = (_, id) => counts?.get(id) || 0;
    if (tagPicker) {
      tagPicker.querySelectorAll('[data-open-facet]').forEach((button) => {
        const facetId = button.dataset.openFacet;
        const spec = state.query.facets[facetId];
        const count = spec?.tags?.length || 0;
        button.classList.toggle('is-active', count > 0);
        const countEl = button.querySelector('[data-facet-selected-count]');
        if (countEl) {
          countEl.textContent = String(count);
          countEl.hidden = count === 0;
        }
        const modeEl = button.querySelector('[data-facet-mode]');
        if (modeEl) {
          if (facetId === 'color') {
            modeEl.hidden = false;
            modeEl.textContent = spec?.mode === 'any' ? '含搭配色' : '只看主色';
          } else {
            modeEl.hidden = true;
          }
        }
      });
    }
    if (activeFacetId && facetDialogBody) {
      facetDialogBody.querySelectorAll('[data-facet-tag]').forEach((button) => {
        const facetId = button.dataset.facetId;
        const spec = state.query.facets[facetId];
        const selected = spec?.tags || [];
        button.setAttribute('aria-pressed', String(selected.includes(button.dataset.facetTag)));
        const countEl = button.querySelector('[data-facet-count]');
        if (countEl) countEl.textContent = String(getCount(facetId, button.dataset.facetTag));
      });
      facetDialogBody.querySelectorAll('[data-color-mode]').forEach((button) => {
        const spec = state.query.facets.color;
        button.setAttribute('aria-pressed', String((spec?.mode || 'dominant') === button.dataset.colorMode));
      });
      const done = facetDialog.querySelector('[data-v2-dialog-close]');
      if (done) done.textContent = '完成 · ' + strictCount + ' 款';
      if (facetDialogSummary) {
        const labels = (state.query.facets[activeFacetId]?.tags || []).map(tagLabel);
        facetDialogSummary.textContent = labels.length
          ? `已選：${labels.join('、')}`
          : activeFacetId === 'color'
            ? '先選顏色比對模式，再選顏色標籤。'
            : '選擇想要的標籤，可複選。';
      }
    }
    if (restockButton) restockButton.dataset.strictCount = String(strictCount);
  }

  function renderSelectedChips() {
    const box = document.getElementById('shopSelected');
    if (!box) return;
    const nodes = [];
    const chip = (label, onRemove) =>
      el('button', { type: 'button', class: 'tag-chip shop-selected-chip', onclick: onRemove }, `${label} ×`);
    for (const facet of ['color', 'style', 'motif', 'technique', 'finish', 'occasion']) {
      const spec = state.query.facets[facet];
      if (!spec?.tags?.length) continue;
      nodes.push(el('span', { class: 'shop-selected__label' }, `${facetLabel(facet)}${facet === 'color' && spec.mode === 'any' ? '（含搭配色）' : ''}：`));
      for (const id of spec.tags) {
        nodes.push(chip(tagLabel(id), () => {
          state.query.facets[facet].tags = state.query.facets[facet].tags.filter((value) => value !== id);
          markManual();
          state.page = 1;
          render();
        }));
      }
    }
    for (const id of state.query.hard.categoryIds) {
      nodes.push(chip(`分類：${categoryLabel(id)}`, () => {
        state.query.hard.categoryIds = state.query.hard.categoryIds.filter(value => value !== id);
        markManual();
        state.page = 1;
        render();
      }));
    }
    for (const row of shapePicker.chips(state.query.hard.shapeIds)) {
      nodes.push(chip('甲型：' + row.label, () => {
        state.query.hard.shapeIds = state.query.hard.shapeIds.filter((value) => !row.ids.includes(value));
        markManual();
        state.page = 1;
        render();
      }));
    }
    if (state.query.hard.priceMin != null || state.query.hard.priceMax != null) {
      nodes.push(chip(`價格：${priceRange(state.query)}`, () => {
        state.query.hard.priceMin = null;
        state.query.hard.priceMax = null;
        markManual();
        state.page = 1;
        render();
      }));
    }
    for (const [facet, spec] of Object.entries(state.query.exclude || {})) {
      for (const id of spec.tags) {
        nodes.push(chip(`排除${facetLabel(facet)}：${tagLabel(id)}`, () => {
          state.query.exclude[facet].tags = state.query.exclude[facet].tags.filter((value) => value !== id);
          if (!state.query.exclude[facet].tags.length) delete state.query.exclude[facet];
          markManual();
          state.page = 1;
          render();
        }));
      }
    }
    const phrase = state.query.text && engine.parsePhrase(state.query.text);
    if (phrase && !(phrase.groups.length===1 && phrase.groups[0].length===1 &&
        engine.stylePresets.slice(0,3).some(r=>r.label===phrase.groups[0][0].label) &&
        phrase.labels.length===1) && phrase.labels.length <= 1 && !phrase.approximate &&
        !phrase.exclude.length && !phrase.sort.startsWith('price-')) {
      nodes.push(chip(`關鍵字：${state.query.text}`, () => {
        state.query.text = '';
        state.q = '';
        if (input.search) input.search.value = '';
        markManual();
        state.page = 1;
        render();
      }));
    }
    if (state.query.sort !== 'featured') {
      nodes.push(chip(`排序：${input.sort?.querySelector(`option[value="${state.query.sort}"]`)?.textContent || state.query.sort}`, () => {
        state.query.sort = 'featured';
        markManual();
        state.page = 1;
        render();
      }));
    }
    box.replaceChildren(...nodes);
    box.hidden = nodes.length === 0;
  }

  function renderPager(total, totalPages) {
    const pager = document.getElementById('shopPager');
    if (!pager) return;
    pager.replaceChildren();
    if (!total) return;
    const go = (page) => {
      state.page = page;
      render();
      track('pagination', { value: page });
      document.getElementById('shopGrid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => window.MellowPrefetch?.visible?.(4), 420);
    };
    pager.append(
      el('button', { type: 'button', class: 'btn btn--sm', disabled: state.page <= 1, onclick: () => go(state.page - 1) }, '← 上一頁'),
      el('span', { class: 'small muted', 'aria-current': 'page' }, `第 ${state.page} / ${Math.max(1, totalPages)} 頁`),
      el('button', { type: 'button', class: 'btn btn--sm', disabled: state.page >= totalPages, onclick: () => go(state.page + 1) }, '下一頁 →'),
    );
  }

  function preloadCardCover(item) {
    const img = item?.querySelector('.product-card__media img');
    if (!img) return;
    if (img.complete && img.naturalWidth > 0) return;
    const preload = new Image();
    preload.decoding = 'async';
    try {
      preload.fetchPriority = 'low';
    } catch {
      /* 舊版瀏覽器不支援 fetchPriority，仍可由 Image() 預取。 */
    }
    if (img.srcset) {
      preload.sizes = img.sizes || '';
      preload.srcset = img.srcset;
    }
    preload.src = img.src;
  }

  function warmPageCovers(entries) {
    entries.forEach((entry, index) => {
      const item = itemBySku.get(entry.sku);
      const img = item?.querySelector('.product-card__media img');
      if (!img) return;
      const loading = index < 4 ? 'eager' : 'lazy';
      const priority = index === 0 ? 'high' : 'auto';
      if (img.loading !== loading) img.loading = loading;
      if (img.getAttribute('fetchpriority') !== priority) img.setAttribute('fetchpriority', priority);
    });
  }

  function warmNextPageCovers(strict, start, totalPages) {
    const token = (coverWarmToken += 1);
    window.clearTimeout(coverWarmTimer);
    if (state.page >= totalPages || navigator.connection?.saveData || /(^|-)2g/.test(navigator.connection?.effectiveType || '')) return;
    const next = strict.slice(start + PAGE_SIZE, start + PAGE_SIZE + 4);
    const run = () => {
      if (token !== coverWarmToken) return;
      next.forEach((entry) => {
        const item = itemFor(entry);
        if (item) mounted.add(item);
        preloadCardCover(item);
      });
    };
    // Avoid fetching the next four covers for every intermediate keystroke.
    coverWarmTimer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 1800 });
      else run();
    }, 550);
  }

  function relaxVariants(current) {
    if (current > SPARSE_LIMIT) return [];
    const out = [];
    const seen = new Set();
    const push = (label, mutate) => {
      const query = clone(state.query);
      mutate(query);
      const normalized = normalizeQuery(query);
      const key = JSON.stringify(normalized);
      if (seen.has(key)) return;
      const count = countForQuery(normalized);
      if (count <= current) return;
      seen.add(key);
      out.push({ label, count, query: normalized });
    };
    if (state.query.facets.color.tags.length && state.query.facets.color.mode === 'dominant') {
      push('也包含搭配色', (query) => { query.facets.color.mode = 'any'; });
    }
    for (const facet of facets) {
      const spec = state.query.facets[facet.id];
      if (spec.tags.length > 1 && spec.match === 'all') {
        push(`${facet.label}改為任選其一`, (query) => { query.facets[facet.id].match = 'any'; });
      }
    }
    if (state.query.hard.priceMin != null || state.query.hard.priceMax != null) {
      push('不限價格', (query) => { query.hard.priceMin = null; query.hard.priceMax = null; });
    }
    if (state.query.hard.shapeIds.length) {
      push('不限甲型', (query) => { query.hard.shapeIds = []; });
    }
    if (state.query.hard.categoryIds.length) {
      push('不限分類', (query) => { query.hard.categoryIds = []; });
    }
    if (state.query.text) {
      push('不限制關鍵字', (query) => { query.text = ''; });
    }
    if (Object.keys(state.query.exclude || {}).length) {
      push('移除排除條件', (query) => { query.exclude = {}; });
    }
    for (const facet of facets) {
      if (state.query.facets[facet.id].tags.length) {
        push(`不限${facet.label}`, (query) => { query.facets[facet.id].tags = []; });
      }
    }
    if (out.length < 6) {
      push('清除全部條件', (query) => {
        const sort = query.sort;
        Object.assign(query, emptyQuery());
        query.sort = sort;
      });
    }
    return out.slice(0, 6);
  }

  function similarReason(row) {
    const pieces = (row.matched || []).slice(0, 3).map((hit) => `${facetLabel(hit.facet)}：${hit.label}`);
    const missing = (row.missing || []).slice(0, 2).map((hit) => `${facetLabel(hit.facet)}：${hit.label}`);
    const matchedText = pieces.length ? pieces.join('、') : '部分條件相近';
    return missing.length ? `符合 ${matchedText}；未符合 ${missing.join('、')}` : `符合 ${matchedText}`;
  }

  function openRestockDialog() {
    if (!restockDialog) return;
    const conditions = document.getElementById('v2RestockConditions');
    const message = document.getElementById('v2RestockMessage');
    if (conditions) {
      const lines = conditionChips(state.query);
      conditions.replaceChildren(
        el('p', { class: 'small muted' }, '提交的是目前搜尋條件，不是姓名、電話或 Email。'),
        ...(lines.length
          ? lines.map((line) => el('div', { class: 'shop-restock-condition' }, line))
          : [el('div', { class: 'shop-restock-condition' }, '目前沒有指定條件')]),
      );
    }
    if (message) message.textContent = '';
    restockMessage = message;
    activeIframeSource = 'shop_list';
    if (typeof restockDialog.showModal === 'function') {
      if (!restockDialog.open) restockDialog.showModal();
    } else {
      restockDialog.setAttribute('open', '');
    }
  }

  async function submitRestock() {
    if (!restockButton) return;
    if (looksLikePii(state.q) || looksLikePii(state.query.text)) {
      if (restockMessage) restockMessage.textContent = '請先移除關鍵字中的電話或 Email。';
      return;
    }
    const eng = window.MellowEngagement;
    if (!eng?.enabled || !eng?.visitorId) {
      if (restockMessage) restockMessage.textContent = '目前無法取得訪客識別，請重新整理頁面後再試。';
      return;
    }
    restockButton.disabled = true;
    if (restockMessage) restockMessage.textContent = '';
    try {
      const res = await fetch(`${aiApiBase()}/api/public/restock-requests`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({
          visitorId: eng.visitorId,
          query: state.query,
          source: activeIframeSource,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '補款需求無法送出');
      if (restockMessage) restockMessage.textContent = data.merged
        ? '已合併到相同條件的補款需求。'
        : '已記錄你的補款需求，倉庫會把相同條件合併統計。';
      track('restock_submit', { source: 'shop_list', strictCount: Number(restockButton.dataset.strictCount) || 0 });
    } catch (error) {
      if (restockMessage) restockMessage.textContent = error?.message || '補款需求無法送出';
    } finally {
      restockButton.disabled = false;
    }
  }

  function buildRestockDialog() {
    restockDialog = el(
      'dialog',
      { class: 'shop-restock-dialog', 'aria-labelledby': 'v2RestockTitle' },
      el(
        'div',
        { class: 'shop-restock-dialog__head' },
        el('div', {}, el('strong', { id: 'v2RestockTitle' }, '登記補款需求'), el('p', { class: 'small muted' }, '這不是到貨通知。我們只保存匿名的相同條件統計，也不收圖片或個人資料。')),
        el('button', { type: 'button', class: 'btn btn--sm', 'data-v2-restock-close': '1' }, '關閉'),
      ),
      el('div', { class: 'shop-restock-dialog__body', id: 'v2RestockConditions' }),
      el(
        'div',
        { class: 'shop-restock-dialog__foot' },
        el('p', { class: 'small', id: 'v2RestockMessage', role: 'status' }),
        el('button', { type: 'button', class: 'btn btn--primary', id: 'v2RestockSubmit' }, '送出補款需求'),
      ),
    );
    document.body.append(restockDialog);
    restockButton = restockDialog.querySelector('#v2RestockSubmit');
    restockMessage = restockDialog.querySelector('#v2RestockMessage');
    restockButton.addEventListener('click', submitRestock);
    restockDialog.addEventListener('click', (event) => {
      if (event.target === restockDialog || event.target.closest('[data-v2-restock-close]')) restockDialog.close?.();
    });
  }

  function similarSection(similar) {
    const cards = similar.map((row) => {
      const original = itemFor(row.entry);
      if (original) mounted.add(original);
      if (!original) return null;
      const copy = original.cloneNode(true);
      copy.hidden = false;
      copy.removeAttribute('aria-hidden');
      return el('article', { class: 'shop-similar-item', 'data-similar-sku': row.entry.sku },
        el('p', { class: 'shop-similar-reason' }, `相近 · ${similarReason(row)}`),
        copy,
      );
    }).filter(Boolean);
    return el('section', { class: 'shop-similar-section', 'aria-label': '相近款' },
      el('div', { class: 'shop-similar-section__head' },
        el('h2', {}, `其他相近款（${cards.length} 款）`),
        el('p', { class: 'small muted' }, '保留你選的硬條件，部分標籤不同；不是完全符合，也不計入上方結果數。'),
      ),
      el('div', { class: 'shop-similar-grid' }, ...cards),
    );
  }

  function renderExtras(strict) {
    if (!extras) return;
    const sparse = strict.length <= SPARSE_LIMIT;
    const similar = Object.values(state.query.facets).some(facet => facet.tags.length)
      ? engine.findSimilarV2(entries, state.query, { limit: SIMILAR_LIMIT })
      : [];
    if (sparse) {
      const sparseKey = JSON.stringify({ q: state.query, strict: strict.length, similar: similar.length });
      if (sparseKey !== lastSparseReport) {
        lastSparseReport = sparseKey;
        track('search_sparse_results', {
          strictCount: strict.length,
          similarCount: similar.length,
          contractVersion: 2,
        });
      }
    }
    if (!sparse && !state.showSimilar) {
      if (!similar.length) {
        extras.hidden = true;
        extras.replaceChildren();
        return;
      }
      extras.hidden = false;
      extras.replaceChildren(el('button', {
        type: 'button',
        class: 'btn btn--sm shop-v2-more-similar',
        onclick: () => {
          state.showSimilar = true;
          render();
        },
      }, `查看更多相近款（${similar.length} 款）`));
      return;
    }
    const nodes = [];
    if (sparse && similar.length) {
      nodes.push(el('p', { class: 'shop-v2-extras__lead' }, '以下是相近款，未計入符合條件的款數。'));
    }
    if (sparse) {
      const relax = relaxVariants(strict.length).filter(variant =>
        strict.length || variant.count < entries.length);
      if (relax.length) {
        nodes.push(el('div', { class: 'shop-v2-relax' },
          el('strong', { class: 'small' }, '試試放寬一項條件'),
          el('div', { class: 'shop-v2-relax__buttons' }, ...relax.map((variant) =>
            el('button', {
              type: 'button',
              class: 'btn btn--sm',
              onclick: () => {
                state.query = variant.query;
                state.q = state.query.text;
                syncInputs();
                markManual();
                state.page = 1;
                render();
                track('relax_click', { label: variant.label, results: variant.count, contractVersion: 2 });
              },
            }, `${variant.label}（${variant.count} 款）`),
          )),
        ));
      }
    }
    if (state.showSimilar && !sparse) {
      nodes.push(el('p', { class: 'shop-v2-extras__lead' }, '以下為相近款，不是完全符合上方條件的結果。'));
    }
    if (similar.length) {
      nodes.push(similarSection(similar));
      const similarKey = JSON.stringify({ q: state.query, count: similar.length });
      if (similarKey !== lastSimilarReport) {
        lastSimilarReport = similarKey;
        track('similar_view', { count: similar.length, contractVersion: 2 });
      }
    }
    if (sparse) {
      nodes.push(el('button', { type: 'button', class: 'btn shop-v2-restock-open', onclick: openRestockDialog }, '找不到想要的？登記補款需求'));
    }
    extras.hidden = nodes.length === 0;
    extras.replaceChildren(...nodes);
  }

  function render() {
    grid.removeAttribute('data-restoring');
    syncInputs();
    const exploring = browse && !hasActiveState() && !promos?.selected();
    const found = engine.searchV2(entries, state.query);
    const strict = exploring ? browse.order(found, catalog.recent) : found;
    if (shuffle) shuffle.hidden = !exploring || strict.length < 2;
    if (firstLoad && exploring && !location.hash && !landOnResults) {
      const cursor = strict.findIndex(e => e.sku === browse.sku);
      const resumePage = Math.floor(cursor / PAGE_SIZE) + 1;
      if (cursor > 0 && (!params.has('page') || state.page === resumePage)) {
        state.page = resumePage;
        resumeSku = browse.sku;
      }
    }
    if (!firstLoad) resumeSku = '';
    firstLoad = false;
    lastResultCount = strict.length;
    window.MellowStyleHints?.paint(document.getElementById('shopSuggestions'), input.search, engine, state.query, entries, strict.length);
    const totalPages = Math.max(1, Math.ceil(strict.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * PAGE_SIZE;
    const visibleEntries = strict.slice(start, start + PAGE_SIZE);
    pageEntries = exploring ? visibleEntries : [];
    if (lastMarked) lastMarked.removeAttribute('data-resume');
    if (exploring && pageEntries.length) {
      if (pageEntries.some(e => e.sku === resumeSku)) {
        lastMarked = itemBySku.get(resumeSku);
        lastMarked?.setAttribute('data-resume', '');
      } else if (!pageEntries.some(e => e.sku === browse.sku)) {
        browse.remember(pageEntries[0].sku);
      }
    }
    const next = visibleEntries.map(itemFor).filter(Boolean);
    for (const item of mounted) {
      if (!item.hidden && !next.includes(item)) item.hidden = true;
    }
    let cursor = grid.firstElementChild;
    for (const item of next) {
      if (item !== cursor) grid.insertBefore(item, cursor);
      if (item.hidden) item.hidden = false;
      mounted.delete(item);
      mounted.add(item);
      cursor = item.nextElementSibling;
    }
    // Reuse recently displayed cards during edits and backspacing. Keep at
    // most one previous page here and evict the least recently seen first.
    while (mounted.size > PAGE_SIZE * 2) {
      const oldest = mounted.values().next().value;
      mounted.delete(oldest);
      oldest.replaceChildren();
    }
    warmPageCovers(visibleEntries);
    warmNextPageCovers(strict, start, totalPages);
    if (shopEmpty) shopEmpty.hidden = strict.length > 0;
    grid.hidden = strict.length === 0;
    const count = document.getElementById('shopCount');
    if (count) {
      count.textContent = hasActiveState()
        ? `找到 ${strict.length} 款`
        : `共 ${entries.length} 款`;
    }
    const refine = document.getElementById('shopRefine');
    if (refine) refine.hidden = !hasActiveState();
    const clearTop = document.getElementById('shopClear');
    if (clearTop) {
      clearTop.hidden = false;
      clearTop.disabled = !hasActiveState();
    }
    const saveSearch = document.getElementById('shopSaveSearch');
    if (saveSearch) saveSearch.hidden = !hasActiveState() || looksLikePii(state.q) || looksLikePii(state.query.text);
    paintFacets(strict.length);
    renderSelectedChips();
    renderAiResult();
    renderPager(strict.length, totalPages);
    renderExtras(strict);
    syncUrl();
    paintToolbar(strict.length);
    window.MellowPrefetch?.schedule?.();
  }

  function clearFilters() {
    editVersion++;
    window.clearTimeout(searchTimer);
    state.query = emptyQuery();
    state.q = '';
    state.aiInfo = null;
    state.page = 1;
    state.showSimilar = false;
    aiNotice = '';
    if (input.search) input.search.value = '';
    syncInputs();
    render();
    paintAiButton();
    track('filter_clear', {});
  }

  // The search toolbar and the collapsed panel share the existing V2 state.
  // Rendering the result list must not reset the user's choice of panel.
  const toggleFilters = document.getElementById('filterToggle');
  const filters = document.getElementById('filterOptions');
  const finishFilters = document.getElementById('filterDone');
  const menu = document.getElementById('campaignPicker');
  const promoList = document.getElementById('prShop');
  function expandFilters(open) {
    filters.hidden = !open;
    toggleFilters.setAttribute('aria-expanded',String(open));
    menu.open=false;
  }
  function campaignLinks() {
    // The promotion offer list can be older than the current q/q2 and price filters.
    for (const a of promoList.querySelectorAll('a')) {
      const promo = new URL(a.href).searchParams.get('promo');
      const url = new URL(location.href);
      url.searchParams.delete('page');
      if (promo) url.searchParams.set('promo',promo);
      else url.searchParams.delete('promo');
      url.hash = 'shopResults';
      a.href = url.href;
    }
  }
  function showCampaigns() {
    menu.hidden = promoList.hidden;
    const selected = promos?.selected();
    menu.classList.toggle('is-current',!!selected);
    const row = document.getElementById('campaignActive');
    const current = promoList.querySelector('a[aria-current=page]');
    const first = promoList.querySelector('a');
    const status = promoList.querySelector('span');
    row.hidden = !selected;
    if (selected) {
      campaignLinks();
      const reset = first?.cloneNode(true);
      if (reset) {
        reset.textContent = '全部款式';
        reset.removeAttribute('aria-current');
      }
      row.replaceChildren(el('span',{text:status?.textContent || current?.textContent || '活動選款'}));
      if (reset) row.append(reset);
    }
  }
  function bindToolbar() {
    toggleFilters.hidden=false;
    finishFilters.hidden=false;
    toggleFilters.addEventListener('click',()=>expandFilters(filters.hidden));
    finishFilters.addEventListener('click',()=>{
      expandFilters(false);
      toggleFilters.focus({preventScroll:true});
      document.getElementById('shopResults').scrollIntoView({block:'start',behavior:'instant'});
    });
    document.addEventListener('keydown',e=>{
      if (e.key!=='Escape' || e.isComposing || document.querySelector('dialog[open]')) return;
      if (menu.open) {
        menu.open=false;
        menu.querySelector('summary').focus();
      } else if (!filters.hidden && filters.contains(e.target)) {
        expandFilters(false);
        toggleFilters.focus();
      }
    });
    document.addEventListener('click',e=>{if (menu.open&&!menu.contains(e.target)) menu.open=false;});
    menu.addEventListener('toggle',()=>{if(menu.open)campaignLinks()});
    new MutationObserver(showCampaigns).observe(promoList,{childList:true,attributes:true,attributeFilter:['hidden']});
    showCampaigns();
  }
  function paintToolbar(total) {
    const {hard,facets,exclude} = state.query;
    const n = Object.values(facets).concat(Object.values(exclude)).reduce((v,f)=>v+f.tags.length,0)
      + Number(hard.shapeIds.length>0) + Number(!!priceRange(state.query)) + hard.categoryIds.length;
    const badge = document.getElementById('filterNumber');
    badge.hidden=!n;
    badge.textContent=String(n);
    finishFilters.textContent=total ? '查看 '+total+' 款' : '收起篩選';
    campaignLinks();
    const reset = document.querySelector('#campaignActive a');
    if (reset && promoList.querySelector('a')) reset.href=promoList.querySelector('a').href;
  }

  function bindEvents() {
    bindToolbar();
    extras?.addEventListener('click', (event) => {
      const card = event.target.closest('[data-similar-sku]');
      if (card) track('similar_click', { sku: card.dataset.similarSku, contractVersion: 2 });
    });
    const submit = document.getElementById('shopSubmit');
    submit.disabled = false;
    document.getElementById('shopRefine')?.addEventListener('click', event => {
      event.preventDefault();
      document.getElementById('shopControls')?.scrollIntoView({ block:'start', behavior:'instant' });
    });
    const commit = () => {
      const q = state.q.trim();
      input.search.blur();
      const target = lastResultCount ? grid : shopEmpty;
      target?.focus({ preventScroll: true });
      expandFilters(false);
      const hints = document.getElementById('searchTerms');
      const start = lastResultCount ? document.getElementById('shopCount')?.closest('.shop-result-row') : hints && !hints.hidden ? hints : target;
      (start || target)?.scrollIntoView({block:'start',behavior:'instant'});
      if (q && !looksLikePii(q)) track('search_commit', { query:q, results:lastResultCount });
    };
    submit.addEventListener('click', commit);
    input.search?.addEventListener('compositionend', () => {
      if (input.search.value !== state.q) input.search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    input.search?.addEventListener('input', (event) => {
      if (event.isComposing || state.q === input.search.value && !state.aiInfo) return;
      state.q = input.search.value;
      state.query.text = state.q.trim().slice(0, 80);
      markManual();
      state.page = 1;
      render();
      window.clearTimeout(searchTimer);
      const q = state.q.trim();
      if (q && !looksLikePii(q)) {
        searchTimer = window.setTimeout(() => {
          track('search_submit', { query: q });
          track('search', { query: q, results: lastResultCount });
        }, 700);
      }
    });
    input.search?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      commit();
    });
    input.price?.addEventListener('change', () => {
      const value = input.price.value;
      const [min, max] = value ? value.split('-').map(Number) : [null, null];
      state.query.hard.priceMin = Number.isFinite(min) ? min : null;
      state.query.hard.priceMax = Number.isFinite(max) ? max : null;
      markManual();
      state.page = 1;
      render();
      track('filter', { dimension: 'price', value, contractVersion: 2 });
    });
    input.sort?.addEventListener('change', () => {
      state.query.sort = input.sort.value;
      markManual();
      state.page = 1;
      render();
      track('sort', { value: state.query.sort, contractVersion: 2 });
    });

    document.getElementById('shopEmptyClear')?.addEventListener('click', clearFilters);
  }

  function syncDraftInputs() {
    syncInputs();
  }

  function defaultSearchName() {
    const q = String(state.q || '').trim();
    if (q && !looksLikePii(q)) return q.slice(0, 18);
    const labels = [];
    for (const facet of facets) {
      for (const id of state.query.facets[facet.id].tags) labels.push(tagLabel(id));
    }
    if (state.query.hard.shapeIds.length) labels.push(shapePicker.chips(state.query.hard.shapeIds).map(row=>row.label).join("、"));
    if (state.query.hard.priceMin != null || state.query.hard.priceMax != null) labels.push(priceRange(state.query));
    if (labels.length) return [...new Set(labels)].slice(0, 2).join('・').slice(0, 40);
    if (state.aiInfo) return 'AI 搜尋';
    if (state.query.sort !== 'featured') return '排序篩選';
    return '我的搜尋';
  }

  function setupSaveSearch() {
    const btn = document.getElementById('shopSaveSearch');
    const dialog = document.getElementById('shopSaveDialog');
    const form = document.getElementById('shopSaveForm');
    const nameInput = document.getElementById('shopSaveName');
    const error = document.getElementById('shopSaveError');
    const submit = document.getElementById('shopSaveSubmit');
    if (!btn || !dialog || !form) return;
    const close = () => {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    };
    const open = () => {
      syncUrl();
      if (nameInput) nameInput.value = defaultSearchName();
      if (error) error.hidden = true;
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      window.setTimeout(() => nameInput?.focus(), 0);
    };
    btn.addEventListener('click', open);
    document.querySelectorAll('[data-shop-save-close]').forEach((button) => button.addEventListener('click', close));
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) close();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const lib = window.MellowLibrary;
      if (!lib) {
        if (error) {
          error.textContent = '甲片櫃尚未載入，請稍後再試或重新整理頁面';
          error.hidden = false;
        }
        return;
      }
      if (submit) submit.disabled = true;
      if (error) error.hidden = true;
      try {
        const search = searchParams(true).toString();
        await lib.saveSearch({ name: nameInput?.value || '', params: search, normalizeV2: engine.normalizeQueryV2 });
        close();
        lib.showToast('已保存搜尋，可在「甲片櫃」查看');
      } catch (err) {
        if (error) {
          error.textContent = err?.message || '保存失敗，請稍後再試';
          error.hidden = false;
        }
      } finally {
        if (submit) submit.disabled = false;
      }
    });
  }

  function setupTagPicker() {
    const anchor = document.getElementById('shopSelected');
    if (!anchor) return;
    tagPicker = document.getElementById('shopV2TagPicker');
    tagPicker.querySelectorAll('[data-open-facet]').forEach(button => {button.disabled = false;});
    buildFacetDialog();
    tagPicker.addEventListener('click', onFacetClick);
    facetDialog.addEventListener('click', onFacetClick);
  }

  function setupExtras() {
    if (extras) return;
    extras = el('div', { id: 'shopV2Extras', class: 'shop-v2-extras', hidden: true });
    const pager = document.getElementById('shopPager');
    if (pager?.parentNode) pager.parentNode.insertBefore(extras, pager);
    else shopEmpty?.after(extras);
    buildRestockDialog();
  }

  function setupReturnMemory() {
    const RETURN_KEY = 'mellow_shop_return_v1';
    const savePosition = () => {
      if (!pageEntries.length) return;
      const explicit = opened && Date.now() - opened.at < 10000 && Math.abs(opened.y - window.scrollY) < 4;
      // On a two-column phone don't replace the right-hand card with the
      // left-hand one when restoring this row or leaving without scrolling.
      const resting = lastMarked?.hasAttribute('data-resume') && lastMarked.getBoundingClientRect();
      if (!explicit && resting && resting.bottom > innerHeight * .32 && resting.top < innerHeight * .68) return;
      const focus = explicit ? opened.sku : pageEntries.find(e => {
        const box = itemBySku.get(e.sku)?.getBoundingClientRect();
        return box && box.bottom > Math.min(170, innerHeight * .28) && box.top < innerHeight - 32;
      })?.sku;
      if (focus && focus !== browse.sku && pageEntries.some(e => e.sku === focus)) {
        lastMarked?.removeAttribute('data-resume');
        browse.remember(focus);
        const link = document.getElementById('shopCardEntry');
        if (link) {
          const url = new URL(link.href);
          url.searchParams.set('card',focus);
          link.href = url.href;
        }
      }
    };
    let saveTimer = 0;
    let opened = null;
    grid.addEventListener('click', event => {
      const link = event.target.closest('a.product-card');
      if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey) return;
      opened = {sku:link.dataset.sku, top:link.getBoundingClientRect().top, y:window.scrollY, at:Date.now()};
      save();
    }, {capture:true});
    const save = () => {
      savePosition();
      try {
        sessionStorage.setItem(RETURN_KEY, JSON.stringify({
          url: `${location.pathname}${location.search}`,
          scrollY: Math.round(window.scrollY || 0),
          opened: opened && Date.now()-opened.at < 10000 && Math.abs(opened.y-window.scrollY)<4 ? opened : null,
          savedAt: Date.now(),
        }));
      } catch {
        /* ignore storage errors */
      }
    };
    const schedule = () => {
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(save, 180);
    };
    // Restore position on return from a product, never on a new search
    // with the same URL (including the same popular one-tap suggestion).
    const navigation = performance.getEntriesByType?.('navigation')?.[0]?.type;
    const fromFinder = landOnResults && navigation !== 'back_forward';
    if (resumeSku && lastMarked && navigation !== 'back_forward' && navigation !== 'reload') {
      lastMarked.scrollIntoView({behavior:'instant', block:'center'});
    }
    if (fromFinder) {
      // The grid is already rendered. Do this once, before any tap or swipe
      // can be overwritten by a queued frame from the landing page.
      const destination = lastResultCount ? 'shopResults' : 'shopControls';
      document.getElementById(destination)?.scrollIntoView({block:'start', behavior:'instant'});
    }
    try {
      const saved = navigation === 'back_forward' && JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      if (saved && saved.url === `${location.pathname}${location.search}` && Number(saved.scrollY) > 0 && Date.now() - Number(saved.savedAt || 0) < 12 * 60 * 60 * 1000) {
        // An estimated off-screen row can differ from a measured row when a
        // name wraps. Measure this one page on return, then restore the actual
        // card's offset. New filter changes resume off-screen rendering.
        grid.setAttribute('data-restoring', '');
        const tile = itemBySku.get(saved.opened?.sku);
        const link = tile && !tile.hidden && tile.querySelector('a.product-card');
        const restore = () => {
          let top = Number(saved.scrollY);
          if (link && Number.isFinite(saved.opened.top)) {
            const offset = Math.min(saved.opened.top, window.innerHeight - 80);
            top = window.scrollY + link.getBoundingClientRect().top - offset;
          }
          window.scrollTo({top, behavior:'instant'});
        };
        window.requestAnimationFrame(restore);
      }
    } catch {
      /* ignore */
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) save();
    });
  }

  shuffle?.addEventListener('click', () => {
    if (!browse || hasActiveState() || pageEntries.length < 1) return;
    browse.activate(browse.plan(entries, catalog.recent, pageEntries[0].sku));
    resumeSku = '';
    state.page = 1;
    render();
    document.getElementById('shopResults')?.scrollIntoView({behavior:'instant',block:'start'});
  });
  document.addEventListener('mellow:promotions', () => {
    entries = priced();
    render();
  });
  setupLegacyUiHidden();
  setupShapeOptions();
  setupExtras();
  setupTagPicker();
  bindEvents();
  readUrl();
  if (input.search?.value && input.search.value !== state.q) {
    state.q = input.search.value;
    state.query.text = state.q.trim().slice(0,80);
    state.aiInfo = null;
    state.page = 1;
  }
  syncInputs();
  render();
  setupSaveSearch();
  setupReturnMemory();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupAiSearch, { once: true });
  } else {
    setupAiSearch();
  }
})();
