/* 商店共用搜尋引擎：純資料邏輯，不依賴 DOM。
   商品列表（/shop/）與手機卡片模式都必須用這一份 parser／filter／sort。 */
(function (global) {
  'use strict';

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

  const SORT_PATTERNS = [
    ['price-asc', /(?:價格|價錢)?(?:由低到高|低到高|由便宜到貴|便宜到貴|最便宜|低至高)/g],
    ['price-desc', /(?:價格|價錢)?(?:由高到低|高到低|由貴到便宜|貴到便宜|最貴|高至低)/g],
    ['name', /(?:依|按)?名稱(?:排序)?/g],
    ['featured', /(?:推薦|精選)(?:排序|順序)?/g],
  ];

  const splitList = (value) => {
    if (Array.isArray(value)) return value.map((item) => String(item || '').trim()).filter(Boolean);
    return String(value || '')
      .split('|')
      .map((item) => item.trim())
      .filter(Boolean);
  };

  function createEngine(options = {}) {
    const tagGroups = Array.isArray(options.tagGroups) ? options.tagGroups : [];
    const products = Array.isArray(options.products) ? options.products : [];
    const categoryOptions = [...new Set((options.categories || []).filter(Boolean).map(String))]
      .sort((a, b) => b.length - a.length);
    const shapeOptions = [...new Set((options.shapes || []).filter(Boolean).map(String))]
      .sort((a, b) => b.length - a.length);

    const tagGroup = new Map();
    for (const group of tagGroups) {
      const groupId = group.id || group.group || 'custom';
      for (const tag of group.tags || []) {
        if (tag) tagGroup.set(tag, groupId);
      }
    }

    const primaryAvailable = new Set();
    const secondaryAvailable = new Set();
    const primaryUsage = new Map();
    const secondaryUsage = new Map();
    for (const product of products) {
      for (const tag of splitList(product.primaryTags)) {
        primaryAvailable.add(tag);
        primaryUsage.set(tag, (primaryUsage.get(tag) || 0) + 1);
      }
      for (const tag of splitList(product.secondaryTags)) {
        secondaryAvailable.add(tag);
        secondaryUsage.set(tag, (secondaryUsage.get(tag) || 0) + 1);
      }
    }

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

    const conceptGroup = (tags) => {
      const groups = new Set(
        tags.map((tag) => {
          const group = tagGroup.get(tag) || 'custom';
          return group === 'occasion' ? 'style' : group;
        }),
      );
      return groups.size === 1 ? [...groups][0] : 'mixed';
    };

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

    let parsedQuerySource = null;
    let parsedQuery = null;
    const queryFor = (raw) => {
      if (raw !== parsedQuerySource) {
        parsedQuerySource = raw;
        parsedQuery = parseQuery(parseSearchConditions(raw).residual);
      }
      return parsedQuery;
    };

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

    const normalizeAiPayload = (raw) => {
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
    };

    /**
     * 把商品摘要轉成搜尋 index。searchText 應包含名稱、SKU、分類、甲型、
     * 描述與所有標籤；列表頁與卡片頁都必須用同一組文字。
     */
    const entryFrom = (input = {}) => {
      const product = input.product || input;
      const tags = splitList(input.tags ?? product.tags);
      const primaryTags = splitList(input.primaryTags ?? product.primaryTags);
      const secondaryTags = splitList(input.secondaryTags ?? product.secondaryTags);
      const shapes = splitList(
        input.shapes ??
          product.shapes ??
          product.nailShapeOptions ??
          String(product.nailShape || '').split(/[、,，/|]+/),
      );
      const searchText =
        input.searchText ??
        product.searchText ??
        [
          product.name,
          product.sku,
          product.category,
          product.nailShape,
          product.description,
          ...tags,
        ]
          .filter(Boolean)
          .join(' ');
      return {
        item: input.item ?? product,
        sku: String(input.sku ?? product.sku ?? ''),
        name: String(input.name ?? product.name ?? ''),
        text: normalizeText(searchText),
        tags: new Set(tags),
        primaryTags: new Set(primaryTags),
        secondaryTags: new Set(secondaryTags),
        price: Number(input.price ?? product.price ?? product.priceTwd ?? 0),
        category: String(input.category ?? product.category ?? ''),
        shapes,
        order: Number(input.order ?? product.order ?? 0),
      };
    };

    const matchesState = (entry, state) => {
      if (!entry || !state) return false;
      if (state.category && entry.category !== state.category) return false;
      if (state.shape && !entry.shapes.includes(state.shape)) return false;
      if (state.price) {
        const [min, max] = String(state.price).split('-').map(Number);
        if (entry.price < min || entry.price > max) return false;
      }
      if (state.ai) {
        if (state.ai.primaryGroups.some((group) => !group.some((tag) => entry.primaryTags.has(tag)))) return false;
        if (state.ai.secondaryGroups.some((group) => !group.some((tag) => entry.secondaryTags.has(tag)))) return false;
        if (state.ai.excludePrimaryGroups.some((group) => group.some((tag) => entry.primaryTags.has(tag)))) {
          return false;
        }
        if (state.ai.excludeSecondaryGroups.some((group) => group.some((tag) => entry.secondaryTags.has(tag)))) {
          return false;
        }
      } else if (state.q && !matchesQuery(entry, queryFor(state.q))) {
        return false;
      }
      const primary = new Set([...(state.primaryTags || []), ...(state.searchPrimaryTags || [])]);
      const secondary = new Set([...(state.secondaryTags || []), ...(state.searchSecondaryTags || [])]);
      if (primary.size && [...primary].some((tag) => !entry.primaryTags.has(tag))) return false;
      if (secondary.size && [...secondary].some((tag) => !entry.secondaryTags.has(tag))) return false;
      return true;
    };

    const sortEntries = (entries, sort) => {
      return entries.slice().sort((a, b) => {
        if (sort === 'price-asc') return a.price - b.price;
        if (sort === 'price-desc') return b.price - a.price;
        if (sort === 'name') return a.name.localeCompare(b.name, 'zh-Hant-TW');
        return a.order - b.order;
      });
    };

    return {
      tagGroup,
      tagAliases,
      primaryAvailable,
      secondaryAvailable,
      aliases,
      normalizeText,
      toSimplified,
      extractPrice,
      parseSearchConditions,
      parseQuery,
      matchesQuery,
      queryFor,
      normalizeAiPayload,
      entryFrom,
      matchesState,
      sortEntries,
    };
  }

  global.MellowSearchEngine = { createEngine, normalizeText, toSimplified, extractPrice };
})(globalThis);
