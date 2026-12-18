/* 商店列表：搜尋、標籤／分類／甲型／價格篩選、排序、分頁 */
(function () {
  const grid = document.getElementById('shopGrid');
  if (!grid) return;
  const track = (type, meta = {}) => window.MellowEngagement?.track?.(type, meta);

  const PAGE_SIZE = 12;
  const items = [...grid.querySelectorAll('.shop-item')];
  const total = items.length;
  const tagGroup = new Map();
  document.querySelectorAll('[data-tag][data-group]').forEach((btn) => tagGroup.set(btn.dataset.tag, btn.dataset.group));
  const primaryAvailable = new Set();
  for (const item of items) {
    for (const tag of String(item.dataset.primaryTags || '').split('|')) {
      if (tag) primaryAvailable.add(tag);
    }
  }

  /* 搜尋解析：先把簡體、全形、標點與常見同義詞整理掉，再從句子裡抓標籤。
     例如「想找適合約會的粉色貓眼」→ 約會 ＋ 粉色（裸粉／粉紅／蜜桃）＋ 貓眼。
     標籤之間是 AND；同一個概念裡的同義色是 OR；句子中的「或」可拆成 OR 子句。 */
  const S2T = new Map([
    ['红', '紅'], ['蓝', '藍'], ['绿', '綠'], ['银', '銀'], ['猫', '貓'], ['钻', '鑽'], ['宝', '寶'],
    ['贝', '貝'], ['壳', '殼'], ['气', '氣'], ['质', '質'], ['细', '細'], ['闪', '閃'], ['渐', '漸'],
    ['层', '層'], ['点', '點'], ['条', '條'], ['纹', '紋'], ['结', '結'], ['爱', '愛'], ['动', '動'],
    ['约', '約'], ['会', '會'], ['节', '節'], ['庆', '慶'], ['华', '華'], ['复', '復'], ['优', '優'],
    ['丽', '麗'], ['适', '適'], ['这', '這'], ['个', '個'], ['吗', '嗎'], ['没', '沒'], ['风', '風'],
    ['类', '類'], ['颜', '顏'], ['圣', '聖'], ['诞', '誕'], ['长', '長'], ['宽', '寬'], ['轻', '輕'],
    ['设', '設'], ['计', '計'], ['温', '溫'], ['显', '顯'], ['韩', '韓'], ['国', '國'], ['欧', '歐'],
    ['简', '簡'], ['单', '單'], ['时', '時'], ['间', '間'], ['买', '買'], ['卖', '賣'], ['价', '價'],
    ['钱', '錢'], ['与', '與'], ['为', '為'], ['于', '於'], ['后', '後'], ['发', '發'], ['头', '頭'],
    ['脸', '臉'], ['鸭', '鴨'], ['鸡', '雞'], ['鸟', '鳥'], ['鱼', '魚'], ['马', '馬'], ['赛', '賽'],
    ['樱', '櫻'], ['极', '極'], ['镜', '鏡'], ['还', '還'], ['过', '過'], ['来', '來'], ['对', '對'],
    ['说', '說'], ['么', '麼'], ['样', '樣'], ['种', '種'], ['满', '滿'], ['欢', '歡'], ['双', '雙'],
    ['边', '邊'], ['带', '帶'], ['体', '體'], ['软', '軟'], ['浅', '淺'], ['深', '深'], ['浓', '濃'],
    ['淡', '淡'], ['叠', '疊'], ['绘', '繪'], ['饰', '飾'], ['装', '裝'], ['感', '感'], ['觉', '覺'],
    ['内', '內'], ['块', '塊'], ['两', '兩'], ['只', '只'],
  ]);

  const normalizeText = (value) =>
    String(value || '')
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[\u4e00-\u9fff]/g, (ch) => S2T.get(ch) || ch)
      .replace(/[，。！？、；：,.!?;:()（）\[\]【】「」『』"'“”‘’·…—–~～/\\|+$]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const STOPWORDS = new Set(
    [
      '有', '沒有', '沒', '想', '想要', '想找', '找', '尋找', '要', '需要', '希望', '一個', '一款', '一件', '一雙',
      '款', '款式', '商品', '產品', '穿戴甲', '美甲', '指甲', '的', '和', '跟', '或', '或者', '還是', '與',
      '及', '以及', '適合', '能', '可以', '嗎', '呢', '啊', '吧', '喔', '哦', '推薦', '一下', '一些',
      '哪種', '什麼', '怎麼', '哪', '哪些', '我', '我們', '你', '妳', '她', '他', '朋友', '閨蜜', '送', '禮物',
      '這種', '那種', '這個', '那個', '風格', '類型', '樣子', '有點', '比較', '很', '最', '非常', '好看',
      '漂亮', '場合', '氛圍', '效果', '感覺', '看起來', '戴起來',
      '使用', '穿搭', '搭配', '女生', '女孩', '男生', '男友', '女友', '自己', '時間', '天氣', '季節',
      '風', '感', '色', '系', '型', '格', '顏色', '色系', '風感', '氣質感', '風格感', '日常搭配', '價格',
      '預算', '便宜', '貴', '元', '塊', 'twd', 'nt', '以下', '以內', '以上', '起', '有找', '左右',
    ].map(normalizeText),
  );

  const SYNONYMS = {
    粉色: ['裸粉', '粉紅', '蜜桃'],
    裸色: ['裸粉', '奶茶', '蜜桃'],
    淺色: ['裸粉', '白色', '藍色', '銀色', '奶茶', '蜜桃'],
    深色: ['黑色', '紫色', '藍色', '灰色', '棕色', '紅色'],
    暖色: ['裸粉', '粉紅', '蜜桃', '奶茶', '棕色', '紅色', '金色'],
    冷色: ['藍色', '紫色', '銀色', '綠色', '灰色'],
    大地色: ['棕色', '奶茶'],
    酒紅: ['紅色'],
    淺藍: ['藍色'],
    深藍: ['藍色'],
    藍紫: ['藍色', '紫色'],
    粉紫: ['粉紅', '紫色'],
    通勤: ['上班'],
    辦公室: ['上班'],
    上班族: ['上班'],
    出遊: ['旅行'],
    旅遊: ['旅行'],
    過年: ['年節'],
    新年: ['年節'],
    春節: ['年節'],
    農曆新年: ['年節'],
    結婚: ['婚禮'],
    下午茶: ['約會', '聚會'],
    節日: ['節慶'],
    波點: ['點點'],
    星點: ['星星'],
    星芒: ['星星'],
    菱格: ['格紋'],
    棋盤格: ['格紋'],
    虎紋: ['動物紋'],
    斑馬紋: ['動物紋'],
    小花: ['花朵'],
    粉: ['裸粉', '粉紅', '蜜桃'],
    紅: ['紅色'],
    藍: ['藍色'],
    綠: ['綠色'],
    銀: ['銀色'],
    金: ['金色'],
    白: ['白色'],
    黑: ['黑色'],
    灰: ['灰色'],
    黃: ['黃色'],
    棕: ['棕色'],
    紫: ['紫色'],
    咖: ['棕色'],
    星: ['星星'],
    閃: ['細閃', '亮片'],
  };

  const aliases = new Map();
  for (const tag of tagGroup.keys()) {
    const key = normalizeText(tag);
    if (key) aliases.set(key, [tag]);
  }
  for (const [key, tags] of Object.entries(SYNONYMS)) {
    const normalized = normalizeText(key);
    const known = tags.filter((tag) => tagGroup.has(tag));
    if (normalized && known.length) aliases.set(normalized, known);
  }
  const aliasList = [...aliases.entries()].sort((a, b) => b[0].length - a[0].length);

  let segmenter = null;
  try {
    segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'word' });
  } catch {
    segmenter = null;
  }
  const segmentWords = (text) => {
    if (segmenter) {
      return [...segmenter.segment(text)]
        .filter((part) => part.isWordLike)
        .map((part) => part.segment)
        .filter(Boolean);
    }
    return text.split(/\s+/).filter(Boolean);
  };

  const extractPrice = (text) => {
    const range = text.match(/(\d{2,5})\s*(?:元|塊|twd|nt)?\s*(?:-|~|到|至)\s*(\d{2,5})\s*(?:元|塊|twd|nt)?/);
    if (range) {
      return {
        rest: text.replace(range[0], ' '),
        minPrice: Math.min(Number(range[1]), Number(range[2])),
        maxPrice: Math.max(Number(range[1]), Number(range[2])),
      };
    }
    const below = text.match(/(\d{2,5})\s*(?:元|塊|twd|nt)?\s*(?:以下|以內|內|有找)/);
    if (below) return { rest: text.replace(below[0], ' '), minPrice: null, maxPrice: Number(below[1]) };
    const above = text.match(/(\d{2,5})\s*(?:元|塊|twd|nt)?\s*(?:以上|起)/);
    if (above) return { rest: text.replace(above[0], ' '), minPrice: Number(above[1]), maxPrice: null };
    return { rest: text, minPrice: null, maxPrice: null };
  };

  const conceptGroup = (tags) => {
    const groups = new Set(
      tags.map((tag) => {
        const group = tagGroup.get(tag) || 'custom';
        return group === 'occasion' ? 'style' : group;
      }),
    );
    return groups.size === 1 ? [...groups][0] : 'mixed';
  };

  const parseClause = (text, hasOr = false) => {
    const price = extractPrice(text);
    let residual = price.rest;
    let concepts = [];
    const seenConcepts = new Set();
    for (const [alias, tags] of aliasList) {
      if (!residual.includes(alias)) continue;
      const key = tags.slice().sort().join('|');
      if (!seenConcepts.has(key)) {
        concepts.push(tags);
        seenConcepts.add(key);
      }
      residual = residual.split(alias).join(' ');
    }
    const textTerms = [];
    const seenTerms = new Set();
    for (const word of segmentWords(residual)) {
      if (!word || STOPWORDS.has(word)) continue;
      if (aliases.has(word)) {
        const tags = aliases.get(word);
        const key = tags.slice().sort().join('|');
        if (!seenConcepts.has(key)) {
          concepts.push(tags);
          seenConcepts.add(key);
        }
        continue;
      }
      for (const piece of word.split(/\s+/)) {
        if (!piece || STOPWORDS.has(piece) || seenTerms.has(piece)) continue;
        seenTerms.add(piece);
        textTerms.push(piece);
      }
    }
    if (hasOr) {
      const grouped = new Map();
      const mergedConcepts = [];
      for (const tags of concepts) {
        const broad = conceptGroup(tags);
        if (broad === 'mixed') {
          mergedConcepts.push(tags);
          continue;
        }
        if (!grouped.has(broad)) {
          const bucket = [];
          grouped.set(broad, bucket);
          mergedConcepts.push(bucket);
        }
        grouped.get(broad).push(...tags);
      }
      concepts = mergedConcepts.map((tags) => [...new Set(tags)]);
    }
    return { concepts, textTerms, minPrice: price.minPrice, maxPrice: price.maxPrice };
  };

  const parseQuery = (raw) => {
    const normalized = normalizeText(raw);
    if (!normalized) return null;
    const hasOr = /(?:或者|或是|還是|或|\bor\b)/i.test(normalized);
    const clause = parseClause(
      normalized.replace(/\s*(?:或者|或是|還是|或|\bor\b)\s*/gi, ' ').trim(),
      hasOr,
    );
    return clause.concepts.length || clause.textTerms.length || clause.minPrice != null || clause.maxPrice != null
      ? [clause]
      : null;
  };

  const matchesQuery = (entry, clauses) => {
    if (!clauses) return true;
    return clauses.some((clause) => {
      if (clause.concepts.some((tags) => !tags.some((tag) => entryHasTag(entry, tag)))) return false;
      if (clause.textTerms.some((term) => !entry.text.includes(term))) return false;
      if (clause.minPrice != null && entry.price < clause.minPrice) return false;
      if (clause.maxPrice != null && entry.price > clause.maxPrice) return false;
      return true;
    });
  };

  const searchIndex = new Map(
    items.map((item) => [
      item,
      {
        text: normalizeText(item.dataset.search),
        tags: new Set(String(item.dataset.tags || '').split('|').filter(Boolean)),
        primaryTags: new Set(String(item.dataset.primaryTags || '').split('|').filter(Boolean)),
        price: Number(item.dataset.price || 0),
      },
    ]),
  );
  let parsedQuerySource = null;
  let parsedQuery = null;
  const queryFor = (raw) => {
    if (raw !== parsedQuerySource) {
      parsedQuerySource = raw;
      parsedQuery = parseQuery(raw);
    }
    return parsedQuery;
  };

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
    includeSecondaryColor: false,
    page: 1,
  };
  let lastResultCount = total;

  function tagUsesPrimaryColor(tag) {
    return (tagGroup.get(tag) || 'custom') === 'color' && !state.includeSecondaryColor && primaryAvailable.has(tag);
  }

  function entryHasTag(entry, tag) {
    return tagUsesPrimaryColor(tag) ? entry.primaryTags.has(tag) : entry.tags.has(tag);
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    state.category = params.get('category') || '';
    state.shape = params.get('shape') || '';
    state.price = params.get('price') || '';
    state.sort = params.get('sort') || 'featured';
    state.tags = new Set(params.getAll('tag').flatMap((value) => value.split('|')).filter(Boolean));
    state.includeSecondaryColor = params.get('secondary') === '1';
    state.page = Math.max(1, Number(params.get('page')) || 1);
    if (input.search) input.search.value = state.q;
    if (input.category) input.category.value = state.category;
    if (input.shape) input.shape.value = state.shape;
    if (input.price) input.price.value = state.price;
    if (input.sort) input.sort.value = state.sort;
    const includeSecondary = document.getElementById('shopIncludeSecondary');
    if (includeSecondary) includeSecondary.checked = state.includeSecondaryColor;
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
    if (state.includeSecondaryColor) params.set('secondary', '1');
    if (state.page > 1) params.set('page', String(state.page));
    // 保留行銷來源參數，讓 engagement.js 在商店頁重寫網址後仍讀得到。
    const incoming = new URLSearchParams(location.search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'fbclid', 'gclid', 'igshid', 'igsh', 'msclkid', 'ttclid']) {
      const value = incoming.get(key);
      if (value) params.set(key, value);
    }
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
    if (state.q && !matchesQuery(searchIndex.get(item), queryFor(state.q))) return false;
    if (state.tags.size) {
      const entry = searchIndex.get(item);
      const byGroup = new Map();
      for (const tag of state.tags) {
        const group = tagGroup.get(tag) || 'custom';
        if (!byGroup.has(group)) byGroup.set(group, []);
        byGroup.get(group).push(tag);
      }
      for (const tags of byGroup.values()) {
        if (!tags.some((tag) => entryHasTag(entry, tag))) return false;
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
    state.includeSecondaryColor = false;
    state.page = 1;
    if (input.search) input.search.value = '';
    if (input.category) input.category.value = '';
    if (input.shape) input.shape.value = '';
    if (input.price) input.price.value = '';
    if (input.sort) input.sort.value = 'featured';
    const includeSecondary = document.getElementById('shopIncludeSecondary');
    if (includeSecondary) includeSecondary.checked = false;
    render();
    track('filter_clear', {});
  }

  let searchTimer = 0;
  const trackSearch = () => {
    window.clearTimeout(searchTimer);
    const q = state.q.trim();
    if (!q) return;
    searchTimer = window.setTimeout(() => {
      track('search', { query: q, results: lastResultCount });
    }, 700);
  };

  input.search?.addEventListener('input', () => {
    state.q = input.search.value;
    state.page = 1;
    render();
    trackSearch();
  });
  input.category?.addEventListener('change', () => {
    state.category = input.category.value;
    state.page = 1;
    render();
    track('filter', { dimension: 'category', value: state.category });
  });
  input.shape?.addEventListener('change', () => {
    state.shape = input.shape.value;
    state.page = 1;
    render();
    track('filter', { dimension: 'shape', value: state.shape });
  });
  input.price?.addEventListener('change', () => {
    state.price = input.price.value;
    state.page = 1;
    render();
    track('filter', { dimension: 'price', value: state.price });
  });
  input.sort?.addEventListener('change', () => {
    state.sort = input.sort.value;
    state.page = 1;
    render();
    track('sort', { value: state.sort });
  });
  document.getElementById('shopIncludeSecondary')?.addEventListener('change', (event) => {
    state.includeSecondaryColor = Boolean(event.target.checked);
    state.page = 1;
    render();
    track('filter', {
      dimension: 'tag_scope',
      value: state.includeSecondaryColor ? 'include_secondary_colors' : 'primary_colors_only',
    });
  });
  document.querySelectorAll('[data-tag], [data-quick-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag || btn.dataset.quickTag;
      if (!tag) return;
      if (state.tags.has(tag)) state.tags.delete(tag);
      else state.tags.add(tag);
      state.page = 1;
      render();
      const group = tagGroup.get(tag) || 'custom';
      track('tag_filter', { tag, groupId: group, selected: state.tags.has(tag) });
    });
  });
  const tagSearch = document.getElementById('shopTagSearch');
  const tagEmpty = document.getElementById('shopTagEmpty');
  const filterTagPanel = () => {
    const query = normalizeText(tagSearch?.value || '');
    let anyVisible = false;
    document.querySelectorAll('.shop-tag-group').forEach((group) => {
      let visible = 0;
      group.querySelectorAll('[data-tag]').forEach((btn) => {
        const show = !query || normalizeText(btn.dataset.tag || '').includes(query);
        btn.hidden = !show;
        if (show) visible += 1;
      });
      group.hidden = visible === 0;
      if (visible) anyVisible = true;
    });
    if (tagEmpty) tagEmpty.hidden = !query || anyVisible;
  };
  tagSearch?.addEventListener('input', filterTagPanel);
  if (tagSearch) filterTagPanel();

  document.getElementById('shopClear')?.addEventListener('click', clearFilters);
  document.getElementById('shopEmptyClear')?.addEventListener('click', clearFilters);

  readUrl();
  render();
})();
