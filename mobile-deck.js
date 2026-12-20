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
  let aiQuota = null;
  let aiLoading = false;
  let aiResetTimer = 0;
  let impressionTimer = 0;
  let impressionSku = '';
  let impressionDone = false;
  let suppressClickUntil = 0;
  let lastSearchQuery = '';
  let catalogRevalidator = null;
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
    derived: { ...source.derived },
  });

  const effectivePrimaryTags = (source) => new Set([...source.primaryTags, ...source.searchPrimaryTags]);
  const effectiveSecondaryTags = (source) => new Set([...source.secondaryTags, ...source.searchSecondaryTags]);
  const activeFilterCount = (source) => {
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

  function buildEngine() {
    if (!catalog?.products || !catalog?.filters) return;
    const ready = catalog.products.filter((product) => product.cardReady);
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
    const params = new URLSearchParams(location.search);
    const next = emptyState();
    next.q = params.get('q') || '';
    next.category = params.get('category') || '';
    next.shape = params.get('shape') || '';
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
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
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
    const incoming = new URLSearchParams(location.search);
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
  }

  function getFiltered() {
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
    const excluded = new Set([...timeline.slice(-5), currentSku].filter(Boolean));
    peekSku = pickRandomSku(excluded);
  }

  function resetTimeline({ initial = false } = {}) {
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
      } else {
        nextCurrent = filtered[0].sku;
      }
    } else if (currentSku && filteredSkus.has(currentSku)) {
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
      const oldest = coverCache.keys().next().value;
      if (oldest === key || oldest === cardImageSku || oldest === cardIncomingSku) break;
      coverCache.delete(oldest);
    }
    return state.promise;
  }

  function prefetchNearbyCovers() {
    if (!currentSku || isBoxEntry(currentSku)) return;
    const runId = (coverPrefetchRun += 1);
    const keys = [];
    keys.push(currentSku);
    for (let index = timelineIndex + 1; index < timeline.length && keys.length < 6; index += 1) {
      if (!isBoxEntry(timeline[index])) keys.push(timeline[index]);
    }
    if (peekSku && !isBoxEntry(peekSku) && keys.length < 6) keys.push(peekSku);
    for (let index = timelineIndex - 1; index >= 0 && keys.length < 8; index -= 1) {
      if (!isBoxEntry(timeline[index])) keys.push(timeline[index]);
    }
    let position = 0;
    const run = () => {
      if (runId !== coverPrefetchRun || position >= keys.length) return;
      const sku = keys[position];
      position += 1;
      preloadCover(sku, { priority: position < 3 ? 'high' : 'low', highRes: position < 3 });
      window.setTimeout(run, position < 3 ? 0 : 80);
    };
    window.setTimeout(run, 0);
  }

  function warmGalleryAssets(detail, limit = 3) {
    const assets = (detail?.imageLarge?.length ? detail.imageLarge : detail?.images || []).slice(1, limit);
    for (const src of assets) {
      if (!src || warmedAssets.has(src)) continue;
      warmedAssets.add(src);
      if (warmedAssets.size > 48) {
        const oldest = warmedAssets.values().next().value;
        if (oldest) warmedAssets.delete(oldest);
      }
      const image = new Image();
      image.decoding = 'async';
      try {
        image.fetchPriority = 'low';
      } catch {
        /* ignore */
      }
      image.src = src;
      if (typeof image.decode === 'function') image.decode().catch(() => {});
    }
  }

  function cardImageElement(product, entry, index) {
    const attrs = {
      class: 'mcard-card__image',
      src: entry.image,
      'data-src': entry.image,
      'data-large': entry.large || '',
      alt: entry.alt || product.name,
      loading: index < 3 ? 'eager' : 'lazy',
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
    if (entry.large && entry.large !== entry.image) {
      attrs.srcset = `${entry.image} 800w, ${entry.large} 1600w`;
      attrs.sizes = '(min-width: 720px) 420px, 92vw';
    }
    return h('img', attrs);
  }

  function buildCardChildren(product, { interactive, images, imageIndex, imageCount }) {
    const sku = product.sku;
    const favorite = favoriteState(sku);
    const soldOut = product.availability === 'sold_out' || !product.sellable;
    const coupon = couponForSku(sku);
    const finalCents = coupon ? coupon.finalPriceTwdCents : Math.round(product.priceTwd * 100);
    const listCents = coupon ? coupon.listPriceTwdCents : Math.round(product.priceTwd * 100);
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
            coupon ? h('del', { class: 'mcard-price-old' }, formatPrice(listCents / 100)) : null,
          ),
          h(
            'span',
            { class: 'mcard-price-note' },
            coupon ? '已套用驚喜盒折扣' : soldOut ? '目前不可購買' : product.availabilityLabel || '',
          ),
        ),
        coupon
          ? h(
              'p',
              { class: 'mcard-coupon-line' },
              `每日驚喜盒折扣 −${formatPrice((Number(coupon.discountTwdCents) || 0) / 100)}`,
            )
          : null,
        h(
          'div',
          { class: 'mcard-card__actions' },
          h(
            'button',
            {
              class: 'btn btn--cart mcard-buybtn',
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
      `${product.name}，${formatPrice(product.priceTwd)}，${product.availabilityLabel || ''}`,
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
      if (cardEmpty) cardEmpty.hidden = false;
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
      `第 ${productPosition} / ${productTotal} 款，${product.name}，${formatPrice(product.priceTwd)}，${product.availabilityLabel || ''}`,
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
    if (newBtn) newBtn.hidden = !initialized || !filtered.length || timelineIndex >= timeline.length - 1;
    syncUrl();
  }

  function chipEntries(source) {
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
    warmGalleryAssets(detail, detail.images.length);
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
    select.replaceChildren(...values.map((value) => h('option', { value }, value)));
    if (values.length) select.value = values[0];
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
      const size = $('cardQuickSize')?.value || '';
      const shape = $('cardQuickShape')?.value || '';
      window.NailCart.add(quickProduct.sku, 1, size, shape);
      track('add_to_cart', { sku: quickProduct.sku, qty: 1, size, shape, source: 'mobile_card' });
      showToast('已加入購物車');
      closeDialog($('cardQuickAdd'));
    });
  }

  /* ---------------------------------------------------------------- details */

  async function fetchDetail(sku) {
    const key = cleanSku(sku);
    if (detailCache.has(key)) return detailCache.get(key);
    if (detailPromises.has(key)) return detailPromises.get(key);
    const promise = (async () => {
      const url = `/catalog/${encodeURIComponent(key)}.json${catalog.version ? `?v=${encodeURIComponent(catalog.version)}` : ''}`;
      const res = await fetch(url, {
        // 詳情 JSON 只跟著 catalog version 更新；不再每次 no-store 重抓、拖慢封面 hydrate。
        cache: 'force-cache',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error('商品資料暫時無法讀取');
      detailCache.set(key, data);
      return data;
    })();
    detailPromises.set(key, promise);
    try {
      return await promise;
    } finally {
      detailPromises.delete(key);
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
      img.src = current.image;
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

  function renderSearchTags() {
    if (!searchDraft) return;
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
    const chips = buildChips(searchDraft);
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
    const count = entries.filter((entry) => engine.matchesState(entry, searchDraft)).length;
    const apply = $('cardSearchApply');
    if (apply) apply.textContent = count ? `套用條件（${count} 款）` : '套用條件';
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
    if (!searchDraft.ai) {
      applyParsedConditions(searchDraft, searchDraft.q);
      applyParsedTags(searchDraft, searchDraft.q);
      syncSearchControls();
    }
  }

  function onSearchInput() {
    if (!searchDraft) return;
    searchDraft.q = $('cardSearchQ')?.value || '';
    if (searchDraft.ai) {
      searchDraft.ai = null;
      $('cardAiResult').hidden = true;
      $('cardAiHint').textContent = '用自然語言描述，AI 會轉成既有的篩選條件。';
    }
    parseDraftInput();
    renderSearchTags();
    renderSearchPreview();
  }

  function bindSearch() {
    const q = $('cardSearchQ');
    q?.addEventListener('input', onSearchInput);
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
    $('cardSearchClear')?.addEventListener('click', () => {
      searchDraft = emptyState();
      syncSearchControls();
      renderSearchTags();
      renderSearchPreview();
      $('cardAiResult').hidden = true;
      $('cardAiHint').textContent = '用自然語言描述，AI 會轉成既有的篩選條件。';
    });
    $('cardSearchForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      applySearchDraft();
    });
    $('cardSearch')?.addEventListener('close', () => syncImpressionTimer());
  }

  function trackSearchEvents(previous, next, results) {
    if (next.q && next.q !== previous.q) {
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
    if (!searchDraft.ai) parseDraftInput();
    const previous = cloneState(state);
    state = cloneState(searchDraft);
    resetTimeline();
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
    syncDraftControlsFromState();
    $('cardAiResult').hidden = true;
    $('cardAiHint').textContent = '用自然語言描述，AI 會轉成既有的篩選條件。';
    openDialog($('cardSearch'));
    track('mobile_search_open', { entryPoint });
    if (aiQuota?.resetAt && Date.now() >= Number(aiQuota.resetAt)) {
      aiQuota = null;
    }
    paintAi();
    refreshAiQuota();
    window.setTimeout(() => $('cardSearchQ')?.focus(), 80);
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
    return `AI 幫我找・今天還剩 ${Math.max(0, Number(aiQuota.remaining) || 0)}/${aiQuota.limit || 2}`;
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
          ? `${Math.max(0, Number(aiQuota.remaining))}/${aiQuota.limit || 2}`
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
        body: JSON.stringify({ visitorId: eng.visitorId, query }),
      });
      raw = await res.text();
    } catch {
      track('ai_search_failure', { query, errorType: 'network' });
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = 'AI 搜尋連線失敗，請稍後再試。';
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
    } else if (!applyAiToDraft(data.result, data.usage, query)) {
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
    const oldCurrent = currentSku;
    const oldTimeline = timeline;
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
    const valid = new Set(filtered.map((entry) => entry.sku));
    const nextTimeline = oldTimeline.filter((sku) => valid.has(sku));
    let nextIndex = 0;
    if (nextTimeline.length) {
      const oldPos = oldTimeline.indexOf(oldCurrent);
      nextIndex = oldCurrent && valid.has(oldCurrent)
        ? Math.max(0, nextTimeline.indexOf(oldCurrent))
        : Math.min(Math.max(0, oldPos), nextTimeline.length - 1);
      currentSku = nextTimeline[nextIndex];
    } else if (filtered.length) {
      currentSku = filtered[0].sku;
      nextTimeline.push(currentSku);
      nextIndex = 0;
    } else {
      currentSku = '';
    }
    timeline = nextTimeline;
    timelineIndex = nextIndex;
    detailCache.clear();
    detailPromises.clear();
    populateSearchOptions();
    computePeek();
    if (isAnyDialogOpen()) {
      closeDialog($('cardDetails'));
      closeDialog($('cardGallery'));
      if ($('cardSearch')?.open) closeDialog($('cardSearch'));
    }
    initialized = true;
    impressionDone = false;
    renderState();
    showToast('商品資料已更新');
  }

  function setupCatalogRevalidation() {
    if (!window.MellowCatalogClient) return;
    catalogRevalidator = window.MellowCatalogClient.startRevalidation({
      initialVersion: catalog.version,
      onUpdate: applyCatalogUpdate,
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
    $('cardNextBtn')?.addEventListener('click', () => animateNavigate('right', 'button'));
    $('cardNew')?.addEventListener('click', goNew);
    $('cardEmptySearch')?.addEventListener('click', () => openSearch('empty'));
    $('cardEmptyClear')?.addEventListener('click', clearAllFilters);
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
      if (!isBoxEntry(currentSku) && currentProduct() && !animating && !drag) {
        renderCard(currentProduct());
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
    buildEngine();
    readStateFromUrl();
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
