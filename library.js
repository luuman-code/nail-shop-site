/* 匿名甲片櫃共用：收藏、最近看過、保存搜尋。
   同一份狀態提供商品卡、商品頁與甲片櫃頁使用；localStorage 只是快速讀取與
   服務端不可用時的上次同步快照，不能拿舊快照覆蓋較新的服務端資料。 */
(function () {
  const STORAGE_KEY = 'mellow_library_v1';
  const DEFAULT_LIMITS = { recentDays: 30, recentLimit: 60, savedSearchLimit: 30 };
  const PII_PATTERNS = [
    /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/,
    /(?<!\d)(?:\+?886[-\s]?|0)?9\d{2}[-\s]?[\s-]?\d{3}[-\s]?\d{3}(?!\d)/,
    /(?<!\d)\d{9,}(?!\d)/,
  ];
  const state = {
    favorites: [],
    recent: [],
    savedSearches: [],
    favoriteCounts: {},
    serverMode: false,
    localOnly: true,
    ready: false,
    syncError: '',
    syncedAt: 0,
    limits: { ...DEFAULT_LIMITS },
  };
  const listeners = new Set();
  const pendingFavorites = new Set();
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let toastEl = null;
  let toastTimer = 0;
  let likeStatusTimer = 0;
  let fetchErrorShown = false;

  const eng = () => window.MellowEngagement;
  const cleanSku = (value) => String(value || '').trim().toUpperCase();
  const cleanTime = (value) => {
    if (Number.isFinite(Number(value)) && Number(value) > 0) return Number(value);
    const parsed = Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const cleanText = (value, max) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  const nowMs = () => Date.now();
  const apiBase = () =>
    String(
      window.MellowEngagement?.apiBase ||
        document.querySelector('meta[name="mellow-api"]')?.content ||
        'https://order.saas.cab',
    ).replace(/\/+$/, '');
  const track = (type, meta = {}) => window.MellowEngagement?.track?.(type, meta);
  const hasPii = (value) => PII_PATTERNS.some((pattern) => pattern.test(String(value || '').normalize('NFKC')));
  const cleanPrice = (value) => {
    const n = Number(value);
    return value !== '' && value != null && Number.isInteger(n) && n > 0 ? n : null;
  };

  function normalizeProduct(value) {
    if (!value || typeof value !== 'object') return null;
    const sku = cleanSku(value.sku);
    if (!sku) return null;
    return {
      sku,
      name: cleanText(value.name, 100),
      slug: cleanText(value.slug, 80),
      image: String(value.image || ''),
      priceTwd: Number.isInteger(value.priceTwd) ? value.priceTwd : null,
      category: cleanText(value.category, 40),
      status: cleanText(value.status, 20),
      availability: cleanText(value.availability, 20),
      primaryTags: Array.isArray(value.primaryTags) ? value.primaryTags.map((tag) => cleanText(tag, 30)).filter(Boolean) : [],
      secondaryTags: Array.isArray(value.secondaryTags)
        ? value.secondaryTags.map((tag) => cleanText(tag, 30)).filter(Boolean)
        : [],
      nailShapeOptions: Array.isArray(value.nailShapeOptions)
        ? value.nailShapeOptions.map((item) => cleanText(item, 30)).filter(Boolean)
        : [],
      sizeOptions: Array.isArray(value.sizeOptions)
        ? value.sizeOptions.map((item) => cleanText(item, 20)).filter(Boolean)
        : [],
    };
  }

  function normalizeFavorite(value) {
    const sku = cleanSku(value?.sku);
    if (!sku) return null;
    const product = normalizeProduct(value.product);
    return {
      sku,
      addedAt: value.addedAt || new Date().toISOString(),
      count: Math.max(0, Number(value.count) || 0),
      priceAtAdd: cleanPrice(value.priceAtAdd) ?? cleanPrice(product?.priceTwd),
      available: value.available !== false,
      status: cleanText(value.status, 20),
      product,
    };
  }

  function normalizeRecent(value) {
    const sku = cleanSku(value?.sku);
    const viewedAt = cleanTime(value?.viewedAt);
    if (!sku || !viewedAt) return null;
    return {
      sku,
      viewedAt,
      available: value.available !== false,
      status: cleanText(value.status, 20),
      product: normalizeProduct(value.product),
    };
  }

  function normalizeSavedSearch(value) {
    const id = cleanText(value?.id, 80);
    const params = cleanText(value?.params, 20000);
    if (!id || !params) return null;
    return {
      id,
      name: cleanText(value.name, 40) || '我的搜尋',
      params,
      searchType: value.searchType === 'ai' ? 'ai' : 'rule',
      filterCount: Math.max(0, Number(value.filterCount) || 0),
      createdAt: value.createdAt || '',
      updatedAt: value.updatedAt || value.createdAt || '',
    };
  }

  function recentLimitForState(list) {
    const days = Math.max(1, Number(state.limits.recentDays) || DEFAULT_LIMITS.recentDays);
    const limit = Math.max(1, Number(state.limits.recentLimit) || DEFAULT_LIMITS.recentLimit);
    const cutoff = nowMs() - days * 86400000;
    const bySku = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      const item = normalizeRecent(raw);
      if (!item || item.viewedAt < cutoff) continue;
      const previous = bySku.get(item.sku);
      if (!previous || item.viewedAt > previous.viewedAt) bySku.set(item.sku, item);
    }
    return [...bySku.values()].sort((a, b) => b.viewedAt - a.viewedAt).slice(0, limit);
  }

  function readLocal() {
    let parsed = null;
    try {
      parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch {
      parsed = null;
    }
    if (!parsed || typeof parsed !== 'object') return;
    state.favorites = (Array.isArray(parsed.favorites) ? parsed.favorites : [])
      .map(normalizeFavorite)
      .filter(Boolean)
      .sort((a, b) => cleanTime(b.addedAt) - cleanTime(a.addedAt));
    state.recent = recentLimitForState(Array.isArray(parsed.recent) ? parsed.recent : []);
    state.savedSearches = (Array.isArray(parsed.savedSearches) ? parsed.savedSearches : [])
      .map(normalizeSavedSearch)
      .filter(Boolean);
    state.favoriteCounts =
      parsed.favoriteCounts && typeof parsed.favoriteCounts === 'object' ? { ...parsed.favoriteCounts } : {};
  }

  function writeLocal() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          savedAt: new Date().toISOString(),
          favorites: state.favorites,
          recent: state.recent,
          savedSearches: state.savedSearches,
          favoriteCounts: state.favoriteCounts,
        }),
      );
    } catch {
      /* 本機 storage 不可用時仍可瀏覽與購買；只是不能用本機快取。 */
    }
  }

  function favoriteOf(sku) {
    const key = cleanSku(sku);
    return state.favorites.find((item) => item.sku === key) || null;
  }

  function favoriteCount(sku) {
    const key = cleanSku(sku);
    const entry = favoriteOf(key);
    return Math.max(0, Number(state.favoriteCounts[key] ?? entry?.count) || 0);
  }

  function paintFavoriteButtons() {
    document.querySelectorAll('[data-favorite-sku]').forEach((btn) => {
      const sku = cleanSku(btn.dataset.favoriteSku || btn.dataset.sku || '');
      if (!sku) return;
      const liked = Boolean(favoriteOf(sku));
      const count = favoriteCount(sku);
      const name = cleanText(btn.dataset.favoriteName || '', 80);
      const label = liked
        ? name
          ? `已收藏 ${name}`
          : '已收藏'
        : name
          ? `收藏 ${name}`
          : '收藏';
      btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
      btn.setAttribute('aria-label', label);
      btn.title = liked ? `已收藏${count ? `（${count}）` : ''}` : `收藏${count ? `（${count}）` : ''}`;
      btn.classList.toggle('is-favorited', liked);
      btn.disabled = pendingFavorites.has(sku) || (btn.id === 'likeProduct' && !state.ready);
      const countEl = btn.querySelector('[data-like-count]');
      if (countEl) countEl.textContent = String(count);
    });
  }

  function notify() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* 單一訂閱者失敗不影響其他 UI */
      }
    }
  }

  function showToast(message, { error = false, timeout = 2600 } = {}) {
    const text = String(message || '').trim();
    if (!text) return;
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'share-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.append(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.toggle('is-error', Boolean(error));
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl?.classList.remove('is-visible'), timeout);
  }

  function announceFavorite(button, message, error = false) {
    if (button?.id === 'likeProduct') {
      const status = document.getElementById('likeStatus');
      if (status) {
        status.textContent = message;
        status.classList.add('is-visible');
        window.clearTimeout(likeStatusTimer);
        likeStatusTimer = window.setTimeout(() => status.classList.remove('is-visible'), 3200);
        return;
      }
    }
    if (error) showToast(message, { error: true });
  }

  function apiRequest(path, { method = 'GET', body } = {}) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 9000) : 0;
    return fetch(`${apiBase()}${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'X-Warehouse': '1',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const message = [401, 403].includes(res.status)
            ? '目前無法更新資料，請重新整理頁面後再試'
            : data.error || `HTTP ${res.status}`;
          const error = new Error(message);
          error.status = res.status;
          throw error;
        }
        return data;
      })
      .finally(() => {
        if (timer) window.clearTimeout(timer);
      });
  }

  function mergeRecent(serverRecent, localRecent) {
    const map = new Map();
    for (const item of recentLimitForState(localRecent)) map.set(item.sku, item);
    for (const raw of Array.isArray(serverRecent) ? serverRecent : []) {
      const item = normalizeRecent(raw);
      if (!item) continue;
      const previous = map.get(item.sku);
      if (
        !previous ||
        item.viewedAt > previous.viewedAt ||
        (item.viewedAt === previous.viewedAt && (item.product || !previous.product))
      ) {
        map.set(item.sku, { ...item, product: item.product || previous?.product || null });
      }
    }
    return recentLimitForState([...map.values()]);
  }

  function applyServer(data) {
    state.favorites = (Array.isArray(data?.favorites) ? data.favorites : [])
      .map(normalizeFavorite)
      .filter(Boolean)
      .sort((a, b) => cleanTime(b.addedAt) - cleanTime(a.addedAt));
    state.recent = mergeRecent(data?.recent, state.recent);
    state.savedSearches = (Array.isArray(data?.savedSearches) ? data.savedSearches : [])
      .map(normalizeSavedSearch)
      .filter(Boolean);
    state.favoriteCounts =
      data?.favoriteCounts && typeof data.favoriteCounts === 'object' ? { ...data.favoriteCounts } : {};
    state.limits = {
      recentDays: Math.max(1, Number(data?.limits?.recentDays) || DEFAULT_LIMITS.recentDays),
      recentLimit: Math.max(1, Number(data?.limits?.recentLimit) || DEFAULT_LIMITS.recentLimit),
      savedSearchLimit: Math.max(1, Number(data?.limits?.savedSearchLimit) || DEFAULT_LIMITS.savedSearchLimit),
    };
    state.syncError = '';
    state.syncedAt = Date.parse(data?.serverTime || '') || Date.now();
    writeLocal();
    paintFavoriteButtons();
    notify();
  }

  async function fetchLibrary() {
    const identity = eng();
    if (!identity?.enabled || !identity?.visitorId) {
      state.serverMode = false;
      state.localOnly = true;
      notify();
      return false;
    }
    state.serverMode = true;
    state.localOnly = false;
    try {
      const data = await apiRequest(
        `/api/public/library?visitorId=${encodeURIComponent(identity.visitorId)}`,
      );
      fetchErrorShown = false;
      applyServer(data);
      return true;
    } catch (error) {
      state.syncError = [401, 403].includes(Number(error?.status)) ? 'identity' : 'read';
      if (!fetchErrorShown) {
        fetchErrorShown = true;
        showToast('目前無法更新甲片櫃，請稍後再試', { error: true });
      }
      writeLocal();
      notify();
      return false;
    }
  }

  function updateFavoriteCount(sku, liked, count, addedAt, product = null, priceAtAdd = null) {
    const key = cleanSku(sku);
    if (!key) return;
    const index = state.favorites.findIndex((item) => item.sku === key);
    if (liked) {
      const entry = index >= 0 ? state.favorites[index] : { sku: key, product: null };
      const next = {
        ...entry,
        sku: key,
        addedAt: addedAt || entry.addedAt || new Date().toISOString(),
        count: Math.max(0, Number(count) || 0),
        priceAtAdd: cleanPrice(priceAtAdd) ?? cleanPrice(entry.priceAtAdd) ?? cleanPrice(product?.priceTwd),
        available: product ? product.status === 'published' && product.availability !== 'sold_out' : entry.available !== false,
        status: product?.status || entry.status || '',
        product: product || entry.product || null,
      };
      if (index >= 0) state.favorites[index] = next;
      else state.favorites.unshift(next);
      state.favorites.sort((a, b) => cleanTime(b.addedAt) - cleanTime(a.addedAt));
    } else if (index >= 0) {
      state.favorites.splice(index, 1);
    }
    if (count != null) state.favoriteCounts[key] = Math.max(0, Number(count) || 0);
    else if (!liked) state.favoriteCounts[key] = Math.max(0, Number(state.favoriteCounts[key] || 0) - 1);
  }

  async function toggleFavorite(sku, { source = 'unknown', button = null, priceTwd = null } = {}) {
    if (!state.ready) await ready;
    const key = cleanSku(sku);
    if (!key) return { ok: false, error: '缺少商品編號' };
    if (pendingFavorites.has(key)) return { ok: false, pending: true };
    pendingFavorites.add(key);
    const beforeFavorites = state.favorites.map((item) => ({ ...item }));
    const beforeCounts = { ...state.favoriteCounts };
    const was = favoriteOf(key);
    const shouldLike = !was;
    const knownPrice = cleanPrice(priceTwd);
    const previousCount = favoriteCount(key);
    const optimisticCount = Math.max(0, previousCount + (shouldLike ? 1 : -1));
    updateFavoriteCount(
      key,
      shouldLike,
      optimisticCount,
      shouldLike ? new Date().toISOString() : null,
      was?.product || null,
      shouldLike ? knownPrice : null,
    );
    notify();
    paintFavoriteButtons();
    try {
      let result;
      if (state.localOnly) {
        result = {
          liked: shouldLike,
          count: optimisticCount,
          addedAt: shouldLike ? favoriteOf(key)?.addedAt : null,
          priceAtAdd: shouldLike ? cleanPrice(favoriteOf(key)?.priceAtAdd) ?? knownPrice : null,
          product: shouldLike ? favoriteOf(key)?.product || null : null,
        };
      } else {
        result = await apiRequest('/api/public/library/favorite', {
          method: 'POST',
          body: {
            visitorId: eng()?.visitorId || '',
            sku: key,
            action: shouldLike ? 'like' : 'unlike',
          },
        });
      }
      updateFavoriteCount(
        key,
        Boolean(result?.liked),
        result?.count,
        result?.addedAt,
        result?.product || null,
        Boolean(result?.liked) ? cleanPrice(result?.priceAtAdd) ?? knownPrice : null,
      );
      window.MellowPriceAlerts?.onFavorite?.(key);
      writeLocal();
      notify();
      paintFavoriteButtons();
      track('like', { sku: key, liked: Boolean(result?.liked), source });
      announceFavorite(
        button,
        result?.liked ? '已加入收藏，可在「甲片櫃」查看' : '已取消收藏',
      );
      return { ok: true, liked: Boolean(result?.liked) };
    } catch (error) {
      state.favorites = beforeFavorites;
      state.favoriteCounts = beforeCounts;
      if ([401, 403].includes(Number(error?.status))) state.syncError = 'identity';
      else if (!state.localOnly) state.syncError = 'write';
      writeLocal();
      notify();
      paintFavoriteButtons();
      announceFavorite(button, error?.message || '收藏失敗，請稍後再試', true);
      return { ok: false, error: error?.message || '收藏失敗' };
    } finally {
      pendingFavorites.delete(key);
      paintFavoriteButtons();
    }
  }

  function recordLocalRecent(sku) {
    const key = cleanSku(sku);
    if (!key) return;
    const previous = state.recent.find((item) => item.sku === key);
    state.recent = recentLimitForState([
      {
        sku: key,
        viewedAt: nowMs(),
        product: previous?.product || null,
        available: previous?.available !== false,
        status: previous?.status || '',
      },
      ...state.recent.filter((item) => item.sku !== key),
    ]);
    writeLocal();
    notify();
  }

  function localSanitizeSearch(raw, normalizeV2) {
    let input;
    try {
      input = new URLSearchParams(String(raw || '').replace(/^\?/, ''));
    } catch {
      throw new Error('搜尋條件格式錯誤');
    }
    const rawQ = input.get('q') || '';
    if (hasPii(rawQ)) throw new Error('搜尋條件含個人資料，請移除後再保存');
    const q = cleanText(rawQ, 80);
    if (input.get('qv') === '2') {
      const ai = input.get('ai');
      let query;
      try {
        const raw = ai ? JSON.parse(ai).query : JSON.parse(input.get('q2') || 'null');
        query = normalizeV2?.(raw);
      } catch { /* Invalid saved conditions must not be downgraded to v1. */ }
      if (!query) throw new Error('搜尋條件格式錯誤');
      if (hasPii(query.text)) throw new Error('搜尋條件含個人資料，請移除後再保存');
      if (ai) query.text = '';
      const { hard, facets, exclude } = query;
      const filterCount = [query.text, hard.categoryIds.length, hard.shapeIds.length,
        hard.priceMin != null || hard.priceMax != null, query.sort !== 'featured'].filter(Boolean).length
        + [...Object.values(facets), ...Object.values(exclude)].reduce((n, group) => n + group.tags.length, 0);
      if (!filterCount) throw new Error('目前沒有可保存的搜尋條件');
      const out = new URLSearchParams({ qv:'2' });
      if (q) out.set('q', q);
      if (ai) out.set('ai', JSON.stringify({version:2, query, explanation:'已保存的 AI 搜尋條件。'}));
      else out.set('q2', JSON.stringify(query));
      return {params:out.toString(), searchType:ai ? 'ai' : 'rule', filterCount, defaultName:q || '我的搜尋'};
    }
    const category = cleanText(input.get('category'), 40);
    const shape = cleanText(input.get('shape'), 40);
    const priceRaw = String(input.get('price') || '');
    const price = /^\d{1,6}-\d{1,6}$/.test(priceRaw) ? priceRaw : '';
    const sort = ['price-asc', 'price-desc', 'name'].includes(input.get('sort')) ? input.get('sort') : '';
    const primary = [...new Set(input.getAll('primary').map((tag) => cleanText(tag, 30)).filter(Boolean))].slice(0, 30);
    const secondary = [...new Set(input.getAll('secondary').map((tag) => cleanText(tag, 30)).filter(Boolean))].slice(0, 40);
    let ai = null;
    const aiRaw = input.get('ai') || '';
    if (aiRaw) {
      try {
        const parsed = JSON.parse(aiRaw);
        const cleanGroups = (value, maxGroups) => {
          const out = [];
          for (const group of Array.isArray(value) ? value : []) {
            const tags = [...new Set((Array.isArray(group) ? group : [group]).map((tag) => cleanText(tag, 30)).filter(Boolean))].slice(0, 6);
            if (tags.length) out.push(tags);
            if (out.length >= maxGroups) break;
          }
          return out;
        };
        const primaryGroups = cleanGroups(parsed.primaryGroups, 4);
        const secondaryGroups = cleanGroups(parsed.secondaryGroups, 6);
        const excludePrimaryGroups = cleanGroups(parsed.excludePrimaryGroups, 4);
        const excludeSecondaryGroups = cleanGroups(parsed.excludeSecondaryGroups, 6);
        if (primaryGroups.length || secondaryGroups.length || excludePrimaryGroups.length || excludeSecondaryGroups.length) {
          ai = {
            primaryGroups,
            secondaryGroups,
            excludePrimaryGroups,
            excludeSecondaryGroups,
            explanation: '已保存的 AI 搜尋條件。',
          };
        }
      } catch {
        ai = null;
      }
    }
    const out = new URLSearchParams();
    if (q) out.set('q', q);
    if (category) out.set('category', category);
    if (shape) out.set('shape', shape);
    if (price) out.set('price', price);
    if (sort) out.set('sort', sort);
    for (const tag of primary) out.append('primary', tag);
    for (const tag of secondary) out.append('secondary', tag);
    if (ai) out.set('ai', JSON.stringify(ai));
    const filterCount =
      (q ? 1 : 0) +
      (category ? 1 : 0) +
      (shape ? 1 : 0) +
      (price ? 1 : 0) +
      (sort ? 1 : 0) +
      primary.length +
      secondary.length +
      (ai ? 1 : 0);
    if (!filterCount) throw new Error('目前沒有可保存的搜尋條件');
    return {
      params: out.toString(),
      searchType: ai ? 'ai' : 'rule',
      filterCount,
      defaultName: q || category || primary[0] || secondary[0] || (ai ? 'AI 搜尋' : '我的搜尋'),
    };
  }

  function localSearchName(name, fallback) {
    const raw = cleanText(name, 80);
    if (hasPii(raw)) throw new Error('搜尋名稱含個人資料，請修改後再保存');
    return cleanText(raw, 40) || cleanText(fallback, 40) || '我的搜尋';
  }

  async function saveSearch({ name = '', params = '', normalizeV2 } = {}) {
    await ready;
    if (state.localOnly) {
      const sanitized = localSanitizeSearch(params, normalizeV2);
      const finalName = localSearchName(name, sanitized.defaultName);
      const now = new Date().toISOString();
      const savedSearch = {
        id: `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        name: finalName,
        params: sanitized.params,
        searchType: sanitized.searchType,
        filterCount: sanitized.filterCount,
        createdAt: now,
        updatedAt: now,
      };
      state.savedSearches = [savedSearch, ...state.savedSearches].slice(0, state.limits.savedSearchLimit);
      writeLocal();
      notify();
      track('saved_search_create', {
        searchType: savedSearch.searchType,
        filterCount: savedSearch.filterCount,
        savedSearchId: savedSearch.id,
      });
      return savedSearch;
    }
    const paramsRaw = String(params || '');
    const rawQ = new URLSearchParams(paramsRaw).get('q') || '';
    if (hasPii(rawQ)) throw new Error('搜尋條件含個人資料，請移除後再保存');
    const result = await apiRequest('/api/public/library/saved-searches', {
      method: 'POST',
      body: {
        action: 'create',
        visitorId: eng()?.visitorId || '',
        name,
        params: paramsRaw,
      },
    });
    state.savedSearches = (Array.isArray(result.savedSearches) ? result.savedSearches : [])
      .map(normalizeSavedSearch)
      .filter(Boolean);
    writeLocal();
    notify();
    if (result.savedSearch) {
      track('saved_search_create', {
        searchType: result.savedSearch.searchType,
        filterCount: result.savedSearch.filterCount,
        savedSearchId: result.savedSearch.id,
      });
    }
    return result.savedSearch;
  }

  async function renameSearch(id, name) {
    await ready;
    const target = state.savedSearches.find((item) => item.id === id);
    if (!target) throw new Error('找不到這筆保存的搜尋');
    if (state.localOnly) {
      const finalName = localSearchName(name, target.name);
      target.name = finalName;
      target.updatedAt = new Date().toISOString();
      writeLocal();
      notify();
      return target;
    }
    const result = await apiRequest('/api/public/library/saved-searches', {
      method: 'POST',
      body: {
        action: 'rename',
        visitorId: eng()?.visitorId || '',
        id,
        name,
      },
    });
    state.savedSearches = (Array.isArray(result.savedSearches) ? result.savedSearches : [])
      .map(normalizeSavedSearch)
      .filter(Boolean);
    writeLocal();
    notify();
    return result.savedSearch;
  }

  async function deleteSearch(id) {
    await ready;
    if (!state.savedSearches.some((item) => item.id === id)) return;
    if (state.localOnly) {
      state.savedSearches = state.savedSearches.filter((item) => item.id !== id);
      writeLocal();
      notify();
      return;
    }
    const result = await apiRequest('/api/public/library/saved-searches', {
      method: 'POST',
      body: {
        action: 'delete',
        visitorId: eng()?.visitorId || '',
        id,
      },
    });
    state.savedSearches = (Array.isArray(result.savedSearches) ? result.savedSearches : [])
      .map(normalizeSavedSearch)
      .filter(Boolean);
    writeLocal();
    notify();
  }

  async function clearRecent() {
    await ready;
    if (state.localOnly) {
      state.recent = [];
      writeLocal();
      notify();
      return;
    }
    await apiRequest('/api/public/library/recent/clear', {
      method: 'POST',
      body: { visitorId: eng()?.visitorId || '' },
    });
    state.recent = [];
    writeLocal();
    notify();
  }

  async function refresh() {
    readLocal();
    paintFavoriteButtons();
    notify();
    try {
      await ready;
    } catch {
      /* ready 不會 reject */
    }
    if (eng()?.enabled && eng()?.visitorId) {
      state.serverMode = true;
      state.localOnly = false;
      await fetchLibrary();
    } else {
      state.serverMode = false;
      state.localOnly = true;
      notify();
    }
  }

  function status() {
    return {
      serverMode: state.serverMode,
      localOnly: state.localOnly,
      ready: state.ready,
      syncError: state.syncError,
      syncedAt: state.syncedAt,
    };
  }

  const library = {
    paintFavoriteButtons,
    ready,
    refresh,
    favorites: () => state.favorites.map((item) => ({ ...item })),
    recent: () => state.recent.map((item) => ({ ...item })),
    savedSearches: () => state.savedSearches.map((item) => ({ ...item })),
    favoriteCount,
    isFavorite: (sku) => Boolean(favoriteOf(sku)),
    favoriteOf: (sku) => {
      const entry = favoriteOf(sku);
      return entry ? { ...entry } : null;
    },
    toggleFavorite,
    clearRecent,
    saveSearch,
    renameSearch,
    deleteSearch,
    recordRecent: recordLocalRecent,
    showToast,
    status,
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  window.MellowLibrary = library;

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const btn = target?.closest('[data-favorite-sku]');
    if (!btn) return;
    event.preventDefault();
    const sku = cleanSku(btn.dataset.favoriteSku || '');
    if (!sku) return;
    toggleFavorite(sku, {
      source: btn.dataset.favoriteSource || 'unknown',
      button: btn,
      priceTwd: btn.dataset.favoritePrice || null,
    });
  });

  window.addEventListener('mellow:product-detail-view', (event) => {
    const sku = cleanSku(event.detail?.sku || '');
    if (sku) recordLocalRecent(sku);
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refresh();
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    readLocal();
    paintFavoriteButtons();
    notify();
  });

  readLocal();
  paintFavoriteButtons();
  notify();

  (async () => {
    try {
      if (eng()?.ready) await eng().ready;
    } catch {
      /* 訪客識別失敗時仍可用本機資料 */
    }
    if (eng()?.enabled && eng()?.visitorId) {
      state.serverMode = true;
      state.localOnly = false;
      await fetchLibrary();
    } else {
      state.serverMode = false;
      state.localOnly = true;
      notify();
    }
    state.ready = true;
    writeLocal();
    paintFavoriteButtons();
    notify();
    resolveReady();
  })();
})();
