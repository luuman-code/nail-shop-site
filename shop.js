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
  const secondaryAvailable = new Set();
  const primaryUsage = new Map();
  const secondaryUsage = new Map();
  for (const item of items) {
    for (const tag of String(item.dataset.primaryTags || '').split('|')) {
      if (!tag) continue;
      primaryAvailable.add(tag);
      primaryUsage.set(tag, (primaryUsage.get(tag) || 0) + 1);
    }
    for (const tag of String(item.dataset.secondaryTags || '').split('|')) {
      if (!tag) continue;
      secondaryAvailable.add(tag);
      secondaryUsage.set(tag, (secondaryUsage.get(tag) || 0) + 1);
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
  const T2S = new Map([...S2T].map(([simplified, traditional]) => [traditional, simplified]));
  const toSimplified = (value) => [...String(value || '')].map((ch) => T2S.get(ch) || ch).join('');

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
    if (aliases.has(normalized)) continue;
    const known = tags.filter((tag) => tagGroup.has(tag));
    if (normalized && known.length) aliases.set(normalized, known);
  }
  const aliasList = [...aliases.entries()].sort((a, b) => b[0].length - a[0].length);
  const tagAliases = new Map();
  const rememberAlias = (tag, alias) => {
    if (!tag || !alias) return;
    if (!tagAliases.has(tag)) tagAliases.set(tag, new Set());
    tagAliases.get(tag).add(alias);
  };
  for (const tag of tagGroup.keys()) rememberAlias(tag, tag);
  for (const [alias, tags] of aliases) {
    for (const tag of tags) {
      rememberAlias(tag, alias);
      rememberAlias(tag, toSimplified(alias));
    }
  }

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

  /**
   * 搜尋句中的標籤要落在哪一層：
   * 顏色／風格依語意屬主要；場合、質感屬次要；細節若同時有主／次用法，
   * 保留為關鍵字比對（不自動選邊），避免默默跨層縮小或放大結果。
   */
  const searchLayerForTags = (tags) => {
    const groups = new Set(tags.map((tag) => tagGroup.get(tag) || 'custom'));
    const singleGroup = groups.size === 1 ? [...groups][0] : '';
    let primary = 0;
    let secondary = 0;
    for (const tag of tags) {
      primary += primaryUsage.get(tag) || 0;
      secondary += secondaryUsage.get(tag) || 0;
    }
    if (!primary && !secondary) return 'keyword';
    if (primary && !secondary) return 'primary';
    if (secondary && !primary) return 'secondary';
    if (singleGroup === 'color') return 'primary';
    if (singleGroup === 'style') return 'primary';
    if (singleGroup === 'finish') return 'secondary';
    if (singleGroup === 'occasion') return 'keyword';
    return 'keyword';
  };

  const searchConceptMatches = (entry, tags, layer) => {
    if (layer === 'primary') return tags.some((tag) => entry.primaryTags.has(tag));
    if (layer === 'secondary') return tags.some((tag) => entry.secondaryTags.has(tag));
    return tags.some((tag) => entry.tags.has(tag));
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
    const primaryTags = new Set();
    const secondaryTags = new Set();
    const remainingConcepts = [];
    for (const tags of concepts) {
      if (!hasOr && tags.length === 1) {
        const layer = searchLayerForTags(tags);
        if (layer === 'primary') {
          primaryTags.add(tags[0]);
          continue;
        }
        if (layer === 'secondary') {
          secondaryTags.add(tags[0]);
          continue;
        }
      }
      remainingConcepts.push(tags);
    }
    return {
      concepts: remainingConcepts,
      textTerms,
      minPrice: price.minPrice,
      maxPrice: price.maxPrice,
      primaryTags,
      secondaryTags,
    };
  };

  const parseQuery = (raw) => {
    const normalized = normalizeText(raw);
    if (!normalized) return null;
    const hasOr = /(?:或者|或是|還是|或|\bor\b)/i.test(normalized);
    const clause = parseClause(
      normalized.replace(/\s*(?:或者|或是|還是|或|\bor\b)\s*/gi, ' ').trim(),
      hasOr,
    );
    return clause.concepts.length ||
      clause.textTerms.length ||
      clause.primaryTags.size ||
      clause.secondaryTags.size ||
      clause.minPrice != null ||
      clause.maxPrice != null
      ? { clauses: [clause], primaryTags: clause.primaryTags, secondaryTags: clause.secondaryTags }
      : null;
  };

  const matchesQuery = (entry, parsed) => {
    if (!parsed) return true;
    return parsed.clauses.some((clause) => {
      if (clause.concepts.some((tags) => !searchConceptMatches(entry, tags, searchLayerForTags(tags)))) return false;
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
        secondaryTags: new Set(String(item.dataset.secondaryTags || '').split('|').filter(Boolean)),
        price: Number(item.dataset.price || 0),
      },
    ]),
  );
  let parsedQuerySource = null;
  let parsedQuery = null;
  const queryFor = (raw) => {
    if (raw !== parsedQuerySource) {
      parsedQuerySource = raw;
      parsedQuery = parseQuery(parseSearchConditions(raw).residual);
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
  const SORT_PATTERNS = [
    ['price-asc', /(?:價格|價錢)?(?:由低到高|低到高|由便宜到貴|便宜到貴|最便宜|低至高)/g],
    ['price-desc', /(?:價格|價錢)?(?:由高到低|高到低|由貴到便宜|貴到便宜|最貴|高至低)/g],
    ['name', /(?:依|按)?名稱(?:排序)?/g],
    ['featured', /(?:推薦|精選)(?:排序|順序)?/g],
  ];

  const parseSearchConditions = (raw) => {
    const normalized = normalizeText(raw);
    const extracted = extractPrice(normalized);
    let residual = extracted.rest;
    let sort = '';
    for (const [value, pattern] of SORT_PATTERNS) {
      if (pattern.test(residual)) {
        if (!sort) sort = value;
        residual = residual.replace(pattern, ' ');
      }
      pattern.lastIndex = 0;
    }
    let category = '';
    for (const option of categoryOptions) {
      const needle = normalizeText(option);
      // 同時是標籤的分類名稱（法式、貓眼、漸層）交給標籤篩選，避免把籠統風格變成硬分類。
      if (!needle || aliases.has(needle) || !residual.includes(needle)) continue;
      category = option;
      residual = residual.split(needle).join(' ');
      break;
    }
    let shape = '';
    for (const option of shapeOptions) {
      const needle = normalizeText(option);
      if (!needle || !residual.includes(needle)) continue;
      shape = option;
      residual = residual.split(needle).join(' ');
      break;
    }
    const priceMin = extracted.minPrice;
    const priceMax = extracted.maxPrice;
    const priceRange =
      priceMin != null || priceMax != null ? `${priceMin ?? 0}-${priceMax ?? 999999}` : '';
    return {
      category,
      shape,
      sort,
      priceRange,
      residual: residual.replace(/\s+/g, ' ').trim(),
    };
  };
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

  function normalizeAiPayload(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const groups = (value, available, maxGroups) => {
      const list = Array.isArray(value) ? value : [];
      const out = [];
      for (const item of list) {
        const tags = [
          ...new Set(
            (Array.isArray(item) ? item : [item])
              .map((tag) => String(tag || '').trim())
              .filter((tag) => available.has(tag)),
          ),
        ].slice(0, 6);
        if (tags.length) out.push(tags);
        if (out.length >= maxGroups) break;
      }
      return out;
    };
    const primaryGroups = groups(raw.primaryGroups, primaryAvailable, 4);
    const secondaryGroups = groups(raw.secondaryGroups, secondaryAvailable, 6);
    const excludePrimaryGroups = groups(raw.excludePrimaryGroups, primaryAvailable, 4);
    const excludeSecondaryGroups = groups(raw.excludeSecondaryGroups, secondaryAvailable, 6);
    const explanation = String(raw.explanation || '').trim().slice(0, 300);
    if (
      !primaryGroups.length &&
      !secondaryGroups.length &&
      !excludePrimaryGroups.length &&
      !excludeSecondaryGroups.length &&
      !explanation
    ) {
      return null;
    }
    return { primaryGroups, secondaryGroups, excludePrimaryGroups, excludeSecondaryGroups, explanation };
  }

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
    state.shape = params.get('shape') || '';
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
    if (state.page > 1) params.set('page', String(state.page));
    // 保留行銷來源參數，讓 engagement.js 在商店頁重寫網址後仍讀得到。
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
    if (state.ai) {
      const entry = searchIndex.get(item);
      if (
        state.ai.primaryGroups.some(
          (group) => !group.some((tag) => entry.primaryTags.has(tag)),
        )
      ) {
        return false;
      }
      if (
        state.ai.secondaryGroups.some(
          (group) => !group.some((tag) => entry.secondaryTags.has(tag)),
        )
      ) {
        return false;
      }
      if (
        state.ai.excludePrimaryGroups.some((group) =>
          group.some((tag) => entry.primaryTags.has(tag)),
        )
      ) {
        return false;
      }
      if (
        state.ai.excludeSecondaryGroups.some((group) =>
          group.some((tag) => entry.secondaryTags.has(tag)),
        )
      ) {
        return false;
      }
    } else if (state.q && !matchesQuery(searchIndex.get(item), queryFor(state.q))) {
      return false;
    }
    if (state.primaryTags.size || state.secondaryTags.size || state.searchPrimaryTags.size || state.searchSecondaryTags.size) {
      const entry = searchIndex.get(item);
      if ([...effectivePrimaryTags()].some((tag) => !entry.primaryTags.has(tag))) return false;
      if ([...effectiveSecondaryTags()].some((tag) => !entry.secondaryTags.has(tag))) return false;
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
    if (!conditions.length && !hasTags) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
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
    if (!q) return;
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
    const text = String(value || '');
    return (
      /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(text) ||
      /(?<!\d)(?:\+?886[-\s]?|0)?9\d{2}[-\s]?\d{3}[-\s]?\d{3}(?!\d)/.test(text) ||
      /(?<!\d)\d{9,}(?!\d)/.test(text)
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
