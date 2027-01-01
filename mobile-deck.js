/* 手機卡片探索：卡池、timeline、手勢、搜尋／篩選、詳情、相冊、快速加購。
   價格與商品資料只讀 Catalog；收藏／最近看過沿用 MellowLibrary；購物車沿用 NailCart。 */
(function () {
  'use strict';

  const catalogEl = document.getElementById('mobileCardCatalog');
  const app = document.getElementById('cardApp');
  if (!catalogEl || !app || !window.MellowSearchEngine) return;

  const $ = (id) => document.getElementById(id);
  const track = (type, meta = {}) => {
    try {
      window.MellowEngagement?.track?.(type, meta);
    } catch {
      /* 追蹤失敗不影響瀏覽與購買 */
    }
  };
  const cleanSku = (value) => String(value || '').trim().toUpperCase();
  const formatPrice = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? `NT$${new Intl.NumberFormat('zh-TW').format(Math.round(n))}` : '';
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const CARD_BOX = '__mellow_card_box__';
  const isBoxEntry = (value) => value === CARD_BOX;
  const h = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (value !== false && value != null) node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child == null) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  };
  const svgIcon = (viewBox, pathData, className, size = 18, fill = '') => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathData);
    if (fill) path.setAttribute('fill', fill);
    svg.append(path);
    return svg;
  };

  let catalog = JSON.parse(catalogEl.textContent || '{}');
  const searchDataEl = document.getElementById('shopSearchCatalog');
  let searchData = null;
  try {
    searchData = searchDataEl ? JSON.parse(searchDataEl.textContent || '') : null;
  } catch {
    searchData = null;
  }
  const bootParams = new URLSearchParams(location.search);
  const arrivalMode = /^\d{4}-\d{2}-\d{2}$/.test(bootParams.get('arrival')) && !!catalog.arrival?.day;
  const bootLegacyKeys = ['q', 'category', 'shape', 'price', 'sort', 'primary', 'secondary', 'tag', 'ai'];
  const isV2 = arrivalMode || window.MellowSearchEngine?.isStyleLink?.(bootParams) ||
    bootParams.get('qv') === '2' ||
    (bootParams.get('qv') !== '1' && !bootLegacyKeys.some((key) => bootParams.has(key)));
  const V2_FACETS = ['color', 'style', 'motif', 'technique', 'finish', 'occasion'];
  const V2_SIMILAR_LIMIT = Math.max(1, Number(searchData?.config?.similarLimit) || 6);
  const V2_SPARSE_LIMIT = Math.max(0, Number(searchData?.config?.sparseLimit) || 3);
  const v2EmptyFacets = () =>
    Object.fromEntries(V2_FACETS.map((facet) => [
      facet,
      { tags: [], match: 'any', mode: facet === 'color' ? 'dominant' : 'any' },
    ]));
  const emptyQueryV2 = () => ({
    version: 2,
    hard: { categoryIds: [], shapeIds: [], priceMin: null, priceMax: null },
    facets: v2EmptyFacets(),
    exclude: {},
    text: '',
    sort: 'featured',
  });
  const v2Taxonomy = searchData?.taxonomy || {};
  const v2FacetList = searchData?.facets || [];
  const v2ColorFamilies = Array.isArray(v2Taxonomy.colorFamilies) ? v2Taxonomy.colorFamilies : [];
  const v2TagById = new Map();
  for (const tag of v2Taxonomy.tags || []) v2TagById.set(tag.id, tag);
  for (const family of v2Taxonomy.colorFamilies || []) {
    if (!v2TagById.has(family.id)) v2TagById.set(family.id, { id: family.id, label: family.label, facet: 'color' });
  }
  const shapePicker = window.NailShapePicker.create(v2Taxonomy.shapes);
  const v2ShapeById = new Map((v2Taxonomy.shapes || []).map((shape) => [shape.id, shape]));
  const v2CategoryById = new Map((v2Taxonomy.categories || []).map((category) => [category.id, category]));
  const v2FacetLabel = (id) => v2FacetList.find((facet) => facet.id === id)?.label || id;
  const v2TagLabel = (id) => v2TagById.get(id)?.label || id;
  const v2ShapeLabel = (id) => v2ShapeById.get(id)?.label || id;
  const v2CategoryLabel = (id) => v2CategoryById.get(id)?.label || id;
  const v2PriceRange = (query) => {
    const min = query.hard?.priceMin;
    const max = query.hard?.priceMax;
    if (min == null && max == null) return '';
    return `${min ?? 0}-${max ?? 999999}`;
  };
  const looksLikePii = (value) => {
    const text = String(value || '').normalize('NFKC');
    return (
      /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(text) ||
      /(?:^|\D)(?:\+?886[-\s]?|0)?9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/.test(text) ||
      /(?:^|\D)\d{9,}(?!\d)/.test(text)
    );
  };
  const hasV2Conditions = (query) => {
    if (!query) return false;
    if (query.text) return true;
    if (query.hard.categoryIds.length || query.hard.shapeIds.length) return true;
    if (query.hard.priceMin != null || query.hard.priceMax != null) return true;
    if (Object.keys(query.exclude || {}).length) return true;
    return Object.values(query.facets || {}).some((facet) => facet.tags.length);
  };
  let engine = null;
  let entries = [];
  let bySku = new Map();
  let filtered = [];
  let timeline = [];
  let timelineIndex = 0;
  let currentSku = '';
  let peekSku = '';
  let initialized = false;
  let animating = false;
  let detailCache = new Map();
  let detailPromises = new Map();
  let detailsSku = '';
  const coverCache = new Map();
  const warmedAssets = new Set();
  const COVER_CACHE_LIMIT = 8;
  const CARD_FLIGHT_MS = 280;
  let cardImages = [];
  let cardImageIndex = 0;
  let cardImageSku = '';
  let displayedCoupon = '';
  const limitedData = () => navigator.connection?.saveData || /(^|-)2g/.test(navigator.connection?.effectiveType || '');
  const slideSize = '(min-width: 720px) 420px, 92vw';
  let cardIncomingSku = '';
  let cardIncomingDirection = '';
  let incomingWarmTimer = 0;
  let coverPrefetchRun = 0;
  let incomingHideTimer = 0;
  let imageDrag = null;
  let galleryImages = [];
  let galleryIndex = 0;
  let quickProduct = null;
  let quickMode = 'cart';
  let revealedCoupon = null;
  let cardBoxSpawned = false;
  let cardBoxAttempted = false;
  let cardBoxController = null;
  let cardBoxIssueKey = '';
  let cardBoxClaimedId = '';
  let searchDraft = null;
  let cardActiveFacetId = '';
  let aiQuota = null;
  let aiLoading = false;
  let aiResetTimer = 0;
  let impressionTimer = 0;
  let impressionSku = '';
  let impressionDone = false;
  let suppressClickUntil = 0;
  let lastSearchQuery = '';
  let flushCatalog = null;
  let v2SimilarCache = { key: '', rows: [] };
  const THEME_KEY = 'mellow_card_theme';
  let themeMode = 'auto';
  let themeTimer = 0;

  const emptyState = () => ({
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
    query: isV2 ? emptyQueryV2() : null,
    aiInfo: null,
    showSimilar: false,
    derived: { category: false, shape: false, price: false, sort: false },
  });
  let state = emptyState();

  const cloneState = (source) => ({
    q: source.q,
    category: source.category,
    shape: source.shape,
    price: source.price,
    sort: source.sort,
    primaryTags: new Set(source.primaryTags),
    secondaryTags: new Set(source.secondaryTags),
    searchPrimaryTags: new Set(source.searchPrimaryTags),
    searchSecondaryTags: new Set(source.searchSecondaryTags),
    ai: source.ai ? JSON.parse(JSON.stringify(source.ai)) : null,
    query: source.query ? JSON.parse(JSON.stringify(source.query)) : null,
    aiInfo: source.aiInfo ? JSON.parse(JSON.stringify(source.aiInfo)) : null,
    showSimilar: Boolean(source.showSimilar),
    derived: { ...source.derived },
  });

  const effectivePrimaryTags = (source) => new Set([...source.primaryTags, ...source.searchPrimaryTags]);
  const effectiveSecondaryTags = (source) => new Set([...source.secondaryTags, ...source.searchSecondaryTags]);
  const activeFilterCount = (source) => {
    if (isV2) {
      let v2 = source.q ? 1 : 0;
      if (source.aiInfo) v2 += 1;
      if (source.query.hard.categoryIds.length) v2 += 1;
      if (source.query.hard.shapeIds.length) v2 += 1;
      if (source.query.hard.priceMin != null || source.query.hard.priceMax != null) v2 += 1;
      if (source.query.sort && source.query.sort !== 'featured') v2 += 1;
      for (const facet of V2_FACETS) v2 += source.query.facets[facet].tags.length;
      v2 += Object.keys(source.query.exclude || {}).length;
      return v2;
    }
    let count = 0;
    if (source.q) count += 1;
    if (source.ai) count += 1;
    if (source.category) count += 1;
    if (source.shape) count += 1;
    if (source.price) count += 1;
    if (source.sort && source.sort !== 'featured') count += 1;
    count += effectivePrimaryTags(source).size + effectiveSecondaryTags(source).size;
    return count;
  };
  const hasActiveFilters = (source) => activeFilterCount(source) > 0;

  const priceLabel = (value) => {
    const fromCatalog = catalog.filters?.priceRanges?.find((item) => item.value === value);
    if (fromCatalog) return fromCatalog.label;
    const [min, max] = String(value || '').split('-').map(Number);
    if (min === 0 && max >= 999999) return '全部價格';
    if (min === 0) return `NT$${max} 以下`;
    if (max >= 999999) return `NT$${min} 以上`;
    return `NT$${min}–${max}`;
  };
  const sortLabel = (value) =>
    catalog.filters?.sortOptions?.find((item) => item.value === value)?.label || value;
  const shippingLabel = (mode) =>
    mode === 'included'
      ? '運費已含在商品價格內'
      : mode === 'separate'
        ? '運費另計，將於付款前說明金額'
        : mode === 'calculated_at_checkout'
          ? '運費於 PayPal 結帳頁計算'
          : '運費說明待確認';
  const apiBase = () =>
    String(
      window.MellowEngagement?.apiBase ||
        document.querySelector('meta[name="mellow-api"]')?.content ||
        'https://order.saas.cab',
    ).replace(/\/+$/, '');
  const library = () => window.MellowLibrary;
  const isAnyDialogOpen = () => [...document.querySelectorAll('dialog[open]')].length > 0;

  function showToast(message, options = {}) {
    const lib = library();
    if (lib?.showToast) {
      lib.showToast(message, options);
      return;
    }
    console.info(message);
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    syncImpressionTimer();
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    syncImpressionTimer();
  }

  const promotions = window.MellowPromotions;
  const displayPrice = p => promotions?.unit(p.sku,p.priceTwd) ?? p.priceTwd;
  const campaign = arrivalMode ? '' : (bootParams.get('promo') || '');
  function buildEngine() {
    if (!catalog?.products || !catalog?.filters) return;
    const ready = catalog.products.filter((product) => product.cardReady);
    if (isV2 && searchData?.products) {
      const profiles = new Map(searchData.products.map(row => [cleanSku(row.sku), row]));
      const searchProducts = new Map(ready.map(product => {
        const sku = cleanSku(product.sku);
        return [sku, { ...product, ...profiles.get(sku), shapes: product.nailShapeOptions }];
      }));
      engine = window.MellowSearchEngine.createEngine({
        tagGroups: v2Taxonomy.groups || [],
        taxonomy: v2Taxonomy,
        products: ready.map((product) => searchProducts.get(cleanSku(product.sku)) || product),
        categories: (v2Taxonomy.categories || []).map((category) => category.label),
        shapes: (v2Taxonomy.shapes || []).map((shape) => shape.label),
        allowUnapprovedProfiles: false,
      });
      entries = ready.map((product) => {
        const searchProduct = searchProducts.get(cleanSku(product.sku)) || product;
        return engine.entryFrom({
          product: searchProduct,
          item: product,
          searchText: searchProduct.searchText || product.searchText,
          order: product.order,
          shapes: searchProduct.shapes || product.shapes || [],
        });
      });
    } else {
      engine = window.MellowSearchEngine.createEngine({
        tagGroups: catalog.filters.tagGroups || [],
        products: ready.map((product) => ({
          tags: product.tags,
          primaryTags: product.primaryTags,
          secondaryTags: product.secondaryTags,
          priceTwd: product.priceTwd,
          category: product.category,
          nailShape: product.nailShape,
          name: product.name,
          sku: product.sku,
        })),
        categories: catalog.filters.categories || [],
        shapes: catalog.filters.shapes || [],
      });
      entries = ready.map((product) =>
        engine.entryFrom({
          product,
          searchText: product.searchText,
          order: product.order,
        }),
      );
    }
    if (campaign && promotions) entries = entries.filter(e => promotions.matches(e.sku));
    for (const row of entries) row.price = displayPrice(row.item);
    bySku = new Map(entries.map((entry) => [entry.sku, entry]));
  }

  function applyParsedConditions(target, raw) {
    if (!target.derived) target.derived = { category: false, shape: false, price: false, sort: false };
    const parsed = engine.parseSearchConditions(raw);
    for (const [field, value] of [
      ['category', parsed.category],
      ['shape', parsed.shape],
      ['price', parsed.priceRange],
      ['sort', parsed.sort],
    ]) {
      if (value) {
        target[field] = value;
        target.derived[field] = true;
      } else if (target.derived[field]) {
        target[field] = field === 'sort' ? 'featured' : '';
        target.derived[field] = false;
      }
    }
  }

  function applyParsedTags(target, raw) {
    const parsed = engine.queryFor(raw);
    target.searchPrimaryTags = new Set(parsed?.primaryTags || []);
    target.searchSecondaryTags = new Set(parsed?.secondaryTags || []);
  }

  function removeQueryTag(source, tag) {
    const candidates = [...(engine.tagAliases.get(tag) || [])].sort((a, b) => b.length - a.length);
    for (const alias of candidates) {
      if (!source.q.includes(alias)) continue;
      source.q = source.q.split(alias).join(' ').replace(/\s+/g, ' ').trim();
      applyParsedTags(source, source.q);
      return true;
    }
    return false;
  }

  function readStateFromUrl() {
    const params = new URLSearchParams(arrivalMode ? '' : location.search);
    const next = emptyState();
    if (isV2) {
      next.q = (params.get('q') || '').slice(0,80);
      const q2 = params.get('q2');
      const aiRaw = params.get('ai');
      if (q2) {
        try {
          next.query = engine.normalizeQueryV2(JSON.parse(q2)) || emptyQueryV2();
        } catch {
          next.query = emptyQueryV2();
        }
      } else if (aiRaw) {
        try {
          const parsed = JSON.parse(aiRaw);
          if (parsed?.version === 2) {
            next.query = engine.normalizeQueryV2(parsed.query) || emptyQueryV2();
            next.aiInfo = {
              explanation: String(parsed.explanation || '').slice(0, 400),
              unresolved: Array.isArray(parsed.unresolved) ? parsed.unresolved.slice(0, 8) : [],
            };
          }
        } catch {
          next.aiInfo = null;
        }
      } else if (next.q) {
        next.query.text = next.q.trim().slice(0, 80);
      }
      if (!next.q && next.query.text) next.q = next.query.text;
      state = next;
      return;
    }
    next.q = params.get('q') || '';
    next.category = params.get('category') || '';
    next.shape = window.NailShapePicker.labelFor(params.get('shape'),v2Taxonomy.shapes);
    next.price = params.get('price') || '';
    next.sort = params.get('sort') || 'featured';
    next.primaryTags = new Set(params.getAll('primary').flatMap((value) => value.split('|')).filter(Boolean));
    next.secondaryTags = new Set(
      params.getAll('secondary').flatMap((value) => value.split('|')).filter((tag) => tag && tag !== '1'),
    );
    for (const tag of params.getAll('tag').flatMap((value) => value.split('|')).filter(Boolean)) {
      if (engine.primaryAvailable.has(tag)) next.primaryTags.add(tag);
      else if (engine.secondaryAvailable.has(tag)) next.secondaryTags.add(tag);
      else next.primaryTags.add(tag);
    }
    const aiRaw = params.get('ai');
    if (aiRaw) {
      try {
        next.ai = engine.normalizeAiPayload(JSON.parse(aiRaw));
      } catch {
        next.ai = null;
      }
    }
    next.derived = {
      category: Boolean(next.category),
      shape: Boolean(next.shape),
      price: Boolean(next.price),
      sort: next.sort !== 'featured',
    };
    if (next.ai) {
      next.searchPrimaryTags.clear();
      next.searchSecondaryTags.clear();
    } else {
      applyParsedConditions(next, next.q);
      applyParsedTags(next, next.q);
    }
    state = next;
  }

  function syncUrl() {
    if (isV2) {
      const params = new URLSearchParams();
      const active =
        state.q || state.aiInfo || hasV2Conditions(state.query) || state.query.sort !== 'featured';
      if (active) {
        params.set('qv', '2');
        if (state.q && !looksLikePii(state.q)) params.set('q', state.q);
        if (state.aiInfo && !looksLikePii(JSON.stringify([state.aiInfo, state.query.text]))) {
          params.set('ai', JSON.stringify({
            version: 2,
            query: state.query,
            explanation: state.aiInfo.explanation || '',
            unresolved: state.aiInfo.unresolved || [],
          }));
        } else {
          const query = { ...state.query };
          if (looksLikePii(query.text)) query.text = '';
          const needsText = query.text !== (params.get('q') || '').trim();
          if (hasV2Conditions({ ...query, text: needsText && query.text }) || query.sort !== 'featured') {
            params.set('q2', JSON.stringify(query));
          }
        }
      }
      if (arrivalMode) params.set('arrival',catalog.arrival.day);
      if (currentSku && !isBoxEntry(currentSku)) params.set('card', currentSku);
      if (campaign) params.set('promo', campaign);
      const incoming = new URLSearchParams(location.search);
      if (!arrivalMode && incoming.get('qv') === '1') params.set('qv', '1');
      for (const key of [
        'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
        'fbclid', 'gclid', 'igshid', 'igsh', 'msclkid', 'ttclid',
      ]) {
        const value = incoming.get(key);
        if (value) params.set(key, value);
      }
      const query = params.toString();
      history.replaceState(null, '', query ? `${location.pathname}?${query}` : location.pathname);
      const listParams = new URLSearchParams(params);
      listParams.delete('card');
      listParams.set('view', 'list');
      const listHref = `/shop/?${listParams.toString()}`;
      for (const link of [$('cardListLinkMenu')]) {
        if (link) link.href = listHref;
      }
      syncCardImageSearchLink(state.query.hard);
      return;
    }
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
    if (currentSku && !isBoxEntry(currentSku)) params.set('card', currentSku);
    if (campaign) params.set('promo', campaign);
    const incoming = new URLSearchParams(location.search);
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
    const query = params.toString();
    history.replaceState(null, '', query ? `${location.pathname}?${query}` : location.pathname);
    const listParams = new URLSearchParams(params);
    listParams.delete('card');
    listParams.set('view', 'list');
    const listHref = `/shop/?${listParams.toString()}`;
    for (const link of [$('cardListLinkMenu')]) {
      if (link) link.href = listHref;
    }
    const [priceMin, priceMax] = state.price ? String(state.price).split('-').map(Number) : [null, null];
    syncCardImageSearchLink({
      categoryIds: state.category ? [state.category] : [],
      shapeIds: state.shape ? [state.shape] : [],
      priceMin: Number.isFinite(priceMin) ? priceMin : null,
      priceMax: Number.isFinite(priceMax) ? priceMax : null,
    });
  }

  function syncCardImageSearchLink(hard) {
    const link = $('cardImageSearchLink');
    if (!link) return;
    const params = new URLSearchParams();
    if (
      hard?.categoryIds?.length ||
      hard?.shapeIds?.length ||
      hard?.priceMin != null ||
      hard?.priceMax != null
    ) {
      params.set('q2', JSON.stringify({ version: 2, hard }));
    }
    params.set('from', 'cards');
    link.href = `/image-search/${params.toString() ? `?${params.toString()}` : ''}`;
  }

  const browse = window.MellowBrowse;
  const exploring = () => browse && !arrivalMode && !campaign && isV2 &&
    !state.q && !state.aiInfo && !hasV2Conditions(state.query) && state.query.sort === 'featured';
  let nextRound;
  let resumedAt = '';
  function getFiltered() {
    if (arrivalMode) {
      return catalog.arrival.skus.map(sku=>bySku.get(cleanSku(sku))).filter(entry=>entry?.item?.sellable);
    }
    if (isV2) {
      const results = engine.searchV2(entries, state.query);
      return exploring() ? browse.order(results, catalog.arrival?.skus) : results;
    }
    return engine.sortEntries(
      entries.filter((entry) => engine.matchesState(entry, state)),
      state.sort,
    );
  }

  function recentRanks() {
    const map = new Map();
    try {
      for (const [index, item] of (library()?.recent?.() || []).entries()) {
        if (item?.sku) map.set(cleanSku(item.sku), index);
      }
    } catch {
      /* 沒有最近看過也能探索 */
    }
    return map;
  }

  function pickRandomSku(excludeSkus = new Set()) {
    const current = cleanSku(currentSku);
    const candidates = filtered.filter((entry) => {
      const product = entry.item;
      return (
        product.sellable &&
        product.availability !== 'sold_out' &&
        product.sku !== current &&
        !excludeSkus.has(product.sku)
      );
    });
    if (!candidates.length) {
      const fallback = filtered.filter(
        (entry) =>
          entry.item.sellable &&
          entry.item.availability !== 'sold_out' &&
          entry.item.sku !== current,
      );
      if (!fallback.length) return '';
      return fallback[Math.floor(Math.random() * fallback.length)].item.sku;
    }
    const recentMap = recentRanks();
    const weights = candidates.map((entry) => {
      const rank = recentMap.get(entry.item.sku);
      return rank == null ? 1 : Math.max(0.35, 1 - rank * 0.08);
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let target = Math.random() * total;
    for (let i = 0; i < candidates.length; i += 1) {
      target -= weights[i];
      if (target <= 0) return candidates[i].item.sku;
    }
    return candidates[candidates.length - 1].item.sku;
  }

  function computePeek() {
    if (!filtered.length) {
      peekSku = '';
      return;
    }
    if (timelineIndex < timeline.length - 1) {
      peekSku = timeline[timelineIndex + 1];
      return;
    }
    if (arrivalMode) { peekSku = timeline.length > 1 ? timeline[0] : ''; return; }
    if (exploring()) {
      nextRound = browse.plan(filtered, catalog.arrival?.skus, currentSku);
      peekSku = nextRound.first === currentSku ? '' : nextRound.first;
      return;
    }
    const excluded = new Set([...timeline.slice(-5), currentSku].filter(Boolean));
    peekSku = pickRandomSku(excluded);
  }

  function resetTimeline({ initial = false, restart = false } = {}) {
    filtered = getFiltered();
    const filteredSkus = new Set(filtered.map((entry) => entry.sku));
    if (!filtered.length) {
      timeline = [];
      timelineIndex = 0;
      currentSku = '';
      peekSku = '';
      return;
    }
    // 預設把目前符合條件的「全部商品」放進 timeline。
    // 之前只用最近看過的商品當 timeline；結果數雖是 143，實際翻卡卻只在那幾款裡打轉，
    // 造成「預設沒有展示所有款式」的感受。
    timeline = filtered.map((entry) => entry.sku);
    let nextCurrent = '';
    if (initial) {
      const cardParam = cleanSku(new URLSearchParams(location.search).get('card') || '');
      if (cardParam && filteredSkus.has(cardParam)) {
        nextCurrent = cardParam;
      } else if (exploring() && filteredSkus.has(browse.sku)) {
        nextCurrent = browse.sku;
        if (nextCurrent !== timeline[0]) resumedAt = nextCurrent;
      } else {
        nextCurrent = filtered[0].sku;
      }
    } else if (!restart && currentSku && filteredSkus.has(currentSku)) {
      nextCurrent = currentSku;
    } else {
      nextCurrent = filtered[0].sku;
    }
    timelineIndex = Math.max(0, timeline.indexOf(nextCurrent));
    currentSku = nextCurrent;
    computePeek();
    window.setTimeout(() => maybeSpawnCardBox(), 0);
  }

  function currentEntry() {
    if (isBoxEntry(currentSku)) return null;
    return bySku.get(cleanSku(currentSku)) || null;
  }

  function currentProduct() {
    return currentEntry()?.item || null;
  }

  function goNext({ source = 'button' } = {}) {
    if (!filtered.length || animating) return false;
    if (currentCardBoxBusy()) return false;
    const fromSku = isBoxEntry(currentSku) ? '' : currentSku;
    const beforeLength = timeline.length;
    if (timelineIndex < timeline.length - 1) {
      timelineIndex += 1;
      currentSku = timeline[timelineIndex];
    } else if (arrivalMode) {
      timelineIndex = 0;
      currentSku = timeline[0];
      showToast('從第一款重新逛');
    } else if (exploring() && nextRound && peekSku) {
      browse.activate(nextRound);
      resetTimeline({restart:true});
      showToast('全部逛完了，換個順序再逛');
    } else {
      const next = peekSku || pickRandomSku(new Set([...timeline.slice(-5), currentSku]));
      if (!next) {
        if (filtered.length <= 1) showToast('目前條件只有這一款');
        else showToast('目前沒有其他可探索的款式');
        snapBack();
        return false;
      }
      timeline.push(next);
      timelineIndex = timeline.length - 1;
      currentSku = next;
    }
    computePeek();
    renderState();
    if (source === 'swipe') {
      track('mobile_card_swipe', {
        sku: isBoxEntry(currentSku) ? '' : currentSku,
        direction: 'right',
        fromSku,
        toSku: isBoxEntry(currentSku) ? '' : currentSku,
        historyIndex: timelineIndex,
        filterCount: activeFilterCount(state),
      });
    }
    if (beforeLength === timeline.length && source === 'swipe') {
      /* timeline 內前進也算一次滑動 */
    }
    return true;
  }

  function goPrev({ source = 'button' } = {}) {
    if (!filtered.length || animating) return false;
    if (currentCardBoxBusy()) return false;
    if (timelineIndex <= 0) {
      showToast('這裡還沒有上一款');
      snapBack();
      return false;
    }
    const fromSku = isBoxEntry(currentSku) ? '' : currentSku;
    timelineIndex -= 1;
    currentSku = timeline[timelineIndex];
    computePeek();
    renderState();
    if (source === 'swipe') {
      track('mobile_card_swipe', {
        sku: isBoxEntry(currentSku) ? '' : currentSku,
        direction: 'left',
        fromSku,
        toSku: isBoxEntry(currentSku) ? '' : currentSku,
        historyIndex: timelineIndex,
        filterCount: activeFilterCount(state),
      });
    }
    return true;
  }

  function goNew() {
    if (arrivalMode) return;
    if (exploring()) {
      if (catalog.arrival?.day && !animating && !currentCardBoxBusy()) {
        location.assign('/shop/cards/?arrival=' + encodeURIComponent(catalog.arrival.day));
      }
      return;
    }
    if (!filtered.length || animating) return;
    if (currentCardBoxBusy()) return;
    const fromSku = isBoxEntry(currentSku) ? '' : currentSku;
    const next = pickRandomSku(new Set([...timeline.slice(-5), currentSku].filter(Boolean)));
    if (!next) {
      showToast('目前沒有其他可探索的款式');
      return;
    }
    timeline.push(next);
    timelineIndex = timeline.length - 1;
    currentSku = next;
    computePeek();
    renderState();
    track('mobile_card_swipe', {
      sku: currentSku,
      direction: 'new',
      fromSku,
      toSku: currentSku,
      historyIndex: timelineIndex,
      filterCount: activeFilterCount(state),
    });
  }

  /* ---------------------------------------------------------------- render */

  const cardMain = $('cardMain');
  const cardIncoming = $('cardIncoming');
  const cardSkeleton = $('cardSkeleton');
  const cardEmpty = $('cardEmpty');
  const cardAnnounce = $('cardAnnounce');

  function resetCardVisual() {
    if (!cardMain) return;
    cardMain.classList.remove(
      'is-dragging',
      'is-snapping',
      'is-flying',
      'is-favorited',
      'mcard-card--box-revealed',
    );
    cardMain.style.transform = '';
    cardMain.style.opacity = '';
    cardMain.style.transition = '';
    cardMain.style.removeProperty('--card-pointer-x');
    cardMain.style.removeProperty('--card-pointer-y');
  }

  function favoriteState(sku) {
    return Boolean(library()?.isFavorite?.(sku));
  }

  function couponForSku(sku) {
    const stateCoupon = window.MellowCoupons?.bestForSku?.(sku) || null;
    if (stateCoupon) return stateCoupon;
    const coupon = revealedCoupon;
    if (
      coupon &&
      cleanSku(coupon.sku) === cleanSku(sku) &&
      (coupon.status === 'active' || coupon.status === 'restored') &&
      (!coupon.expiresAt || Date.parse(coupon.expiresAt) > Date.now())
    ) {
      return coupon;
    }
    return null;
  }

  function productImageEntries(product, detail) {
    if (detail?.images?.length) {
      return detail.images.map((image, index) => ({
        image,
        large: detail.imageLarge?.[index] || '',
        alt: detail.altTexts?.[index] || (index === 0 ? product.imageAlt || product.name : product.name),
      }));
    }
    return [{ image: product.image, large: product.coverLarge || '', alt: product.imageAlt || product.name }];
  }

  /**
   * 下一張卡片的封面一定要在換卡前就完成下載與解碼。
   * 只靠 <img> 的 eager/lazy 屬性，換卡那一刻才開始解碼，慢速網路下就會先看到空白底。
   * 這裡保留少量已解碼的 Image 物件（不是 DOM），並限制快取數量避免手機佔用過多記憶體。
   */
  function preloadCover(sku, { priority = 'auto', highRes = true } = {}) {
    const key = cleanSku(sku);
    const product = bySku.get(key)?.item;
    if (!product?.image) return Promise.resolve(null);
    const large = highRes ? product.coverLarge || '' : '';
    const cacheKey = `${key}|${product.image}|${large}`;
    const cached = coverCache.get(key);
    if (cached?.src === cacheKey) return cached.promise;

    const image = new Image();
    image.decoding = 'async';
    try {
      image.fetchPriority = priority;
    } catch {
      /* 舊版瀏覽器只看 loading，不影響功能 */
    }
    const state = { src: cacheKey, image, status: 'loading', promise: null };
    state.promise = new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        state.status = ok ? 'ready' : 'error';
        resolve(ok ? image : null);
      };
      image.onload = () => {
        if (typeof image.decode === 'function') {
          image.decode().then(() => finish(true), () => finish(true));
        } else {
          finish(true);
        }
      };
      image.onerror = () => finish(false);
      if (large && large !== product.image) {
        image.sizes = '(min-width: 720px) 420px, 92vw';
        image.srcset = `${product.image} 800w, ${large} 1600w`;
      }
      image.src = product.image;
    });
    coverCache.set(key, state);
    while (coverCache.size > COVER_CACHE_LIMIT) {
      const oldest = [...coverCache.keys()].find(k => k !== key && k !== cardImageSku && k !== cardIncomingSku);
      if (!oldest) break;
      coverCache.delete(oldest);
    }
    return state.promise;
  }

  function prefetchNearbyCovers() {
    if (!currentSku || isBoxEntry(currentSku)) return;
    const runId = (coverPrefetchRun += 1);
    if (navigator.connection?.saveData || /(^|-)2g/.test(navigator.connection?.effectiveType || '')) return;
    const keys = [];
    keys.push(currentSku);
    for (let index = timelineIndex + 1; index < timeline.length && keys.length < 2; index += 1) {
      if (!isBoxEntry(timeline[index])) keys.push(timeline[index]);
    }
    if (peekSku && !isBoxEntry(peekSku) && keys.length < 2 && !keys.includes(peekSku)) keys.push(peekSku);
    for (let index = timelineIndex - 1; index >= 0 && keys.length < 5; index -= 1) {
      if (!isBoxEntry(timeline[index])) keys.push(timeline[index]);
    }
    let position = 0;
    const run = () => {
      if (runId !== coverPrefetchRun || position >= keys.length) return;
      const sku = keys[position];
      const rank = position;
      position += 1;
      preloadCover(sku, { priority: rank < 2 ? 'high' : 'low', highRes: rank < 2 });
      window.setTimeout(run, rank < 2 ? 0 : 80);
    };
    window.setTimeout(run, 0);
  }

  // Apply responsive hints before assigning src. During an album swipe only
  // the current and adjacent images need to be decoded, even on WebKit.
  function setPhotoSource(image, src, large) {
    if (!src || image.hasAttribute('src')) return;
    if (large && large !== src) {
      image.sizes = slideSize;
      image.srcset = src + ' 800w, ' + large + ' 1600w';
    }
    image.src = src;
  }

  function warmGalleryAssets(detail, limit = 2) {
    if (limitedData()) return;
    for (let i = 1; i < Math.min(limit, detail?.images?.length || 0); i++) {
      const src = detail.images[i];
      if (!src || warmedAssets.has(src)) continue;
      warmedAssets.add(src);
      if (warmedAssets.size > 32) warmedAssets.delete(warmedAssets.values().next().value);
      const image = new Image();
      image.decoding = 'async';
      image.fetchPriority = 'low';
      setPhotoSource(image, src, detail.imageLarge?.[i]);
      image.decode?.().catch(() => {});
    }
  }

  function loadNearbyPhotos(index) {
    const images = cardMain?.querySelectorAll('[data-card-track] .mcard-card__image');
    if (!images) return;
    const radius = limitedData() ? 0 : 1;
    for (let i = Math.max(0, index - radius); i <= index + radius; i++) {
      const img = images[i];
      if (img) setPhotoSource(img, img.dataset.src, img.dataset.large);
    }
  }

  function cardImageElement(product, entry, index) {
    const attrs = {
      class: 'mcard-card__image',
      'data-src': entry.image,
      'data-large': entry.large || '',
      alt: entry.alt || product.name,
      loading: 'eager',
      decoding: 'async',
      fetchpriority: index === 0 ? 'high' : 'auto',
      onerror: (event) => {
        const img = event.currentTarget;
        if (img && !img.dataset.retried) {
          img.dataset.retried = '1';
          img.removeAttribute('srcset');
          img.src = `${entry.image}${entry.image.includes('?') ? '&' : '?'}retry=1`;
          return;
        }
        const media = img?.closest('.mcard-card__media');
        img?.remove();
        if (media && !media.querySelector('.mcard-card__image-fallback')) {
          media.append(h('div', { class: 'mcard-card__image-fallback' }, '圖片暫時無法載入'));
        }
      },
    };
    const image = h('img', attrs);
    if (index === 0 || (index === 1 && !limitedData())) setPhotoSource(image, entry.image, entry.large);
    return image;
  }

  function buildCardChildren(product, { interactive, images, imageIndex, imageCount }) {
    const sku = product.sku;
    const favorite = favoriteState(sku);
    const soldOut = product.availability === 'sold_out' || !product.sellable;
    const coupon = couponForSku(sku);
    if (interactive) displayedCoupon = JSON.stringify(coupon || null);
    const activity = !soldOut && promotions?.offer(sku, product.priceTwd);
    const listCents = Math.round(product.priceTwd * 100);
    const finalCents = activity?.publicCents ?? listCents;
    const favoriteButton = h(
      'button',
      {
        class: `like-btn mcard-title-action mcard-title-action--fav${favorite ? ' is-favorited' : ''}`,
        type: 'button',
        id: interactive ? 'cardFavorite' : undefined,
        disabled: !interactive,
        'data-favorite-sku': interactive ? sku : undefined,
        'data-favorite-source': interactive ? 'mobile_card' : undefined,
        'data-favorite-name': interactive ? product.name : undefined,
        'data-favorite-price': interactive ? product.priceTwd : undefined,
        'aria-pressed': favorite ? 'true' : 'false',
        'aria-label': favorite ? `已收藏 ${product.name}` : `收藏 ${product.name}`,
        title: favorite ? '已收藏' : '收藏',
      },
      svgIcon(
        '0 0 24 24',
        'M12 21s-7.5-4.6-9.7-9.1C.6 8.2 2.7 4 6.6 4c2 0 3.5 1.1 4.4 2.5C11.9 5.1 13.4 4 15.4 4c3.9 0 6 4.2 4.3 7.9C19.5 16.4 12 21 12 21Z',
        'like-btn__heart mcard-title-action__heart',
      ),
    );
    const imageButton = h(
      'button',
      {
        class: 'mcard-card__image-btn',
        type: 'button',
        disabled: !interactive,
        'aria-label': `放大查看 ${product.name} 的商品照片`,
        onclick: interactive
          ? () => {
              if (Date.now() < suppressClickUntil) return;
              openGallery(sku, cardImageIndex);
            }
          : undefined,
      },
      h(
        'div',
        { class: 'mcard-card__track', 'data-card-track': '' },
        ...images.map((entry, index) => cardImageElement(product, entry, index)),
      ),
      imageCount > 1
        ? h(
            'span',
            { class: 'mcard-card__image-count', 'data-card-image-count': '' },
            `${imageIndex + 1} / ${imageCount}`,
          )
        : null,
    );
    return [
      h(
        'div',
        { class: 'mcard-card__head' },
        h('span', { class: 'mcard-card__sku' }, `No. ${sku}`),
        h('span', { class: 'mcard-card__category' }, product.category || ''),
        h(
          'span',
          { class: `mcard-status mcard-status--${product.availability || 'preorder'}` },
          product.availabilityLabel || product.availability || '',
        ),
      ),
      h('div', { class: 'mcard-card__media' }, imageButton),
      h(
        'div',
        { class: 'mcard-card__body' },
        h(
          'div',
          { class: 'mcard-card__title-row' },
          h('h2', { class: 'mcard-card__name' }, product.name),
          h(
            'div',
            { class: 'mcard-card__title-actions' },
            favoriteButton,
            h(
              'button',
              {
                class: 'mcard-title-action mcard-title-action--detail',
                type: 'button',
                disabled: !interactive,
                onclick: interactive ? () => openDetails(sku) : undefined,
                'aria-label': `查看 ${product.name} 的詳情`,
              },
              '詳情',
            ),
            h(
              'button',
              {
                class: 'share-btn mcard-title-action mcard-title-action--share',
                type: 'button',
                disabled: !interactive,
                onclick: interactive ? () => shareProduct(sku) : undefined,
                'aria-label': `分享 ${product.name}`,
              },
              svgIcon(
                '0 0 20 20',
                'M15.5 12.2a3 3 0 0 0-2.1.9l-4.6-2.6a3.1 3.1 0 0 0 0-1l4.5-2.6a3 3 0 1 0-.9-2l-4.5 2.6a3 3 0 1 0 0 4.9l4.6 2.6a3 3 0 1 0 3-2.8Zm0-9.5a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6ZM5 11a1.3 1.3 0 1 1 0-2.6A1.3 1.3 0 0 1 5 11Zm10.5 5.5a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6Z',
                'mcard-title-action__share-icon',
                14,
                'currentColor',
              ),
              '分享',
            ),
          ),
        ),
        h(
          'div',
          { class: 'mcard-card__tags' },
          ...(product.primaryTags || []).slice(0, 3).map((tag) => h('span', { class: 'mcard-tag' }, tag)),
        ),
        h(
          'div',
          { class: 'mcard-card__price-row' },
          h(
            'span',
            { class: 'mcard-card__price-main' },
            h('span', { class: 'mcard-price' }, formatPrice(finalCents / 100)),
            activity ? h('del', { class: 'mcard-price-old' }, formatPrice(listCents / 100)) : null,
          ),
          h(
            'span',
            { class: 'mcard-price-note' },
            activity ? '活動價 · 省 ' + formatPrice((listCents-finalCents)/100) : soldOut ? '目前不可購買' : product.availabilityLabel || '',
          ),
        ),
        coupon
          ? h(
              'p',
              { class: 'mcard-coupon-line' },
              `單件盒券價 ${formatPrice(coupon.finalPriceTwdCents / 100)} · 結帳整單擇優`,
            )
          : null,
        h(
          'div',
          { class: 'mcard-card__actions' },
          h(
            'button',
            {
              class: 'btn btn--cart mcard-buybtn mcard-buybtn--cart',
              type: 'button',
              disabled: soldOut,
              onclick: interactive ? () => openQuickAdd(sku, 'cart') : undefined,
            },
            soldOut ? '已售完' : '加入購物車',
          ),
          h(
            'button',
            {
              class: 'btn btn--primary mcard-buybtn mcard-buybtn--direct',
              type: 'button',
              disabled: soldOut,
              onclick: interactive ? () => openQuickAdd(sku, 'checkout') : undefined,
            },
            '直接購買',
          ),
        ),
      ),
    ];
  }

  /* ---------------------------------------------------------------- card blind box */

  function newCardKey(prefix) {
    const random = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    return `${prefix}:${random}`;
  }

  async function postCardCoupon(path, body, key) {
    const base = window.MellowCoupons?.apiBase;
    if (!base) throw new Error('優惠 API 暫時無法使用');
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Warehouse': '1',
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ ...body, requestId: key }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error || `操作失敗（${res.status}）`);
      error.status = res.status;
      error.code = data.code || '';
      throw error;
    }
    return data;
  }

  function canSpawnCardBox() {
    const couponState = window.MellowCoupons?.state?.();
    const campaign = couponState?.campaign;
    if (!campaign?.active) return false;
    if (Number(couponState.dailyRemaining) <= 0) return false;
    if (Number(couponState.unopened) >= Number(campaign.maxUnopened || 0)) return false;
    if (Number(campaign.budgetAvailableTwdCents) <= 0) return false;
    return true;
  }

  function maybeSpawnCardBox() {
    if (arrivalMode || campaign) return;
    if (!initialized || cardBoxSpawned || cardBoxAttempted) return false;
    if (!filtered.length || timeline.length < 1) return false;
    if (!canSpawnCardBox()) return false;
    if (isBoxEntry(currentSku) || timeline.includes(CARD_BOX)) return false;
    cardBoxAttempted = true;
    const rawChance = Number(window.MELLOW_CARD_BOX_CHANCE);
    const chance = Number.isFinite(rawChance) ? clamp(rawChance, 0, 1) : 0.5;
    if (!(Math.random() < chance)) return false;
    const maxOffset = Math.min(8, timeline.length - timelineIndex - 1);
    if (maxOffset < 1) return false;
    let offset = Number(window.MELLOW_CARD_BOX_OFFSET);
    if (!Number.isFinite(offset) || offset < 1) offset = 1 + Math.floor(Math.random() * maxOffset);
    const position = timelineIndex + clamp(Math.round(offset), 1, maxOffset);
    timeline.splice(position, 0, CARD_BOX);
    cardBoxSpawned = true;
    computePeek();
    return true;
  }

  function destroyCardBoxController() {
    if (!cardBoxController) return;
    cardBoxController.destroy?.();
    cardBoxController = null;
  }

  function currentCardBoxBusy() {
    if (!isBoxEntry(currentSku) || !cardBoxController) return false;
    const state = cardBoxController.root?.dataset?.state || '';
    return state !== 'sealed';
  }

  function buildBoxCardChildren(controller, { preview = false } = {}) {
    return [
      h(
        'div',
        { class: 'mcard-box' },
        h(
          'div',
          { class: 'mcard-box__head' },
          h(
            'div',
            {},
            h('span', { class: 'mcard-box__eyebrow' }, 'Daily Surprise'),
            h('h2', { class: 'mcard-box__title' }, '每日驚喜盒'),
          ),
          h('span', { class: 'mcard-box__chip' }, '特別卡'),
        ),
        h('div', { class: 'mcard-box__stage' }, controller?.root || null),
        h(
          'div',
          { class: 'mcard-box__copy' },
          h(
            'p',
            { class: 'mcard-box__hint' },
            preview ? '有機會在卡片之間遇到這盒' : '拖曳看立體・點一下拆開',
          ),
          h(
            'p',
            { class: 'mcard-box__note' },
            '拆開後直接變成這款商品的優惠卡，折扣只限這一款。',
          ),
        ),
      ),
    ];
  }

  function mountCardBoxController() {
    if (!window.MellowBlindBox) return null;
    return window.MellowBlindBox.create({
      theme: 'card',
      label: '每日驚喜盒：拖曳可看立體，點一下即可拆開。',
      onCut: async () => {
        track('blind_box_cut_complete', { progressRatio: 1 });
        return claimAndOpenCardBox();
      },
      onOpened: (coupon) => {
        if (coupon) revealCardBoxCoupon(coupon);
        else {
          showToast('每日驚喜盒暫時無法拆開，請稍後再試');
          destroyCardBoxController();
        }
      },
      onError: (error) => {
        showToast(error?.message || '每日驚喜盒暫時無法拆開');
        if (error?.status === 409 || error?.status === 404) removeCurrentBoxCard();
      },
    });
  }

  async function claimAndOpenCardBox() {
    if (!cardBoxIssueKey) cardBoxIssueKey = newCardKey('card-box-issue');
    if (!cardBoxClaimedId) {
      const issued = await postCardCoupon(
        '/api/public/coupons/issue-box',
        { requestId: cardBoxIssueKey },
        cardBoxIssueKey,
      );
      cardBoxClaimedId = String(issued?.box?.id || '');
      if (!cardBoxClaimedId) throw new Error('每日驚喜盒暫時無法領取');
      track('blind_box_claimed', { boxId: cardBoxClaimedId, dailyCount: Number(issued?.dailyUsed) || 0 });
    }
    const openKey = newCardKey('card-box-open');
    const opened = await postCardCoupon(
      '/api/public/coupons/open-box',
      { boxId: cardBoxClaimedId, requestId: openKey },
      openKey,
    );
    const coupon = opened?.coupon;
    if (!coupon) throw new Error('每日驚喜盒沒有回傳優惠');
    const boxId = cardBoxClaimedId;
    revealedCoupon = coupon;
    track('blind_box_opened', {
      sku: coupon.sku,
      boxId,
      couponId: coupon.id,
      discountValue: coupon.discountTwdCents,
      expiresAt: coupon.expiresAt,
    });
    cardBoxIssueKey = '';
    cardBoxClaimedId = '';
    try {
      await Promise.race([
        Promise.resolve(window.MellowCoupons?.refresh?.()),
        new Promise((resolve) => window.setTimeout(resolve, 5000)),
      ]);
    } catch {
      /* 已拿到 server 回傳的券，仍先顯示折扣 */
    }
    return coupon;
  }

  function replaceCardBoxWithSku(sku) {
    const boxIndex = timeline.indexOf(CARD_BOX);
    if (boxIndex < 0) return;
    const existingIndex = timeline.indexOf(sku);
    let target = boxIndex;
    if (existingIndex >= 0 && existingIndex !== boxIndex) {
      timeline.splice(existingIndex, 1);
      target = existingIndex < boxIndex ? boxIndex - 1 : boxIndex;
    }
    timeline[target] = sku;
    timelineIndex = target;
    currentSku = sku;
    computePeek();
  }

  function revealCardBoxCoupon(coupon) {
    const sku = cleanSku(coupon.sku);
    if (!sku || !bySku.has(sku)) {
      showToast('已拆開每日驚喜盒，請到「我的優惠」查看');
      removeCurrentBoxCard();
      return;
    }
    revealedCoupon = coupon;
    replaceCardBoxWithSku(sku);
    destroyCardBoxController();
    renderState();
    if (cardMain) {
      cardMain.classList.remove('mcard-card--box-revealed');
      void cardMain.offsetWidth;
      cardMain.classList.add('mcard-card--box-revealed');
      window.setTimeout(() => cardMain.classList.remove('mcard-card--box-revealed'), 560);
    }
    track('coupon_view', {
      sku,
      couponId: coupon.id,
      couponStatus: coupon.status,
      expiresAt: coupon.expiresAt,
      source: 'mobile_card_box',
    });
    showToast(`每日驚喜盒已拆開：${formatPrice((Number(coupon.finalPriceTwdCents) || 0) / 100)}`);
  }

  function removeCurrentBoxCard() {
    const boxIndex = timeline.indexOf(CARD_BOX);
    if (boxIndex < 0) return;
    const wasCurrent = timelineIndex === boxIndex;
    timeline.splice(boxIndex, 1);
    if (!timeline.length) {
      currentSku = '';
      peekSku = '';
      destroyCardBoxController();
      renderState();
      return;
    }
    if (wasCurrent) timelineIndex = Math.min(boxIndex, timeline.length - 1);
    else if (timelineIndex > boxIndex) timelineIndex -= 1;
    if (wasCurrent || !currentSku || isBoxEntry(currentSku)) currentSku = timeline[timelineIndex];
    destroyCardBoxController();
    computePeek();
    renderState();
  }

  function renderBoxCard() {
    if (!cardMain) return;
    cancelImageDrag();
    resetCardVisual();
    destroyCardBoxController();
    cardBoxController = mountCardBoxController();
    cardImages = [];
    cardImageSku = '';
    cardImageIndex = 0;
    cardMain.replaceChildren(...buildBoxCardChildren(cardBoxController));
    cardMain.dataset.box = '1';
    delete cardMain.dataset.sku;
    cardMain.classList.add('mcard-card--box');
    cardMain.setAttribute(
      'aria-label',
      '每日驚喜盒：拖曳可看立體，點一下即可拆開，拆開後會變成這款商品的優惠卡。',
    );
    prefetchNextCardData();
    scheduleIncomingWarm();
  }

  function renderIncomingBox() {
    if (!cardIncoming || !window.MellowBlindBox) return;
    const controller = window.MellowBlindBox.create({ theme: 'card', preview: true });
    cardIncoming.replaceChildren(...buildBoxCardChildren(controller, { preview: true }));
    cardIncoming.dataset.box = '1';
    delete cardIncoming.dataset.sku;
    cardIncoming.classList.add('mcard-card--box');
    cardIncoming.setAttribute('aria-hidden', 'true');
  }

  function renderCard(product) {
    if (!cardMain) return;
    invalidateHiddenIncoming();
    cancelImageDrag();
    resetCardVisual();
    destroyCardBoxController();
    cardMain.classList.remove('mcard-card--box');
    delete cardMain.dataset.box;
    const sku = product.sku;
    cardImages = productImageEntries(product, detailCache.get(sku));
    cardImageSku = sku;
    cardImageIndex = 0;
    const imageCount = Math.max(cardImages.length, product.imageCount || 0);
    cardMain.replaceChildren(
      ...buildCardChildren(product, {
        interactive: true,
        images: cardImages,
        imageIndex: 0,
        imageCount,
      }),
    );
    cardMain.dataset.sku = sku;
    cardMain.setAttribute(
      'aria-label',
      `${product.name}，${formatPrice(displayPrice(product))}，${product.availabilityLabel || ''}`,
    );
    bindImageCarousel();
    prefetchCardDetail(sku);
    prefetchNearbyCovers();
    prefetchNextCardData();
    scheduleIncomingWarm();
  }

  function renderIncomingCard(product) {
    if (!cardIncoming) return;
    cardIncoming.classList.remove('mcard-card--box');
    delete cardIncoming.dataset.box;
    const images = productImageEntries(product, detailCache.get(cleanSku(product.sku)) || null);
    cardIncoming.replaceChildren(
      ...buildCardChildren(product, {
        interactive: false,
        images,
        imageIndex: 0,
        imageCount: Math.max(images.length, product.imageCount || 0),
      }),
    );
    cardIncoming.dataset.sku = product.sku;
    cardIncoming.setAttribute('aria-hidden', 'true');
  }

  function announce(text) {
    if (cardAnnounce) cardAnnounce.textContent = text;
  }

  function renderState() {
    if (flushCatalog && !isBoxEntry(currentSku)) window.requestAnimationFrame(flushCatalog);
    if (!initialized) return;
    if (isBoxEntry(currentSku)) {
      if (cardEmpty) cardEmpty.hidden = true;
      if (cardMain) cardMain.hidden = false;
      if (cardSkeleton) cardSkeleton.hidden = true;
      hideIncoming(true);
      renderBoxCard();
      renderChrome();
      window.clearTimeout(impressionTimer);
      impressionDone = true;
      impressionSku = '';
      announce('每日驚喜盒。拖曳可看立體，點一下即可拆開。');
      return;
    }
    const product = currentProduct();
    if (!product) {
      hideIncoming(true);
      if (cardMain) {
        cardMain.hidden = true;
        cardMain.replaceChildren();
      }
      if (cardEmpty) {
        cardEmpty.hidden = false;
        renderV2EmptyExtras();
      }
      if (cardSkeleton) cardSkeleton.hidden = true;
      renderChrome();
      announce('目前沒有符合的款式');
      return;
    }
    if (cardEmpty) cardEmpty.hidden = true;
    if (cardMain) cardMain.hidden = false;
    if (cardSkeleton) cardSkeleton.hidden = true;
    hideIncoming(true);
    renderCard(product);
    renderChrome();
    const productTotal = timeline.filter((entry) => !isBoxEntry(entry)).length;
    const productPosition = timeline.slice(0, timelineIndex + 1).filter((entry) => !isBoxEntry(entry)).length;
    announce(
      `第 ${productPosition} / ${productTotal} 款，${product.name}，${formatPrice(displayPrice(product))}，${product.availabilityLabel || ''}`,
    );
    if (!impressionDone || impressionSku !== product.sku) {
      impressionDone = false;
      impressionSku = product.sku;
      syncImpressionTimer();
    }
  }

  function renderChrome() {
    const resultCount = filtered.length;
    const searchText = $('cardSearchText');
    if (searchText) {
      searchText.textContent = state.q ? state.q : '搜尋顏色、款式、場合⋯';
    }
    const filterCount = $('cardFilterCount');
    if (filterCount) {
      const count = activeFilterCount(state);
      filterCount.hidden = count === 0;
      filterCount.textContent = String(count);
    }
    const result = $('cardResultCount');
    if (result) result.textContent = resultCount ? `找到 ${resultCount} 款` : '0 款';
    if (arrivalMode) {
      $('cardBatchTitle').textContent = '近期上新';
      const atEnd = resultCount && timelineIndex === resultCount - 1;
      if (resultCount) result.textContent = (atEnd ? '最後一款  ' : '') + (timelineIndex + 1) + ' / ' + resultCount;
      $('cardApp').style.setProperty('--batch-progress',resultCount ? (timelineIndex+1)*100/resultCount+'%' : '0%');
      $('cardNextBtn').textContent = atEnd ? '逛全店 →' : '下一款 →';
    }
    const inBrowse = exploring();
    const shuffle = $('cardShuffle');
    if (shuffle) shuffle.hidden = !inBrowse || resultCount < 2 || isBoxEntry(currentSku);
    if (inBrowse && resultCount && currentSku && !isBoxEntry(currentSku)) {
      browse.remember(currentSku);
      const position = filtered.findIndex(item => item.sku === currentSku) + 1;
      if (currentSku !== resumedAt) resumedAt = '';
      if (position > 0) result.textContent = (resumedAt ? '接著逛 · ' : '第 ') + position + ' / ' + resultCount + ' 款';
    }
    updateV2MetaActions();
    const active = $('cardActiveChips');
    if (active) {
      const chips = buildChips(state);
      active.hidden = chips.length === 0;
      active.replaceChildren(
        ...chips.slice(0, 3).map((chip) =>
          h(
            'button',
            {
              class: 'mcard-chip',
              type: 'button',
              onclick: () => {
                clearCondition(state, chip);
                resetTimeline();
                renderState();
                track('filter_clear', { dimension: chip.kind || 'tag' });
              },
            },
            `${chip.label} ×`,
          ),
        ),
        ...(chips.length > 3
          ? [
              h(
                'button',
                {
                  class: 'mcard-chip mcard-chip--more',
                  type: 'button',
                  onclick: () => openSearch('more'),
                },
                `更多 ${chips.length - 3}`,
              ),
            ]
          : []),
      );
    }
    const prev = $('cardPrev');
    if (prev) prev.disabled = !initialized || timelineIndex <= 0;
    const next = $('cardNextBtn');
    if (next) next.disabled = !initialized || !filtered.length;
    const newBtn = $('cardNew');
    if (newBtn) {
      newBtn.textContent = inBrowse ? '近期上新' : '直接看新款';
      newBtn.hidden = arrivalMode || !initialized || !filtered.length ||
        (inBrowse ? !catalog.arrival?.day : timelineIndex >= timeline.length - 1);
    }
    syncUrl();
  }

  function chipEntries(source) {
    if (isV2) {
      const chips = [];
      for (const id of source.query.hard.categoryIds) {
        chips.push({ kind: 'v2-category', label: `分類：${v2CategoryLabel(id)}` });
      }
      for (const item of shapePicker.chips(source.query.hard.shapeIds)) {
        chips.push({ kind:'v2-shape', tagId:item.ids[0], ids:item.ids, label:'甲型：'+item.label });
      }
      if (source.query.hard.priceMin != null || source.query.hard.priceMax != null) {
        chips.push({ kind: 'v2-price', label: `價格：${v2PriceRange(source.query)}` });
      }
      if (source.query.sort && source.query.sort !== 'featured') {
        chips.push({ kind: 'v2-sort', label: `排序：${sortLabel(source.query.sort)}` });
      }
      for (const facet of V2_FACETS) {
        const spec = source.query.facets[facet];
        const suffix = facet === 'color' && spec.mode === 'any' ? '（含搭配色）' : '';
        for (const tag of spec.tags) {
          chips.push({
            kind: 'v2-tag',
            facet,
            tagId: tag,
            label: `${v2FacetLabel(facet)}${suffix}：${v2TagLabel(tag)}`,
          });
        }
      }
      for (const [facet, spec] of Object.entries(source.query.exclude || {})) {
        for (const tag of spec.tags) {
          chips.push({
            kind: 'v2-exclude',
            facet,
            tagId: tag,
            label: `排除${v2FacetLabel(facet)}：${v2TagLabel(tag)}`,
          });
        }
      }
      if (source.query.text) chips.push({ kind: 'v2-text', label: `關鍵字：${source.query.text}` });
      if (source.aiInfo) chips.push({ kind: 'v2-ai', label: 'AI 理解過' });
      return chips;
    }
    const chips = [];
    if (source.category) {
      chips.push({ kind: 'category', field: 'category', label: `分類：${source.category}` });
    }
    if (source.shape) {
      chips.push({ kind: 'shape', field: 'shape', label: `甲型：${source.shape}` });
    }
    if (source.price) {
      chips.push({ kind: 'price', field: 'price', label: `價格：${priceLabel(source.price)}` });
    }
    if (source.sort && source.sort !== 'featured') {
      chips.push({ kind: 'sort', field: 'sort', label: `排序：${sortLabel(source.sort)}` });
    }
    for (const tag of effectivePrimaryTags(source)) {
      chips.push({ kind: 'tag', label: `主：${tag}`, tag, layer: 'primary' });
    }
    for (const tag of effectiveSecondaryTags(source)) {
      chips.push({ kind: 'tag', label: `次：${tag}`, tag, layer: 'secondary' });
    }
    if (source.ai) {
      chips.push({ kind: 'ai', label: 'AI 篩選條件' });
    }
    return chips;
  }

  function buildChips(source) {
    return chipEntries(source);
  }

  function clearCondition(source, chip) {
    if (!chip) return;
    if (isV2) {
      if (chip.kind === 'v2-tag') {
        source.query.facets[chip.facet].tags = source.query.facets[chip.facet].tags.filter((tag) => tag !== chip.tagId);
      } else if (chip.kind === 'v2-category') {
        source.query.hard.categoryIds = [];
      } else if (chip.kind === 'v2-shape') {
        source.query.hard.shapeIds = source.query.hard.shapeIds.filter((id) => !(chip.ids || [chip.tagId]).includes(id));
      } else if (chip.kind === 'v2-price') {
        source.query.hard.priceMin = null;
        source.query.hard.priceMax = null;
      } else if (chip.kind === 'v2-sort') {
        source.query.sort = 'featured';
      } else if (chip.kind === 'v2-exclude') {
        const spec = source.query.exclude[chip.facet];
        if (spec) {
          spec.tags = spec.tags.filter((tag) => tag !== chip.tagId);
          if (!spec.tags.length) delete source.query.exclude[chip.facet];
        }
      } else if (chip.kind === 'v2-text') {
        source.query.text = '';
        source.q = '';
        if ($('cardSearchQ')) $('cardSearchQ').value = '';
      } else if (chip.kind === 'v2-ai') {
        source.aiInfo = null;
      }
      source.aiInfo = null;
      source.showSimilar = false;
      return;
    }
    if (chip.kind === 'tag') {
      const manual = chip.layer === 'primary' ? source.primaryTags : source.secondaryTags;
      const searched = chip.layer === 'primary' ? source.searchPrimaryTags : source.searchSecondaryTags;
      const hadSearch = searched.has(chip.tag);
      manual.delete(chip.tag);
      searched.delete(chip.tag);
      if (hadSearch) removeQueryTag(source, chip.tag);
      return;
    }
    if (chip.kind === 'ai') {
      source.ai = null;
      source.searchPrimaryTags.clear();
      source.searchSecondaryTags.clear();
      for (const field of ['category', 'shape', 'price', 'sort']) {
        if (!source.derived[field]) continue;
        source[field] = field === 'sort' ? 'featured' : '';
        source.derived[field] = false;
      }
      return;
    }
    if (chip.kind === 'sort') {
      source.sort = 'featured';
      source.derived.sort = false;
      return;
    }
    if (chip.field) {
      source[chip.field] = '';
      source.derived[chip.field] = false;
    }
  }

  /* ---------------------------------------------------------------- impression */

  function syncImpressionTimer() {
    window.clearTimeout(impressionTimer);
    if (!initialized || !currentSku || isBoxEntry(currentSku) || impressionDone) return;
    if (document.visibilityState !== 'visible' || isAnyDialogOpen()) return;
    const sku = currentSku;
    impressionTimer = window.setTimeout(() => {
      if (sku !== currentSku || impressionDone || document.visibilityState !== 'visible' || isAnyDialogOpen()) {
        return;
      }
      impressionDone = true;
      promotions?.track?.('view',sku);
      track('product_detail_view', { sku, context: 'mobile_card', seconds: 3 });
      track('mobile_card_impression', {
        sku,
        position: timeline.slice(0, timelineIndex + 1).filter((entry) => !isBoxEntry(entry)).length,
        catalogVersion: catalog.version,
      });
      try {
        window.dispatchEvent(new CustomEvent('mellow:product-detail-view', { detail: { sku } }));
      } catch {
        /* 本機最近看過失敗不影響留下 */
      }
    }, 3000);
  }

  function bindImpressionVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') {
        window.clearTimeout(impressionTimer);
      } else {
        syncImpressionTimer();
      }
    });
  }

  /* ---------------------------------------------------------------- image carousel */

  function cardImageTotal() {
    return Math.max(cardImages.length, currentProduct()?.imageCount || 0);
  }

  function updateCardImageUi() {
    const total = cardImageTotal();
    const button = cardMain?.querySelector('.mcard-card__image-btn');
    if (!button) return;
    let count = button.querySelector('[data-card-image-count]');
    if (total > 1) {
      if (!count) {
        count = h('span', { class: 'mcard-card__image-count', 'data-card-image-count': '' });
        button.append(count);
      }
      count.textContent = `${cardImageIndex + 1} / ${total}`;
    } else if (count) {
      count.remove();
    }
    button.setAttribute(
      'aria-label',
      total > 1
        ? `放大查看 ${currentProduct()?.name || '商品'} 的照片，第 ${cardImageIndex + 1} / ${total} 張`
        : `放大查看 ${currentProduct()?.name || '商品'} 的商品照片`,
    );
  }

  function hydrateCardImages(sku, detail) {
    if (cleanSku(sku) !== cardImageSku || cleanSku(sku) !== currentSku || !detail?.images?.length) return;
    const product = currentProduct();
    if (!product) return;
    const images = productImageEntries(product, detail);
    if (
      images.length === cardImages.length &&
      images.every(
        (entry, index) =>
          entry.image === cardImages[index]?.image && (entry.large || '') === (cardImages[index]?.large || ''),
      )
    ) {
      return;
    }
    cardImages = images;
    cardImageIndex = clamp(cardImageIndex, 0, images.length - 1);
    warmGalleryAssets(detail);
    const track = cardMain?.querySelector('[data-card-track]');
    if (track) {
      const existing = [...track.querySelectorAll('.mcard-card__image')];
      const nextNodes = images.map((entry, index) => {
        const previous = existing[index];
        // 只保留 URL 相同的既有節點。First paint 已載入的封面不因詳情 JSON 回來而被換掉。
        if (previous && previous.dataset.src === entry.image && (previous.dataset.large || '') === (entry.large || '')) {
          return previous;
        }
        return cardImageElement(product, entry, index);
      });
      track.style.transition = 'none';
      track.replaceChildren(...nextNodes);
      track.style.transform = `translate3d(${-cardImageIndex * 100}%, 0, 0)`;
      window.requestAnimationFrame(() => {
        track.style.transition = '';
      });
    }
    updateCardImageUi();
  }

  function prefetchCardDetail(sku) {
    const key = cleanSku(sku);
    if (!key) return;
    if (detailCache.has(key)) {
      const detail = detailCache.get(key);
      if (currentSku === key) hydrateCardImages(key, detail);
      else applyPrefetchedDetail(key, detail);
      return;
    }
    fetchDetail(key)
      .then((detail) => {
        if (currentSku === key) hydrateCardImages(key, detail);
        else applyPrefetchedDetail(key, detail);
      })
      .catch(() => {
        /* 主圖仍可用；圖片細節失敗不阻擋卡片 */
      });
  }

  /**
   * 右滑下一張卡時，除了封面，後續相冊圖片與詳情也先暖好。
   * 只預熱緊鄰的下一張；更後面的卡片仍只先抓封面，避免一次下載過多。
   */
  function applyPrefetchedDetail(sku, detail) {
    if (!detail?.images?.length) return;
    const key = cleanSku(sku);
    // One more photo allows immediate swiping after a card change.
    if (key === cleanSku(incomingCandidate('right'))) warmGalleryAssets(detail, 2);
    if (cardIncomingSku === key && cardIncoming?.hidden) {
      const entry = bySku.get(key);
      if (entry) {
        renderIncomingCard(entry.item);
        cardIncoming.hidden = true;
      }
    }
  }

  function prefetchNextCardData() {
    const next = incomingCandidate('right');
    if (!next || isBoxEntry(next)) return;
    const key = cleanSku(next);
    if (!bySku.has(key)) return;
    prefetchCardDetail(key);
  }

  function removeImageDragListeners() {
    window.removeEventListener('pointermove', onImagePointerMove);
    window.removeEventListener('pointerup', onImagePointerEnd);
    window.removeEventListener('pointercancel', onImagePointerEnd);
  }

  function resetImageTrack() {
    const track = cardMain?.querySelector('[data-card-track]');
    if (!track) return;
    track.style.transition = '';
    track.style.transform = `translate3d(${-cardImageIndex * 100}%, 0, 0)`;
    updateCardImageUi();
  }

  function cancelImageDrag() {
    if (!imageDrag) return;
    removeImageDragListeners();
    imageDrag = null;
    resetImageTrack();
  }

  function onImagePointerDown(event) {
    if (!initialized || animating || isAnyDialogOpen()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (cardImages.length <= 1) {
      if (cardImageTotal() > 1) prefetchCardDetail(currentSku);
      return;
    }
    const width = cardMain?.querySelector('.mcard-card__image-btn')?.clientWidth || cardMain?.clientWidth || 1;
    imageDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastT: performance.now(),
      startT: performance.now(),
      width: Math.max(1, width),
      index: cardImageIndex,
      active: false,
      vertical: false,
    };
    window.addEventListener('pointermove', onImagePointerMove, { passive: false });
    window.addEventListener('pointerup', onImagePointerEnd);
    window.addEventListener('pointercancel', onImagePointerEnd);
  }

  function onImagePointerMove(event) {
    if (!imageDrag || event.pointerId !== imageDrag.pointerId) return;
    const dx = event.clientX - imageDrag.startX;
    const dy = event.clientY - imageDrag.startY;
    const now = performance.now();
    imageDrag.lastT = now;
    if (!imageDrag.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        imageDrag.vertical = true;
        removeImageDragListeners();
        imageDrag = null;
        return;
      }
      if (Math.abs(dx) <= Math.abs(dy)) return;
      imageDrag.active = true;
      const track = cardMain?.querySelector('[data-card-track]');
      if (track) track.style.transition = 'none';
    }
    if (!imageDrag.active) return;
    event.preventDefault();
    const atStart = imageDrag.index <= 0;
    const atEnd = imageDrag.index >= cardImages.length - 1;
    const resistance = (dx > 0 && atStart) || (dx < 0 && atEnd) ? 0.32 : 1;
    const offset = dx * resistance;
    const track = cardMain?.querySelector('[data-card-track]');
    if (track) {
      track.style.transform = `translate3d(${-imageDrag.index * imageDrag.width + offset}px, 0, 0)`;
    }
  }

  function onImagePointerEnd(event) {
    if (!imageDrag || event.pointerId !== imageDrag.pointerId) return;
    const dx = event.clientX - imageDrag.startX;
    const active = imageDrag.active;
    const index = imageDrag.index;
    const width = imageDrag.width;
    const velocity = Math.abs(dx) / Math.max(1, performance.now() - imageDrag.startT);
    removeImageDragListeners();
    imageDrag = null;
    if (!active) return;
    suppressClickUntil = Date.now() + 350;
    const threshold = width * 0.18;
    const fast = velocity > 0.45 && Math.abs(dx) > 14;
    if (Math.abs(dx) < threshold && !fast) {
      resetImageTrack();
      return;
    }
    const direction = dx < 0 ? 1 : -1;
    const nextIndex = clamp(index + direction, 0, cardImages.length - 1);
    const sku = currentSku;
    if (nextIndex === index) {
      resetImageTrack();
      return;
    }
    cardImageIndex = nextIndex;
    loadNearbyPhotos(nextIndex);
    resetImageTrack();
    track('gallery_view', { sku, index: cardImageIndex, context: 'mobile_card' });
  }

  function bindImageCarousel() {
    const button = cardMain?.querySelector('.mcard-card__image-btn');
    if (!button) return;
    button.addEventListener('pointerdown', onImagePointerDown);
    updateCardImageUi();
  }

  /* ---------------------------------------------------------------- drag */

  let drag = null;

  function restIncomingTransform(direction) {
    const width = cardMain?.offsetWidth || 320;
    return `translate3d(${direction === 'right' ? -width : width}px, 0, 0)`;
  }

  function positionIncomingCard() {
    if (!cardIncoming || !cardMain) return;
    cardIncoming.style.left = `${cardMain.offsetLeft}px`;
    cardIncoming.style.top = `${cardMain.offsetTop}px`;
    cardIncoming.style.width = `${cardMain.offsetWidth}px`;
    cardIncoming.style.height = `${cardMain.offsetHeight}px`;
  }

  function incomingCandidate(direction) {
    if (direction === 'right') {
      return timelineIndex < timeline.length - 1 ? timeline[timelineIndex + 1] : peekSku;
    }
    return timelineIndex > 0 ? timeline[timelineIndex - 1] : '';
  }

  function hideIncoming(immediate = false) {
    if (!cardIncoming) return;
    window.clearTimeout(incomingWarmTimer);
    window.clearTimeout(incomingHideTimer);
    const finish = () => {
      cardIncoming.hidden = true;
      cardIncoming.classList.remove('is-snapping', 'is-flying');
      cardIncoming.style.transform = '';
      cardIncoming.style.transition = '';
      cardIncoming.style.opacity = '';
      cardIncoming.replaceChildren();
      cardIncomingSku = '';
      cardIncomingDirection = '';
    };
    if (immediate || cardIncoming.hidden) {
      finish();
      return;
    }
    cardIncoming.classList.remove('is-flying');
    cardIncoming.classList.add('is-snapping');
    cardIncoming.style.transform = restIncomingTransform(cardIncomingDirection || 'right');
    incomingHideTimer = window.setTimeout(finish, CARD_FLIGHT_MS);
  }

  function prepareIncoming(direction, { force = false } = {}) {
    if (!cardIncoming) return false;
    const candidate = incomingCandidate(direction);
    if (!candidate) {
      if (!cardIncoming.hidden) hideIncoming(false);
      return false;
    }
    const box = isBoxEntry(candidate);
    const entry = box ? null : bySku.get(cleanSku(candidate));
    if (!box && !entry) {
      if (!cardIncoming.hidden) hideIncoming(false);
      return false;
    }
    const candidateKey = box ? CARD_BOX : cleanSku(candidate);
    if (
      !force &&
      cardIncomingSku === candidateKey &&
      cardIncomingDirection === direction &&
      cardIncoming.childElementCount > 0
    ) {
      if (cardIncoming.hidden) {
        cardIncoming.hidden = false;
        cardIncoming.classList.remove('is-snapping', 'is-flying');
        cardIncoming.style.transition = '';
        cardIncoming.style.opacity = '';
        positionIncomingCard();
        cardIncoming.style.transform = restIncomingTransform(direction);
      }
      return true;
    }
    window.clearTimeout(incomingHideTimer);
    cardIncomingSku = candidateKey;
    cardIncomingDirection = direction;
    if (box) {
      renderIncomingBox();
    } else {
      preloadCover(candidate, { priority: 'high' });
      renderIncomingCard(entry.item);
    }
    cardIncoming.hidden = false;
    cardIncoming.classList.remove('is-snapping', 'is-flying');
    cardIncoming.style.transition = '';
    cardIncoming.style.opacity = '';
    positionIncomingCard();
    cardIncoming.style.transform = restIncomingTransform(direction);
    return true;
  }

  /**
   * 趁畫面靜止時先組好下一張卡片。拖曳開始時只負責把它移進畫面，
   * 不在 pointermove 的第一格才建立 DOM、讀 layout 或下載圖片。
   */
  function scheduleIncomingWarm() {
    window.clearTimeout(incomingWarmTimer);
    incomingWarmTimer = window.setTimeout(() => {
      if (!initialized || animating || drag || isAnyDialogOpen()) return;
      if (!cardIncoming || !cardIncoming.hidden) return;
      if (currentCardBoxBusy()) return;
      const direction = 'right';
      const candidate = incomingCandidate(direction);
      if (!candidate) return;
      const box = isBoxEntry(candidate);
      const entry = box ? null : bySku.get(cleanSku(candidate));
      if (!box && !entry) return;
      const candidateKey = box ? CARD_BOX : cleanSku(candidate);
      if (
        cardIncomingSku === candidateKey &&
        cardIncomingDirection === direction &&
        cardIncoming.childElementCount > 0
      ) {
        return;
      }
      if (!prepareIncoming(direction, { force: true })) return;
      cardIncoming.hidden = true;
    }, 180);
  }

  /** 收藏或優惠狀態改變時，別讓預熱中的下一張卡片帶著舊的愛心／價格。 */
  function invalidateHiddenIncoming() {
    if (!cardIncoming || !cardIncoming.hidden) return;
    window.clearTimeout(incomingWarmTimer);
    cardIncoming.replaceChildren();
    cardIncoming.hidden = true;
    cardIncoming.dataset.sku = '';
    delete cardIncoming.dataset.box;
    cardIncoming.classList.remove('mcard-card--box');
    cardIncoming.style.transform = '';
    cardIncoming.style.transition = '';
    cardIncoming.style.opacity = '';
    cardIncomingSku = '';
    cardIncomingDirection = '';
  }

  function snapBack() {
    if (!cardMain) return;
    cardMain.classList.remove('is-dragging');
    cardMain.classList.add('is-snapping');
    cardMain.style.transform = '';
    cardMain.style.opacity = '';
    window.setTimeout(() => cardMain.classList.remove('is-snapping'), CARD_FLIGHT_MS);
    if (cardIncoming && !cardIncoming.hidden) {
      cardIncoming.classList.remove('is-flying');
      cardIncoming.classList.add('is-snapping');
      cardIncoming.style.transform = restIncomingTransform(cardIncomingDirection || 'right');
      window.clearTimeout(incomingHideTimer);
      incomingHideTimer = window.setTimeout(() => hideIncoming(true), CARD_FLIGHT_MS);
    }
  }

  function cardRect() {
    return cardMain?.getBoundingClientRect() || { width: 320, height: 480 };
  }

  function commitNavigation(direction, source, { width, dy = 0, fromDrag = false } = {}) {
    if (!initialized || animating) return false;
    if (currentCardBoxBusy()) return false;
    const can =
      direction === 'right'
        ? timelineIndex < timeline.length - 1 || Boolean(peekSku)
        : timelineIndex > 0;
    if (!can || !prepareIncoming(direction, { force: !fromDrag })) {
      snapBack();
      return false;
    }
    animating = true;
    const flightWidth = Math.max(window.innerWidth, width || cardMain?.offsetWidth || 320) * 1.08;
    cardMain.classList.remove('is-dragging');
    cardMain.classList.add('is-flying');
    cardIncoming.classList.remove('is-snapping');
    if (!fromDrag) {
      cardIncoming.style.transform = restIncomingTransform(direction);
      void cardIncoming.offsetWidth;
    }
    cardIncoming.classList.add('is-flying');
    cardMain.style.transform = `translate3d(${direction === 'right' ? flightWidth : -flightWidth}px, ${dy * 0.18}px, 0) rotateZ(${direction === 'right' ? 8 : -8}deg)`;
    cardMain.style.opacity = '0';
    cardIncoming.style.transform = 'translate3d(0, 0, 0)';
    window.setTimeout(() => {
      cardMain.classList.remove('is-flying');
      cardMain.style.transform = '';
      cardMain.style.opacity = '';
      cardIncoming.classList.remove('is-flying', 'is-snapping');
      cardIncoming.hidden = true;
      cardIncoming.style.transform = '';
      cardIncoming.replaceChildren();
      cardIncomingSku = '';
      cardIncomingDirection = '';
      animating = false;
      if (direction === 'right') goNext({ source });
      else goPrev({ source });
    }, CARD_FLIGHT_MS);
    return true;
  }

  function animateNavigate(direction, source = 'button') {
    if (!initialized || animating || !filtered.length) return false;
    if (currentCardBoxBusy()) return false;
    const can =
      direction === 'right'
        ? timelineIndex < timeline.length - 1 || Boolean(peekSku)
        : timelineIndex > 0;
    if (!can) {
      if (direction === 'right') goNext({ source });
      else goPrev({ source });
      return false;
    }
    return commitNavigation(direction, source, { fromDrag: false });
  }

  function onCardPointerDown(event) {
    if (!initialized || animating || isAnyDialogOpen()) return;
    if (currentCardBoxBusy()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest('button, a, input, select, textarea, label, .mcard-card__media, .mellow-box')
    ) {
      return;
    }
    const rect = cardRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
      lastHoloT: 0,
      startT: performance.now(),
      vx: 0,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      rect,
      active: false,
      vertical: false,
    };
    window.addEventListener('pointermove', onCardPointerMove, { passive: false });
    window.addEventListener('pointerup', onCardPointerEnd);
    window.addEventListener('pointercancel', onCardPointerEnd);
  }

  function onCardPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.vx = (event.clientX - drag.lastX) / dt;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.lastT = now;
    if (!drag.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.2) {
        drag.vertical = true;
        cleanupDrag();
        return;
      }
      if (Math.abs(dx) < Math.abs(dy)) return;
      drag.active = true;
      cardMain.classList.add('is-dragging');
      try {
        cardMain.setPointerCapture?.(event.pointerId);
      } catch {
        /* 沒有 pointer capture 仍可拖曳 */
      }
    }
    if (!drag.active) return;
    event.preventDefault();
    const tiltY = clamp((dx / drag.width) * 17, -9, 9);
    const tiltX = clamp((-dy / drag.height) * 13, -7, 7);
    const rotation = clamp((dx / drag.width) * 9, -5, 5);
    const lift = clamp((Math.abs(dx) / drag.width) * 26, 0, 26);
    cardMain.style.transform = `translate3d(${dx}px, ${dy * 0.2}px, ${lift}px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) rotateZ(${rotation}deg)`;
    // 全息反光只做低頻取樣；卡片位移仍每個 pointer event 即時跟手。
    // 避免在 120Hz 觸控板上每格都重畫 260% 漸層與混合模式。
    if (now - drag.lastHoloT > 70) {
      drag.lastHoloT = now;
      const pointerX = clamp(((event.clientX - drag.rect.left) / drag.rect.width) * 100, 0, 100);
      const pointerY = clamp(((event.clientY - drag.rect.top) / drag.rect.height) * 100, 0, 100);
      cardMain.style.setProperty('--card-pointer-x', `${pointerX.toFixed(1)}%`);
      cardMain.style.setProperty('--card-pointer-y', `${pointerY.toFixed(1)}%`);
    }
    const direction = dx > 0 ? 'right' : 'left';
    if (incomingCandidate(direction)) {
      if (
        cardIncoming?.hidden ||
        cardIncomingSku !== cleanSku(incomingCandidate(direction)) ||
        cardIncomingDirection !== direction
      ) {
        prepareIncoming(direction);
      }
      if (cardIncoming && !cardIncoming.hidden) {
        const incomingX = direction === 'right' ? dx - drag.width : dx + drag.width;
        cardIncoming.style.transform = `translate3d(${incomingX}px, ${dy * 0.18}px, 0)`;
      }
    } else if (cardIncoming && !cardIncoming.hidden) {
      hideIncoming(false);
    }
  }

  function cleanupDrag() {
    window.removeEventListener('pointermove', onCardPointerMove);
    window.removeEventListener('pointerup', onCardPointerEnd);
    window.removeEventListener('pointercancel', onCardPointerEnd);
    if (cardMain) {
      try {
        cardMain.releasePointerCapture?.(drag?.pointerId);
      } catch {
        /* pointer capture 可能已自動釋放 */
      }
    }
    drag = null;
  }

  function onCardPointerEnd(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const active = drag.active;
    const vertical = drag.vertical;
    const width = drag.width;
    const velocity = Math.abs(dx) / Math.max(1, performance.now() - drag.startT);
    cleanupDrag();
    if (!active) {
      if (!vertical) snapBack();
      return;
    }
    suppressClickUntil = Date.now() + 350;
    const threshold = width * 0.23;
    const fast = velocity > 0.55 && Math.abs(dx) > 18;
    const right = dx > 0;
    if (Math.abs(dx) < threshold && !fast) {
      snapBack();
      return;
    }
    const can = right
      ? timelineIndex < timeline.length - 1 || Boolean(peekSku)
      : timelineIndex > 0;
    if (!can) {
      if (right) {
        if (filtered.length <= 1) showToast('目前條件只有這一款');
        else showToast('目前沒有其他可探索的款式');
      } else {
        showToast('這裡還沒有上一款');
      }
      snapBack();
      return;
    }
    commitNavigation(right ? 'right' : 'left', 'swipe', { width, dy, fromDrag: true });
  }

  function bindCardGestures() {
    cardMain?.addEventListener('pointerdown', onCardPointerDown);
    document.addEventListener('keydown', (event) => {
      if (isAnyDialogOpen()) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        animateNavigate('right', 'keyboard');
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        animateNavigate('left', 'keyboard');
      }
    });
    const hint = $('cardHint');
    if (hint) {
      let seen = false;
      try {
        seen = localStorage.getItem('mellow_card_hint_seen') === '1';
      } catch {
        seen = false;
      }
      if (!seen) hint.hidden = false;
      $('cardHintClose')?.addEventListener('click', () => {
        hint.hidden = true;
        try {
          localStorage.setItem('mellow_card_hint_seen', '1');
        } catch {
          /* ignore */
        }
      });
    }
    window.addEventListener('blur', () => {
      if (drag) {
        cleanupDrag();
        snapBack();
      }
    });
  }

  /* ---------------------------------------------------------------- quick add */

  function fillSelect(select, values) {
    if (!select) return;
    const field = select.closest('[data-card-quick-field]');
    const options = values.length > 1
      ? [h('option', { value: '' }, '請選擇'), ...values.map((value) => h('option', { value }, value))]
      : values.map((value) => h('option', { value }, value));
    select.replaceChildren(...options);
    if (values.length === 1) select.value = values[0];
    else select.value = '';
    if (field) field.hidden = values.length === 0;
  }

  function openQuickAdd(sku, mode = 'cart') {
    const entry = bySku.get(cleanSku(sku)) || currentEntry();
    if (!entry) return;
    quickMode = mode === 'checkout' ? 'checkout' : 'cart';
    quickProduct = entry.item;
    $('cardQuickName').textContent = quickProduct.name;
    $('cardQuickTitle').textContent = quickMode === 'checkout' ? '直接購買' : '加入購物車';
    const note = $('cardQuickNote');
    if (note) {
      note.textContent =
        quickMode === 'checkout'
          ? '選好尺寸與甲型後前往結帳；優惠券會依你的資格自動套用。'
          : '選好尺寸與甲型後加入購物車；優惠券會自動套用。';
    }
    const submit = $('cardQuickSubmit');
    if (submit) submit.textContent = quickMode === 'checkout' ? '前往結帳' : '加入購物車';
    fillSelect($('cardQuickSize'), quickProduct.sizeOptions || []);
    fillSelect($('cardQuickShape'), quickProduct.nailShapeOptions || []);
    const error = $('cardQuickError');
    if (error) error.hidden = true;
    openDialog($('cardQuickAdd'));
  }

  function bindQuickAdd() {
    $('cardQuickAddForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!quickProduct) return;
      const error = $('cardQuickError');
      const sizes = Array.isArray(quickProduct.sizeOptions) ? quickProduct.sizeOptions : [];
      const shapes = Array.isArray(quickProduct.nailShapeOptions) ? quickProduct.nailShapeOptions : [];
      const sizeValue = $('cardQuickSize')?.value || '';
      const shapeValue = $('cardQuickShape')?.value || '';
      if ((sizes.length > 1 && !sizeValue) || (shapes.length > 1 && !shapeValue)) {
        if (error) {
          error.hidden = false;
          error.textContent = !sizeValue ? '請先選擇尺寸' : '請先選擇甲型';
        }
        return;
      }
      if (quickMode === 'checkout') {
        const bits = [quickProduct.sku, $('cardQuickSize')?.value || '', '1'];
        const shape = $('cardQuickShape')?.value || '';
        if (shape) bits.push(shape);
        const params = new URLSearchParams({ items: bits.join('|'), source: 'product' });
        closeDialog($('cardQuickAdd'));
        window.location.assign(`/checkout/?${params.toString()}`);
        return;
      }
      if (!window.NailCart) {
        if (error) {
          error.hidden = false;
          error.textContent = '購物車暫時無法使用，請稍後再試';
        }
        return;
      }
      const size = sizeValue;
      const shape = shapeValue;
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
        source: 'mobile_card',
        variantId: [quickProduct.sku, size, shape].filter(Boolean).join('|'),
        unitPrice: Number(quickProduct.priceTwd) || undefined,
        currency: 'TWD',
      });
      showToast('已加入購物車');
      closeDialog($('cardQuickAdd'));
    });
  }

  /* ---------------------------------------------------------------- details */

  async function fetchDetail(sku) {
    const key = cleanSku(sku);
    if (detailCache.has(key)) return detailCache.get(key);
    if (detailPromises.has(key)) return detailPromises.get(key);
    const version = catalog.version;
    const promise = (async () => {
      const url = `/catalog/${encodeURIComponent(key)}.json${catalog.version ? `?v=${encodeURIComponent(catalog.version)}` : ''}`;
      const res = await fetch(url, {
        // 詳情 JSON 只跟著 catalog version 更新；不再每次 no-store 重抓、拖慢封面 hydrate。
        cache: 'force-cache',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error('商品資料暫時無法讀取');
      if (catalog.version !== version) throw new Error('商品資料已更新，請再試一次');
      detailCache.set(key, data);
      return data;
    })();
    detailPromises.set(key, promise);
    try {
      return await promise;
    } finally {
      if (detailPromises.get(key) === promise) detailPromises.delete(key);
    }
  }

  function detailSection(title, ...children) {
    return h('section', { class: 'mcard-detail-section' }, h('h3', {}, title), ...children);
  }

  function renderDetailBody(detail) {
    const body = $('cardDetailsBody');
    if (!body) return;
    const specs = h(
      'dl',
      { class: 'mcard-detail__summary' },
      h('div', {}, h('dt', {}, '甲型'), h('dd', {}, detail.nailShape || '—')),
      h('div', {}, h('dt', {}, '甲片數'), h('dd', {}, detail.nailCount ? `${detail.nailCount} 片` : '—')),
      h('div', {}, h('dt', {}, '尺寸'), h('dd', {}, (detail.sizeOptions || []).join('、') || '—')),
      h('div', {}, h('dt', {}, '供貨狀態'), h('dd', {}, detail.availabilityLabel || '—')),
    );
    const list = (items) =>
      items?.length ? h('ul', {}, ...items.map((item) => h('li', {}, item))) : h('p', {}, '—');
    const policies = detail.policies || {};
    body.replaceChildren(
      specs,
      detailSection('商品介紹', h('p', {}, detail.description || '—')),
      detailSection('材質', list(detail.materials)),
      detailSection('內容物', list(detail.includedItems)),
      detailSection(
        '尺寸指南',
        h('p', {}, detail.sizeGuide || '—'),
        ...(detail.sizeOptions?.length
          ? [h('p', { class: 'mcard-muted' }, `目前可選尺寸：${detail.sizeOptions.join('、')}`)]
          : []),
      ),
      detailSection(
        '配送與付款',
        h('p', {}, detail.deliveryEstimate || '—'),
        h('p', {}, `運費：${shippingLabel(detail.shippingFeeMode)}`),
        h('p', {}, policies.shipping || '—'),
        h('p', {}, policies.preorder || '—'),
      ),
      detailSection('售後', h('p', {}, policies.returns || '—')),
      detailSection(
        '標籤',
        h(
          'div',
          { class: 'mcard-tag-list' },
          ...(detail.secondaryTags || []).slice(0, 12).map((tag) => h('span', { class: 'mcard-tag' }, tag)),
        ),
      ),
      h('a', { class: 'mcard-detail__link', href: `/products/${detail.slug}/` }, '查看完整商品頁 →'),
    );
  }

  async function openDetails(sku) {
    promotions?.track?.('open',sku);
    const key = cleanSku(sku);
    detailsSku = key;
    const summary = bySku.get(key)?.item;
    if (!summary) return;
    $('cardDetailsSku').textContent = `No. ${key}`;
    $('cardDetailsTitle').textContent = summary.name;
    const body = $('cardDetailsBody');
    body.replaceChildren(h('div', { class: 'mcard-detail__loading' }, '正在讀取商品資料…'));
    const fav = $('cardDetailsFavorite');
    if (fav) {
      fav.dataset.favoriteSku = key;
      fav.dataset.favoriteSource = 'mobile_card_details';
      fav.dataset.favoriteName = summary.name;
      const liked = favoriteState(key);
      fav.setAttribute('aria-pressed', liked ? 'true' : 'false');
      fav.setAttribute('aria-label', liked ? `已收藏 ${summary.name}` : `收藏 ${summary.name}`);
      fav.classList.toggle('is-favorited', liked);
      fav.textContent = liked ? '♥' : '♡';
    }
    const add = $('cardDetailsAdd');
    if (add) {
      const soldOut = summary.availability === 'sold_out' || !summary.sellable;
      add.disabled = soldOut;
      add.textContent = soldOut ? '已售完' : '加入購物車';
    }
    openDialog($('cardDetails'));
    track('mobile_card_detail_open', { sku: key, source: 'mobile_card' });
    try {
      const detail = await fetchDetail(key);
      if (detailsSku !== key) return;
      renderDetailBody(detail);
    } catch {
      body.replaceChildren(h('div', { class: 'mcard-detail__error' }, '商品資料暫時無法讀取，請稍後再試。'));
    }
  }

  function bindDetails() {
    $('cardDetailsAdd')?.addEventListener('click', () => {
      if (detailsSku) openQuickAdd(detailsSku);
    });
    $('cardDetailsShare')?.addEventListener('click', () => shareProduct(detailsSku));
  }

  /* ---------------------------------------------------------------- gallery */

  function renderGallery() {
    if (!galleryImages.length) return;
    const img = $('cardGalleryImg');
    const current = galleryImages[galleryIndex];
    if (img) {
      img.src = current.original || current.image;
      img.alt = current.alt || '';
    }
    $('cardGalleryCount').textContent = `${galleryIndex + 1} / ${galleryImages.length}`;
    $('cardGalleryPrev').disabled = galleryIndex <= 0;
    $('cardGalleryNext').disabled = galleryIndex >= galleryImages.length - 1;
  }

  async function openGallery(sku, requestedIndex = 0) {
    const key = cleanSku(sku);
    const summary = bySku.get(key)?.item;
    if (!summary) return;
    let detail = null;
    try {
      detail = await fetchDetail(key);
    } catch {
      detail = null;
    }
    galleryImages = detail?.images?.length
      ? detail.images.map((src, index) => ({
          image: detail.imageLarge?.[index] || src,
          original: detail.imageOriginal?.[index] || '',
          alt: detail.altTexts?.[index] || summary.name,
        }))
      : [{ image: summary.coverLarge || summary.image, alt: summary.imageAlt || summary.name }];
    galleryIndex = clamp(Number(requestedIndex) || 0, 0, Math.max(0, galleryImages.length - 1));
    if (detail) warmGalleryAssets(detail);
    renderGallery();
    openDialog($('cardGallery'));
    track('mobile_card_gallery_open', { sku: key });
  }

  function bindGallery() {
    $('cardGalleryPrev')?.addEventListener('click', () => {
      galleryIndex = Math.max(0, galleryIndex - 1);
      renderGallery();
    });
    $('cardGalleryNext')?.addEventListener('click', () => {
      galleryIndex = Math.min(galleryImages.length - 1, galleryIndex + 1);
      renderGallery();
    });
  }

  /* ---------------------------------------------------------------- share */

  async function shareProduct(sku) {
    const key = cleanSku(sku);
    const product = bySku.get(key)?.item || byKeyProduct(key);
    if (!product) return;
    const url = `${location.origin}/shop/cards/?card=${encodeURIComponent(key)}`;
    track('share', { sku: key, method: 'mobile_card' });
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, url });
        return;
      }
    } catch {
      /* 使用者取消或 share 不支援，改用複製 */
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('商品連結已複製');
    } catch {
      showToast(url);
    }
  }

  function byKeyProduct(sku) {
    return catalog.products.find((product) => cleanSku(product.sku) === cleanSku(sku));
  }

  /* ---------------------------------------------------------------- search */

  function populateSearchOptions() {
    const category = $('cardSearchCategory');
    if (isV2) {
      const categoryField = $('cardCategoryField');
      if (categoryField) categoryField.hidden = true;
      const primarySection = $('cardPrimarySection');
      if (primarySection) primarySection.hidden = true;
      const secondarySection = $('cardSecondarySection');
      if (secondarySection) secondarySection.hidden = true;
      const tagSection = $('cardV2TagSection');
      if (tagSection) tagSection.hidden = false;
      category?.closest('.mcard-grid4')?.classList.add('is-v2');
      const footerClear = $('cardSearchClear');
      if (footerClear) footerClear.hidden = true;
      shapePicker.attach($('cardSearchShape'), ids => {
        if (!searchDraft) return;
        searchDraft.query.hard.shapeIds = ids;
        searchDraft.aiInfo = null;
        searchDraft.showSimilar = false;
        renderSearchTags();
        renderSearchPreview();
      });
      const price = $('cardSearchPrice');
      if (price) {
        price.replaceChildren(
          h('option', { value: '' }, '全部價格'),
          ...(catalog.filters?.priceRanges || []).map((item) => h('option', { value: item.value }, item.label)),
        );
      }
      const sort = $('cardSearchSort');
      if (sort) {
        sort.replaceChildren(
          ...(catalog.filters?.sortOptions || []).map((item) => h('option', { value: item.value }, item.label)),
        );
      }
      buildV2TagPicker();
      return;
    }
    const legacyTagSection = $('cardV2TagSection');
    if (legacyTagSection) legacyTagSection.hidden = true;
    const legacyFooterClear = $('cardSearchClear');
    if (legacyFooterClear) legacyFooterClear.hidden = false;
    if (category) {
      category.replaceChildren(
        h('option', { value: '' }, '全部分類'),
        ...(catalog.filters?.categories || []).map((value) => h('option', { value }, value)),
      );
    }
    const shape = $('cardSearchShape');
    if (shape) {
      shape.replaceChildren(
        h('option', { value: '' }, '全部甲型'),
        ...(catalog.filters?.shapes || []).map((value) => h('option', { value }, value)),
      );
    }
    const price = $('cardSearchPrice');
    if (price) {
      price.replaceChildren(
        h('option', { value: '' }, '全部價格'),
        ...(catalog.filters?.priceRanges || []).map((item) => h('option', { value: item.value }, item.label)),
      );
    }
    const sort = $('cardSearchSort');
    if (sort) {
      sort.replaceChildren(
        ...(catalog.filters?.sortOptions || []).map((item) => h('option', { value: item.value }, item.label)),
      );
    }
  }

  function syncSearchControls() {
    if (!searchDraft) return;
    if (isV2) {
      if ($('cardSearchQ')) $('cardSearchQ').value = searchDraft.q;
      shapePicker.sync(searchDraft.query.hard.shapeIds);
      if ($('cardSearchPrice')) {
        const value = v2PriceRange(searchDraft.query);
        const select = $('cardSearchPrice');
        select.querySelectorAll('option[data-custom-price]').forEach((option) => option.remove());
        if (value && ![...select.options].some((option) => option.value === value)) {
          const option = h('option', { value, 'data-custom-price': '1' }, value);
          select.append(option);
        }
        select.value = value;
      }
      if ($('cardSearchSort')) $('cardSearchSort').value = searchDraft.query.sort || 'featured';
      return;
    }
    if ($('cardSearchQ')) $('cardSearchQ').value = searchDraft.q;
    if ($('cardSearchCategory')) $('cardSearchCategory').value = searchDraft.category;
    if ($('cardSearchShape')) $('cardSearchShape').value = searchDraft.shape;
    if ($('cardSearchPrice')) $('cardSearchPrice').value = searchDraft.price;
    if ($('cardSearchSort')) $('cardSearchSort').value = searchDraft.sort;
  }

  function tagButton(tag, layer, selected, onToggle) {
    return h(
      'button',
      {
        class: `mcard-tagbtn${selected ? ' is-selected' : ''}`,
        type: 'button',
        'aria-pressed': selected ? 'true' : 'false',
        onclick: onToggle,
      },
      tag,
    );
  }

  function v2SearchCount(query) {
    return engine.searchV2(entries, query).length;
  }

  function v2SimilarForState() {
    const key = JSON.stringify(state.query);
    if (v2SimilarCache.key === key) return v2SimilarCache.rows;
    const rows = isV2 && hasV2Conditions(state.query)
      ? engine.findSimilarV2(entries, state.query, { limit: V2_SIMILAR_LIMIT })
      : [];
    v2SimilarCache = { key, rows };
    return rows;
  }

  function v2ConditionLabels(query) {
    const lines = [];
    for (const id of query.hard.categoryIds) lines.push(`分類：${v2CategoryLabel(id)}`);
    for (const item of shapePicker.chips(query.hard.shapeIds)) lines.push('甲型：'+item.label);
    if (query.hard.priceMin != null || query.hard.priceMax != null) {
      lines.push(`價格：NT$${query.hard.priceMin ?? 0}–${query.hard.priceMax ?? '不限'}`);
    }
    for (const facet of V2_FACETS) {
      const spec = query.facets[facet];
      if (!spec.tags.length) continue;
      const mode = facet === 'color' && spec.mode === 'any' ? '（含搭配色）' : '';
      const match = spec.match === 'all' ? '（都要具備）' : '（任選）';
      lines.push(`${v2FacetLabel(facet)}${mode}${match}：${spec.tags.map(v2TagLabel).join('、')}`);
    }
    for (const [facet, spec] of Object.entries(query.exclude || {})) {
      if (!spec.tags.length) continue;
      lines.push(`排除${v2FacetLabel(facet)}：${spec.tags.map(v2TagLabel).join('、')}`);
    }
    if (query.text) lines.push(`關鍵字：${query.text}`);
    if (query.sort !== 'featured') lines.push(`排序：${sortLabel(query.sort)}`);
    return lines;
  }

  function similarReasonV2(row) {
    const matched = (row.matched || []).slice(0, 3).map((hit) => `${v2FacetLabel(hit.facet)}：${hit.label}`);
    const missing = (row.missing || []).slice(0, 2).map((hit) => `${v2FacetLabel(hit.facet)}：${hit.label}`);
    const a = matched.length ? `符合 ${matched.join('、')}` : '部分條件相近';
    return missing.length ? `${a}；未符合 ${missing.join('、')}` : a;
  }

  function updateV2MetaActions() {
    const similarButton = $('cardSimilarOpen');
    const restockButton = $('cardRestockOpen');
    if (!similarButton || !restockButton) return;
    if (!isV2) {
      similarButton.hidden = true;
      restockButton.hidden = true;
      return;
    }
    const sparse = filtered.length <= V2_SPARSE_LIMIT && hasV2Conditions(state.query);
    const similar = hasV2Conditions(state.query) ? v2SimilarForState() : [];
    similarButton.hidden = similar.length === 0;
    similarButton.textContent = similar.length ? `相近款 ${similar.length}` : '相近款';
    restockButton.hidden = !sparse;
  }

  function renderV2EmptyExtras() {
    const box = $('cardEmptyV2Extra');
    if (!box) return;
    if (!isV2) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    const similar = v2SimilarForState();
    const buttons = [];
    if (similar.length) {
      buttons.push(h('button', {
        class: 'mcard-control',
        type: 'button',
        onclick: openCardSimilar,
      }, `看相近款（${similar.length}）`));
    }
    if (hasV2Conditions(state.query)) {
      buttons.push(h('button', {
        class: 'mcard-control',
        type: 'button',
        onclick: openCardRestock,
      }, '登記補款需求'));
    }
    box.replaceChildren(...buttons);
    box.hidden = buttons.length === 0;
  }

  function openCardSimilar() {
    const list = $('cardSimilarList');
    if (!list) return;
    const rows = v2SimilarForState();
    if (!rows.length) {
      list.replaceChildren(h('p', { class: 'mcard-muted' }, '目前沒有達到相近度門檻的款式。'));
    } else {
      list.replaceChildren(...rows.map((row) => {
        const item = row.entry.item;
        const product = byKeyProduct(item.sku) || item;
        const href = product.slug ? `/products/${product.slug}/` : '/shop/';
        return h('a', {
          class: 'mcard-similar-row',
          href,
          onclick: () => track('similar_click', { sku: item.sku, source: 'shop_cards', contractVersion: 2 }),
        },
          h('img', {
            src: product.image || '',
            alt: product.imageAlt || product.name || '',
            loading: 'lazy',
          }),
          h('div', { class: 'mcard-similar-row__body' },
            h('strong', {}, product.name || item.sku),
            h('span', { class: 'mcard-similar-row__price' }, formatPrice(displayPrice(product))),
            h('p', {}, similarReasonV2(row)),
          ),
        );
      }));
    }
    openDialog($('cardSimilar'));
    track('similar_view', { results: rows.length, source: 'shop_cards', contractVersion: 2 });
  }

  function openCardRestock() {
    const box = $('cardRestockConditions');
    const message = $('cardRestockMessage');
    if (box) {
      const lines = v2ConditionLabels(state.query);
      box.replaceChildren(
        ...(lines.length
          ? lines.map((line) => h('div', { class: 'mcard-restock-condition' }, line))
          : [h('div', { class: 'mcard-restock-condition' }, '目前沒有指定條件')]),
      );
    }
    if (message) message.textContent = '';
    openDialog($('cardRestock'));
  }

  async function submitCardRestock() {
    const eng = window.MellowEngagement;
    const button = $('cardRestockSubmit');
    const message = $('cardRestockMessage');
    if (looksLikePii(state.q) || looksLikePii(state.query.text)) {
      if (message) message.textContent = '請先移除關鍵字中的電話或 Email。';
      return;
    }
    if (!eng?.enabled || !eng?.visitorId) {
      if (message) message.textContent = '目前無法取得訪客識別，請重新整理頁面後再試。';
      return;
    }
    if (button) button.disabled = true;
    if (message) message.textContent = '';
    try {
      const res = await fetch(`${apiBase()}/api/public/restock-requests`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({ visitorId: eng.visitorId, query: state.query, source: 'shop_cards' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '補款需求無法送出');
      if (message) message.textContent = data.merged
        ? '已合併到相同條件的補款需求。'
        : '已記錄你的補款需求，倉庫會把相同條件合併統計。';
      track('restock_submit', { source: 'shop_cards', strictCount: filtered.length });
    } catch (error) {
      if (message) message.textContent = error?.message || '補款需求無法送出';
    } finally {
      if (button) button.disabled = false;
    }
  }

  function v2FacetSummaryText(facet) {
    const spec = searchDraft.query.facets[facet];
    const labels = spec.tags.map(v2TagLabel);
    const suffix = facet === 'color' && spec.mode === 'any' ? '（含搭配色）' : '';
    return labels.length ? `已選${suffix}：${labels.join('、')}` : '尚未選擇';
  }

  function v2PaintFacetSummary(card, facet) {
    const summary = card.querySelector('[data-v2-summary]');
    if (summary) summary.textContent = v2FacetSummaryText(facet);
  }

  function v2AfterFacetChange() {
    if (!searchDraft) return;
    searchDraft.aiInfo = null;
    searchDraft.showSimilar = false;
    searchDraft.query = engine.normalizeQueryV2(searchDraft.query) || emptyQueryV2();
    renderSearchTags();
    renderSearchPreview();
  }

  function buildV2FacetPanel() {
    const container = $('cardSearchFacetsV2');
    if (!container) return;
    const cards = [];
    for (const facet of v2FacetList) {
      const card = h('section', { class: 'mcard-v2-facet', 'data-v2-facet': facet.id });
      card.append(
        h(
          'div',
          { class: 'mcard-v2-facet__head' },
          h('h4', {}, facet.label),
          h('button', {
            class: 'mcard-v2-link',
            type: 'button',
            onclick: () => {
              if (!searchDraft) return;
              searchDraft.query.facets[facet.id].tags = [];
              v2AfterFacetChange();
            },
          }, '清除'),
        ),
        h('p', { class: 'mcard-v2-summary', 'data-v2-summary': String(facet.id) }, '尚未選擇'),
      );
      const controls = h('div', { class: 'mcard-v2-controls' });
      if (facet.id === 'color') {
        controls.append(
          h('div', { class: 'mcard-v2-toggle-row' },
            h('span', { class: 'mcard-muted' }, '顏色比對'),
            ...['dominant', 'any'].map((mode) =>
              h('button', {
                type: 'button',
                class: 'mcard-v2-toggle',
                'data-v2-color-mode': mode,
                'aria-pressed': 'false',
                onclick: () => {
                  if (!searchDraft) return;
                  searchDraft.query.facets.color.mode = mode;
                  v2AfterFacetChange();
                },
              }, mode === 'dominant' ? '只看主色' : '含搭配色'),
            ),
          ),
        );
      }
      controls.append(
        h('div', { class: 'mcard-v2-toggle-row', 'data-v2-match-row': facet.id, hidden: true },
          h('span', { class: 'mcard-muted' }, '同分面多選'),
          ...['any', 'all'].map((match) =>
            h('button', {
              type: 'button',
              class: 'mcard-v2-toggle',
              'data-v2-match': match,
              'aria-pressed': 'false',
              onclick: () => {
                if (!searchDraft) return;
                searchDraft.query.facets[facet.id].match = match;
                v2AfterFacetChange();
              },
            }, match === 'any' ? '任選其一' : '都要具備'),
          ),
        ),
      );
      card.append(controls);
      const tags = h('div', { class: 'mcard-v2-tags' });
      const ids = [];
      if (facet.id === 'color') {
        ids.push(...(v2Taxonomy.colorFamilies || []).map((family) => family.id));
      }
      ids.push(...facet.tags.map((tag) => tag.id));
      for (const tagId of ids) {
        tags.append(
          h(
            'button',
            {
              class: 'mcard-tagbtn mcard-v2-tag',
              type: 'button',
              'data-v2-tag': tagId,
              'data-v2-facet': facet.id,
              'aria-pressed': 'false',
              onclick: () => {
                if (!searchDraft) return;
                const list = searchDraft.query.facets[facet.id].tags;
                const index = list.indexOf(tagId);
                if (index >= 0) list.splice(index, 1);
                else list.push(tagId);
                v2AfterFacetChange();
              },
            },
            v2TagLabel(tagId),
            h('span', { class: 'mcard-v2-count', 'data-v2-count': '1' }, ''),
          ),
        );
      }
      card.append(tags);
      cards.push(card);
    }
    container.replaceChildren(...cards);
  }

  function renderV2SearchFacets() {
    if (!searchDraft) return;
    const container = $('cardSearchFacetsV2');
    if (!container) return;
    if (!container.childElementCount) buildV2FacetPanel();
    const countCache = new Map();
    const countFor = (facetId, tagId) => {
      const key = `${facetId}:${tagId}`;
      if (countCache.has(key)) return countCache.get(key);
      const query = JSON.parse(JSON.stringify(searchDraft.query));
      const tags = query.facets[facetId].tags;
      if (!tags.includes(tagId)) tags.push(tagId);
      const count = v2SearchCount(query);
      countCache.set(key, count);
      return count;
    };
    container.querySelectorAll('[data-v2-facet]').forEach((card) => {
      const facetId = card.dataset.v2Facet;
      const spec = searchDraft.query.facets[facetId];
      card.querySelectorAll('[data-v2-tag]').forEach((button) => {
        const tagId = button.dataset.v2Tag;
        const selected = spec.tags.includes(tagId);
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', selected ? 'true' : 'false');
        const count = button.querySelector('[data-v2-count]');
        if (count) count.textContent = String(countFor(facetId, tagId));
      });
      v2PaintFacetSummary(card, facetId);
      const matchRow = card.querySelector('[data-v2-match-row]');
      if (matchRow) matchRow.hidden = spec.tags.length < 2;
      card.querySelectorAll('[data-v2-match]').forEach((button) => {
        button.setAttribute('aria-pressed', String((spec.match || 'any') === button.dataset.v2Match));
      });
      card.querySelectorAll('[data-v2-color-mode]').forEach((button) => {
        button.setAttribute('aria-pressed', String((spec.mode || 'dominant') === button.dataset.v2ColorMode));
      });
    });
  }

  function cardFacetTagButton(facetId, tagId) {
    return h(
      'button',
      {
        type: 'button',
        class: 'tag-chip shop-facet-chip mcard-facet-chip',
        'data-facet-tag': tagId,
        'data-facet-id': facetId,
        'aria-pressed': 'false',
        title: v2TagLabel(tagId),
        onclick: () => toggleCardFacetTag(facetId, tagId),
      },
      v2TagLabel(tagId),
      h('span', { class: 'tag-chip__count', 'data-facet-count': '1' }, '…'),
    );
  }

  function toggleCardFacetTag(facetId, tagId) {
    if (!searchDraft) return;
    const list = searchDraft.query.facets[facetId].tags;
    const index = list.indexOf(tagId);
    if (index >= 0) list.splice(index, 1);
    else list.push(tagId);
    v2AfterFacetChange();
  }

  function cardColorModeControl() {
    return h(
      'div',
      { class: 'shop-color-mode' },
      h(
        'div',
        { class: 'shop-color-mode__head' },
        h('strong', {}, '顏色比對模式'),
        h('p', { class: 'small muted' }, '先選擇顏色要比對到什麼程度；這會影響上方顏色標籤的篩選結果。'),
      ),
      h(
        'div',
        { class: 'shop-color-mode__buttons' },
        ...['dominant', 'any'].map((mode) =>
          h(
            'button',
            {
              type: 'button',
              class: 'shop-color-mode__btn',
              'data-color-mode': mode,
              'aria-pressed': 'false',
              onclick: () => {
                if (!searchDraft) return;
                searchDraft.query.facets.color.mode = mode;
                v2AfterFacetChange();
              },
            },
            h('strong', {}, mode === 'dominant' ? '只看主色' : '含搭配色'),
            h('span', {}, mode === 'dominant' ? '只比對商品主色' : '也包含搭配的顏色'),
          ),
        ),
      ),
    );
  }

  function buildCardFacetDialogBody(facetId) {
    const facet = v2FacetList.find((row) => row.id === facetId);
    const body = $('cardFacetDialogBody');
    if (!facet || !body) return;
    const content = h('div', { class: 'shop-facet-dialog__content' });
    if (facetId === 'color') content.append(cardColorModeControl());
    const tags = h('div', { class: 'shop-facet-tags shop-facet-dialog-tags mcard-facet-tags' });
    if (facetId === 'color') {
      for (const family of v2ColorFamilies) tags.append(cardFacetTagButton('color', family.id));
    }
    for (const tag of facet.tags || []) tags.append(cardFacetTagButton(facetId, tag.id));
    content.append(tags);
    body.replaceChildren(content);
  }

  function openCardFacetDialog(facetId) {
    const facet = v2FacetList.find((row) => row.id === facetId);
    if (!facet) return;
    cardActiveFacetId = facetId;
    const title = $('cardFacetDialogTitle');
    if (title) title.textContent = facet.label;
    const summary = $('cardFacetDialogSummary');
    if (summary) summary.textContent = facetId === 'color' ? '先選顏色比對模式，再選顏色標籤。' : '選擇想要的標籤，可複選。';
    buildCardFacetDialogBody(facetId);
    openDialog($('cardFacetDialog'));
    paintV2TagPicker();
  }

  function buildV2TagPicker() {
    const grid = $('cardTagPickerGrid');
    if (!grid) return;
    grid.replaceChildren(
      ...v2FacetList.map((facet) =>
        h(
          'button',
          {
            type: 'button',
            class: 'shop-tag-category',
            'data-open-facet': facet.id,
            'aria-haspopup': 'dialog',
            'aria-controls': 'cardFacetDialog',
            onclick: () => openCardFacetDialog(facet.id),
          },
          h('span', { class: 'shop-tag-category__label' }, facet.label),
          h(
            'span',
            { class: 'shop-tag-category__meta' },
            h('span', { class: 'shop-tag-category__count', 'data-facet-selected-count': facet.id, hidden: true }, '0'),
            h('span', { class: 'shop-tag-category__mode', 'data-facet-mode': facet.id, hidden: true }, ''),
            h('span', { class: 'shop-tag-category__arrow', 'aria-hidden': 'true' }, '›'),
          ),
        ),
      ),
    );
  }

  function paintV2TagPicker() {
    if (!searchDraft) return;
    const grid = $('cardTagPickerGrid');
    if (!grid) return;
    if (!grid.childElementCount) buildV2TagPicker();
    const counts = cardActiveFacetId ? engine.facetCountsV2(entries, searchDraft.query, cardActiveFacetId) : null;
    const countFor = (_, id) => counts?.get(id) || 0;
    grid.querySelectorAll('[data-open-facet]').forEach((button) => {
      const facetId = button.dataset.openFacet;
      const spec = searchDraft.query.facets[facetId];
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
    const body = $('cardFacetDialogBody');
    if (cardActiveFacetId && body) {
      body.querySelectorAll('[data-facet-tag]').forEach((button) => {
        const facetId = button.dataset.facetId;
        const spec = searchDraft.query.facets[facetId];
        button.setAttribute('aria-pressed', String((spec?.tags || []).includes(button.dataset.facetTag)));
        const countEl = button.querySelector('[data-facet-count]');
        if (countEl) countEl.textContent = String(countFor(facetId, button.dataset.facetTag));
      });
      body.querySelectorAll('[data-color-mode]').forEach((button) => {
        button.setAttribute(
          'aria-pressed',
          String((searchDraft.query.facets.color?.mode || 'dominant') === button.dataset.colorMode),
        );
      });
      const summary = $('cardFacetDialogSummary');
      if (summary) {
        const labels = (searchDraft.query.facets[cardActiveFacetId]?.tags || []).map(v2TagLabel);
        summary.textContent = labels.length
          ? `已選：${labels.join('、')}`
          : cardActiveFacetId === 'color'
            ? '先選顏色比對模式，再選顏色標籤。'
            : '選擇想要的標籤，可複選。';
      }
    }
  }

  function renderSearchTags() {
    if (!searchDraft) return;
    if (isV2) {
      paintV2TagPicker();
      renderSearchSelected();
      return;
    }
    const renderGroups = (container, groups, layer) => {
      if (!container) return;
      const selectedSet =
        layer === 'primary' ? effectivePrimaryTags(searchDraft) : effectiveSecondaryTags(searchDraft);
      container.replaceChildren(
        ...(groups || []).map((group) =>
          h(
            'div',
            { class: 'mcard-tag-group' },
            h('div', { class: 'mcard-tag-group__title' }, group.label || group.id),
            h(
              'div',
              { class: 'mcard-tag-list' },
              ...group.tags.map((tag) =>
                tagButton(tag, layer, selectedSet.has(tag), () => toggleSearchTag(tag, layer)),
              ),
            ),
          ),
        ),
      );
    };
    renderGroups($('cardSearchPrimary'), catalog.filters?.primaryGroups, 'primary');
    renderGroups($('cardSearchSecondary'), catalog.filters?.secondaryGroups, 'secondary');
    renderSearchSelected();
  }

  function toggleSearchTag(tag, layer) {
    if (!searchDraft) return;
    const manual = layer === 'primary' ? searchDraft.primaryTags : searchDraft.secondaryTags;
    const searched = layer === 'primary' ? searchDraft.searchPrimaryTags : searchDraft.searchSecondaryTags;
    const active = (layer === 'primary' ? effectivePrimaryTags(searchDraft) : effectiveSecondaryTags(searchDraft)).has(tag);
    if (active) {
      const wasSearch = searched.has(tag);
      manual.delete(tag);
      if (wasSearch) {
        removeQueryTag(searchDraft, tag);
        syncSearchControls();
      } else {
        searched.delete(tag);
      }
    } else {
      manual.add(tag);
    }
    renderSearchTags();
    renderSearchPreview();
  }

  function renderSearchSelected() {
    const box = $('cardSearchSelected');
    if (!box || !searchDraft) return;
    const chips = buildChips(searchDraft).filter(chip =>
      chip.kind !== 'v2-text' || !window.MellowStyleHints || engine.parsePhrase(searchDraft.query.text).labels.length < 2);
    box.hidden = chips.length === 0;
    box.replaceChildren(
      ...chips.map((chip) =>
        h(
          'button',
          {
            class: 'mcard-chip',
            type: 'button',
            onclick: () => {
              clearCondition(searchDraft, chip);
              syncSearchControls();
              renderSearchTags();
              renderSearchPreview();
            },
          },
          `${chip.label} ×`,
        ),
      ),
    );
  }

  function renderSearchPreview() {
    if (!searchDraft || !engine) return;
    const count = isV2
      ? engine.searchV2(entries, searchDraft.query).length
      : entries.filter((entry) => engine.matchesState(entry, searchDraft)).length;
    if (isV2) window.MellowStyleHints?.paint($('cardSuggestions'), $('cardSearchQ'), engine, searchDraft.query, entries, count);
    const apply = $('cardSearchApply');
    if (apply) apply.textContent = count ? `套用條件（${count} 款）` : '沒有符合款式 · 看調整建議';
    const result = $('cardSearchResult');
    if (result) result.textContent = `找到 ${count} 款`;
  }

  function syncDraftControlsFromState() {
    if (!searchDraft) return;
    syncSearchControls();
    renderSearchTags();
    renderSearchPreview();
  }

  function parseDraftInput() {
    if (!searchDraft) return;
    if (isV2) {
      searchDraft.query.text = String(searchDraft.q || '').trim().slice(0, 80);
      return;
    }
    if (!searchDraft.ai) {
      applyParsedConditions(searchDraft, searchDraft.q);
      applyParsedTags(searchDraft, searchDraft.q);
      syncSearchControls();
    }
  }

  function onSearchInput() {
    if (!searchDraft) return;
    searchDraft.q = $('cardSearchQ')?.value || '';
    if (isV2) {
      searchDraft.query.text = searchDraft.q.trim().slice(0, 80);
      searchDraft.aiInfo = null;
      searchDraft.showSimilar = false;
      $('cardAiResult').hidden = true;
      renderSearchTags();
      renderSearchPreview();
      return;
    }
    if (searchDraft.ai) {
      searchDraft.ai = null;
      $('cardAiResult').hidden = true;
      $('cardAiHint').textContent = '用自然語言描述，AI 會轉成既有的篩選條件。';
    }
    parseDraftInput();
    renderSearchTags();
    renderSearchPreview();
  }

  function clearSearchDraft() {
    if (!searchDraft) return;
    searchDraft = emptyState();
    syncSearchControls();
    renderSearchTags();
    renderSearchPreview();
    $('cardAiResult').hidden = true;
    $('cardAiHint').textContent = isV2
      ? '用自然語言描述，AI 會轉成顏色、風格、圖案、工藝、質感與場合等搜尋條件。'
      : '用自然語言描述，AI 會轉成既有的篩選條件。';
  }

  function bindSearch() {
    const q = $('cardSearchQ');
    q?.addEventListener('input', event => { if (!event.isComposing) onSearchInput(); });
    q?.addEventListener('compositionend', () => { if (q.value !== searchDraft?.q) onSearchInput(); });
    $('cardFacetDialog')?.addEventListener('click', (event) => {
      if (event.target === $('cardFacetDialog') || event.target.closest('[data-card-facet-close]')) {
        closeDialog($('cardFacetDialog'));
      }
    });
    $('cardFacetDialog')?.addEventListener('close', () => {
      cardActiveFacetId = '';
    });
    $('cardSearch')?.addEventListener('close', () => {
      if ($('cardFacetDialog')?.open) closeDialog($('cardFacetDialog'));
    });
    if (isV2) {
      $('cardSearchPrice')?.addEventListener('change', (event) => {
        if (!searchDraft) return;
        const [min, max] = event.currentTarget.value
          ? event.currentTarget.value.split('-').map(Number)
          : [null, null];
        searchDraft.query.hard.priceMin = Number.isFinite(min) ? min : null;
        searchDraft.query.hard.priceMax = Number.isFinite(max) ? max : null;
        searchDraft.aiInfo = null;
        searchDraft.showSimilar = false;
        renderSearchTags();
        renderSearchPreview();
      });
      $('cardSearchSort')?.addEventListener('change', (event) => {
        if (!searchDraft) return;
        searchDraft.query.sort = event.currentTarget.value;
        searchDraft.aiInfo = null;
        searchDraft.showSimilar = false;
        renderSearchTags();
        renderSearchPreview();
      });
      $('cardSearchClear')?.addEventListener('click', clearSearchDraft);
      $('cardTagClear')?.addEventListener('click', clearSearchDraft);
      $('cardSearchForm')?.addEventListener('submit', (event) => {
        event.preventDefault();
        applySearchDraft();
      });
      $('cardSearch')?.addEventListener('close', () => syncImpressionTimer());
      return;
    }
    $('cardSearchCategory')?.addEventListener('change', (event) => {
      if (!searchDraft) return;
      searchDraft.category = event.currentTarget.value;
      searchDraft.derived.category = false;
      renderSearchPreview();
    });
    $('cardSearchShape')?.addEventListener('change', (event) => {
      if (!searchDraft) return;
      searchDraft.shape = event.currentTarget.value;
      searchDraft.derived.shape = false;
      renderSearchPreview();
    });
    $('cardSearchPrice')?.addEventListener('change', (event) => {
      if (!searchDraft) return;
      searchDraft.price = event.currentTarget.value;
      searchDraft.derived.price = false;
      renderSearchPreview();
    });
    $('cardSearchSort')?.addEventListener('change', (event) => {
      if (!searchDraft) return;
      searchDraft.sort = event.currentTarget.value;
      searchDraft.derived.sort = false;
      renderSearchPreview();
    });
    $('cardSearchClear')?.addEventListener('click', clearSearchDraft);
    $('cardSearchForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const committedQuery = String(searchDraft?.q || '').trim();
      applySearchDraft();
      if (committedQuery) track('search_commit', { query: committedQuery });
    });
    $('cardSearch')?.addEventListener('close', () => syncImpressionTimer());
  }

  function trackSearchEvents(previous, next, results) {
    if (next.q && next.q !== previous.q && !looksLikePii(next.q)) {
      track('search_submit', { query: next.q });
      track('search', { query: next.q, results });
    }
    if (next.ai && !previous.ai) {
      track('ai_search', { query: next.q, results });
    }
    if (next.category !== previous.category) {
      track('filter', { dimension: 'category', value: next.category });
    }
    if (next.shape !== previous.shape) {
      track('filter', { dimension: 'shape', value: next.shape });
    }
    if (next.price !== previous.price) {
      track('filter', { dimension: 'price', value: next.price });
    }
    if (next.sort !== previous.sort) {
      track('sort', { value: next.sort });
    }
    for (const tag of effectivePrimaryTags(next)) {
      if (!effectivePrimaryTags(previous).has(tag)) {
        track('tag_filter', { tag, groupId: engine.tagGroup.get(tag) || 'custom', layer: 'primary', selected: true });
      }
    }
    for (const tag of effectiveSecondaryTags(next)) {
      if (!effectiveSecondaryTags(previous).has(tag)) {
        track('tag_filter', { tag, groupId: engine.tagGroup.get(tag) || 'custom', layer: 'secondary', selected: true });
      }
    }
  }

  function applySearchDraft() {
    if (!searchDraft) return;
    if (!isV2 && !searchDraft.ai) parseDraftInput();
    const previous = cloneState(state);
    state = cloneState(searchDraft);
    const restart = isV2 ? JSON.stringify(previous.query) !== JSON.stringify(state.query)
      : previous.q !== state.q || previous.sort !== state.sort;
    resetTimeline({ restart });
    renderState();
    closeDialog($('cardSearch'));
    const results = filtered.length;
    if (!state.q && !hasActiveFilters(state)) {
      track('filter_clear', {});
    } else {
      trackSearchEvents(previous, state, results);
    }
  }

  function openSearch(entryPoint = 'search') {
    searchDraft = cloneState(state);
    if ($('cardFacetDialog')?.open) closeDialog($('cardFacetDialog'));
    syncDraftControlsFromState();
    $('cardAiResult').hidden = true;
    $('cardAiHint').textContent = isV2
      ? '用自然語言描述，AI 會轉成顏色、風格、圖案、工藝、質感與場合等搜尋條件。'
      : '用自然語言描述，AI 會轉成既有的篩選條件。';
    openDialog($('cardSearch'));
    track('mobile_search_open', { entryPoint });
    if (aiQuota?.resetAt && Date.now() >= Number(aiQuota.resetAt)) {
      aiQuota = null;
    }
    paintAi();
    refreshAiQuota();
    if (entryPoint === 'search') $('cardSearchQ')?.focus({preventScroll:true});
  }

  function clearAllFilters() {
    state = emptyState();
    searchDraft = null;
    resetTimeline();
    renderState();
    closeDialog($('cardSearch'));
    track('filter_clear', {});
  }

  /* ---------------------------------------------------------------- AI */

  function aiQuotaMessage() {
    if (!aiQuota) return '正在確認今日次數…';
    if (!aiQuota.available) return 'AI 搜尋目前無法使用';
    if (!aiQuota.allowed) {
      if (aiQuota.reason === 'network') return '此網路今天的 AI 搜尋次數已用完';
      if (aiQuota.reason === 'global') return '今日 AI 搜尋總量已滿';
      return '今天的 2 次 AI 搜尋已用完';
    }
    return '描述想搭配的穿著或場合。';
  }

  function paintAi() {
    const button = $('cardAiButton');
    const quota = $('cardAiQuota');
    const hint = $('cardAiHint');
    const engaged = Boolean(window.MellowEngagement?.enabled && window.MellowEngagement?.visitorId);
    const active = Boolean(engaged && aiQuota?.available && aiQuota?.allowed && !aiLoading);
    if (button) {
      button.disabled = !active;
      button.textContent = aiLoading ? 'AI 理解中…' : 'AI 幫我找';
    }
    if (quota) {
      quota.textContent = engaged
        ? aiQuota && Number.isFinite(Number(aiQuota.remaining))
          ? `今天還剩 ${Math.max(0, Number(aiQuota.remaining))}/${aiQuota.limit || 2} 次`
          : '—'
        : '僅正式商店提供';
    }
    if (hint && !aiLoading) {
      if (!engaged) hint.textContent = 'AI 搜尋只在正式商店提供。';
      else if (aiLoading) hint.textContent = 'AI 正在理解你的描述…';
      else hint.textContent = aiQuotaMessage();
    }
  }

  function scheduleAiReset(resetAt) {
    window.clearTimeout(aiResetTimer);
    const delay = Number(resetAt) - Date.now() + 1000;
    if (!Number.isFinite(delay) || delay <= 0 || delay >= 2147483000) return;
    aiResetTimer = window.setTimeout(() => {
      aiQuota = null;
      refreshAiQuota();
    }, delay);
  }

  async function refreshAiQuota() {
    const eng = window.MellowEngagement;
    if (!eng?.enabled || !eng?.visitorId) {
      aiQuota = null;
      paintAi();
      return;
    }
    try {
      const res = await fetch(
        `${apiBase()}/api/public/ai-search/quota?visitorId=${encodeURIComponent(eng.visitorId)}`,
        {
          credentials: 'include',
          headers: { 'X-Warehouse': '1' },
          cache: 'no-store',
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '無法取得 AI 搜尋次數');
      aiQuota = data;
      scheduleAiReset(data.resetAt);
      paintAi();
    } catch {
      aiQuota = { available: false, allowed: false };
      paintAi();
    }
  }

  function aiPriceRange(min, max) {
    if (min == null && max == null) return '';
    return `${min ?? 0}-${max ?? 999999}`;
  }

  function applyAiToDraft(result, usage, query) {
    if (!result) return false;
    const ai =
      engine.normalizeAiPayload({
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
      return false;
    }
    searchDraft.q = query;
    searchDraft.category = result.category || '';
    searchDraft.shape = result.shape || '';
    searchDraft.price = aiPriceRange(result.minPrice, result.maxPrice);
    searchDraft.sort = ['price-asc', 'price-desc', 'name'].includes(result.sort) ? result.sort : 'featured';
    searchDraft.primaryTags = new Set();
    searchDraft.secondaryTags = new Set();
    searchDraft.searchPrimaryTags = new Set();
    searchDraft.searchSecondaryTags = new Set();
    searchDraft.ai = ai;
    searchDraft.derived = {
      category: Boolean(searchDraft.category),
      shape: Boolean(searchDraft.shape),
      price: Boolean(searchDraft.price),
      sort: searchDraft.sort !== 'featured',
    };
    syncDraftControlsFromState();
    if (usage) {
      aiQuota = { ...usage, available: true };
      scheduleAiReset(usage.resetAt);
    }
    return true;
  }

  function applyAiToDraftV2(result, usage, query) {
    if (!result?.query) return false;
    const queryV2 = engine.normalizeQueryV2(result.query);
    if (result.applied === false || !queryV2 || !hasV2Conditions(queryV2)) return false;
    searchDraft.q = query;
    searchDraft.query = queryV2;
    searchDraft.aiInfo = {
      explanation: String(result.explanation || '').slice(0, 400),
      unresolved: Array.isArray(result.unresolved) ? result.unresolved.slice(0, 8) : [],
    };
    searchDraft.showSimilar = false;
    syncDraftControlsFromState();
    if (usage) {
      aiQuota = { ...usage, available: true };
      scheduleAiReset(usage.resetAt);
    }
    track('ai_search', { query, contractVersion: 2, results: v2SearchCount(queryV2) });
    return true;
  }

  async function runAiSearch() {
    if (aiLoading) return;
    const eng = window.MellowEngagement;
    if (!eng?.enabled || !eng?.visitorId) {
      showToast('AI 搜尋只在正式商店提供');
      return;
    }
    if (!aiQuota?.available || !aiQuota?.allowed) {
      showToast(aiQuotaMessage());
      return;
    }
    const query = String($('cardSearchQ')?.value || '').trim();
    const length = [...query].length;
    const resultEl = $('cardAiResult');
    if (length < 2) {
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = '請先輸入至少 2 個字的商品描述。';
      }
      $('cardSearchQ')?.focus();
      return;
    }
    if (length > 80) {
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = 'AI 搜尋最多 80 個字。';
      }
      return;
    }
    if (looksLikePii(query)) {
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = '請移除電話或 Email，再用款式、顏色或預算搜尋。';
      }
      return;
    }
    const submittedDraft = searchDraft;
    const signature = JSON.stringify(searchDraft);
    aiLoading = true;
    paintAi();
    track('ai_search_start', {
      query,
      quotaRemaining: Number.isFinite(Number(aiQuota?.remaining)) ? Number(aiQuota.remaining) : undefined,
    });
    let res;
    let raw = '';
    try {
      res = await fetch(`${apiBase()}/api/public/ai-search`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({ visitorId: eng.visitorId, query, ...(isV2 ? { contractVersion: 2 } : {}) }),
      });
      raw = await res.text();
    } catch {
      track('ai_search_failure', { query, errorType: 'network' });
      if (resultEl && submittedDraft === searchDraft && JSON.stringify(searchDraft) === signature) {
        resultEl.hidden = false;
        resultEl.textContent = 'AI 搜尋連線失敗，可繼續使用一般搜尋。';
      }
      aiLoading = false;
      paintAi();
      return;
    }
    let data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }
    if (data.usage) {
      aiQuota = { ...data.usage, available: true };
      scheduleAiReset(data.usage.resetAt);
    }
    if (submittedDraft !== searchDraft || !$('cardSearch').open || JSON.stringify(searchDraft) !== signature) {
      aiLoading = false;
      paintAi();
      return;
    }
    if (!res.ok) {
      track('ai_search_failure', {
        query,
        errorType: 'http',
        httpStatus: res.status,
        quotaRefunded: Boolean(data.usage?.refunded),
      });
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = data.error || 'AI 搜尋暫時無法使用，請稍後再試。';
      }
    } else if (!data.result) {
      track('ai_search_failure', { query, errorType: 'empty_result' });
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = 'AI 沒有回傳可用的搜尋條件，請換個說法試試。';
      }
    } else if (!(isV2 ? applyAiToDraftV2(data.result, data.usage, query) : applyAiToDraft(data.result, data.usage, query))) {
      track('ai_search_failure', { query, errorType: 'no_filter', quotaRefunded: false });
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = data.result.explanation || 'AI 沒有找到可對應的現有條件。';
      }
    } else {
      const previous = cloneState(state);
      state = cloneState(searchDraft);
      resetTimeline();
      renderState();
      closeDialog($('cardSearch'));
      trackSearchEvents(previous, state, filtered.length);
    }
    aiLoading = false;
    paintAi();
  }

  function bindAi() {
    $('cardAiButton')?.addEventListener('click', runAiSearch);
  }

  /* ---------------------------------------------------------------- catalog update */

  function applyCatalogUpdate(next) {
    if (!next?.version || next.version === catalog.version) return;
    if (arrivalMode && (!next.arrival?.day || !Array.isArray(next.arrival.skus))) return;
    const oldCurrent = currentSku;
    const oldIndex = timelineIndex;
    catalog = next;
    buildEngine();
    if (state.category && !catalog.filters.categories.includes(state.category)) {
      state.category = '';
      state.derived.category = false;
    }
    if (state.shape && !catalog.filters.shapes.includes(state.shape)) {
      state.shape = '';
      state.derived.shape = false;
    }
    filtered = getFiltered();
    // Rebuild from the new result set so newly published styles and updated
    // sort order are visible. Keep the current product as the scroll anchor.
    timeline = filtered.map(entry => entry.sku);
    const anchor = timeline.indexOf(oldCurrent);
    timelineIndex = anchor >= 0 ? anchor : Math.max(0, Math.min(oldIndex, timeline.length - 1));
    currentSku = timeline[timelineIndex] || '';
    detailCache.clear();
    detailPromises.clear();
    populateSearchOptions();
    computePeek();
    initialized = true;
    impressionDone = false;
    renderState();
    showToast('商品資料已更新');
  }

  function setupCatalogRevalidation() {
    if (!window.MellowCatalogClient) return;
    let pending = null;
    let retry = 0;
    function flush() {
      if (!pending || document.hidden || isAnyDialogOpen()) return;
      window.clearTimeout(retry);
      if (isBoxEntry(currentSku)) return;
      if (drag || animating) {
        retry = window.setTimeout(flush, 750);
        return;
      }
      const next = pending;
      pending = null;
      applyCatalogUpdate(next);
    }
    // Native dialog close doesn't bubble. Never discard the user's search,
    // variant choice or photo zoom in order to refresh a catalog.
    document.addEventListener('close', flush, true);
    document.addEventListener('visibilitychange', flush);
    flushCatalog = flush;
    window.MellowCatalogClient.startRevalidation({
      initialVersion: catalog.version,
      onUpdate(next) { pending = next; flush(); },
    });
  }

  /* ---------------------------------------------------------------- theme */

  function taipeiHour() {
    try {
      return Number(
        new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Taipei',
          hour: 'numeric',
          hourCycle: 'h23',
        }).format(new Date()),
      );
    } catch {
      return new Date().getHours();
    }
  }

  function effectiveTheme() {
    if (themeMode === 'light' || themeMode === 'dark') return themeMode;
    const hour = taipeiHour();
    return hour >= 18 || hour < 6 ? 'dark' : 'light';
  }

  function paintTheme() {
    const effective = effectiveTheme();
    document.documentElement.dataset.cardTheme = effective;
    document.documentElement.dataset.cardThemeSetting = themeMode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effective === 'dark' ? '#151016' : '#fff8f6');
    const icon = $('cardThemeIcon');
    const label = themeMode === 'auto' ? '自動（依台灣時間）' : themeMode === 'light' ? '白天' : '黑夜';
    if (icon) icon.textContent = themeMode === 'auto' ? '◐' : themeMode === 'light' ? '☀' : '☾';
    $('cardThemeButton')?.setAttribute('aria-label', `外觀設定，目前：${label}`);
    $('cardThemeButton')?.setAttribute('title', `外觀：${label}`);
    document.querySelectorAll('[data-card-theme-mode]').forEach((button) => {
      const selected = button.getAttribute('data-card-theme-mode') === themeMode;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
  }

  function initTheme() {
    themeMode = 'auto';
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'auto' || saved === 'light' || saved === 'dark') themeMode = saved;
    } catch {
      themeMode = 'auto';
    }
    paintTheme();
  }

  function setThemeMode(mode) {
    if (mode !== 'auto' && mode !== 'light' && mode !== 'dark') return;
    themeMode = mode;
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* 無法儲存時仍套用本次 */
    }
    paintTheme();
    closeDialog($('cardTheme'));
    showToast(
      mode === 'auto'
        ? '外觀：自動（依台灣時間）'
        : mode === 'light'
          ? '外觀：白天'
          : '外觀：黑夜',
    );
  }

  function bindTheme() {
    $('cardThemeButton')?.addEventListener('click', () => {
      paintTheme();
      openDialog($('cardTheme'));
    });
    document.querySelectorAll('[data-card-theme-mode]').forEach((button) => {
      button.addEventListener('click', () => setThemeMode(button.getAttribute('data-card-theme-mode') || 'auto'));
    });
    window.clearInterval(themeTimer);
    themeTimer = window.setInterval(() => {
      if (themeMode === 'auto' && document.visibilityState === 'visible') paintTheme();
    }, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') paintTheme();
    });
  }

  /* ---------------------------------------------------------------- init */

  function bindDialogs() {
    document.querySelectorAll('dialog').forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
      });
      dialog.addEventListener('close', () => syncImpressionTimer());
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeDialog(dialog);
      });
    });
    document.querySelectorAll('[data-card-close]').forEach((button) => {
      button.addEventListener('click', () => closeDialog(button.closest('dialog')));
    });
    document.querySelectorAll('[data-favorite-sku]').forEach((button) => {
      button.addEventListener('click', () => syncImpressionTimer());
    });
  }

  function bindChrome() {
    $('cardSearchOpen')?.addEventListener('click', () => openSearch('search'));
    $('cardFilterOpen')?.addEventListener('click', () => openSearch('filter'));
    $('cardMenuButton')?.addEventListener('click', () => openDialog($('cardMenu')));
    $('cardPrev')?.addEventListener('click', () => animateNavigate('left', 'button'));
    $('cardNextBtn')?.addEventListener('click', () => {
      if (arrivalMode && timelineIndex===timeline.length-1) return location.assign('/shop/cards/');
      animateNavigate('right', 'button');
    });
    $('cardNew')?.addEventListener('click', goNew);
    $('cardShuffle')?.addEventListener('click', () => {
      if (!exploring() || filtered.length < 2 || animating || drag || imageDrag || isBoxEntry(currentSku)) return;
      browse.activate(browse.plan(filtered, catalog.arrival?.skus, currentSku));
      resetTimeline({restart:true});
      renderState();
      announce('已換個順序，從第一款開始');
    });
    $('cardEmptySearch')?.addEventListener('click', () => openSearch('empty'));
    $('cardEmptyClear')?.addEventListener('click', clearAllFilters);
    $('cardSimilarOpen')?.addEventListener('click', openCardSimilar);
    $('cardRestockOpen')?.addEventListener('click', openCardRestock);
    $('cardRestockSubmit')?.addEventListener('click', submitCardRestock);
  }

  function updateFavoriteCount() {
    const count = library()?.favorites?.().length || 0;
    const el = document.querySelector('[data-card-favorite-count]');
    if (el) {
      el.hidden = count === 0;
      el.textContent = String(count);
    }
  }

  function syncFavoriteLabels() {
    if (!library()) return;
    document.querySelectorAll('[data-favorite-sku]').forEach((button) => {
      const sku = cleanSku(button.dataset.favoriteSku || '');
      if (!sku) return;
      const liked = Boolean(library().isFavorite?.(sku));
      button.classList.toggle('is-favorited', liked);
      button.setAttribute('aria-pressed', liked ? 'true' : 'false');
      if (button.id === 'cardFavorite') {
        button.title = liked ? '已收藏' : '收藏';
        const name = button.dataset.favoriteName || '';
        button.setAttribute('aria-label', liked ? `已收藏 ${name}`.trim() : `收藏 ${name}`.trim());
      }
      if (button.id === 'cardDetailsFavorite') {
        button.textContent = liked ? '♥' : '♡';
        const name = button.dataset.favoriteName || '';
        button.setAttribute('aria-label', liked ? `已收藏 ${name}` : `收藏 ${name}`);
      }
    });
  }

  function bindCouponState() {
    document.addEventListener('mellow:coupons', () => {
      if (!initialized) return;
      if (!isBoxEntry(currentSku) && currentProduct() && !animating && !drag && !imageDrag) {
        if (displayedCoupon !== JSON.stringify(couponForSku(currentSku) || null)) {
          const index = cardImageIndex;
          renderCard(currentProduct());
          cardImageIndex = clamp(index, 0, cardImages.length - 1);
          loadNearbyPhotos(cardImageIndex);
          resetImageTrack();
        }
      } else if (isBoxEntry(currentSku) && cardIncoming?.hidden && !drag) {
        invalidateHiddenIncoming();
        scheduleIncomingWarm();
      }
      maybeSpawnCardBox();
    });
  }

  async function init() {
    if (!window.MellowEngagement?.enabled) {
      /* 本機預覽仍可用；正式站會由 engagement 建立 visitor */
    }
    initTheme();
    if (arrivalMode) {
      $('cardApp').classList.add('is-arrival');
      $('cardArrivals').hidden = false;
      if (bootParams.get('arrival') !== catalog.arrival.day) showToast('已切換至最新一批款式');
      document.addEventListener('visibilitychange',()=>{if(!document.hidden && initialized) renderChrome();});
    }
    if (campaign) await promotions?.ready;
    buildEngine();
    readStateFromUrl();
    const activityToggle = $('cardPromotionToggle');
    const originallySelectedSku = bootParams.get('card');
    const updateToggle = () => {
      if (!activityToggle || arrivalMode) return;
      const href = new URL(location.href);
      campaign ? href.searchParams.delete('promo') : href.searchParams.set('promo','all');
      href.searchParams.delete('card');
      activityToggle.hidden = !campaign && !promotions?.state()?.items.length;
      activityToggle.textContent = campaign ? '取消活動篩選' : '只看活動款';
      activityToggle.href = href.pathname + href.search;
    };
    updateToggle();
    let refreshLater;
    const updatePrices = () => {
      clearTimeout(refreshLater);
      if (animating || drag || imageDrag || isAnyDialogOpen() || isBoxEntry(currentSku)) {
        refreshLater = setTimeout(updatePrices, 600);
        return;
      }
      updateToggle();
      const old = currentSku;
      const index = cardImageIndex;
      buildEngine();
      invalidateHiddenIncoming();
      resetTimeline({ initial: !old && !!originallySelectedSku });
      renderState();
      if (old && old===currentSku && index) {
        cardImageIndex = clamp(index,0,cardImages.length-1);
        loadNearbyPhotos(cardImageIndex);
        resetImageTrack();
      }
    };
    document.addEventListener('mellow:promotions', updatePrices);
    $('cardMenuButton')?.addEventListener('click', updateToggle);
    populateSearchOptions();
    bindCardGestures();
    bindChrome();
    bindCouponState();
    bindTheme();
    bindDialogs();
    bindDetails();
    bindGallery();
    bindQuickAdd();
    bindSearch();
    bindAi();
    bindImpressionVisibility();
    library()?.subscribe?.(() => {
      updateFavoriteCount();
      syncFavoriteLabels();
      syncImpressionTimer();
      if (cardIncoming?.hidden) {
        invalidateHiddenIncoming();
        scheduleIncomingWarm();
      }
    });
    updateFavoriteCount();
    syncFavoriteLabels();
    resetTimeline({ initial: true });
    initialized = true;
    renderState();
    Promise.resolve(window.MellowCoupons?.ready)
      .then(() => {
        if (!initialized) return;
        if (!isBoxEntry(currentSku) && currentProduct() && !animating && !drag) {
          renderCard(currentProduct());
        }
        maybeSpawnCardBox();
      })
      .catch(() => {});
    track('mobile_deck_view', {
      mode: 'card',
      filterCount: activeFilterCount(state),
      results: filtered.length,
      source: document.referrer.includes('/shop/') ? 'shop_entry' : 'direct',
    });
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.body.classList.add('motion-lite');
    }
    setupCatalogRevalidation();
  }

  init().catch((error) => {
    console.error('[Mellow 卡片] 初始化失敗', error);
    if (cardSkeleton) cardSkeleton.hidden = true;
    if (cardEmpty) {
      cardEmpty.hidden = false;
      const text = cardEmpty.querySelector('p');
      if (text) text.textContent = '商品資料暫時無法載入，請稍後重新整理。';
    }
  });
})();
