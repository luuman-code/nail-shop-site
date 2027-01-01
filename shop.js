/* 商店列表：搜尋、標籤／分類／甲型／價格篩選、排序、分頁 */
(function () {
  const grid = document.getElementById('shopGrid');
  if (!grid) return;
  // qv=2（以及沒有舊查詢參數的新連結）交給 shop-v2.js；舊連結保留 V1 語意。
  const bootParams = new URLSearchParams(location.search);
  const legacyKeys = ['q', 'category', 'shape', 'price', 'sort', 'primary', 'secondary', 'tag', 'ai'];
  const bootV2 = window.MellowSearchEngine?.isStyleLink?.(bootParams) ||
    bootParams.get('qv') === '2' ||
    (bootParams.get('qv') !== '1' && !legacyKeys.some((key) => bootParams.has(key)));
  if (bootV2) return;
  document.getElementById('filterOptions').hidden = false;
  const picker = document.getElementById('campaignPicker');
  if (picker) picker.replaceWith(document.getElementById('prShop'));
  document.getElementById('shopSubmit')?.remove();
  document.getElementById('shopSuggestions')?.remove();
  document.getElementById('shopCategory').closest('label').hidden = false;
  document.querySelector('.shop-filter-row').classList.remove('is-v2');
  const reset = document.getElementById('shopClear');
  reset.disabled = false;
  document.querySelector('.shop-result-actions').append(reset);
  document.getElementById('shopV2TagPicker')?.remove();
  for (const id of ['legacyTagButtons','legacyTagControls']) {
    const template = document.getElementById(id);
    if (template) template.replaceWith(template.content);
  }
  const track = (type, meta = {}) => window.MellowEngagement?.track?.(type, meta);

  const PAGE_SIZE = 12;
  const items = [...grid.querySelectorAll('.shop-item')];
  let total = items.length;
  // Legacy shared links still use the old, layered search controls.
  if (window.MellowTiles) {
    const rows = JSON.parse(document.getElementById('shopSearchCatalog').textContent).products;
    const bySku = new Map(rows.map(row=>[row.sku,row]));
    for (const item of items) {
      const row = bySku.get(item.dataset.sku);
      if (!row) continue;
      window.MellowTiles.fill(item,row);
      Object.assign(item.dataset, {
        name: row.name, category:row.category, shapes:row.shapes.join('|'), search:row.searchText,
        primaryTags:row.primaryTags.join('|'), secondaryTags:row.secondaryTags.join('|'), order:row.order,
      });
    }
  }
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
  const categoryOptions = [...(input.category?.options || [])]
    .map((option) => option.value)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const shapeOptions = [...(input.shape?.options || [])]
    .map((option) => option.value)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const engine = window.MellowSearchEngine.createEngine({
    tagGroups: (() => {
      const groups = new Map();
      document.querySelectorAll('[data-tag][data-group]').forEach((btn) => {
        const id = btn.dataset.group || 'custom';
        if (!groups.has(id)) groups.set(id, new Set());
        groups.get(id).add(btn.dataset.tag);
      });
      return [...groups].map(([id, tags]) => ({ id, tags: [...tags].filter(Boolean) }));
    })(),
    products: items.map((item) => ({
      tags: String(item.dataset.tags || '').split('|').filter(Boolean),
      primaryTags: String(item.dataset.primaryTags || '').split('|').filter(Boolean),
      secondaryTags: String(item.dataset.secondaryTags || '').split('|').filter(Boolean),
      priceTwd: Number(item.dataset.price || 0),
      category: item.dataset.category || '',
      nailShape: String(item.dataset.shapes || '').replace(/\|/g, '、'),
      name: item.dataset.name || '',
      sku: item.dataset.sku || '',
    })),
    categories: categoryOptions,
    shapes: shapeOptions,
  });
  const {
    tagGroup,
    tagAliases,
    primaryAvailable,
    secondaryAvailable,
    normalizeText,
    parseSearchConditions,
    normalizeAiPayload,
    queryFor,
  } = engine;
  const searchIndex = new Map(
    items.map((item) => [
      item,
      engine.entryFrom({
        item,
        searchText: item.dataset.search || '',
        tags: String(item.dataset.tags || '').split('|').filter(Boolean),
        primaryTags: String(item.dataset.primaryTags || '').split('|').filter(Boolean),
        secondaryTags: String(item.dataset.secondaryTags || '').split('|').filter(Boolean),
        price: Number(item.dataset.price || 0),
        category: item.dataset.category || '',
        shapes: String(item.dataset.shapes || '').split('|').filter(Boolean),
        name: item.dataset.name || '',
        sku: item.dataset.sku || '',
        order: Number(item.dataset.order || 0),
      }),
    ]),
  );
  const state = {
    q: '',
    category: '',
    shape: '',
    price: '',
    sort: 'featured',
    primaryTags: new Set(),
    secondaryTags: new Set(),
    searchPrimaryTags: new Set(),
    searchSecondaryTags: new Set(),
    ai: null,
    derived: { category: false, shape: false, price: false, sort: false },
    page: 1,
  };
  let lastResultCount = total;
  let aiQuota = null;
  let aiLoading = false;
  let aiNotice = '';
  let aiSetup = false;
  let aiResetTimer = 0;

  const effectivePrimaryTags = () => new Set([...state.primaryTags, ...state.searchPrimaryTags]);
  const effectiveSecondaryTags = () => new Set([...state.secondaryTags, ...state.searchSecondaryTags]);

  const aiApiBase = () =>
    String(
      window.MellowEngagement?.apiBase ||
        document.querySelector('meta[name="mellow-api"]')?.content ||
        'https://order.saas.cab',
    ).replace(/\/+$/, '');

  const AI_SORT_LABELS = {
    featured: '推薦順序',
    'price-asc': '價格低到高',
    'price-desc': '價格高到低',
    name: '名稱',
  };
  const AI_STRATEGY_LABELS = {
    primary: '只用主要標籤',
    secondary: '只用次要標籤',
    mixed: '主要＋次要標籤',
    none: '沒有使用標籤',
  };
  const aiStrategy = () => {
    const primary = state.ai?.primaryGroups?.length || 0;
    const secondary = state.ai?.secondaryGroups?.length || 0;
    if (primary && secondary) return 'mixed';
    if (primary) return 'primary';
    if (secondary) return 'secondary';
    return 'none';
  };

  function aiPriceRange(min, max) {
    if (min == null && max == null) return '';
    return `${min ?? 0}-${max ?? 999999}`;
  }

  function renderAiResult() {
    if (!ai.result) return;
    const active = Boolean(state.ai);
    ai.result.hidden = !active;
    if (!active || !ai.explain || !ai.tags) return;
    ai.explain.textContent = state.ai.explanation || '';
    ai.tags.innerHTML = '';
    const add = (label, text) => {
      ai.tags.append(el('span', { class: 'tag-chip shop-ai-condition' }, `${label}：${text}`));
    };
    if (state.category) add('分類', state.category);
    if (state.shape) add('甲型', state.shape);
    if (state.price) add('價格', priceRangeLabel(state.price).replace('（搜尋）', ''));
    if (state.sort !== 'featured') add('排序', AI_SORT_LABELS[state.sort] || state.sort);
    if (state.ai.primaryGroups.length || state.ai.secondaryGroups.length) {
      add('標籤策略', AI_STRATEGY_LABELS[aiStrategy()]);
    }
    for (const group of state.ai.primaryGroups) add('主要', group.join('／'));
    for (const group of state.ai.secondaryGroups) add('次要', group.join('／'));
    for (const group of state.ai.excludePrimaryGroups) add('排除主要', group.join('／'));
    for (const group of state.ai.excludeSecondaryGroups) add('排除次要', group.join('／'));
    ai.tags.hidden = !ai.tags.childElementCount;
  }

  function deactivateAi({ clearDerived = true } = {}) {
    state.ai = null;
    state.searchPrimaryTags = new Set();
    state.searchSecondaryTags = new Set();
    if (clearDerived) {
      for (const field of ['category', 'shape', 'price', 'sort']) {
        if (!state.derived[field]) continue;
        state[field] = field === 'sort' ? 'featured' : '';
        state.derived[field] = false;
      }
    }
    aiNotice = '';
  }

  function aiQuotaMessage() {
    if (!aiQuota) return '正在確認今日 AI 次數…';
    if (!aiQuota.available) return 'AI 搜尋目前無法使用。';
    if (!aiQuota.allowed) {
      if (aiQuota.reason === 'network') return '此網路今天的 AI 搜尋次數已用完，明天再試。';
      if (aiQuota.reason === 'global') return '今日 AI 搜尋總量已滿，請明天再試。';
      return '今天的 2 次 AI 搜尋已用完，明天 00:00 重置。';
    }
    return 'AI 會把你的描述轉成篩選條件；每天 2 次，00:00 重置。';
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
      paintAiButton();
    } catch {
      aiQuota = { available: false, allowed: false };
      aiNotice = '目前無法確認 AI 搜尋次數，請稍後重新整理。';
      paintAiButton();
    }
  }

  function applyAiResult(result, usage, query) {
    if (!result) return;
    const ai = normalizeAiPayload({
      primaryGroups: result.primaryTagGroups || [],
      secondaryGroups: result.secondaryTagGroups || [],
      excludePrimaryGroups: result.excludePrimaryTagGroups || [],
      excludeSecondaryGroups: result.excludeSecondaryTagGroups || [],
      explanation: result.explanation || '',
    }) || {
      primaryGroups: [],
      secondaryGroups: [],
      excludePrimaryGroups: [],
      excludeSecondaryGroups: [],
      explanation: '',
    };
    const hasFilter = Boolean(
      result.category ||
        result.shape ||
        result.minPrice != null ||
        result.maxPrice != null ||
        (result.sort && result.sort !== 'featured') ||
        ai.primaryGroups.length ||
        ai.secondaryGroups.length ||
        ai.excludePrimaryGroups.length ||
        ai.excludeSecondaryGroups.length,
    );
    if (result.applied === false || !hasFilter) {
      updateAiQuota(usage);
      aiNotice =
        String(result.explanation || 'AI 沒有找到可對應的現有篩選條件，請換個說法試試。').slice(0, 200);
      track('ai_search_failure', {
        query,
        errorType: 'no_filter',
        quotaRefunded: false,
      });
      paintAiButton();
      return;
    }
    state.q = query;
    if (input.search) input.search.value = query;
    state.category = result.category || '';
    state.shape = result.shape || '';
    state.price = aiPriceRange(result.minPrice, result.maxPrice);
    state.sort = ['price-asc', 'price-desc', 'name'].includes(result.sort) ? result.sort : 'featured';
    state.derived = {
      category: Boolean(state.category),
      shape: Boolean(state.shape),
      price: Boolean(state.price),
      sort: state.sort !== 'featured',
    };
    state.primaryTags.clear();
    state.secondaryTags.clear();
    state.searchPrimaryTags.clear();
    state.searchSecondaryTags.clear();
    state.ai = ai;
    state.page = 1;
    aiNotice = '';
    updateAiQuota(usage);
    syncConditionInputs();
    render();
    track('ai_search', { query, results: lastResultCount });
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
    const query = String(input.search?.value || '').trim();
    if (looksLikePii(query)) {
      aiNotice = '請先移除電話或 Email。';
      paintAiButton();
      return;
    }
    const length = [...query].length;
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
    aiLoading = true;
    aiNotice = '';
    paintAiButton();
    track('ai_search_start', {
      query,
      quotaRemaining: Number.isFinite(Number(aiQuota?.remaining)) ? Number(aiQuota.remaining) : undefined,
    });
    let res;
    let raw = '';
    try {
      res = await fetch(`${aiApiBase()}/api/public/ai-search`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({ visitorId: eng.visitorId, query }),
      });
      raw = await res.text();
    } catch {
      // 只有 fetch／讀取回應真的失敗才顯示連線失敗；伺服器 4xx／5xx 由下面顯示原因。
      track('ai_search_failure', { query, errorType: 'network' });
      aiNotice = 'AI 搜尋連線失敗，請稍後再試。';
      aiLoading = false;
      paintAiButton();
      return;
    }
    let data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }
    if (data.usage) updateAiQuota(data.usage);
    if (!res.ok) {
      track('ai_search_failure', {
        query,
        errorType: 'http',
        httpStatus: res.status,
        quotaRefunded: Boolean(data.usage?.refunded),
      });
      aiNotice = data.error || 'AI 搜尋暫時無法使用，請稍後再試。';
    } else if (!data.result) {
      track('ai_search_failure', { query, errorType: 'empty_result' });
      aiNotice = 'AI 沒有回傳可用的搜尋條件，請換個說法試試。';
    } else {
      try {
        applyAiResult(data.result, data.usage, query);
      } catch (error) {
        console.error('[AI 搜尋] 套用條件失敗', error);
        track('ai_search_failure', { query, errorType: 'apply' });
        aiNotice = 'AI 搜尋結果無法套用，請稍後再試。';
      }
    }
    try {
      aiLoading = false;
      paintAiButton();
    } catch (error) {
      console.error('[AI 搜尋] 更新按鈕失敗', error);
    }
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

  function priceRangeLabel(range) {
    const [min, max] = String(range).split('-').map(Number);
    if (min === 0 && max >= 999999) return '全部價格';
    if (min === 0) return `NT$ ${max} 以下（搜尋）`;
    if (max >= 999999) return `NT$ ${min} 以上（搜尋）`;
    return `NT$ ${min}–${max}（搜尋）`;
  }

  function syncConditionInputs() {
    if (input.category) input.category.value = state.category;
    if (input.shape) input.shape.value = state.shape;
    if (input.sort) input.sort.value = state.sort;
    if (!input.price) return;
    input.price.querySelectorAll('option[data-custom-price]').forEach((option) => option.remove());
    const hasFixed =
      state.price === '' ||
      [...input.price.options].some((option) => !option.dataset.customPrice && option.value === state.price);
    if (!hasFixed) {
      const option = new Option(priceRangeLabel(state.price), state.price);
      option.dataset.customPrice = '1';
      input.price.append(option);
    }
    input.price.value = state.price;
  }

  function applySearchConditions(raw) {
    const parsed = parseSearchConditions(raw);
    for (const [field, value] of [
      ['category', parsed.category],
      ['shape', parsed.shape],
      ['sort', parsed.sort],
      ['price', parsed.priceRange],
    ]) {
      if (value) {
        state[field] = value;
        state.derived[field] = true;
      } else if (state.derived[field]) {
        state[field] = field === 'sort' ? 'featured' : '';
        state.derived[field] = false;
      }
    }
    syncConditionInputs();
  }

  function applySearchTags(raw) {
    const parsed = queryFor(raw);
    state.searchPrimaryTags = new Set(parsed?.primaryTags || []);
    state.searchSecondaryTags = new Set(parsed?.secondaryTags || []);
  }

  function removeQueryTag(tag) {
    const candidates = [...(tagAliases.get(tag) || [])].sort((a, b) => b.length - a.length);
    for (const alias of candidates) {
      if (!state.q.includes(alias)) continue;
      state.q = state.q.split(alias).join(' ').replace(/\s+/g, ' ').trim();
      if (input.search) input.search.value = state.q;
      applySearchTags(state.q);
      return;
    }
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.ai = null;
    state.q = params.get('q') || '';
    state.category = params.get('category') || '';
    state.shape = window.NailShapePicker.labelFor(params.get('shape'),JSON.parse(document.getElementById('shopSearchCatalog').textContent).taxonomy.shapes);
    state.price = params.get('price') || '';
    state.sort = params.get('sort') || 'featured';
    state.primaryTags = new Set(
      params.getAll('primary').flatMap((value) => value.split('|')).filter(Boolean),
    );
    state.secondaryTags = new Set(
      params.getAll('secondary').flatMap((value) => value.split('|')).filter((tag) => tag && tag !== '1'),
    );
    // 舊連結的 ?tag=...：若該標籤只存在其中一層就放回那層；同時存在時先放主要層。
    for (const tag of params.getAll('tag').flatMap((value) => value.split('|')).filter(Boolean)) {
      if (primaryAvailable.has(tag)) state.primaryTags.add(tag);
      else if (secondaryAvailable.has(tag)) state.secondaryTags.add(tag);
      else state.primaryTags.add(tag);
    }
    const aiRaw = params.get('ai');
    if (aiRaw) {
      try {
        state.ai = normalizeAiPayload(JSON.parse(aiRaw));
      } catch {
        state.ai = null;
      }
    }
    state.page = Math.max(1, Number(params.get('page')) || 1);
    if (input.search) input.search.value = state.q;
    if (state.ai) {
      state.searchPrimaryTags = new Set();
      state.searchSecondaryTags = new Set();
      state.derived = {
        category: Boolean(state.category),
        shape: Boolean(state.shape),
        price: Boolean(state.price),
        sort: state.sort !== 'featured',
      };
      syncConditionInputs();
    } else {
      applySearchConditions(state.q);
      applySearchTags(state.q);
    }
    if (document.getElementById('shopTagPanel')) {
      document.getElementById('shopTagPanel').open =
        state.primaryTags.size +
          state.secondaryTags.size +
          state.searchPrimaryTags.size +
          state.searchSecondaryTags.size >
        0;
    }
  }

  function syncUrl() {
    const params = new URLSearchParams();
    if (state.q && !looksLikePii(state.q)) params.set('q', state.q);
    if (state.category) params.set('category', state.category);
    if (state.shape) params.set('shape', state.shape);
    if (state.price) params.set('price', state.price);
    if (state.sort !== 'featured') params.set('sort', state.sort);
    for (const tag of state.primaryTags) params.append('primary', tag);
    for (const tag of state.secondaryTags) params.append('secondary', tag);
    if (state.ai) {
      params.set(
        'ai',
        JSON.stringify({
          primaryGroups: state.ai.primaryGroups,
          secondaryGroups: state.ai.secondaryGroups,
          excludePrimaryGroups: state.ai.excludePrimaryGroups,
          excludeSecondaryGroups: state.ai.excludeSecondaryGroups,
          explanation: state.ai.explanation,
        }),
      );
    }
    if (state.page > 1) params.set('page', String(state.page));
    // 保留行銷來源參數，讓 engagement.js 在商店頁重寫網址後仍讀得到。
    const incoming = new URLSearchParams(location.search);
    if (incoming.get('view') === 'list') params.set('view', 'list');
    if (incoming.get('qv') === '1') params.set('qv', '1');
    for (const key of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_content',
      'utm_term',
      'fbclid',
      'gclid',
      'igshid',
      'igsh',
      'msclkid',
      'ttclid',
    ]) {
      const value = incoming.get(key);
      if (value) params.set(key, value);
    }
    if (bootParams.get('promo')) params.set('promo', bootParams.get('promo'));
    const query = params.toString();
    history.replaceState(null, '', query ? `${location.pathname}?${query}` : location.pathname);
    const cardEntry = document.getElementById('shopCardEntry');
    if (cardEntry) cardEntry.href = '/shop/cards/?' + query;
    const imageLink = document.getElementById('shopImageSearchLink');
    if (imageLink) {
      const [priceMin, priceMax] = state.price
        ? String(state.price).split('-').map(Number)
        : [null, null];
      const hard = {
        categoryIds: state.category ? [state.category] : [],
        shapeIds: state.shape ? [state.shape] : [],
        priceMin: Number.isFinite(priceMin) ? priceMin : null,
        priceMax: Number.isFinite(priceMax) ? priceMax : null,
      };
      const params = new URLSearchParams();
      if (hard.categoryIds.length || hard.shapeIds.length || hard.priceMin != null || hard.priceMax != null) {
        params.set('q2', JSON.stringify({ version: 2, hard }));
      }
      params.set('from', 'shop');
      imageLink.href = `/image-search/${params.toString() ? `?${params.toString()}` : ''}`;
    }
  }

  function matches(item) {
    return (!window.MellowPromotions || window.MellowPromotions.matches(item.dataset.sku)) && engine.matchesState(searchIndex.get(item), state);
  }

  function sortItems(list) {
    return engine.sortEntries(list.map((item) => searchIndex.get(item)), state.sort).map((entry) => entry.item);
  }

  function hasActiveFilters() {
    return Boolean(
      state.q ||
        state.ai ||
        state.category ||
        state.shape ||
        state.price ||
        state.primaryTags.size ||
        state.secondaryTags.size ||
        state.searchPrimaryTags.size ||
        state.searchSecondaryTags.size ||
        state.sort !== 'featured',
    );
  }

  function paintTagButtons() {
    document.querySelectorAll('[data-tag], [data-quick-tag]').forEach((btn) => {
      const tag = btn.dataset.tag || btn.dataset.quickTag;
      const layer = btn.dataset.layer === 'secondary' ? 'secondary' : 'primary';
      const set = layer === 'primary' ? effectivePrimaryTags() : effectiveSecondaryTags();
      btn.setAttribute('aria-pressed', String(set.has(tag)));
    });
  }

  function paintLayerSelectedCounts() {
    document.querySelectorAll('[data-layer-selected-count]').forEach((node) => {
      const layer = node.dataset.layerSelectedCount === 'secondary' ? 'secondary' : 'primary';
      const count = layer === 'primary' ? effectivePrimaryTags().size : effectiveSecondaryTags().size;
      node.textContent = String(count);
    });
  }

  function renderSelectedTags() {
    const box = document.getElementById('shopSelected');
    if (!box) return;
    box.innerHTML = '';
    const clearCondition = (field) => {
      state[field] = field === 'sort' ? 'featured' : '';
      state.derived[field] = false;
      syncConditionInputs();
      state.page = 1;
      render();
    };
    const priceLabel = () => {
      const option = [...(input.price?.options || [])].find((item) => item.value === state.price);
      return option?.textContent || priceRangeLabel(state.price);
    };
    const sortLabel = { 'price-asc': '價格低到高', 'price-desc': '價格高到低', name: '名稱', featured: '推薦順序' };
    const conditions = [
      ['分類', state.category, 'category'],
      ['甲型', state.shape, 'shape'],
      ['價格', state.price, 'price'],
      ['排序', state.sort !== 'featured' ? state.sort : '', 'sort'],
    ].filter(([, value]) => value);
    const hasTags =
      state.primaryTags.size ||
      state.secondaryTags.size ||
      state.searchPrimaryTags.size ||
      state.searchSecondaryTags.size;
    const textTerms = state.q && !state.ai ? engine.queryFor(state.q)?.clauses?.flatMap(clause => [
      ...clause.concepts.map(tags => tags.join('／')), ...clause.textTerms,
    ]) : [];
    if (!conditions.length && !hasTags && !textTerms?.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (textTerms?.length) box.append(el('span', { class: 'small muted' }, '關鍵字：' + textTerms.join('、')));
    for (const [label, value, field] of conditions) {
      const text = field === 'price' ? priceLabel() : field === 'sort' ? sortLabel[value] || value : value;
      box.append(
        el(
          'button',
          {
            type: 'button',
            class: 'tag-chip tag-chip--selected',
            'aria-label': `移除${label} ${text}`,
            onclick: () => clearCondition(field),
          },
          `${label}：${text} ×`,
        ),
      );
    }
    for (const [label, layer, set] of [
      ['主要：', 'primary', effectivePrimaryTags()],
      ['次要：', 'secondary', effectiveSecondaryTags()],
    ]) {
      if (!set.size) continue;
      box.append(el('span', { class: 'small muted' }, label));
      for (const tag of set) {
        box.append(
          el(
            'button',
            {
              type: 'button',
              class: 'tag-chip tag-chip--selected',
              'aria-label': `移除${label.replace('：', '')}標籤 ${tag}`,
              onclick: () => {
                const manual = layer === 'primary' ? state.primaryTags : state.secondaryTags;
                const searched = layer === 'primary' ? state.searchPrimaryTags : state.searchSecondaryTags;
                const wasSearch = searched.has(tag);
                manual.delete(tag);
                searched.delete(tag);
                if (wasSearch) removeQueryTag(tag);
                state.page = 1;
                render();
              },
            },
            `${tag} ×`,
          ),
        );
      }
    }
  }

  function paintTagCounts(filtered) {
    const matched = new Set(filtered);
    document.querySelectorAll('[data-tag]').forEach((btn) => {
      const countEl = btn.querySelector('[data-tag-count]');
      if (!countEl) return;
      const tag = btn.dataset.tag;
      const layer = btn.dataset.layer === 'secondary' ? 'secondary' : 'primary';
      const count = [...matched].filter((item) => {
        const entry = searchIndex.get(item);
        return layer === 'primary' ? entry.primaryTags.has(tag) : entry.secondaryTags.has(tag);
      }).length;
      countEl.textContent = String(count);
      btn.title = `商品庫 ${btn.dataset.usage || 0} 款；目前條件下 ${count} 款`;
    });
  }

  function renderPager(total, totalPages) {
    const pager = document.getElementById('shopPager');
    if (!pager) return;
    pager.innerHTML = '';
    if (!total) return;
    const go = (page) => {
      state.page = page;
      render();
      track('pagination', { value: page });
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

  function updatePrices() {
    const promos = window.MellowPromotions;
    if (!promos) return;
    total = 0;
    for (const [item,row] of searchIndex) {
      row.price = promos.unit(row.sku, Number(item.dataset.price));
      if (promos.matches(row.sku)) total++;
    }
  }
  updatePrices();
  document.addEventListener('mellow:promotions', () => {
    updatePrices();
    render();
  });
  function render() {
    const filtered = sortItems(items.filter(matches));
    lastResultCount = filtered.length;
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
    if (clear) { clear.hidden = false; clear.disabled = !hasActiveFilters(); }
    const saveSearch = document.getElementById('shopSaveSearch');
    if (saveSearch) saveSearch.hidden = !hasActiveFilters();
    paintTagButtons();
    paintLayerSelectedCounts();
    paintTagCounts(filtered);
    renderSelectedTags();
    renderAiResult();
    renderPager(filtered.length, totalPages);
    syncUrl();
  }

  function clearFilters() {
    state.q = '';
    state.ai = null;
    state.category = '';
    state.shape = '';
    state.price = '';
    state.sort = 'featured';
    state.primaryTags = new Set();
    state.secondaryTags = new Set();
    state.searchPrimaryTags = new Set();
    state.searchSecondaryTags = new Set();
    state.derived = { category: false, shape: false, price: false, sort: false };
    state.page = 1;
    if (input.search) input.search.value = '';
    aiNotice = '';
    syncConditionInputs();
    render();
    paintAiButton();
    track('filter_clear', {});
  }

  let searchTimer = 0;
  const trackSearch = () => {
    window.clearTimeout(searchTimer);
    const q = state.q.trim();
    if (!q || looksLikePii(q)) return;
    searchTimer = window.setTimeout(() => {
      track('search_submit', { query: q });
      track('search', { query: q, results: lastResultCount });
    }, 700);
  };

  input.search?.addEventListener('input', () => {
    if (state.ai) deactivateAi({ clearDerived: true });
    aiNotice = '';
    state.q = input.search.value;
    applySearchConditions(state.q);
    applySearchTags(state.q);
    state.page = 1;
    render();
    paintAiButton();
    trackSearch();
  });
  input.search?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const q = state.q.trim();
    if (!q) return;
    event.preventDefault();
    track('search_commit', { query: q, results: lastResultCount });
  });
  input.category?.addEventListener('change', () => {
    state.category = input.category.value;
    state.derived.category = false;
    state.page = 1;
    render();
    track('filter', { dimension: 'category', value: state.category });
  });
  input.shape?.addEventListener('change', () => {
    state.shape = input.shape.value;
    state.derived.shape = false;
    state.page = 1;
    render();
    track('filter', { dimension: 'shape', value: state.shape });
  });
  input.price?.addEventListener('change', () => {
    state.price = input.price.value;
    state.derived.price = false;
    syncConditionInputs();
    state.page = 1;
    render();
    track('filter', { dimension: 'price', value: state.price });
  });
  input.sort?.addEventListener('change', () => {
    state.sort = input.sort.value;
    state.derived.sort = false;
    state.page = 1;
    render();
    track('sort', { value: state.sort });
  });
  document.querySelectorAll('[data-tag], [data-quick-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag || btn.dataset.quickTag;
      if (!tag) return;
      const layer = btn.dataset.layer === 'secondary' ? 'secondary' : 'primary';
      const manualSet = layer === 'primary' ? state.primaryTags : state.secondaryTags;
      const searchSet = layer === 'primary' ? state.searchPrimaryTags : state.searchSecondaryTags;
      const active = layer === 'primary' ? effectivePrimaryTags().has(tag) : effectiveSecondaryTags().has(tag);
      if (active) {
        const wasSearch = searchSet.has(tag);
        manualSet.delete(tag);
        if (wasSearch) removeQueryTag(tag);
        else searchSet.delete(tag);
      } else {
        manualSet.add(tag);
      }
      state.page = 1;
      render();
      const group = tagGroup.get(tag) || 'custom';
      const selected = layer === 'primary' ? effectivePrimaryTags().has(tag) : effectiveSecondaryTags().has(tag);
      track('tag_filter', { tag, groupId: group, layer, selected });
    });
  });
  document.querySelectorAll('[data-clear-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.clearLayer === 'secondary' ? 'secondary' : 'primary';
      const searchSet = layer === 'primary' ? state.searchPrimaryTags : state.searchSecondaryTags;
      for (const tag of [...searchSet]) removeQueryTag(tag);
      if (layer === 'primary') {
        state.primaryTags.clear();
        state.searchPrimaryTags.clear();
      } else {
        state.secondaryTags.clear();
        state.searchSecondaryTags.clear();
      }
      state.page = 1;
      render();
      track('tag_filter_clear', { layer });
    });
  });
  document.querySelectorAll('[data-tag-search]').forEach((search) => {
    const layer = search.closest('[data-tag-layer]');
    const empty = layer?.querySelector('[data-tag-empty]');
    const filter = () => {
      const query = normalizeText(search.value || '');
      let anyVisible = false;
      layer?.querySelectorAll('.shop-tag-group').forEach((group) => {
        let visible = 0;
        group.querySelectorAll('[data-tag]').forEach((btn) => {
          const show = !query || normalizeText(btn.dataset.tag || '').includes(query);
          btn.hidden = !show;
          if (show) visible += 1;
        });
        group.hidden = visible === 0;
        if (visible) anyVisible = true;
      });
      if (empty) empty.hidden = !query || anyVisible;
    };
    search.addEventListener('input', filter);
    filter();
  });

  const tagDialogs = [...document.querySelectorAll('[data-tag-dialog]')];
  const closeTagDialog = (dialog) => {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    if (!tagDialogs.some((item) => item.open)) document.documentElement.classList.remove('is-tag-dialog-open');
  };
  document.querySelectorAll('[data-open-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.openLayer === 'secondary' ? 'secondary' : 'primary';
      const dialog = document.querySelector(`[data-tag-dialog="${layer}"]`);
      if (!dialog) return;
      tagDialogs.forEach((other) => {
        if (other !== dialog) closeTagDialog(other);
      });
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      document.documentElement.classList.add('is-tag-dialog-open');
      const scroll = dialog.querySelector('[data-tag-scroll]');
      if (scroll) scroll.scrollTop = 0;
    });
  });
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => closeTagDialog(btn.closest('dialog')));
  });
  tagDialogs.forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeTagDialog(dialog);
    });
    dialog.addEventListener('close', () => {
      if (!tagDialogs.some((item) => item.open)) {
        document.documentElement.classList.remove('is-tag-dialog-open');
      }
    });
  });
  window.matchMedia?.('(max-width: 1024px)')?.addEventListener?.('change', (event) => {
    if (!event.matches) tagDialogs.forEach(closeTagDialog);
  });

  function looksLikePii(value) {
    const text = String(value || '').normalize('NFKC');
    return (
      /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(text) ||
      /(?:^|\D)(?:\+?886[-\s]?|0)?9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/.test(text) ||
      /(?:^|\D)\d{9,}(?!\d)/.test(text)
    );
  }

  function defaultSearchName() {
    const q = String(state.q || '').trim();
    if (q && !looksLikePii(q)) return q.slice(0, 18);
    const labels = [];
    if (state.category) labels.push(state.category);
    if (state.shape) labels.push(state.shape);
    const primary = [...effectivePrimaryTags()];
    if (primary.length) labels.push(primary[0]);
    const secondary = [...effectiveSecondaryTags()];
    if (secondary.length && labels.length < 2) labels.push(secondary[0]);
    if (labels.length) return [...new Set(labels)].slice(0, 2).join('・').slice(0, 40);
    if (state.ai) return 'AI 搜尋';
    if (state.price) return '價格篩選';
    if (state.sort !== 'featured') return '排序篩選';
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
    document.querySelectorAll('[data-shop-save-close]').forEach((button) => {
      button.addEventListener('click', close);
    });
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
        const params = location.search.replace(/^\?/, '');
        await lib.saveSearch({ name: nameInput?.value || '', params });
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

  /* 返回商店時保留搜尋條件與捲動位置：
     條件本身已同步在 URL；這裡只在同一個 tab 的 sessionStorage 記住捲動位置。 */
  const RETURN_KEY = 'mellow_shop_return_v1';
  let returnSaveTimer = 0;
  const saveShopReturn = () => {
    try {
      sessionStorage.setItem(
        RETURN_KEY,
        JSON.stringify({
          url: `${location.pathname}${location.search}`,
          scrollY: Math.round(window.scrollY || 0),
          savedAt: Date.now(),
        }),
      );
    } catch {
      /* 無 sessionStorage 時仍可正常瀏覽與購買 */
    }
  };
  const scheduleShopReturn = () => {
    window.clearTimeout(returnSaveTimer);
    returnSaveTimer = window.setTimeout(saveShopReturn, 120);
  };
  function restoreShopReturn() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
      if (
        saved &&
        saved.url === `${location.pathname}${location.search}` &&
        Number(saved.scrollY) > 0 &&
        Date.now() - Number(saved.savedAt || 0) < 12 * 60 * 60 * 1000
      ) {
        window.requestAnimationFrame(() => {
          window.scrollTo(0, Number(saved.scrollY) || 0);
        });
      }
    } catch {
      /* 損壞的本機狀態不影響頁面 */
    }
  }
  window.addEventListener('scroll', scheduleShopReturn, { passive: true });
  window.addEventListener('pagehide', saveShopReturn);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveShopReturn();
  });

  document.getElementById('shopClear')?.addEventListener('click', clearFilters);
  document.getElementById('shopEmptyClear')?.addEventListener('click', clearFilters);

  readUrl();
  render();
  setupSaveSearch();
  restoreShopReturn();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupAiSearch, { once: true });
  } else {
    setupAiSearch();
  }
})();
