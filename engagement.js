/* 商店網站共用：匿名訪客識別、訪問紀錄與行為事件追蹤。
   同一個瀏覽器只會產生一個 visitorId；每個分頁用 sessionId 分出這次造訪。
   本機、預覽站不計入正式流量；只有測試時明確加上 ?mellow-track=1 才會送出。
   事件只送匿名識別碼與操作內容，不送姓名、電話或地址。 */
(function () {
  const meta = document.querySelector('meta[name="mellow-api"]');
  const apiBase = String(window.MELLOW_API_BASE || meta?.content || 'https://order.saas.cab').replace(/\/+$/, '');
  const VISITOR_KEY = 'mellow_visitor_id_v1';
  const COOKIE_MAX_AGE = 60 * 60 * 24 * 400;
  const SESSION_KEY = 'mellow_session_id_v1';
  const SESSION_LAST_ACTIVE_KEY = 'mellow_session_last_active_v1';
  const SESSION_IDLE_MS = 30 * 60 * 1000;
  const QUEUE_KEY = 'mellow_event_queue_v1';
  const INTERNAL_KEY = 'mellow_internal_v1';
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(location.hostname);
  const isPreview = location.pathname.startsWith('/preview');
  const forceTrack =
    Boolean(window.MELLOW_FORCE_TRACK) || new URLSearchParams(location.search).has('mellow-track');
  const enabled = forceTrack || (!isLocal && !isPreview && /^https?:$/.test(location.protocol));
  const pageParams = new URLSearchParams(location.search);
  const internalRequested = pageParams.get('mellow-internal') === '1';
  const UTM_KEYS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'fbclid',
    'gclid',
    'igshid',
    'msclkid',
    'ttclid',
  ];
  const environment = (() => {
    const override = String(window.MELLOW_ENV || '').trim();
    if (['production', 'staging', 'development', 'test'].includes(override)) return override;
    if (isPreview) return forceTrack ? 'test' : 'development';
    if (/\.saas\.cab$/i.test(location.hostname)) return 'production';
    if (/\.github\.io$/i.test(location.hostname)) return 'staging';
    if (isLocal) return forceTrack ? 'test' : 'development';
    return /^https?:$/.test(location.protocol) ? 'production' : 'development';
  })();

  const makeId = (prefix = 'v') => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  };

  /** 瀏覽器可取得的粗略裝置特徵（不是硬體序號）；只用於同 IP 下的重複訪客救援。 */
  const getDeviceKey = async () => {
    let high = '';
    try {
      const uaData = navigator.userAgentData;
      if (uaData?.getHighEntropyValues) {
        const d = await uaData.getHighEntropyValues(['platform', 'platformVersion', 'architecture', 'bitness', 'model']);
        high = [d.platform, d.platformVersion, d.architecture, d.bitness, d.model].filter(Boolean).join('/');
      }
    } catch {
      /* 部分瀏覽器不支援 userAgentData */
    }
    const parts = [
      'mellow-device-v1',
      navigator.platform || '',
      high,
      `${screen.width}x${screen.height}x${screen.colorDepth}x${screen.pixelDepth || ''}x${window.devicePixelRatio || 1}`,
      Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      navigator.hardwareConcurrency || '',
      navigator.deviceMemory || '',
      navigator.maxTouchPoints || '',
      'ontouchstart' in window ? 'touch' : 'pointer',
    ];
    const text = parts.join('|');
    try {
      const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      // HTTP／舊瀏覽器沒有 subtle crypto 時的簡單 fallback（只作輔助識別）
      let h1 = 0xdeadbeef;
      let h2 = 0x41c6ce57;
      for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
      }
      return `fb${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
    }
  };

  const readStorage = (storage, key) => {
    try {
      return storage.getItem(key) || '';
    } catch {
      return '';
    }
  };
  const writeStorage = (storage, key, value) => {
    try {
      storage.setItem(key, value);
      return true;
    } catch {
      /* 無痕模式或停用 storage：這次仍可用，但重新整理後可能重新產生識別碼 */
      return false;
    }
  };

  const readCookie = (name) => {
    try {
      const prefix = `${name}=`;
      const hit = document.cookie.split('; ').find((row) => row.startsWith(prefix));
      return hit ? decodeURIComponent(hit.slice(prefix.length)) : '';
    } catch {
      return '';
    }
  };
  const writeCookie = (name, value) => {
    try {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      const domain = location.hostname.endsWith('.saas.cab') || location.hostname === 'saas.cab' ? '; Domain=.saas.cab' : '';
      document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure}${domain}`;
    } catch {
      /* Cookie 被封鎖時仍可用 localStorage */
    }
  };

  const validVisitorId = (value) => /^[a-zA-Z0-9_-]{8,80}$/.test(String(value || ''));
  const storageAvailable = (() => {
    try {
      localStorage.setItem('__mellow_probe__', '1');
      localStorage.removeItem('__mellow_probe__');
      return true;
    } catch {
      return false;
    }
  })();
  const sessionStorageAvailable = (() => {
    try {
      sessionStorage.setItem('__mellow_probe__', '1');
      sessionStorage.removeItem('__mellow_probe__');
      return true;
    } catch {
      return false;
    }
  })();
  const webdriver = Boolean(navigator.webdriver);
  let visitorIdSource = 'generated';
  let visitorId = readStorage(localStorage, VISITOR_KEY);
  if (validVisitorId(visitorId)) visitorIdSource = 'localStorage';
  if (!validVisitorId(visitorId)) {
    visitorId = readCookie(VISITOR_KEY);
    if (validVisitorId(visitorId)) visitorIdSource = 'cookie';
  }
  if (!validVisitorId(visitorId)) {
    visitorId = readStorage(sessionStorage, VISITOR_KEY);
    if (validVisitorId(visitorId)) visitorIdSource = 'sessionStorage';
  }
  if (!validVisitorId(visitorId)) visitorId = makeId('v');
  writeStorage(localStorage, VISITOR_KEY, visitorId);
  writeCookie(VISITOR_KEY, visitorId);
  writeStorage(sessionStorage, VISITOR_KEY, visitorId);
  let sessionId = readStorage(sessionStorage, SESSION_KEY);
  const previousSessionActivity = Number(readStorage(sessionStorage, SESSION_LAST_ACTIVE_KEY)) || 0;
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
    sessionId = makeId('s');
    writeStorage(sessionStorage, SESSION_KEY, sessionId);
  } else if (previousSessionActivity && Date.now() - previousSessionActivity > SESSION_IDLE_MS) {
    // 同一分頁閒置超過 30 分鐘，重新起算 session；visitorId 不變。
    sessionId = makeId('s');
    writeStorage(sessionStorage, SESSION_KEY, sessionId);
    try {
      sessionStorage.removeItem(QUEUE_KEY);
      sessionStorage.removeItem('mellow_attribution_v1');
    } catch {
      /* storage 不可用時維持既有 fallback */
    }
  }
  writeStorage(sessionStorage, SESSION_LAST_ACTIVE_KEY, String(Date.now()));
  let internal = false;
  if (internalRequested) {
    writeStorage(localStorage, INTERNAL_KEY, '1');
    writeCookie(INTERNAL_KEY, '1');
    internal = true;
  } else if (readStorage(localStorage, INTERNAL_KEY) === '1' || readCookie(INTERNAL_KEY) === '1') {
    internal = true;
  }

  // 來源只在 session 的第一個有效 UTM 或新進 URL 更新；站內導覽不會把來源洗掉。
  // 這份資料會同時寫進 visits 與每個事件，讓 UTM 能跟到商品探索與轉換。
  const ATTRIBUTION_KEY = 'mellow_attribution_v1';
  const incomingUtm = {};
  for (const key of UTM_KEYS) {
    const value = pageParams.get(key) || (key === 'igshid' ? pageParams.get('igsh') : '');
    if (value) incomingUtm[key] = String(value).slice(0, 120);
  }
  let storedAttribution = {};
  try {
    const parsed = JSON.parse(readStorage(sessionStorage, ATTRIBUTION_KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) storedAttribution = parsed;
  } catch {
    storedAttribution = {};
  }
  const storedUtm =
    storedAttribution.utm && typeof storedAttribution.utm === 'object' && !Array.isArray(storedAttribution.utm)
      ? { ...storedAttribution.utm }
      : {};
  const utm = Object.keys(incomingUtm).length ? { ...incomingUtm } : storedUtm;
  const attribution = {
    utm,
    landingPath: storedAttribution.landingPath || location.pathname,
    landingReferrer: storedAttribution.landingReferrer || (document.referrer || '').slice(0, 240),
    capturedAt: storedAttribution.capturedAt || new Date().toISOString(),
  };
  writeStorage(sessionStorage, ATTRIBUTION_KEY, JSON.stringify(attribution));

  let queue = [];
  try {
    const pending = JSON.parse(readStorage(sessionStorage, QUEUE_KEY) || '[]');
    if (Array.isArray(pending)) queue = pending.filter((e) => e && typeof e.type === 'string').slice(-60);
  } catch {
    queue = [];
  }

  let flushTimer = 0;
  // 一次表單就緒使用固定事件 ID。重整與退避重送都沿用，新的購買動作另計。
  const attemptKey = 'mellow_checkout_attempt_v2';
  let activeAttempt;
  function trackingId(type, details) {
    if (type === 'checkout_click' || type === 'order_entry_click') {
      activeAttempt = null;
      try { sessionStorage.removeItem(attemptKey); } catch {}
    }
    if (type !== 'begin_checkout') return makeId('e');
    const key = JSON.stringify([sessionId, details.context, details.lines, details.total]);
    try { activeAttempt ||= JSON.parse(sessionStorage.getItem(attemptKey)); } catch {}
    if (activeAttempt?.key !== key || !activeAttempt.id) {
      activeAttempt = {key, id:makeId('e')};
      try { sessionStorage.setItem(attemptKey, JSON.stringify(activeAttempt)); } catch {}
    }
    return activeAttempt.id;
  }

  let nextAttemptAt = 0;
  function acknowledge(batch, retry, seconds = 0) {
    const remove = new Set();
    let wait = 0;
    for (const event of batch) {
      if (!retry || (event.attempts || 0) >= 3) remove.add(event);
      else {
        event.attempts = (event.attempts || 0) + 1;
        wait = Math.max(wait, 1000 * Math.min(60, Math.max(seconds || 0, 2 ** event.attempts)));
      }
    }
    for(let i=queue.length-1; i>=0; i--) if(remove.has(queue[i])) queue.splice(i,1);
    nextAttemptAt = wait ? Date.now() + wait : 0;
    persistQueue();
  }

  let flushing = false;
  let identitySettled = true;
  let identityReady = Promise.resolve();

  const persistQueue = () => writeStorage(sessionStorage, QUEUE_KEY, JSON.stringify(queue.slice(-60)));

  const flush = (keepalive = false) => {
    if (!enabled || flushing || !queue.length) return;
    if (!identitySettled) {
      identityReady.then(() => flush(keepalive));
      return;
    }
    if (Date.now() < nextAttemptAt) return scheduleFlush(nextAttemptAt - Date.now());
    flushing = true;
    const batch = queue.slice(0, 25);
    const done = () => {
      flushing = false;
    };
    try {
      fetch(`${apiBase}/api/public/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({ visitorId, sessionId, events: batch }),
        keepalive,
      })
        .then(async (res) => {
          const ack = await res.json().catch(() => ({}));
          acknowledge(batch, res.status === 429 || res.status >= 500 || ack.retryable === true, Number(ack.retryAfter));
        })
        .catch(() => acknowledge(batch, true))
        .finally(done);
    } catch {
      acknowledge(batch, true);
      done();
    }
  };

  const scheduleFlush = (delay = 900) => {
    if (!enabled || flushTimer) return;
    flushTimer = window.setTimeout(() => {
      flushTimer = 0;
      flush();
      if (queue.length) scheduleFlush(1500);
    }, delay);
  };

  const track = (type, details = {}) => {
    if (!enabled || !type) return;
    const { sku = '', lines: _lines, ...meta } = details || {};
    if (type==='add_to_cart'||(type==='like'&&meta.liked===true)) {
      try {
        const hit=JSON.parse(sessionStorage.getItem('mellowVisualHit'));
        if(hit?.id&&Date.now()-hit.at<1800000&&hit.sku===sku){
          const {id,mode,seq,skus}=hit;
          fetch(apiBase+'/api/public/image-search/feedback',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,mode,seq,skus,sku,type:type==='like'?'favorite':'cart'}),keepalive:true}).catch(()=>{});
        }else if(hit&&Date.now()-hit.at>=1800000)sessionStorage.removeItem('mellowVisualHit');
      }catch{}
    }
    queue.push({
      eid: trackingId(type, details),
      type: String(type),
      ts: Date.now(),
      path: type==='member_login'?'/'+meta.entryPoint:location.pathname,
      sku: String(sku || ''),
      meta,
      environment,
      utm: type==='member_login'?{}:{ ...utm },
      referrer: type==='member_login'?'':(document.referrer || '').split(/[?#]/)[0].slice(0,240),
    });
    if (queue.length > 60) queue = queue.slice(-60);
    persistQueue();
    scheduleFlush();
  };

  window.MellowEngagement = {
    apiBase,
    visitorId,
    sessionId,
    environment,
    attribution,
    enabled,
    isPreview,
    internal,
    identitySource: visitorIdSource,
    storageAvailable,
    sessionStorageAvailable,
    webdriver,
    sessionIdleMinutes: SESSION_IDLE_MS / 60000,
    track,
    flush,
  };

  // 只有真實操作才延長 session；page_dwell / pagehide 這類收尾事件不算。
  let lastActivityWriteAt = 0;
  const touchSession = () => {
    const now = Date.now();
    if (now - lastActivityWriteAt < 1000) return;
    lastActivityWriteAt = now;
    writeStorage(sessionStorage, SESSION_LAST_ACTIVE_KEY, String(now));
  };
  for (const type of ['pointerdown', 'keydown', 'touchstart', 'scroll']) {
    window.addEventListener(type, touchSession, { passive: true });
  }

  /* Phase D：首次真實互動與有效滾動旗標（不記錄輸入內容）。 */
  let userScrollIntent = false;
  const markScrollIntent = () => {
    userScrollIntent = true;
  };
  for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
    window.addEventListener(type, markScrollIntent, { passive: true, capture: true });
  }

  const FIRST_INTERACTION_KEY = 'mellow_first_interaction_v1';
  if (enabled && readStorage(sessionStorage, FIRST_INTERACTION_KEY) !== sessionId) {
    const interactionTypes = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
    const onFirstInteraction = (event) => {
      if (readStorage(sessionStorage, FIRST_INTERACTION_KEY) === sessionId) return;
      writeStorage(sessionStorage, FIRST_INTERACTION_KEY, sessionId);
      track('first_interaction', {
        interactionType: event.type,
        trusted: event.isTrusted === true,
        focused: document.hasFocus(),
      });
      for (const type of interactionTypes) {
        window.removeEventListener(type, onFirstInteraction, true);
      }
    };
    for (const type of interactionTypes) {
      window.addEventListener(type, onFirstInteraction, { passive: true, capture: true });
    }
  }

  const SESSION_STARTED_KEY = 'mellow_session_started_v1';
  if (enabled && readStorage(sessionStorage, SESSION_STARTED_KEY) !== sessionId) {
    writeStorage(sessionStorage, SESSION_STARTED_KEY, sessionId);
    track('session_start', {});
  }
  if (enabled) {
    const path = location.pathname;
    track('page_view', {});
    if (path === '/cart' || path.startsWith('/cart/')) track('view_cart', {});
    if (path === '/shipping' || path.startsWith('/shipping/')) track('view_shipping_policy', {});
    if (path === '/returns' || path.startsWith('/returns/')) track('view_return_policy', {});
  }

  /* ---------------------------------------------------------------- 維護公告 */
  let maintenanceGate = null;
  const applySiteStatus = (status) => {
    if (!status?.maintenance) {
      if (maintenanceGate) {
        maintenanceGate.remove();
        maintenanceGate = null;
        document.documentElement.classList.remove('is-maintenance-open');
      }
      return;
    }
    if (!maintenanceGate) {
      const gate = document.createElement('div');
      gate.className = 'maintenance-gate';
      gate.setAttribute('role', 'alertdialog');
      gate.setAttribute('aria-modal', 'true');
      gate.setAttribute('aria-labelledby', 'maintenanceGateTitle');
      const card = document.createElement('div');
      card.className = 'maintenance-gate__card';
      const badge = document.createElement('span');
      badge.className = 'maintenance-gate__badge';
      badge.textContent = '網站維護公告';
      const title = document.createElement('h2');
      title.id = 'maintenanceGateTitle';
      const message = document.createElement('p');
      const note = document.createElement('p');
      note.className = 'maintenance-gate__note';
      note.textContent = '造成不便敬請見諒。此頁每 30 秒會自動檢查，網站恢復後就能繼續瀏覽。';
      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.className = 'btn btn--primary';
      refresh.textContent = '重新整理';
      refresh.addEventListener('click', () => location.reload());
      card.append(badge, title, message, note, refresh);
      gate.append(card);
      document.body.append(gate);
      maintenanceGate = gate;
      document.documentElement.classList.add('is-maintenance-open');
      window.setTimeout(() => refresh.focus({ preventScroll: true }), 60);
    }
    const title = maintenanceGate.querySelector('#maintenanceGateTitle');
    const message = maintenanceGate.querySelector('p');
    if (title) title.textContent = status.title || '網站維護中';
    if (message) message.textContent = status.message || '我們正在維護網站，請稍後再回來。';
  };
  const checkSiteStatus = () => {
    if (isPreview || (isLocal && !forceTrack) || !/^https?:$/.test(location.protocol)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    fetch(`${apiBase}/api/public/site-status`, { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((status) => {
        if (status && typeof status === 'object') applySiteStatus(status);
      })
      .catch(() => {
        /* 連不到 API 時不顯示維護公告，避免把網路問題誤判成網站維護 */
      })
      .finally(() => window.clearTimeout(timer));
  };
  checkSiteStatus();
  window.setInterval(checkSiteStatus, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkSiteStatus();
  });

  if (!enabled) return;

  /* ---------------------------------------------------------------- 頁面訪問 */
  identitySettled = false;
  // The page ID is stable only for retries of this load. A new load is a new visit.
  async function deliverVisit(url, options) {
    for (let attempt=0; ; attempt++) {
      try {
        const reply=await fetch(url,options);
        if (attempt>=2 || (reply.status!==429 && reply.status<500)) return reply;
        if (reply.status===429 && Number(reply.headers?.get('Retry-After'))>2) return reply;
        await reply.text().catch(()=>{});
      } catch(error) {
        if (attempt>=2 || options.signal.aborted) throw error;
      }
      if (options.signal.aborted) throw new Error('visit timeout');
      await new Promise(done=>window.setTimeout(done,350*2**attempt));
    }
  }
  identityReady = (async () => {
    let timer = 0;
    try {
      const deviceKey = await getDeviceKey();
      const controller = new AbortController();
      timer = window.setTimeout(() => controller.abort(), 5000);
      const res = await deliverVisit(`${apiBase}/api/public/visits`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Warehouse': '1' },
        body: JSON.stringify({
          visitorId,
          sessionId,
          visitKey:makeId('p'),
          path: location.pathname,
          referrer: (document.referrer||'').split(/[?#]/)[0],
          language: navigator.language || '',
          deviceKey,
          environment,
          internal,
          identitySource: visitorIdSource,
          storageAvailable,
          webdriver,
          utm: { ...utm },
          utmSource: utm.utm_source || '',
          utmMedium: utm.utm_medium || '',
          utmCampaign: utm.utm_campaign || '',
          utmContent: utm.utm_content || '',
          utmTerm: utm.utm_term || '',
          fbclid: utm.fbclid || '',
          gclid: utm.gclid || '',
          igshid: utm.igshid || '',
          msclkid: utm.msclkid || '',
          ttclid: utm.ttclid || '',
        }),
        keepalive: true,
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.identityResolution === 'alias' && validVisitorId(data.visitorId) && data.visitorId !== visitorId) {
          // 僅接受已存在的別名。裝置與網路相似不會改寫本機識別。
          visitorId = data.visitorId;
          window.MellowEngagement.visitorId = visitorId;
          writeStorage(localStorage, VISITOR_KEY, visitorId);
          writeCookie(VISITOR_KEY, visitorId);
        }
      }
    } catch {
      /* 統計失敗不影響購物；沿用目前識別碼 */
    } finally {
      window.clearTimeout(timer);
      identitySettled = true;
    }
  })();
  window.MellowEngagement.ready = identityReady;

  /* ---------------------------------------------------------------- 商品頁與停留 */
  const productLink = document.getElementById('likeProduct');
  const pageSku = productLink?.dataset.sku || '';
  if (pageSku) {
    // 有效商品詳情：連續可見至少 3 秒才記，避免短暫誤觸與載入即計數。
    let productViewTimer = 0;
    const armProductView = () => {
      if (document.hidden) return;
      window.clearTimeout(productViewTimer);
      productViewTimer = window.setTimeout(() => {
        productViewTimer = 0;
        track('product_detail_view', { sku: pageSku, context: 'product_page' });
        window.dispatchEvent(
          new CustomEvent('mellow:product-detail-view', { detail: { sku: pageSku } }),
        );
      }, 3000);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        window.clearTimeout(productViewTimer);
        productViewTimer = 0;
      } else {
        armProductView();
      }
    });
    window.addEventListener('pagehide', () => window.clearTimeout(productViewTimer), { once: true });
    armProductView();
  }
  const startedAt = performance.now();
  let maxScroll = 0;
  let dwellSegment = startedAt;
  let hiddenSince = 0;
  const scrollMarks = new Set();
  const scrollThresholds = [25, 50, 75, 100];

  const measureScroll = () => {
    const de = document.documentElement;
    const max = de.scrollHeight - window.innerHeight;
    if (max <= 0) {
      maxScroll = Math.max(maxScroll, 100);
      return;
    }
    maxScroll = Math.max(maxScroll, Math.round(Math.min(1, window.scrollY / max) * 100));
    if (!userScrollIntent) return;
    for (const depth of scrollThresholds) {
      if (maxScroll < depth || scrollMarks.has(depth)) continue;
      scrollMarks.add(depth);
      track('scroll_depth', { depth, scrollPct: maxScroll });
    }
  };
  window.addEventListener('scroll', measureScroll, { passive: true });
  measureScroll();

  const sendDwell = () => {
    const now = performance.now();
    const seconds = Math.round(((now - dwellSegment) / 1000) * 10) / 10;
    if (seconds >= 1) {
      track('page_dwell', { sku: pageSku, seconds, scrollPct: maxScroll });
      // Phase D：可見時間單獨保存；page_dwell 仍保留給 V1／舊資料。
      track('visible_dwell', { sku: pageSku, seconds, focused: document.hasFocus() });
    }
    dwellSegment = now;
  };
  const sendHiddenDwell = () => {
    if (!hiddenSince) return;
    const seconds = Math.round(((performance.now() - hiddenSince) / 1000) * 10) / 10;
    hiddenSince = 0;
    if (seconds >= 1) track('hidden_dwell', { seconds, focused: false });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      sendDwell();
      hiddenSince = performance.now();
      flush(true);
    } else {
      sendHiddenDwell();
      dwellSegment = performance.now();
    }
  });
  window.addEventListener('pagehide', () => {
    if (hiddenSince) sendHiddenDwell();
    else sendDwell();
    flush(true);
  });

  let heartbeatTimer = 0;
  if (enabled) {
    heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      track('session_heartbeat', { intervalSeconds: 25, focused: document.hasFocus() });
    }, 25000);
    window.addEventListener(
      'pagehide',
      () => {
        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        heartbeatTimer = 0;
      },
      { once: true },
    );
  }

  /* ---------------------------------------------------------------- 商品曝光 */
  const seenImpressions = new Set();
  const observed = new WeakSet();
  let observer = null;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          observer.unobserve(el);
          const sku = el.dataset.sku || '';
          const context = el.dataset.context || 'unknown';
          if (!sku) continue;
          const key = `${sku}|${context}`;
          if (seenImpressions.has(key)) continue;
          seenImpressions.add(key);
          track('product_impression', { sku, context });
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.35 },
    );
  }
  if (observer) {
    const visitLink = (el) => {
      if (!el.isConnected) {
        if (observed.delete(el)) observer.unobserve(el);
        return;
      }
      if (observed.has(el) || seenImpressions.has(`${el.dataset.sku}|${el.dataset.context || 'unknown'}`)) return;
      observed.add(el);
      observer.observe(el);
    };
    const scanLinks = (node) => {
      if (node.nodeType !== 1) return;
      if (node.hasAttribute('data-product-link')) visitLink(node);
      if (node.childElementCount) node.querySelectorAll('[data-product-link]').forEach(visitLink);
    };
    scanLinks(document.body);
    if ('MutationObserver' in window) {
      new MutationObserver(changes => {
        // Search reorders cards and updates counts often. Ignore plain text changes
        // and scan only inserted/removed subtrees, not every product on the page.
        for (const change of changes) {
          change.removedNodes.forEach(scanLinks);
          change.addedNodes.forEach(scanLinks);
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ---------------------------------------------------------------- 點擊事件 */
  const appendIdentity = (link) => {
    const href = link.getAttribute('href') || '';
    if (!/^https:\/\/order\.saas\.cab\//i.test(href)) {
      try {
        if (!/^https:\/\/order\.saas\.cab\//i.test(new URL(href, location.href).href)) return;
      } catch {
        return;
      }
    }
    try {
      const url = new URL(link.href, location.href);
      if (url.hostname !== 'order.saas.cab') return;
      url.searchParams.delete('vid');
      url.searchParams.set('sid', sessionId);
      for (const [key, value] of Object.entries(utm)) {
        if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
      }
      link.href = url.href;
    } catch {
      /* 不改網址也不影響原本的連結 */
    }
  };

  const labelOf = (el) => {
    const raw =
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      el.querySelector?.('h3,strong')?.textContent ||
      el.textContent ||
      '';
    return String(raw).trim().replace(/\s+/g, ' ').slice(0, 60);
  };

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const like = target.closest('#likeProduct, [data-favorite-sku]');
    if (like) {
      // 甲片櫃有載入時由它統一管理狀態，並在伺服器成功後才送事件；
      // 沒載入時仍保留舊的按愛心事件，不讓收藏按鈕完全沒有追蹤。
      if (!window.MellowLibrary) {
        track('like', {
          sku: like.dataset.favoriteSku || like.dataset.sku || pageSku,
          liked: like.getAttribute('aria-pressed') === 'true',
          source: like.dataset.favoriteSource || 'product_detail',
        });
      }
      return;
    }

    const share = target.closest('#shareProduct');
    if (share) {
      track('share', {
        sku: pageSku || share.dataset.sku || '',
        method: navigator.share ? 'native' : 'copy',
      });
      return;
    }

    const card = target.closest('[data-product-link]');
    if (card) {
      track('product_click', {
        sku: card.dataset.sku || pageSku,
        context: card.dataset.context || 'unknown',
        href: card.getAttribute('href') || '',
      });
      return;
    }

    const size = target.closest('[data-size-option]');
    if (size) {
      const picker = size.closest('[data-size-picker]');
      track('size_select', {
        sku: picker?.dataset.sizeGroup || pageSku,
        value: size.dataset.sizeOption || '',
      });
      return;
    }

    const shape = target.closest('[data-shape-option]');
    if (shape) {
      const picker = shape.closest('[data-shape-picker]');
      track('shape_select', {
        sku: picker?.dataset.shapeGroup || pageSku,
        value: shape.dataset.shapeOption || '',
      });
      return;
    }

    const addToCart = target.closest('[data-add-to-cart]');
    if (addToCart) {
      /* 由 cart.js 在真的加入成功後送出，這裡不重複計數 */
      return;
    }

    const storeEntry = target.closest('[data-order-entry="store-pickup"]');
    if (storeEntry) {
      if (storeEntry.getAttribute('aria-disabled') !== 'true') {
        track('order_entry_click', {
          sku: storeEntry.dataset.orderSku || pageSku,
          method: 'store_pickup',
        });
        appendIdentity(storeEntry);
      }
      return;
    }

    const paypal = target.closest('[data-paypal-entry]');
    if (paypal) {
      if (paypal.dataset.paypalEntry !== 'disabled') {
        track('order_entry_click', {
          sku: paypal.dataset.orderSku || pageSku,
          method: 'paypal',
        });
      }
      return;
    }

    const checkout = target.closest('[data-cart-checkout], #checkoutLink');
    if (checkout) {
      if (checkout.getAttribute('aria-disabled') !== 'true') {
        track('checkout_click', { method: 'store_pickup' });
        appendIdentity(checkout);
      }
      return;
    }

    if (target.closest('[data-cart-action], #clearCart, #addItem')) return;

    const cartLink = target.closest('a[href]');
    if (cartLink) {
      const cartHref = cartLink.getAttribute('href') || '';
      const cartPath = new URL(cartHref, location.href).pathname;
      if (cartPath === '/cart' || cartPath.startsWith('/cart/')) {
        track('cart_open_action', {
          label: labelOf(cartLink),
          element: cartLink.id || String(cartLink.className || '').split(/\s+/)[0] || cartLink.tagName.toLowerCase(),
          href: cartPath,
          source: 'cart_link',
        });
        return;
      }
    }

    const actionable = target.closest('a[href], button, summary');
    if (!actionable || actionable === target.closest('[data-product-link]')) return;
    const href = actionable.getAttribute('href') || '';
    if (href.startsWith('mailto:') || href.startsWith('tel:')) return;
    track('ui_click', {
      label: labelOf(actionable),
      element: actionable.id || String(actionable.className || '').split(/\s+/)[0] || actionable.tagName.toLowerCase(),
      href: href ? new URL(href, location.href).pathname : '',
      trusted: event.isTrusted === true,
    });
  });

  /* 測試或跨頁導覽時，佇列裡如果有上次沒送出的，載入後先補送。 */
  if (queue.length) scheduleFlush(300);
})();
