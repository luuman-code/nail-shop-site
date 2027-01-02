/* 商店共用搜尋引擎：純資料邏輯，不依賴 DOM。
   商品列表（/shop/）與手機卡片模式都必須用這一份 parser／filter／sort。 */
(function (global) {
  'use strict';

  const S2T = new Map([
    ['红', '紅'], ['蓝', '藍'], ['绿', '綠'], ['银', '銀'], ['猫', '貓'], ['钻', '鑽'], ['宝', '寶'],
    ['贝', '貝'], ['壳', '殼'], ['气', '氣'], ['质', '質'], ['细', '細'], ['闪', '閃'], ['渐', '漸'],
    ['层', '層'], ['点', '點'], ['条', '條'], ['纹', '紋'], ['结', '結'], ['爱', '愛'], ['动', '動'], ['宠','寵'],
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
    ['开','開'], ['圆', '圓'], ['椭', '橢'], ['预', '預'], ['雾', '霧'], ['办', '辦'], ['属', '屬'], ['礼', '禮'],
    ['树', '樹'], ['黄', '黃'], ['纯', '純'], ['帮', '幫'], ['内', '內'], ['块', '塊'], ['两', '兩'],
    ['开', '開'], ['无', '無'], ['号', '號'], ['码', '碼'], ['场', '場'], ['艺', '藝'], ['确', '確'],
    ['认', '認'], ['项', '項'], ['筛', '篩'], ['选', '選'], ['经', '經'], ['链', '鏈'], ['钉', '釘'],
    ['调', '調'], ['镭', '鐳'], ['灵', '靈'], ['苹', '蘋'], ['铆', '鉚'], ['键', '鍵'], ['顶', '頂'],
    ['热', '熱'], ['闺', '閨'], ['肤', '膚'], ['币', '幣'], ['须', '須'], ['乐', '樂'], ['寻', '尋'],
    ['罗','羅'], ['财','財'], ['阀','閥'], ['净','淨'], ['静','靜'], ['润','潤'], ['娇','嬌'], ['丝','絲'], ['缎','緞'], ['儿','兒'], ['盐','鹽'],
    ['臺', '台'], ['编', '編'], ['货', '貨'], ['购', '購'], ['状', '狀'], ['亲', '親'],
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

  /* ---------------------------------------------------------------- Query V2 taxonomy
     taxonomy 由頁面內嵌的 tags.json v2 提供。這裡不讀網路、不寫資料；
     查詢、AI 套用與商品 entry 都只透過這一個索引解析 ID / alias / 顏色族。 */
  function createTaxonomyIndex(raw) {
    if (!raw || !Array.isArray(raw.tags)) return null;
    const tags = raw.tags.map((tag) => ({
      ...tag,
      id: String(tag.id || ''),
      label: String(tag.label || ''),
      facet: String(tag.facet || ''),
      status: String(tag.status || 'active'),
      aliases: Array.isArray(tag.aliases) ? tag.aliases.map(String) : [],
    }));
    const byId = new Map(tags.map((tag) => [tag.id, tag]));
    const activeById = new Map(tags.filter((tag) => tag.status === 'active').map((tag) => [tag.id, tag]));
    const families = Array.isArray(raw.colorFamilies) ? raw.colorFamilies : [];
    const familyById = new Map(families.map((family) => [String(family.id || ''), family]));
    const aliases = new Map();
    const addAlias = (value, ids) => {
      const key = normalizeText(value);
      if (!key) return;
      const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
      if (!list.length) return;
      if (!aliases.has(key)) aliases.set(key, []);
      const bucket = aliases.get(key);
      for (const id of list) if (!bucket.includes(id)) bucket.push(id);
    };
    for (const tag of tags) {
      addAlias(tag.id, tag.id);
      addAlias(tag.label, tag.id);
      for (const alias of tag.aliases) addAlias(alias, tag.id);
    }
    if (Array.isArray(raw.synonyms)) {
      for (const {term, tagIds} of raw.synonyms) addAlias(term, tagIds);
    } else {
      for (const [term, ids] of Object.entries(raw.synonyms || {})) addAlias(term, ids);
    }
    for (const family of families) {
      addAlias(family.id, family.id);
      addAlias(family.label, family.id);
    }
    const resolveTagIds = (value, { families: withFamilies = true } = {}) => {
      const ids = aliases.get(normalizeText(value)) || [];
      return ids.filter((id) => {
        if (familyById.has(id)) return withFamilies;
        return activeById.has(id);
      });
    };
    const expandTagId = (id) => {
      if (familyById.has(id)) return (familyById.get(id).childIds || []).map(String);
      return activeById.has(id) ? [id] : [];
    };
    const tagFacet = (id) => {
      if (familyById.has(id)) return 'color';
      return activeById.get(id)?.facet || '';
    };
    const categories = Array.isArray(raw.categories) ? raw.categories : [];
    const categoryAliases = new Map();
    for (const category of categories) {
      categoryAliases.set(normalizeText(category.id), String(category.id));
      categoryAliases.set(normalizeText(category.label), String(category.id));
    }
    const migrations = new Map(
      (Array.isArray(raw.categoryMigrations) ? raw.categoryMigrations : []).map((row) => [
        String(row.legacyLabel || ''),
        String(row.toCategoryId || ''),
      ]),
    );
    const shapes = Array.isArray(raw.shapes) ? raw.shapes : [];
    const shapeAliases = new Map();
    for (const shape of shapes) {
      shapeAliases.set(normalizeText(shape.id), String(shape.id));
      shapeAliases.set(normalizeText(shape.label), String(shape.id));
      for (const alias of Array.isArray(shape.aliases) ? shape.aliases : []) {
        shapeAliases.set(normalizeText(alias), String(shape.id));
      }
    }
    const resolveShapeId = (value) => shapeAliases.get(normalizeText(value)) || shapeAliases.get(normalizeText(value).replace(/\s+/g, '')) || '';
    return {
      raw,
      tags,
      byId,
      activeById,
      familyById,
      aliases,
      categories,
      shapeAliases,
      resolveTagIds,
      expandTagId,
      tagFacet,
      resolveCategoryId(value) {
        const direct = categoryAliases.get(normalizeText(value));
        if (direct) return direct;
        return migrations.get(String(value || '').trim()) || '';
      },
      resolveShapeId,
      shapeIdsFrom(value) {
        const list = Array.isArray(value) ? value : String(value || '').split(/[、,，/|\\]+/);
        return [...new Set(list.map((part) => resolveShapeId(part.trim())).filter(Boolean))];
      },
    };
  }

  const QUERY_V2_FACETS = ['color', 'style', 'motif', 'technique', 'finish', 'occasion'];
  const QUERY_V2_SORTS = new Set(['featured', 'relevance', 'recommended', 'price-asc', 'price-desc', 'name']);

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
    ['price-asc', /(?:價格|價錢)?(?:由低到高|由低至高|低到高|由便宜到貴|便宜到貴|最便宜|低至高)/g],
    ['price-desc', /(?:價格|價錢)?(?:由高到低|由高至低|高到低|由貴到便宜|貴到便宜|最貴|高至低)/g],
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

  // V2 keeps free text separate from explicit controls. Compile once per phrase,
  // so restoring a link, counting a facet and searching the deck agree.
  // Virtual styles are search vocabulary, not labels stored on merchandise.
  // Each route requires ALL groups; within a group, ANY of the listed tags.
  // Primary groups use the approved main colours. Boosts never qualify a style.
  const soft = '裸粉|奶白|粉紅|蜜桃|奶茶|白色|粉紫';
  const cool = '銀色|冰藍|灰藍|灰色|藍紫色|奶白|白色';
  const dark = '黑色|酒紅|深海藍|紫色';
  const bold = '哥德風|十字架|豹紋|鉚釘|火焰|卡通|小動物|兔子|小熊|貓爪';
  const contrast = '黑色|酒紅|紅色|湖水藍|萊姆綠|藍色|綠色|黃色|橘紅|多色';
  const loud = bold+'|鏈條|寶石|水鑽|蝴蝶結|華麗|混搭|多色|立體|亮片';
  const styleRules = [
    {label:'韓系', group:'清透日常', aliases:['韓風','韓式','韓國風','韓妞','韓國美甲','k-nails','韓國','韓系美甲'],
      note:'柔和底色，搭配水光、漸層或細緻小飾品', avoid:bold+'|'+contrast+'|海洋風|格紋|混搭|華麗',
      routes:[
        {primary:soft+'|冰藍|灰藍', all:['果凍|透明|極光|貓眼|漸層|暈染','清新|氣質|甜美|優雅|純色']},
        {primary:soft, all:['蝴蝶結|珍珠|愛心','法式|珠光|果凍|漸層','甜美|氣質|優雅']}
      ], prefer:'果凍|漸層|極光|甜美|珍珠|貓眼|裸粉|粉紅'},
    {label:'千金風', group:'精緻甜美', aliases:['千金','財閥千金','富家千金','財閥風','名媛風','大小姐風','富家女風'],
      note:'氣質底色配珍珠、鑽飾或寶石', avoid:bold+'|甜酷|混搭|跳色',
      routes:[{primary:soft+'|香檳色|銀色|冰藍|酒紅',all:['珍珠|水鑽|寶石','華麗|優雅|氣質','珍珠|寶石|蝴蝶結|法式|婚禮|華麗']}],
      prefer:'珍珠|水鑽|寶石|華麗|蝴蝶結|優雅|婚禮'},
    {label:'克羅心', group:'個性潮流', aliases:['克羅心風','克洛心','chrome hearts','chromehearts','chrome-hearts','十字銀飾風'],
      note:'十字架搭配銀飾、金屬或暗黑細節', routes:[
        {all:['十字架','銀色|金屬|鉚釘|鏈條|鏡面','個性|哥德風|甜酷|Y2K|金屬|鏈條']},
        {all:['十字架','黑色','哥德風']}
      ], prefer:'金屬|鉚釘|鏈條|銀色|鏡面|黑色'},
    {label:'日系', group:'清透日常', aliases:['日系風','日式','日雜風'],
      note:'清淡色調，手繪花卉或柔霧暈染', avoid:bold,
      routes:[{primary:soft+'|灰藍|冰藍|紫色',all:['手繪|花朵|暈染','清新|甜美|氣質|優雅','花朵|暈染|珍珠|金箔']}],
      prefer:'花朵|手繪|暈染|清新|金箔'},
    {label:'白開水', group:'清透日常', aliases:['白開水風','涼白開','涼白開水','原生感','裸透','裸透感','偽素顏','素顏甲','清水甲','clean girl','cleangirl','肥皂甲','soap nails'],
      note:'裸粉、柔白與水潤微光，少裝飾', avoid:loud+'|'+contrast+'|星星|格紋|字母|冰藍|花朵|斑點|點點|條紋|愛心|跳色|雪花|貓眼|暈染|金色|銀色|香檳色|細閃',
      routes:[{primary:'裸粉|奶白|白色|蜜桃',all:['透明|果凍|亮面|珠光|極光','純色|氣質|清新|優雅|日常']}],
      prefer:'透明|果凍|純色|清新|亮面'},
    {label:'老錢風', group:'清透日常', aliases:['老錢','靜奢風','靜奢','低調奢華','old money','oldmoney'],
      note:'經典單色或法式線條，低調少裝飾', avoid:loud+'|星星|花朵|格紋|愛心|斑點|跳色|冰藍|湖水藍',
      routes:[{primary:soft+'|酒紅|棕色|黑色|紅色|灰色',all:['純色|法式|上班','氣質|優雅|上班|純色']}],
      prefer:'純色|法式|優雅|酒紅|奶茶'},
    {label:'芭蕾風', group:'精緻甜美', aliases:['芭蕾風格','芭蕾舞風','芭蕾少女','芭蕾公主','緞帶風','芭蕾感','balletcore','ballet core','coquette'],
      note:'柔粉或奶白底配蝴蝶結，偏緞帶感', avoid:bold+'|黑色|甜酷',
      routes:[{primary:soft,all:['蝴蝶結','珍珠|法式|珠光|漸層|果凍|甜美|優雅']}],prefer:'珍珠|奶白|粉紅|蝴蝶結|珠光'},
    {label:'小香風', group:'精緻甜美', aliases:['小香','小香系','香奈兒風','名媛小香風','粗花呢風'],
      note:'格紋或黑白撞色，配珍珠、蝴蝶結', avoid:bold+'|跳色|多色',
      routes:[
        {all:['格紋','蝴蝶結|珍珠|金色|水鑽','黑色|白色|奶白|裸粉|奶茶|粉紅']},
        {all:['黑色','白色|奶白','蝴蝶結|珍珠','氣質|優雅|華麗']}
      ],prefer:'格紋|珍珠|蝴蝶結|優雅'},
    {label:'公主風', group:'精緻甜美', aliases:['公主系','公主感','公主款','甜公主','公主甲','公主'],
      note:'粉嫩甜美底色配蝴蝶結、愛心或寶石',avoid:bold+'|甜酷|黑色|格紋|多色',
      routes:[{primary:'粉紅|裸粉|粉紫|紫色|奶白|蜜桃',all:['甜美|華麗','蝴蝶結|愛心|寶石','水鑽|珍珠|立體|寶石']}],
      prefer:'蝴蝶結|粉紅|愛心|珍珠|寶石|華麗'},
    {label:'仙女風', group:'精緻甜美', aliases:['小仙女','仙女','仙氣','仙氣風','仙女系','夢幻風','精靈風'],
      note:'淺色微光，配蝴蝶、花朵或星光',avoid:bold+'|甜酷|黑色|卡通|萊姆綠',
      routes:[{primary:soft+'|冰藍|紫色|藍紫色',all:['蝴蝶|花朵|星星|雪花','極光|珠光|細閃|透明','漸層|極光|暈染|蝴蝶|珍珠|清新']}],
      prefer:'極光|蝴蝶|珠光|漸層|冰藍'},
    {label:'甜酷風', group:'個性潮流', aliases:['甜酷系','甜辣風','甜辣','酷甜','甜酷女孩','可甜可酷','甜酷感'],
      note:'愛心、蝴蝶結或粉色，混搭黑銀與金屬',routes:[
        {all:['甜酷','蝴蝶結|愛心|裸粉|粉紅|甜美|星星|可愛']},
        {all:['蝴蝶結|愛心|粉紅','黑色|金屬|鉚釘|鏈條|十字架','個性|Y2K|銀色|哥德風']}
      ],prefer:'甜酷|黑色|蝴蝶結|金屬|愛心|銀色'},
    {label:'Y2K風', group:'個性潮流', aliases:['千禧風','千禧辣妹','千禧年','y2k辣妹','y2k風格','千禧感'],
      note:'銀色亮面、跳色和星星等千禧元素',routes:[
        {all:['Y2K']},
        {all:['甜酷|個性|跳色','鏡面|銀色|金屬','星星|鉚釘|鏈條|愛心|火焰']}
      ],prefer:'Y2K|銀色|鏡面|星星|跳色'},
    {label:'暗黑風', group:'個性潮流', aliases:['暗黑','黑暗風','暗黑系','暗黑哥德','暗黑哥特','哥特','哥特風','goth','gothic','黑暗系'],
      note:'深色主調，配十字、鏈條或哥德元素',routes:[
        {primary:dark+'|灰色',all:['哥德風|十字架|鏈條|鉚釘|火焰','黑色|哥德風|個性|金屬']}
      ],prefer:'哥德風|黑色|酒紅|十字架|鉚釘'},
    {label:'辣妹風', group:'個性潮流', aliases:['辣妹','酷辣風','酷辣','辣妹款','歐美辣妹','美式辣妹','辣妹感'],
      note:'高對比深色、豹紋或金屬鉚釘', routes:[
        {all:['個性|甜酷|Y2K|哥德風','黑色|酒紅|紅色|銀色','豹紋|金屬|鏡面|鉚釘|火焰|鏈條']},
        {all:['豹紋','棕色|黑色|酒紅|粉紅']}
      ],prefer:'豹紋|鉚釘|火焰|黑色|金屬|甜酷'},
    {label:'多巴胺', group:'個性潮流', aliases:['多巴胺風','多巴胺色','多巴胺色系','彩虹風','dopamine'],
      note:'明亮跳色，至少兩個彩色元素', avoid:'哥德風|黑色|酒紅|棕色|灰色',
      routes:[{all:['跳色|多色|混搭','黃色|奶油黃|綠色|萊姆綠|橘紅|紅色|粉紅|藍色','紫色|冰藍|蜜桃|湖水藍|粉紫|藍紫色|藍綠色']},
        {all:['跳色|多色|混搭','黃色|奶油黃|綠色|萊姆綠|橘紅','紅色|粉紅|藍色']}],prefer:'跳色|多色|黃色|綠色|藍色|粉紅'},
    {label:'清冷風', group:'光澤色調', aliases:['清冷','清冷感','清冷系','冷淡風','冷淡感','冷感風','冰美人'],
      note:'灰藍、冰藍或銀灰，配冷調光澤',avoid:bold+'|卡通|紅色|粉紅|愛心|可愛',
      routes:[{primary:'灰色|灰藍|冰藍|銀色|藍紫色',all:['貓眼|鏡面|金屬|極光|珠光|漸層|細閃','氣質|清新|優雅|純色|透明|霧面']}],
      prefer:'灰藍|冰藍|灰色|鏡面|貓眼|極光'},
    {label:'冰透感', group:'光澤色調', aliases:['冰透','冰透風','玻璃感','玻璃甲','玻璃美甲','果凍感','水光感','水光','水潤感','糖漿甲','冰塊甲','syrup nails'],
      note:'果凍、透明質感或極光漸層',avoid:bold+'|黑色|酒紅',
      routes:[{all:['果凍|透明','亮面|極光|漸層|珠光|清新|氣質|貓眼']},{primary:cool+'|裸粉',all:['極光','漸層|珠光|貓眼']}],
      prefer:'透明|果凍|極光|亮面|冰藍'},
    {label:'水光貓眼', group:'光澤色調', aliases:['冰透貓眼','玻璃珠貓眼','玻璃珠','玻璃貓眼','冰貓眼','水光貓眼甲'],
      note:'貓眼磁光配水潤亮面或珠光',avoid:bold+'|卡通',
      routes:[{all:['貓眼','亮面|透明|果凍|珠光|極光|漸層']}],prefer:'果凍|透明|極光|珠光|漸層|貓眼'},
    {label:'美拉德風', group:'光澤色調', aliases:['美拉德色','美拉德色系','焦糖風','摩卡慕斯','摩卡慕斯風','焦糖棕','摩卡風','奶茶風','奶茶系','maillard'],
      note:'棕色、奶茶與暖金色調的層次搭配',avoid:'哥德風|冰藍|藍色|卡通',
      routes:[{all:['美拉德']},{primary:'棕色|奶茶|大地色|琥珀',all:['奶茶|棕色|琥珀','秋冬|復古|格紋|豹紋|金色|奶白|暈染|香檳色']}],
      prefer:'美拉德|奶茶|棕色|琥珀|秋冬'},
    {label:'糖霜感', group:'光澤色調', aliases:['糖霜','糖霜甲','糖霜甜甜圈','甜甜圈美甲','海莉甲','海莉美甲','glazed donut','glazed donut nails'],
      note:'裸粉、奶茶或柔白底，覆一層珍珠光',avoid:loud+'|'+contrast+'|點點|愛心|星星|格紋|冰藍|花朵|貓眼|雪花',
      routes:[{primary:'裸粉|奶茶|奶白|白色|蜜桃',all:['珠光|鏡面|極光']}],prefer:'珠光|極光|純色|鏡面'},
    {label:'萌系小動物',group:'精緻甜美',aliases:['萌系動物','萌寵風','小動物風','萌寵美甲','動物萌系'],note:'小熊、兔子或貓爪，搭配手繪與立體小物',
      routes:[{all:['小動物|小熊|兔子|貓爪','可愛|卡通|甜美|手繪|立體']}],avoid:'哥德風|鉚釘|火焰',prefer:'小動物|兔子|小熊|貓爪|可愛|手繪'},
    {label:'波點混搭',group:'個性潮流',aliases:['波點混搭風','撞色波點','彩色波點','圓點混搭','混搭波點'],note:'圓點搭配多色、跳色或混搭設計',
      routes:[{all:['點點','多色|混搭|跳色','甜美|可愛|日常|清新|手繪']}],avoid:'十字架|哥德風|聖誕樹|小動物|兔子|小熊|貓爪|花朵|格紋|豹紋',prefer:'點點|跳色|多色|混搭|手繪'},
    {label:'星光細閃',group:'光澤色調',aliases:['星光細閃風','星芒細閃','星點微光','微閃星光','細閃星星'],note:'星星搭配細閃或珠光，整體輕盈',
      routes:[{all:['星星','細閃|珠光','日常|甜美|氣質|清新|優雅']}],avoid:'哥德風|十字架|卡通|小動物|小熊|兔子|貓爪|花朵|聖誕樹|豹紋|格紋|多色|混搭|跳色|立體',prefer:'星星|細閃|珠光|氣質'},
    {label:'人魚姬', group:'光澤色調', aliases:['人魚風','人魚姬風','美人魚','人魚','人魚姬色','mermaidcore'],
      note:'藍紫、冰透光澤配珍珠與海洋元素',avoid:bold+'|黑色',
      routes:[{all:['貝殼|海星|海洋風','藍色|冰藍|珍珠|珠光|湖水藍|貝殼']},{primary:'冰藍|藍色|藍紫色|粉紫|紫色|湖水藍',all:['珍珠|極光|珠光','漸層|水滴|貝殼|暈染|極光']}],
      prefer:'貝殼|海洋風|珍珠|極光|漸層|冰藍'}
  ];
  // Only approved additions from this environment. A rejected proposal never reaches the browser.
  for (const rule of global.MellowStylePatch?.rules || []) {
    styleRules.push({...rule, aliases:[...rule.aliases]});
  }
  for (const {target,label} of global.MellowStylePatch?.aliases || []) {
    const destination = styleRules.find(rule => rule.label === target);
    if (destination && !destination.aliases.includes(label)) destination.aliases.push(label);
  }
  function matchingRoute(rule,hit,primary) {
    if (!rule || rule.avoid.some(hit)) return null;
    return rule.routes.find(row => (!row.primary || row.primary.some(primary)) && row.all.every(g=>g.some(hit)));
  }
  function explainStyles(primaryLabels,allLabels,rules=styleRules) {
    const p=new Set(primaryLabels), t=new Set([...allLabels,...p]);
    const split=words=>words ? words.split('|') : [];
    return rules.flatMap(r=>{
      const row=matchingRoute({avoid:split(r.avoid), routes:r.routes.map(a=>({
        primary:a.primary ? split(a.primary) : null, all:a.all.map(split)
      }))}, v=>t.has(v), v=>p.has(v));
      return row ? [{label:r.label, evidence:[...new Set([...(row.primary||[]).filter(v=>p.has(v)), ...row.all.flat().filter(v=>t.has(v))])]}] : [];
    });
  }
  const styleWords = styleRules.flatMap(rule => [rule.label, ...rule.aliases].map(word => [normalizeText(word),rule]));
  // Only upgrade plain keyword links. Explicit older tag and AI links keep their contract.
  function isStyleLink(params) {
    if (params.has('qv') || ['ai','primary','secondary','category','price','shape','sort','tag'].some(k=>params.has(k))) return false;
    const text = normalizeText(params.get('q'));
    return text && styleWords.some(([key]) => text.includes(key));
  }

  function styleMatcher(taxonomy) {
    const ids = new Map([...taxonomy?.activeById.values() || []].map(tag => [tag.label,tag.id]));
    const group = labels => labels ? labels.split('|').map(k=>ids.get(k)).filter(Boolean) : [];
    const rules = new Map(styleRules.map(r=>[r.label,{
      avoid:group(r.avoid), prefer:group(r.prefer),
      routes:r.routes.map(row=>({primary:row.primary ? group(row.primary) : null, all:row.all.map(group)}))
    }]));
    // Membership is independent of prices, active campaigns and customer filters.
    const cache = new WeakMap();
    return (entry,label) => {
      if (!entry.profileApproved) return 0;
      let memo = cache.get(entry);
      if (!memo) {
        memo = {scores:new Map(),tags:new Set(entry.profileItems.map(i=>i.tagId))};
        cache.set(entry,memo);
      }
      if (memo.scores.has(label)) return memo.scores.get(label);
      const rule = rules.get(label);
      const hit = id=>memo.tags.has(id);
      const primary = id=>entry.primaryIds.has(id);
      const qualifies = matchingRoute(rule,hit,primary);
      const score = qualifies ? rule.prefer.reduce((n,id)=>n+(primary(id)?3:hit(id)?2:0),1) : 0;
      memo.scores.set(label,score);
      return score;
    };
  }

  function createPhraseParser(taxonomy, products) {
    if (!taxonomy) return () => null;
    const words = new Map();
    const remember = (word, token) => {
      const key = normalizeText(word);
      if (key) words.set(key, { ...token, key });
    };
    const names = new Set(products.map((row) => normalizeText(row.name)).filter(Boolean));
    for (const [key, ids] of taxonomy.aliases) {
      if (taxonomy.activeById.has(key) || taxonomy.familyById.has(key)) continue;
      const tags = [...new Set(ids.flatMap(taxonomy.expandTagId))];
      if (tags.length) remember(key, { kind: 'tag', ids: tags });
    }
    // Exact labels and their declared aliases take priority over broad synonyms.
    for (const tag of taxonomy.activeById.values()) {
      for (const key of [tag.label, ...tag.aliases]) remember(key, { kind: 'tag', ids: [tag.id], term:normalizeText(tag.label) });
    }
    for (const [key, label] of Object.entries({
      鑽: '水鑽', 鑽石: '水鑽', 鑽飾: '水鑽', 貼鑽: '水鑽', 帶鑽: '水鑽', 花花: '花朵', 花卉: '花朵',
      圓點: '點點', 波卡圓點: '點點', 格子: '格紋', 磁吸: '貓眼', 貓眼膠: '貓眼',
      法式邊: '法式', 啞光: '霧面', 霧感: '霧面', 婚宴: '婚禮', 辦公: '上班',
      通勤款: '上班', 甜妹: '甜美', 裸膚: '裸色', 咖啡: '棕色', 粉紅色: '粉紅',
      素色: '純色', 辦公室: '上班', 大紅色: '紅色', 大紅: '紅色',
      顯白: '', 顯瘦: '', 金魚: '', 玫瑰金: '', 腮紅: '',
    })) {
      const target = words.get(label);
      if (target) remember(key, target);
      else if (!label && !words.has(key)) remember(key, { kind: 'word' });
    }
    const shapes = (taxonomy.raw.shapes || []).filter(row => row.status !== 'deprecated' && row.id !== 'shape-unknown');
    const shapeGroup = (labels, test) => {
      const ids = shapes.filter(s => test.test(s.label)).map(s => s.id);
      if (ids.length) for (const label of labels) remember(label, { kind: 'shape', ids });
    };
    shapeGroup(['短甲', '短款', '短版', '短指甲', '短的', '短版甲', '小短甲', '短一點', '短'], /短|豆豆/);
    shapeGroup(['長甲', '長款', '長版', '長一點', '太長', '長'], /長/);
    shapeGroup(['中長度', '中款', '中甲'], /中/);
    shapeGroup(['方甲', '方形', '方型'], /方/);
    shapeGroup(['短方', '短方甲'], /短方/);
    shapeGroup(['短方圓', '短方圓甲', '方圓', '方圓甲', '方圓短'], /方圓/);
    shapeGroup(['中方', '中方甲'], /中方/);
    shapeGroup(['豆豆', '豆豆款'], /豆豆/);
    shapeGroup(['橢圓', '橢圓形', '橢圓甲'], /橢圓/);
    shapeGroup(['圓甲', '圓形'], /圓|豆豆/);
    shapeGroup(['梯形', '梯型', '梯形甲', '芭蕾甲型'], /梯|T|芭蕾/);
    shapeGroup(['T型','T形','T型甲','T形甲'], /T/);
    shapeGroup(['水滴形','水滴甲','水滴型'], /水滴/);
    shapeGroup(['細尖','細尖甲'], /細狗尖|細長尖/);
    shapeGroup(['芭蕾','芭蕾甲'], /芭蕾/);
    shapeGroup(['尖甲', '尖形'], /尖/);
    shapeGroup(['杏仁', '杏仁形'], /杏仁/);
    for (const shape of shapes) {
      for (const label of [shape.label, ...(shape.aliases || [])]) {
        remember(label, { kind: 'shape', ids: [shape.id] });
        if (label.includes('T')) remember(label.replace('T',' T'), {kind:'shape',ids:[shape.id]});
        if (!label.endsWith('甲')) remember(label+'甲', { kind: 'shape', ids: [shape.id] });
      }
    }
    for (const size of ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL']) {
      for (const suffix of ['', '號', '碼']) remember(size + suffix, { kind: 'size', size, label:size+'號' });
    }
    // Keep 花朵 (a decoration) distinct from 太花俏 (a style preference).
    const ornate = words.get('華麗');
    if (ornate) {
      for (const key of ['太花', '太花俏', '太花哨', '花俏', '花哨']) remember(key, { ...ornate, label:'華麗' });
    }
    // A degree word between 不要 and the noun must never consume the negation.
    // The longest matches (e.g. 不喜歡, 太長, 太花) still take precedence.
    for (const key of ['想買', '購買', '買', '喜歡', '長度', '形狀', '太多', '太過', '太', '過於']) {
      if (!words.has(key)) remember(key, { kind:'skip' });
    }
    for (const key of [...STOPWORDS, '請問', '請幫我', '幫我', '幫忙', '請', '想看', '可不可以', '有沒有', '就是', '也', '有無', '造型', '系列', '甲片', '穿戴美甲', '甲型', '色調', '穿戴', '能戴', '戴', '尺寸', '尺碼', '碼數', '號碼', '編號', 'sku', '貨號', '手工', '手作', '純手工', '還有', '兩種', '都', '之間', '價錢', '在', '偏', '大概']) {
      if (key === '日常搭配' || key === '氣質感') continue;
      if (!words.has(key)) remember(key, { kind: 'skip' });
    }
    for (const key of ['跟', '和', '與', '及', '以及', '也']) remember(key, { kind:'and' });
    for (const key of ['或','或是','或者','還是','or']) remember(key, { kind: 'or' });
    for (const key of ['不要','不想要','不喜歡','不含','不帶','排除','避免','沒有','無','去掉','不想','不需要','不加','不要有']) remember(key, { kind: 'not' });
    for (const [word,rule] of styleWords) {
      remember(word, {kind:'style',label:rule.label});
    }
    const lookup = new Map();
    for (const token of [...words.values()].sort((a,b)=>b.key.length-a.key.length)) {
      if (!lookup.has(token.key[0])) lookup.set(token.key[0], []);
      lookup.get(token.key[0]).push(token);
    }
    const tokenize = (text) => {
      const result = [];
      let unknown = '';
      const flush = () => {
        if (unknown) result.push({ kind: 'word', key: unknown });
        unknown = '';
      };
      for (let i=0;i<text.length;) {
        if (/\s/.test(text[i])) { flush(); i++; continue; }
        const token = lookup.get(text[i])?.find(t => {
          if (!text.startsWith(t.key, i)) return false;
          if (t.kind !== 'size' && t.key !== 'or') return true;
          return !/[a-z0-9]/.test(text[i-1] || '') && !/[a-z0-9]/.test(text[i+t.key.length] || '');
        });
        if (token) {
          flush();
          if (token.kind !== 'skip') result.push(token);
          i += token.key.length;
        } else unknown += text[i++];
      }
      flush();
      return result;
    };
    let lastText, lastPlan;
    return (raw) => {
      if (raw === lastText) return lastPlan;
      const full = normalizeText(raw);
      const plan = { groups: [], exclude: [], prices: [], sort: '', sku: '', name: '', labels: [] };
      lastText = raw;
      lastPlan = plan;
      if (!full) return plan;
      if (names.has(full)) { plan.name = full; return plan; }
      const source = String(raw).normalize('NFKC').replace(/#(?=[^\s\d#])/g, ' ').replace(/[~～–—〜]/g, '-').replace(/[、/]/g, ' 或 ');
      const currency = /(?:nt\s*\$|ntd|nt(?=\s*\d)|twd|新?[台臺]幣|\$)/gi;
      let text = normalizeText(source.replace(currency, ' '))
        .replace(/預算\s*(?:大概|大約|約|是|在)\s*(?=[\d一二兩三四五六七八九])/g, '預算');
      // A Taiwanese conversational amount such as 兩百五 means 250, not 205.
      const digit = ch => ch === '兩' ? 2 : '零一二三四五六七八九'.indexOf(ch);
      const chineseAmount = /^[一二兩三四五六七八九]百/.test(text);
      text = text.replace(/([一二兩三四五六七八九])百(?:零([一二三四五六七八九])|([一二三四五六七八九])?十([一二三四五六七八九])?|([一二三四五六七八九]))?(?=\s*(?:元|塊|以|內|有找|左右|上下|到|至|-|$))/g,
        (match, h, units, tens, ones, shorthand) => {
          const hundreds = digit(h)*100;
          if (units) return String(hundreds + digit(units));
          if (shorthand) return String(hundreds + digit(shorthand)*10);
          if (match.includes('十')) return String(hundreds + digit(tens || '一')*10 + digit(ones || '零'));
          return String(hundreds);
        });
      if (chineseAmount && /^\d+$/.test(text)) text += '元';
      if (/^\d{1,6}\s*號$/.test(text)) text = text.replace(/\s*號$/, '');
      text = text.replace(/(?:\bns|\bsku|編號|貨號|#)[\s_#-]*(\d{1,6})\b/i, (_, n) => {
        plan.sku = 'ns-' + n.padStart(3,'0');
        plan.labels.push(plan.sku.toUpperCase());
        return ' ';
      });
      if (currency.test(source)) text = text.replace(/(^|\s)(\d{1,6})(?=\s|$)/g, '$1$2元');
      if (/^\d{1,6}$/.test(text.trim()) && !plan.sku) {
        plan.sku = 'ns-' + text.trim().padStart(3,'0');
        plan.labels.push(plan.sku.toUpperCase());
        return plan;
      }
      const price = (min, max) => {
        plan.prices.push({ min, max });
        plan.labels.push(min === max ? min+'元' : min == null ? 'NT$'+max+' 以下' : max == null ? 'NT$'+min+' 以上' : 'NT$'+min+'–'+max);
        return ' ';
      };
      text = text
        .replace(/(?:預算)?\s*(\d{1,6})\s*(?:元|塊)?\s*(?:-|到|至)\s*(\d{1,6})\s*(?:元|塊)?/g,
          (_, a,b) => price(Math.min(+a,+b), Math.max(+a,+b)))
        .replace(/(不超過|最多|低於|不到|小於|高於|大於|超過|至少|<=|>=|<|>|≤|≥)\s*(\d{1,6})\s*(?:元|塊)?/g,
          (_, op,n) => /^(高於|大於|超過|至少|>=|>|≥)$/.test(op) ? price(+n+Number(/^(高於|大於|超過|>)$/.test(op)),null) : price(null,+n-Number(/^(低於|不到|小於|<)$/.test(op))))
        .replace(/(\d{1,6})\s*(?:元|塊)?\s*(以下|以內|內|有找|以上|起)/g,
          (_, n,op) => /以上|起/.test(op) ? price(+n,null) : price(null,+n-Number(op==='有找')))
        .replace(/(?:預算)?\s*(\d{1,6})\s*(?:元|塊)?\s*(?:左右|上下)/g, (_, n) => {
          plan.approximate = true;
          const delta = Math.floor(+n / 10);
          return price(+n - delta, +n + delta);
        })
        .replace(/預算\s*(\d{1,6})\s*(?:元|塊)?/g, (_, n) => price(null,+n))
        .replace(/(\d{1,6})\s*(?:元|塊)/g, (_, n) => price(+n,+n));
      for (const [key, pattern] of SORT_PATTERNS) {
        text = text.replace(pattern, () => { if (!plan.sort) plan.sort=key; return ' '; });
      }
      // Subjective affordability has no universal price ceiling. Sort by the
      // lowest price without removing products or overriding explicit order.
      text = text.replace(/平價|價格親民|便宜一點|便宜點|便宜些/g, () => {
        if (!plan.sort || plan.sort === 'featured') plan.sort='price-asc';
        return ' ';
      });
      if (plan.sort === 'price-asc') plan.labels.push('價格低到高');
      if (plan.sort === 'price-desc') plan.labels.push('價格高到低');
      let negate = false, join = false, excludedLast = false;
      for (const token of tokenize(text)) {
        if (token.kind==='not') { negate=true; continue; }
        if (token.kind==='or' || token.kind==='and') {
          if (excludedLast) negate = true;
          else if (token.kind==='or') join = true;
          continue;
        }
        if (negate) plan.exclude.push(token);
        else if (join && plan.groups.length) plan.groups[plan.groups.length-1].push(token);
        else plan.groups.push([token]);
        excludedLast = negate;
        negate = false;
        join = false;
      }
      for (const group of plan.groups) plan.labels.push(group.map(t => t.label || t.key).join(' 或 '));
      for (const token of plan.exclude) plan.labels.push('排除'+(token.label || token.key));
      return plan;
    };
  }

  function createEngine(options = {}) {
    const tagGroups = Array.isArray(options.tagGroups) ? options.tagGroups : [];
    const products = Array.isArray(options.products) ? options.products : [];
    const taxonomy = createTaxonomyIndex(options.taxonomy);
    const allowUnapprovedProfiles = options.allowUnapprovedProfiles === true;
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

    const profileItemsFromLegacy = (primaryLabels, secondaryLabels) => {
      if (!taxonomy) return [];
      const out = [];
      const ranks = new Map();
      for (const [level, labels] of [
        ['primary', primaryLabels],
        ['secondary', secondaryLabels],
      ]) {
        for (const label of Array.isArray(labels) ? labels : []) {
          const ids = taxonomy.resolveTagIds(label, { families: false });
          // A saved tag label (e.g. 大地色) may also be a broad search synonym.
          // Preserve its exact identity without treating an ambiguous alias as a tag.
          const matches = ids.map(id => taxonomy.activeById.get(id)).filter(Boolean);
          const exact = matches.filter(tag => tag.label === label);
          const tag = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
          if (!tag) continue;
          if (out.some((item) => item.tagId === tag.id)) continue;
          if (level === 'primary') ranks.set(tag.facet, (ranks.get(tag.facet) || 0) + 1);
          out.push({
            tagId: tag.id,
            label: tag.label,
            facet: tag.facet,
            level,
            rank: level === 'primary' ? ranks.get(tag.facet) : null,
          });
        }
      }
      return out;
    };

    const profileItemsFromRaw = (profile) => {
      if (!taxonomy || !profile || !Array.isArray(profile.items)) return [];
      const out = [];
      for (const item of profile.items) {
        const id = String(item?.tagId || '');
        const tag = taxonomy.activeById.get(id);
        if (!tag || !['primary', 'secondary'].includes(item?.level)) continue;
        if (out.some((row) => row.tagId === tag.id)) continue;
        out.push({
          tagId: tag.id,
          label: tag.label,
          facet: tag.facet,
          level: item.level,
          rank: item.level === 'primary' ? Number(item.rank) || null : null,
        });
      }
      return out;
    };

    const normalizeQueryV2 = (raw) => {
      if (!raw || typeof raw !== 'object' || Number(raw.version) !== 2 || !taxonomy) return null;
      const unique = (list) => [...new Set(list)];
      const categoryIds = unique(
        (Array.isArray(raw.hard?.categoryIds) ? raw.hard.categoryIds : [])
          .map((value) => taxonomy.resolveCategoryId(value))
          .filter(Boolean),
      );
      const shapeIds = unique(
        (Array.isArray(raw.hard?.shapeIds) ? raw.hard.shapeIds : [])
          .flatMap((value) => {
            const ids = [taxonomy.resolveShapeId(value)].filter(Boolean);
            return ids;
          }),
      );
      const numberOrNull = (value, max = 999999) => {
        if (value === null || value === undefined || value === '') return null;
        const n = Number(value);
        if (!Number.isFinite(n)) return null;
        return Math.max(0, Math.min(max, Math.round(n)));
      };
      let priceMin = numberOrNull(raw.hard?.priceMin);
      let priceMax = numberOrNull(raw.hard?.priceMax);
      if (priceMin != null && priceMax != null && priceMin > priceMax) {
        [priceMin, priceMax] = [priceMax, priceMin];
      }
      const facets = {};
      const resolveTags = (values, facet) => {
        const out = [];
        for (const value of Array.isArray(values) ? values : []) {
          for (const id of taxonomy.resolveTagIds(value)) {
            if (taxonomy.tagFacet(id) === facet) out.push(id);
          }
        }
        return unique(out);
      };
      for (const facet of QUERY_V2_FACETS) {
        const source = raw.facets?.[facet];
        const tags = resolveTags(source?.tags, facet);
        const match = source?.match === 'all' ? 'all' : 'any';
        facets[facet] = {
          tags,
          match,
          mode: facet === 'color' && source?.mode === 'any' ? 'any' : facet === 'color' ? 'dominant' : 'any',
        };
      }
      const exclude = {};
      for (const facet of QUERY_V2_FACETS) {
        const source = raw.exclude?.[facet];
        const tags = resolveTags(source?.tags, facet);
        if (!tags.length) continue;
        const levels = unique(
          (Array.isArray(source?.levels) ? source.levels : []).filter((level) =>
            level === 'primary' || level === 'secondary',
          ),
        );
        exclude[facet] = { tags, levels };
      }
      const sort = QUERY_V2_SORTS.has(String(raw.sort || '')) ? String(raw.sort) : 'featured';
      return {
        version: 2,
        hard: { categoryIds, shapeIds, priceMin, priceMax },
        facets,
        exclude,
        text: String(raw.text || '').trim().slice(0, 80),
        sort,
      };
    };

    const matchesHardV2 = (entry, query) => {
      if (query.hard.categoryIds.length && !query.hard.categoryIds.some((id) => id === entry.categoryId)) return false;
      if (query.hard.shapeIds.length && !query.hard.shapeIds.some((id) => entry.shapeIds.includes(id))) return false;
      if (query.hard.priceMin != null && entry.price < query.hard.priceMin) return false;
      if (query.hard.priceMax != null && entry.price > query.hard.priceMax) return false;
      if (query.text && !matchesV2Text(entry, query.text)) return false;
      return true;
    };

    // Never discard a parsed budget, shape or exclusion. All explicit controls
    // intersect with the typed conditions, including in similar suggestions.
    const parsePhrase = createPhraseParser(taxonomy, products);
    const styleScore = styleMatcher(taxonomy);
    const tokenHit = (entry, token) => {
      if (token.kind === 'style') return styleScore(entry,token.label) > 0;
      if (token.kind === 'size') return entry.sizes.includes(token.size);
      if (token.kind === 'shape') return token.ids.some(id => entry.shapeIds.includes(id));
      if (token.kind === 'tag') {
        const literal = token.term || token.key;
        return token.ids.some(id => entry.keywords.has(id)) || (literal.length > 1 && entry.normalName.includes(literal));
      }
      return entry.text.includes(token.key);
    };
    const matchesV2Text = (entry, rawText) => {
      const plan = parsePhrase(rawText);
      if (plan.name) return entry.normalName === plan.name;
      if (plan.sku && entry.sku.toLowerCase() !== plan.sku) return false;
      if (plan.prices.some(({min,max}) => (min != null && entry.price < min) || (max != null && entry.price > max))) return false;
      if (plan.exclude.some(token => tokenHit(entry, token))) return false;
      return plan.groups.every(group => group.some(token => tokenHit(entry, token)));
    };
    const relevance = (entry, plan) => plan.groups.reduce((total, group) => {
      const weight = group.some(t => entry.normalName.includes(t.kind==='style'?normalizeText(t.label):t.key)) ? 4
        : group.some(t => t.kind === 'tag' && t.ids.some(id => entry.primaryIds.has(id))) ? 2 : 0;
      const style = group.reduce((n,t)=>t.kind === 'style' ? Math.max(n,styleScore(entry,t.label)) : n,0);
      return total + weight + style;
    }, 0);

    const isExcludedV2 = (entry, query) => {
      for (const [facet, spec] of Object.entries(query.exclude)) {
        const levels = spec.levels.length ? spec.levels : ['primary', 'secondary'];
        const groups = spec.tags.map((id) => taxonomy.expandTagId(id));
        if (
          entry.profileItems.some(
            (item) =>
              item.facet === facet &&
              levels.includes(item.level) &&
              groups.some((group) => group.includes(item.tagId)),
          )
        ) {
          return true;
        }
      }
      return false;
    };

    const hasV2TagFilter = (query) =>
      Object.values(query.facets).some((facet) => facet.tags.length) || Object.keys(query.exclude).length > 0;

    const matchesNormalizedV2 = (entry, query) => {
      if (!entry || !query) return false;
      if (!matchesHardV2(entry, query)) return false;
      if (!hasV2TagFilter(query)) return true;
      if (!taxonomy || (!entry.profileApproved && !allowUnapprovedProfiles)) return false;
      for (const facet of QUERY_V2_FACETS) {
        const spec = query.facets[facet];
        if (!spec || !spec.tags.length) continue;
        const levelAllowed = (item) => !(facet === 'color' && spec.mode === 'dominant') || item.level === 'primary';
        const items = entry.profileItems.filter((item) => item.facet === facet && levelAllowed(item));
        const groups = spec.tags.map((id) => taxonomy.expandTagId(id));
        const hits = groups.map((group) => items.some((item) => group.includes(item.tagId)));
        if (spec.match === 'all') {
          if (!hits.every(Boolean)) return false;
        } else if (!hits.some(Boolean)) {
          return false;
        }
      }
      if (isExcludedV2(entry, query)) return false;
      return true;
    };

    const matchesQueryV2 = (entry, rawQuery) =>
      matchesNormalizedV2(entry, normalizeQueryV2(rawQuery));

    const searchV2 = (entries, rawQuery) => {
      const query = normalizeQueryV2(rawQuery);
      if (!query) return [];
      const hits = entries.filter(entry => matchesNormalizedV2(entry, query));
      const plan = query.text ? parsePhrase(query.text) : null;
      const sort = query.sort === 'featured' && plan?.sort ? plan.sort : query.sort;
      if (plan?.groups.length && ['featured','relevance'].includes(sort)) {
        const score = new Map(hits.map(entry => [entry, relevance(entry, plan)]));
        return hits.sort((a,b) => score.get(b) - score.get(a) || a.order - b.order);
      }
      return sortEntries(hits, sort);
    };

    // Count choices from one pass over products that meet the other facets.
    // Each counter means "items carrying this label", not the union with the
    // current selection (which previously made empty choices look available).
    const facetCountsV2 = (entries, raw, facetId) => {
      const query = normalizeQueryV2(raw);
      const counts = new Map();
      const spec = query?.facets[facetId];
      if (!spec) return counts;
      const current = spec.tags;
      spec.tags = [];
      for (const entry of entries) {
        if (!(entry.profileApproved || allowUnapprovedProfiles) || !matchesNormalizedV2(entry,query)) continue;
        const found = new Set();
        for (const item of entry.profileItems) {
          if (item.facet === facetId && (spec.mode !== 'dominant' || item.level === 'primary')) found.add(item.tagId);
        }
        if (facetId === 'color') {
          for (const [id, family] of taxonomy.familyById) {
            if (family.childIds.some(child => found.has(child))) found.add(id);
          }
        }
        if (spec.match === 'all' && !current.every(id => found.has(id))) continue;
        for (const id of found) counts.set(id, (counts.get(id) || 0) + 1);
      }
      return counts;
    };

    /**
     * 相近款：保留硬條件／排除條件、不重複嚴格結果，
     * 允許命中部分所選標籤與搭配色，依命中數、等級與標籤稀有度排序。
     */
    const findSimilarV2 = (entries, rawQuery, { limit = 6 } = {}) => {
      const query = normalizeQueryV2(rawQuery);
      if (!query || !taxonomy) return [];
      const selected = [];
      for (const facet of QUERY_V2_FACETS) {
        const spec = query.facets[facet];
        for (const tagId of spec.tags) {
          const members = taxonomy.expandTagId(tagId);
          if (!members.length) continue;
          const label = taxonomy.familyById.get(tagId)?.label || taxonomy.activeById.get(tagId)?.label || tagId;
          selected.push({ facet, tagId, label, members });
        }
      }
      if (!selected.length) return [];
      const strict = new Set(entries.filter((entry) => matchesNormalizedV2(entry, query)));
      const requiredProfile = selected.length > 0;
      const eligible = entries.filter((entry) => {
        if (strict.has(entry)) return false;
        if (!matchesHardV2(entry, query)) return false;
        if (isExcludedV2(entry, query)) return false;
        if (requiredProfile && !entry.profileApproved && !allowUnapprovedProfiles) return false;
        return true;
      });
      const df = new Map();
      for (const target of selected) {
        let count = 0;
        for (const entry of entries) {
          if (
            entry.profileItems.some(
              (item) => item.facet === target.facet && target.members.includes(item.tagId),
            )
          ) {
            count += 1;
          }
        }
        df.set(`${target.facet}:${target.tagId}`, count);
      }
      const ranked = [];
      for (const entry of eligible) {
        let score = 0;
        const matched = [];
        const missing = [];
        for (const target of selected) {
          const hits = entry.profileItems.filter(
            (item) => item.facet === target.facet && target.members.includes(item.tagId),
          );
          if (!hits.length) {
            missing.push(target);
            continue;
          }
          const level = hits.some((item) => item.level === 'primary') ? 'primary' : 'secondary';
          const frequency = df.get(`${target.facet}:${target.tagId}`) || 0;
          const weight = 1 + Math.log((entries.length + 1) / (frequency + 1));
          score += weight * (level === 'primary' ? 1.15 : 1);
          matched.push({ ...target, level });
        }
        if (!matched.length) continue;
        ranked.push({
          entry,
          score: Number(score.toFixed(4)),
          matched: matched.map(({ facet, tagId, label, level }) => ({ facet, tagId, label, level })),
          missing: missing.map(({ facet, tagId, label }) => ({ facet, tagId, label })),
        });
      }
      ranked.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order);
      return ranked.slice(0, Math.max(0, Number(limit) || 6));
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
      const tagMode = String(input.tagMode ?? product.tagMode ?? '');
      const shapes = splitList(
        input.shapes ??
          product.shapes ??
          product.nailShapeOptions ??
          String(product.nailShape || '').split(/[、,，/|]+/),
      );
      const categoryValue = String(input.category ?? product.category ?? '');
      const categoryId = String(
        input.categoryId ??
          product.categoryId ??
          (taxonomy ? taxonomy.resolveCategoryId(categoryValue) : ''),
      );
      const shapeIds = Array.isArray(input.shapeIds ?? product.shapeIds)
        ? [...new Set((input.shapeIds ?? product.shapeIds).map(String).filter(Boolean))]
        : taxonomy
          ? taxonomy.shapeIdsFrom(shapes)
          : [];
      const rawProfile = input.tagProfile ?? product.tagProfile;
      const profileItems =
        tagMode === 'manual'
          ? profileItemsFromLegacy(primaryTags, secondaryTags)
          : rawProfile
            ? profileItemsFromRaw(rawProfile)
            : profileItemsFromLegacy(primaryTags, secondaryTags);
      const profileStatus = rawProfile
        ? String(rawProfile.status || 'draft')
        : profileItems.length
          ? 'legacy'
          : 'missing';
      const profileApproved = profileStatus === 'approved';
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
        normalName: normalizeText(input.name ?? product.name),
        sizes: splitList(input.sizeOptions ?? product.sizeOptions).map(size => size.toUpperCase()),
        keywords: new Set(taxonomy ? [
          ...tags.flatMap(label => taxonomy.resolveTagIds(label, {families:false})),
          ...(profileApproved ? profileItems.map(item => item.tagId) : []),
        ] : []),
        primaryIds: new Set((profileApproved ? profileItems : []).filter(item => item.level === 'primary').map(item=>item.tagId)),
        tags: new Set(tags),
        primaryTags: new Set(primaryTags),
        secondaryTags: new Set(secondaryTags),
        price: Number(input.price ?? product.price ?? product.priceTwd ?? 0),
        category: categoryValue,
        categoryId,
        shapes,
        shapeIds,
        tagProfile: rawProfile || null,
        profileItems,
        profileStatus,
        profileApproved,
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
      matchesStateV1: matchesState,
      normalizeQueryV2,
      matchesQueryV2,
      facetCountsV2,
      matchesAnyV2(entries, raw) {
        const query = normalizeQueryV2(raw);
        return !!query && entries.some(entry => matchesNormalizedV2(entry, query));
      },
      parsePhrase,
      styleLabels(entry) {return styleRules.filter(r=>styleScore(entry,r.label)>0).map(r=>r.label);},
      stylePresets: styleRules.map(({label,group,note})=>({label,group,note})),
      searchV2,
      findSimilarV2,
      sortEntries,
    };
  }

  global.MellowSearchEngine = { createEngine, normalizeText, toSimplified, extractPrice, isStyleLink, styleRules, explainStyles };
})(globalThis);
