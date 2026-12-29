/* 社區前台共用：會員 Session、登入彈窗、安全 DOM 建立、貼文卡片與互動。
   所有會員文字都用 textContent 建立；不把使用者內容塞進 innerHTML。 */
(function () {
  'use strict';
  const meta = document.querySelector('meta[name="mellow-api"]');
  const API = String(window.MELLOW_API_BASE || meta?.content || 'https://order.saas.cab').replace(/\/+$/, '');
  const state = {
    user: null,
    csrfToken: '',
    config: { enabled: true, registrationMode: 'open', emailConfigured: true },
  };
  const REPORT_REASONS = {
    spam: '垃圾廣告／洗版',
    impersonation: '詐欺／假冒身分',
    harassment: '騷擾／辱罵／仇恨內容',
    privacy: '個人資料外洩',
    explicit: '色情／暴力／不適當內容',
    copyright: '侵犯著作權／肖像權',
    false_claim: '虛假購買或虛假體驗聲明',
    other: '其他',
  };

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (['hidden', 'disabled', 'checked', 'selected'].includes(key)) {
        node[key] = Boolean(value);
      } else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
    append(node, children);
    return node;
  }

  function append(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function toast(message, isError = false) {
    let box = document.querySelector('.community-toast');
    if (!box) {
      box = h('div', { class: 'community-toast', role: 'status', 'aria-live': 'polite' });
      document.body.append(box);
    }
    box.textContent = message;
    box.classList.toggle('community-toast--error', Boolean(isError));
    box.hidden = false;
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      box.hidden = true;
    }, 3600);
  }

  function apiError(payload, status) {
    const error = new Error(payload?.error || `HTTP ${status}`);
    error.status = status;
    error.code = payload?.code || '';
    error.retryAfterSec = Number(payload?.retryAfterSec || payload?.retryAfter || 0) || 0;
    return error;
  }

  async function rawRequest(path, { method = 'GET', body, headers = {}, csrf = false } = {}) {
    const requestHeaders = { Accept: 'application/json', ...headers };
    if (method !== 'GET') requestHeaders['X-Warehouse'] = '1';
    if (csrf && state.csrfToken) requestHeaders['X-Community-CSRF'] = state.csrfToken;
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';
    let response;
    try {
      const early = method === 'GET' && window.mellowFirstReads?.get(path);
      if (early) window.mellowFirstReads.delete(path);
      const request = method === 'GET' && window.mellowCommunityRead || fetch;
      response = (early && await early) || await request(`${API}${path}`, {
        method,
        headers: requestHeaders,
        credentials: 'include',
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.readError) throw response.readError;
    } catch {
      throw Object.assign(new Error('目前無法連線，請稍後再試'), { status: 0, code: 'network_error' });
    }
    const type = response.headers.get('content-type') || '';
    const payload = type.includes('json') ? await response.json().catch(() => ({})) : await response.text();
    if (!response.ok) {
      if (response.status === 401) {
        state.user = null;
        state.csrfToken = '';
      }
      throw apiError(payload, response.status);
    }
    return payload;
  }

  async function api(path, options = {}) {
    return rawRequest(path, { ...options, csrf: options.csrf !== false });
  }

  async function refresh() {
    try {
      const me = await rawRequest('/api/public/community/auth/me').catch(error => {
        if (error.status && error.status < 500) throw error;
        return rawRequest('/api/public/community/auth/me');
      });
      state.user = me.user || null;
      state.csrfToken = me.csrfToken || '';
      state.config = me.config || await rawRequest('/api/public/community/config').catch(() => ({ enabled:false }));
    } catch (error) {
      state.config = await rawRequest('/api/public/community/config').catch(() => state.config);
    }
    return state;
  }

  function safeNext(value) {
    const text = String(value || '').trim();
    if (!text.startsWith('/') || text.startsWith('//') || text.includes('\\') || /[\r\n\t]/.test(text)) return '';
    return text;
  }

  function currentPath() {
    return `${location.pathname}${location.search}${location.hash}`;
  }

  function timeText(iso) {
    const date = new Date(iso || '');
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }

  function money(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `NT$${n.toLocaleString('zh-TW')}` : '';
  }

  function avatar(author, size = 'md') {
    const wrapper = h('span', { class: `community-avatar community-avatar--${size}`, 'aria-hidden': 'true' });
    if (author?.avatar?.small) {
      wrapper.append(h('img', { src: author.avatar.small, alt: '', loading: 'lazy', decoding: 'async' }));
    } else {
      wrapper.textContent = String(author?.nickname || '會').trim().slice(0, 1) || '會';
    }
    return wrapper;
  }

  function badgeList(badges, className = 'community-badge') {
    return (badges || []).map((badge) =>
      h('span', { class: `${className} community-badge--${badge.type || 'community'}`, title: badge.text || '' }, badge.label || ''),
    );
  }

  function track(type, details = {}) {
    try {
      window.MellowEngagement?.track?.(type, details || {});
    } catch {
      /* 追蹤失敗不影響會員操作 */
    }
  }

  function productLink(post, product) {
    const base = window.MellowCommunityContext?.productUrl
      ? window.MellowCommunityContext.productUrl(post, product)
      : `${product.url}?utm_source=community&utm_medium=community_post&utm_content=${encodeURIComponent(post.id)}`;
    return h(
      'a',
      {
        class: 'community-product',
        href: base,
        onClick: () => {
          window.MellowCommunityContext?.set?.({
            postId: post.id,
            productId: product.id,
            productSlug: product.slug || '',
            productSku: product.sku || '',
          });
          track('community_product_click', { postId: post.id, productId: product.id });
        },
      },
      product.image ? h('img', { src: product.image, alt: '', loading: 'lazy', decoding: 'async' }) : null,
      h(
        'span',
        { class: 'community-product__text' },
        h('strong', { text: product.name || product.sku }),
        h(
          'span',
          { class: 'community-product__meta' },
          product.purchasable ? money(product.priceTwd) : product.availabilityLabel || '目前無法購買',
        ),
      ),
    );
  }

  const seenImpressions = new Set();
  let impressionObserver = null;
  function markImpression(card, postId) {
    const key = `mellow_community_imp_${postId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {
      if (seenImpressions.has(postId)) return;
      seenImpressions.add(postId);
    }
    track('community_post_impression', { postId });
  }
  function observeImpression(card, postId) {
    if (!('IntersectionObserver' in window)) return;
    if (!impressionObserver) {
      impressionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const id = entry.target.dataset.postId;
            if (id) markImpression(entry.target, id);
            impressionObserver.unobserve(entry.target);
          }
        },
        { threshold: 0.45 },
      );
    }
    card.dataset.postId = postId;
    impressionObserver.observe(card);
  }

  async function togglePostReaction(post, kind, button) {
    if (button.dataset.busy) return;
    const isLike = kind === 'like';
    const key = isLike ? 'liked' : 'bookmarked';
    const countKey = isLike ? 'likeCount' : 'bookmarkCount';
    const previous = Boolean(post.viewer?.[key]);
    const before = post[countKey] || 0;
    function paint(active, count) {
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', (active ? '取消' : '') + (isLike ? '按讚' : '收藏'));
      const number = button.querySelector('[data-count]');
      if (number) number.textContent = String(count);
      const label = button.querySelector('.community-button-text');
      if (!isLike && label) label.textContent = active ? '已收藏' : '收藏';
    }
    button.dataset.busy = '1';
    paint(!previous, Math.max(0, before + (previous ? -1 : 1)));
    try {
      const result = await api(`/api/public/community/posts/${encodeURIComponent(post.id)}/${kind}`, {
        method: 'POST', body: { active: !previous },
      });
      post.viewer = { ...post.viewer, [key]: result.active };
      post[countKey] = result.count;
      paint(result.active, result.count);
      if (isLike) track('community_like', { postId: post.id, liked: result.active });
      else track('community_bookmark', { postId: post.id, selected: result.active });
    } catch (error) {
      paint(previous, before);
      toast(error.message || '操作失敗，請稍後再試', true);
    } finally {
      delete button.dataset.busy;
    }
  }

  async function sharePost(post) {
    const url = `${API}/community-share/post/${encodeURIComponent(post.id)}`;
    const data = {
      title: `${post.author?.nickname || '會員'} 的社區分享`,
      text: post.body ? post.body.slice(0, 90) : '來看看這篇社區分享',
      url,
    };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(url);
        toast('已複製分享連結');
      }
      track('community_share', { postId: post.id });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      toast('無法分享，請手動複製網址列連結', true);
    }
  }

  function reactionButton(post, kind, onRequireLogin) {
    const isLike = kind === 'like';
    const active = isLike ? Boolean(post.viewer?.liked) : Boolean(post.viewer?.bookmarked);
    const button = h('button', {
      type: 'button',
      class: `community-icon-button ${active ? 'is-active' : ''}`,
      'aria-pressed': String(active),
      'aria-label': isLike ? (active ? '取消按讚' : '按讚') : active ? '取消收藏' : '收藏',
    });
    if (isLike) {
      append(button, [
        h('span', { 'aria-hidden': 'true' }, '♥'),
        h('span', { 'data-count': true }, String(post.likeCount ?? 0)),
      ]);
    } else {
      append(button, [
        h('span', { class: 'community-button-text' }, active ? '已收藏' : '收藏'),
      ]);
    }
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (onRequireLogin) onRequireLogin();
    });
    return button;
  }

  function postCard(post, options = {}) {
    const manage = Boolean(options.manage);
    const card = h('article', { class: `community-card ${manage ? 'community-card--manage' : ''}` });
    const authorLink = h('a', { class: 'community-author', href: `/community/profile/?u=${encodeURIComponent(post.author.handle || '')}` }, avatar(post.author, 'sm'), h('span', { text: post.author.nickname || '會員' }));
    const authorBadges = (post.author.badges || []).filter((badge) => badge.type !== post.relation);
    const header = h(
      'header',
      { class: 'community-card__header' },
      authorLink,
      h('div', { class: 'community-card__badges' }, ...badgeList(authorBadges, 'community-badge community-badge--author')),
      h('span', { class: `community-badge community-badge--${post.relation}`, title: post.disclosureText || '' }, post.relationLabel || '一般分享'),
    );
    if (post.isFeatured) header.append(h('span', { class: 'community-badge community-badge--featured' }, '精選'));
    card.append(header);

    if (post.images?.length) {
      const imageLink = h('a', {
        class: 'community-card__media',
        href: post.sharePath || `/community/post/?id=${encodeURIComponent(post.id)}`,
        'aria-label': `查看 ${post.author.nickname || '會員'} 的分享`,
        onClick: () => track('community_post_open', { postId: post.id }),
      }, h('img', {
        src: post.images[0].small,
        alt: `${post.author.nickname || '會員'} 的分享圖片`,
        loading: 'lazy',
        decoding: 'async',
      }));
      if (post.images.length > 1) imageLink.append(h('span', { class: 'community-card__count' }, `+${post.images.length - 1}`));
      if (!manage || post.status === 'published') card.append(imageLink);
    }

    if (post.body) card.append(h('p', { class: 'community-card__body', text: post.body }));

    if (post.products?.length) {
      const products = h('div', { class: 'community-card__products' });
      for (const product of post.products.slice(0, 2)) products.append(productLink(post, product));
      card.append(products);
    }

    if (post.topics?.length) {
      card.append(
        h(
          'div',
          { class: 'community-card__topics' },
          ...post.topics.map((topic) =>
            h('a', {
              class: 'community-tag',
              href: `/community/?topic=${encodeURIComponent(topic.slug)}`,
            }, `#${topic.title}`),
          ),
        ),
      );
    }

    const likeButton = reactionButton(post, 'like');
    likeButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      requireLogin(() => togglePostReaction(post, 'like', likeButton));
    });
    const bookmarkButton = reactionButton(post, 'bookmark');
    bookmarkButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      requireLogin(() => togglePostReaction(post, 'bookmark', bookmarkButton));
    });
    const footer = h('footer', { class: 'community-card__footer' });
    const shareButton = h('button', { type: 'button', class: 'community-icon-button' }, '分享');
    shareButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      sharePost(post);
    });
    footer.append(
      likeButton,
      h(
        'a',
        {
          class: 'community-icon-button',
          href: `${post.sharePath || `/community/post/?id=${encodeURIComponent(post.id)}`}#comments`,
          onClick: () => track('community_post_open', { postId: post.id }),
        },
        '留言 ',
        String(post.commentCount ?? 0),
      ),
      bookmarkButton,
      (!manage || post.status === 'published') ? shareButton : null,
    );
    if (!manage && post.status === 'published') {
      footer.append(
        h(
          'a',
          {
            class: 'community-card__more',
            href: post.sharePath || `/community/post/?id=${encodeURIComponent(post.id)}`,
            onClick: () => track('community_post_open', { postId: post.id }),
          },
          '查看貼文',
        ),
      );
    }
    card.append(footer);

    if (manage) {
      const manageRow = h('div', { class: 'community-card__manage' });
      const statusLabel = post.statusLabel || post.status || '';
      manageRow.append(h('span', { class: `community-status community-status--${post.status || 'draft'}` }, statusLabel));
      if (post.moderationReason) manageRow.append(h('span', { class: 'small muted' }, post.moderationReason));
      if (post.appealStatus === 'open') manageRow.append(h('span', { class: 'community-badge community-badge--community' }, '申訴中'));
      if (post.canEdit) {
        manageRow.append(
          h('a', { class: 'community-text-button', href: `/community/new/?id=${encodeURIComponent(post.id)}` }, '編輯'),
        );
      }
      if (post.canDelete) {
        const deleteButton = h('button', { type: 'button', class: 'community-text-button community-text-button--danger' }, '刪除');
        deleteButton.addEventListener('click', async () => {
          if (!window.confirm('確定要刪除這篇貼文嗎？刪除後不會公開顯示。')) return;
          deleteButton.disabled = true;
          try {
            await api(`/api/public/community/posts/${encodeURIComponent(post.id)}/delete`, { method: 'POST', body: {} });
            toast('貼文已刪除');
            options.onChanged?.();
          } catch (error) {
            toast(error.message || '刪除失敗', true);
            deleteButton.disabled = false;
          }
        });
        manageRow.append(deleteButton);
      }
      if (post.canAppeal) {
        const appealButton = h('button', { type: 'button', class: 'community-text-button' }, '申訴');
        appealButton.addEventListener('click', () => {
          openAppeal({ targetType: 'post', targetId: post.id, onDone: options.onChanged });
        });
        manageRow.append(appealButton);
      }
      card.append(manageRow);
    }

    if (!manage) observeImpression(card, post.id);
    card.dataset.postId = post.id;
    return card;
  }

  /* ------------------------------------------------------------------ 登入彈窗 */

  let loginModal = null;
  let loginState = { onSuccess: null, next: '', email: '' };
  let codeTimer = 0;
  let resendAt = 0;

  // Only an enum and a short-lived, per-tab attempt ID. Never send a return URL or credentials.
  const loginKey = 'club.login.metrics.v1';
  const loginPage = (path) => /checkout/.test(path) ? 'checkout' : /post/.test(path) ? 'post' : /community/.test(path) ? 'community' : 'shop';
  let attempt;
  function loginMetric(status, method, path) {
    try {
      if (status === 'open') {
        attempt = { at:Date.now(), id:crypto.randomUUID().slice(0,12), method:'none',
          entryPoint:loginPage(path || location.pathname),
          context:/FBAN|FBAV|FB_IAB|FB4A/i.test(navigator.userAgent) ? 'facebook' : 'browser' };
      } else if (!attempt) attempt = JSON.parse(sessionStorage.getItem(loginKey));
      if (!attempt || Date.now()-attempt.at > 900000) return;
      if (method) attempt.method = method;
      if (status === 'return' && (!attempt.success || loginPage(location.pathname) !== attempt.entryPoint)) return;
      if (status === 'cancel' && attempt.success) return;
      if (status === 'open' && attempt.success) return;
      const {context, entryPoint, id} = attempt;
      track('member_login', {status, method:attempt.method, context, entryPoint, groupId:id});
      if (status === 'success') attempt.success = true;
      if (['cancel','return'].includes(status)) {
        sessionStorage.removeItem(loginKey);
        attempt = null;
      } else sessionStorage.setItem(loginKey, JSON.stringify(attempt));
    } catch { /* Login remains usable without storage. */ }
  }

  function ensureLoginModal() {
    if (loginModal) return loginModal;
    const overlay = h('div', { class: 'community-modal', hidden: true, 'data-community-login': true });
    overlay.innerHTML = `
      <div class="community-modal__backdrop" data-close></div>
      <div class="community-modal__card" role="dialog" aria-modal="true" aria-labelledby="communityLoginTitle">
        <button class="community-modal__close" type="button" aria-label="關閉" data-close>×</button>
        <h2 class="community-modal__title" id="communityLoginTitle">登入社區</h2>
        <p class="community-modal__lead" data-lead>用 Email 驗證碼登入；不需要密碼。</p>
        <section data-step="email">
          <div data-google-wrap hidden>
            <button type="button" data-google class="club-google">
              <img alt="" width="20" height="20" data-google-icon />
              使用 Google 帳戶登入
            </button>
            <p data-google-browser class="community-form__note" hidden>請點右上角選單，選擇「在外部瀏覽器開啟」，再使用 Google 登入。也可以直接用下方 Email 驗證碼。</p>
            <p class="community-form__note">已有會員請選原信箱。<a href="/privacy/">隱私權政策</a></p>
          </div>
          <label class="community-field">
            <span>Email</span>
            <input type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="you@example.com" data-email />
          </label>
          <div class="community-form__error" data-error="email" hidden></div>
          <button class="community-button community-button--primary community-button--full" type="button" data-send>寄送驗證碼</button>
        </section>
        <section data-step="code" hidden>
          <p class="community-form__note" data-code-target></p>
          <label class="community-field">
            <span>6 位數驗證碼</span>
            <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" data-code />
          </label>
          <div class="community-form__error" data-error="code" hidden></div>
          <button class="community-button community-button--primary community-button--full" type="button" data-verify>驗證並登入</button>
          <div class="community-modal__row">
            <button class="community-text-button" type="button" data-resend disabled>重新寄送</button>
            <button class="community-text-button" type="button" data-back>換一個 Email</button>
          </div>
        </section>
        <section data-step="profile" hidden>
          <label class="community-field">
            <span>公開暱稱（必填）</span>
            <input type="text" maxlength="20" autocomplete="nickname" placeholder="2–20 個字" data-nickname />
          </label>
          <label class="community-check">
            <input type="checkbox" data-consent />
            <span>我已閱讀並同意 <a href="/community/rules/" target="_blank" rel="noopener">社區規範</a>、<a href="/privacy/" target="_blank" rel="noopener">隱私權政策</a> 與 <a href="/terms/" target="_blank" rel="noopener">服務條款</a>。</span>
          </label>
          <p class="community-form__note">頭像與簡介可以之後在個人中心補上。</p>
          <div class="community-form__error" data-error="profile" hidden></div>
          <button class="community-button community-button--primary community-button--full" type="button" data-save-profile>完成設定</button>
        </section>
        <p class="community-modal__fine">
          不強制手機號碼、真實姓名、生日或地址。購物結帳時會使用已驗證的會員信箱，下單前仍須確認訂單。
        </p>
      </div>`;
    document.body.append(overlay);
    const step = (name) => overlay.querySelector(`[data-step="${name}"]`);
    const showError = (name, message) => {
      const node = overlay.querySelector(`[data-error="${name}"]`);
      node.textContent = message || '';
      node.hidden = !message;
    };
    const setBusy = (button, busy, text) => {
      button.disabled = busy;
      if (text) button.textContent = text;
    };
    const emailInput = overlay.querySelector('[data-email]');
    const codeInput = overlay.querySelector('[data-code]');
    const nicknameInput = overlay.querySelector('[data-nickname]');
    const consentInput = overlay.querySelector('[data-consent]');
    const sendButton = overlay.querySelector('[data-send]');
    const verifyButton = overlay.querySelector('[data-verify]');
    const saveButton = overlay.querySelector('[data-save-profile]');
    const resendButton = overlay.querySelector('[data-resend]');
    const targetLabel = overlay.querySelector('[data-code-target]');
    const google = overlay.querySelector('[data-google]');
    google.addEventListener('click', async () => {
      loginMetric('select','google');
      google.disabled = true;
      showError('email', '');
      try {
        const target = new URL(loginState.next || currentPath(), location.origin);
        target.searchParams.delete('login');
        target.searchParams.delete('next');
        target.searchParams.delete('google');
        sessionStorage.setItem('club-login-return', target.pathname + target.search + target.hash);
        const {url} = await api('/api/public/community/auth/google/start', {method:'POST',body:{}});
        if (new URL(url).origin !== 'https://accounts.google.com') throw new Error();
        location.assign(url);
      } catch {
        loginMetric('error','google');
        showError('email', '無法開啟 Google，請再試一次或改用 Email 驗證碼。');
      } finally {
        google.disabled = false;
      }
    });

    const setStep = (name) => {
      const embedded = /FBAN|FBAV|FB_IAB|Instagram|Line\/|; wv\)/i.test(navigator.userAgent);
      const enabled = Boolean(state.config.googleEnabled);
      overlay.querySelector('[data-google-wrap]').hidden = !enabled;
      overlay.querySelector('[data-google-browser]').hidden = !embedded;
      google.hidden = embedded;
      if (enabled && !embedded) overlay.querySelector('[data-google-icon]').src = '/google-g.svg';
      for (const node of overlay.querySelectorAll('[data-step]')) node.hidden = node.dataset.step !== name;
      overlay.querySelector('[data-lead]').textContent =
        name === 'profile'
          ? '先設定一個公開暱稱，就可以開始分享與互動。'
          : name === 'code'
            ? '請輸入寄到 Email 的 6 位數驗證碼。'
            : state.config.inviteOnly ? '請使用受邀的信箱登入。' : enabled ? '選擇登入方式，繼續分享你的美甲日常。' : '用 Email 驗證碼登入，不需要密碼。';
      overlay.querySelector('#communityLoginTitle').textContent = name === 'profile' ? '設定公開暱稱' : '登入社區';
      const focusTarget = name === 'profile' ? nicknameInput : name === 'code' ? codeInput : enabled ? overlay.querySelector('[role=dialog]') : emailInput;
      if (focusTarget?.getAttribute('role') === 'dialog') focusTarget.tabIndex = -1;
      window.setTimeout(() => focusTarget?.focus(), 50);
    };
    const updateResend = () => {
      const remain = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      resendButton.disabled = remain > 0;
      resendButton.textContent = remain > 0 ? `重新寄送（${remain}s）` : '重新寄送';
    };
    const stopCodeTimer = () => {
      if (codeTimer) window.clearInterval(codeTimer);
      codeTimer = 0;
    };
    const startCodeTimer = () => {
      stopCodeTimer();
      codeTimer = window.setInterval(updateResend, 500);
      updateResend();
    };
    const close = () => {
      if (!overlay.hidden && !state.user) loginMetric('cancel');
      overlay.hidden = true;
      stopCodeTimer();
      showError('email', '');
      showError('code', '');
      showError('profile', '');
      loginState = { onSuccess: null, next: '', email: '' };
    };
    const finish = async () => {
      const pending = { ...loginState };
      close();
      renderAccounts();
      if (!pending.next || pending.next === currentPath()) loginMetric('return');
      if (pending.onSuccess) {
        try {
          await pending.onSuccess();
        } catch (error) {
          toast(error?.message || '操作失敗，請稍後再試', true);
        }
        return;
      }
      if (pending.next && pending.next !== currentPath()) {
        location.href = pending.next;
      }
    };
    overlay.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', close));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });
    emailInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') sendButton.click();
    });
    codeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') verifyButton.click();
    });
    nicknameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') saveButton.click();
    });
    overlay.querySelector('[data-back]').addEventListener('click', () => {
      showError('code', '');
      setStep('email');
      emailInput.focus();
    });
    sendButton.addEventListener('click', async () => {
      loginMetric('select','email');
      const email = emailInput.value.trim();
      showError('email', '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showError('email', '請輸入正確的 Email');
        return;
      }
      if (!state.config.emailConfigured) {
        showError('email', '會員驗證郵件尚未設定，請先聯絡客服');
        return;
      }
      setBusy(sendButton, true, '寄送中…');
      try {
        await api('/api/public/community/auth/request-code', {
          method: 'POST',
          body: { email },
          csrf: false,
        });
        loginState.email = email;
        targetLabel.textContent = `驗證碼已寄出（若這個 Email 可以使用）。請檢查 ${email} 的收件匣與垃圾郵件。`;
        codeInput.value = '';
        resendAt = Date.now() + 60_000;
        showError('code', '');
        setStep('code');
        startCodeTimer();
      } catch (error) {
        loginMetric('error','email');
        showError('email', error.message || '寄送失敗，請稍後再試');
      } finally {
        setBusy(sendButton, false, '寄送驗證碼');
      }
    });
    verifyButton.addEventListener('click', async () => {
      const code = codeInput.value.replace(/\s+/g, '');
      showError('code', '');
      if (!/^\d{6}$/.test(code)) {
        showError('code', '請輸入 6 位數驗證碼');
        return;
      }
      setBusy(verifyButton, true, '驗證中…');
      try {
        await api('/api/public/community/auth/verify-code', {
          method: 'POST',
          body: { email: loginState.email, code },
          csrf: false,
        });
        await refresh();
        if (!state.user) throw new Error('登入狀態建立失敗，請再試一次');
        loginMetric('success','email');
        if (state.user.profileComplete) {
          await finish();
        } else {
          nicknameInput.value = state.user.nickname || '';
          setStep('profile');
        }
      } catch (error) {
        loginMetric('error','email');
        showError('code', error.message || '驗證失敗，請再試一次');
      } finally {
        setBusy(verifyButton, false, '驗證並登入');
      }
    });
    resendButton.addEventListener('click', async () => {
      if (resendButton.disabled || !loginState.email) return;
      resendButton.disabled = true;
      try {
        await api('/api/public/community/auth/request-code', {
          method: 'POST',
          body: { email: loginState.email },
          csrf: false,
        });
        resendAt = Date.now() + 60_000;
        codeInput.value = '';
        startCodeTimer();
        toast('驗證碼已重新寄出');
      } catch (error) {
        const remain = Number(error.retryAfterSec) || 0;
        if (remain) resendAt = Date.now() + remain * 1000;
        showError('code', error.message || '重新寄送失敗');
        startCodeTimer();
      }
    });
    saveButton.addEventListener('click', async () => {
      const nickname = nicknameInput.value.trim();
      showError('profile', '');
      if (nickname.length < 2 || nickname.length > 20) {
        showError('profile', '暱稱需為 2–20 個字');
        return;
      }
      if (!consentInput.checked) {
        showError('profile', '請先閱讀並同意社區規範與隱私權政策');
        return;
      }
      setBusy(saveButton, true, '儲存中…');
      try {
        const result = await api('/api/public/community/me/profile', {
          method: 'POST',
          body: { nickname, acceptRules: true },
        });
        state.user = result.user || state.user;
        state.csrfToken = result.csrfToken || state.csrfToken;
        if (result.config) state.config = result.config;
        await finish();
      } catch (error) {
        showError('profile', error.message || '儲存失敗，請稍後再試');
      } finally {
        setBusy(saveButton, false, '完成設定');
      }
    });
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
    loginModal = { overlay, setStep, close, emailInput, codeInput, showError, resendButton, stopCodeTimer };
    return loginModal;
  }

  function openLogin({ onSuccess = null, next = '' } = {}) {
    if (state.user && state.user.profileComplete) {
      if (typeof onSuccess === 'function') return Promise.resolve(onSuccess());
      if (safeNext(next) && next !== currentPath()) location.href = safeNext(next);
      return undefined;
    }
    if (!state.config.enabled) {
      toast('社區功能目前尚未開放', true);
      return undefined;
    }
    const modal = ensureLoginModal();
    const nextPath = safeNext(next);
    if (!state.user && modal.overlay.hidden) loginMetric('open', null, nextPath);
    loginState = { onSuccess: typeof onSuccess === 'function' ? onSuccess : null, next: nextPath, email: '' };
    modal.overlay.hidden = false;
    modal.showError('email', '');
    modal.showError('code', '');
    modal.showError('profile', '');
    if (!state.config.emailConfigured && !state.config.googleEnabled) {
      modal.showError('email', '會員驗證郵件尚未設定，請先聯絡客服');
    } else {
      modal.showError('email', '');
    }
    if (state.user && !state.user.profileComplete) {
      const nickname = modal.overlay.querySelector('[data-nickname]');
      nickname.value = state.user.nickname || '';
      modal.setStep('profile');
    } else {
      modal.setStep('email');
      try { modal.emailInput.value = sessionStorage.getItem('mellow_last_login_email') || ''; }
      catch { modal.emailInput.value = ''; }
    }
    modal.overlay.querySelector('[data-consent]').checked = Boolean(
      state.user?.consents && state.user.consents.privacy?.version,
    );
    return undefined;
  }

  function requireLogin(callback) {
    if (state.user && state.user.profileComplete) {
      return Promise.resolve(callback());
    }
    return openLogin({ onSuccess: typeof callback === 'function' ? callback : undefined });
  }

  /* ------------------------------------------------------------------ 通用小表單 */

  function openFormModal({ title, lead, fields, submitLabel = '送出', onSubmit, successMessage = '已送出' }) {
    const overlay = h('div', { class: 'community-modal community-modal--open', 'data-community-form-modal': true });
    const card = h('div', { class: 'community-modal__card', role: 'dialog', 'aria-modal': 'true' });
    const id = `community-form-${Date.now()}`;
    card.append(
      h('button', { class: 'community-modal__close', type: 'button', 'aria-label': '關閉', onClick: () => close() }, '×'),
      h('h2', { class: 'community-modal__title', id }, title),
      lead ? h('p', { class: 'community-modal__lead', text: lead }) : null,
    );
    const form = h('form', { class: 'community-form' });
    for (const field of fields) form.append(field);
    const error = h('div', { class: 'community-form__error', hidden: true });
    const submit = h('button', { class: 'community-button community-button--primary community-button--full', type: 'submit' }, submitLabel);
    form.append(error, submit);
    card.append(form, h('p', { class: 'community-modal__fine', text: '送出後仍可依社區規範與申訴流程處理；我們不會因為你的意見不利於店鋪而刪除內容。' }));
    overlay.append(h('div', { class: 'community-modal__backdrop', onClick: () => close() }), card);
    const close = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.hidden = true;
      submit.disabled = true;
      try {
        await onSubmit(new FormData(form), form);
        toast(successMessage);
        close();
      } catch (errorObject) {
        error.textContent = errorObject.message || '送出失敗，請稍後再試';
        error.hidden = false;
      } finally {
        submit.disabled = false;
      }
    });
    document.body.append(overlay);
    overlay.querySelector('input, select, textarea')?.focus();
    return { overlay, close, form };
  }

  function field(labelText, control) {
    return h('label', { class: 'community-field' }, h('span', { text: labelText }), control);
  }

  function openReport({ targetType, targetId, postId = '', onDone } = {}) {
    requireLogin(() => {
      const select = h('select', { name: 'reason', required: true });
      select.append(h('option', { value: '' }, '請選擇原因'));
      for (const [value, label] of Object.entries(REPORT_REASONS)) select.append(h('option', { value }, label));
      const textarea = h('textarea', {
        name: 'description',
        rows: '4',
        maxlength: '500',
        placeholder: '可補充說明（選填，最多 500 字）',
      });
      openFormModal({
        title: '檢舉內容',
        lead: '檢舉會交由社區審核人員人工處理；不會自動刪除。',
        fields: [field('檢舉原因', select), field('補充說明', textarea)],
        submitLabel: '送出檢舉',
        successMessage: '已送出檢舉，謝謝你協助維護社區。',
        onSubmit: async (data) => {
          const result = await api('/api/public/community/reports', {
            method: 'POST',
            body: {
              targetType,
              targetId,
              reason: String(data.get('reason') || ''),
              description: String(data.get('description') || ''),
            },
          });
          track('community_report_submitted', { postId: postId || (targetType === 'post' ? targetId : ''), reasonCode: String(data.get('reason') || '') });
          onDone?.(result);
        },
      });
    });
  }

  function openAppeal({ targetType, targetId, onDone } = {}) {
    requireLogin(() => {
      const textarea = h('textarea', {
        name: 'reason',
        rows: '5',
        maxlength: '1000',
        required: true,
        minlength: '5',
        placeholder: '請說明你認為內容被誤判的原因（至少 5 個字）',
      });
      openFormModal({
        title: '提出申訴',
        lead: '申訴會由社區審核人員人工檢視；審核期間內容維持不公開。',
        fields: [field('申訴說明', textarea)],
        submitLabel: '送出申訴',
        successMessage: '已送出申訴，我們會再檢視。',
        onSubmit: async (data) => {
          const result = await api('/api/public/community/appeals', {
            method: 'POST',
            body: { targetType, targetId, reason: String(data.get('reason') || '') },
          });
          onDone?.(result);
        },
      });
    });
  }

  async function logout() {
    try {
      await api('/api/public/community/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* 即使 API 失敗，仍清掉前端狀態 */
    }
    state.user = null;
    state.csrfToken = '';
    renderAccounts();
    location.href = '/community/';
  }

  async function refreshAccountContent() {
    await refresh();
    renderAccounts();
    return state;
  }


  function drawFollowing() {
    const user = state.user;
    for (const count of document.querySelectorAll('[data-unread]')) {
      count.hidden = !user?.unread;
      count.textContent = user?.unread || '';
    }
    for (const button of document.querySelectorAll('[data-follow-handle]')) {
      const handle = button.dataset.followHandle;
      button.hidden = user?.handle === handle;
      const active = user?.following?.some(row => row.handle === handle) || false;
      button.setAttribute('aria-pressed', String(active));
      button.textContent = active ? '已追蹤' : '＋追蹤';
    }
  }

  function followButton(author) {
    const active = state.user?.following?.some(row => row.handle === author.handle) || false;
    const button = h('button', { type:'button', class:'club-follow', dataset:{followHandle:author.handle},
      'aria-pressed':String(active), hidden:state.user?.handle === author.handle }, active ? '已追蹤' : '＋追蹤');
    button.onclick = () => requireLogin(async () => {
      if (state.user.handle === author.handle) return drawFollowing();
      const peers = [...document.querySelectorAll('[data-follow-handle]')].filter(b=>b.dataset.followHandle===author.handle);
      for (const b of peers) { b.disabled=true; b.textContent='更新中…'; }
      try {
        const next = !state.user.following?.some(row => row.handle === author.handle);
        const result = await api('/api/public/community/following',{method:'POST',body:{handle:author.handle,active:next}});
        Object.assign(state.user,result);
        drawFollowing();
        toast(next ? '已追蹤，有新分享時會在「追蹤」提醒你' : '已取消追蹤');
        if (!next && new URLSearchParams(location.search).get('tab') === 'following') location.reload();
      } catch (e) { toast(e.message,true); }
      finally { peers.forEach(b=>b.disabled=false); drawFollowing(); }
    });
    return button;
  }

  function renderAccounts() {
    drawFollowing();
    for (const slot of document.querySelectorAll('[data-community-account]')) {
      clear(slot);
      if (!state.config.enabled) {
        slot.append(h('span', { class: 'small muted' }, '社區尚未開放'));
        continue;
      }
      if (state.user) {
        slot.append(
          h(
            'a',
            { class: 'community-account__chip', href: '/community/me/' },
            avatar(state.user, 'xs'),
            h('span', { text: state.user.nickname || '我的' }),
          ),

          h('button', { class: 'community-account__link', type: 'button', onClick: logout }, '登出'),
        );
      } else {
        slot.append(
          h(
            'button',
            {
              class: 'community-button community-button--ghost community-button--sm',
              type: 'button',
              onClick: () => openLogin({ onSuccess: () => location.reload() }),
            },
            '登入／加入',
          ),
        );
      }
    }
  }

  const ui = {
    state,
    API,
    api,
    rawRequest,
    refresh,
    refreshAccountContent,
    renderAccounts,
    requireLogin,
    openLogin,
    logout,
    openReport,
    openAppeal,
    postCard, followButton, drawFollowing, reactionButton, observeImpression,
    avatar,
    timeText,
    money,
    h,
    clear,
    toast,
    track,
    safeNext,
    badgeList,
    field,
    productLink,
    togglePostReaction,
    sharePost,
  };

  ui.ready = (async () => {
    await refresh();
    renderAccounts();
    const params = new URLSearchParams(location.search);
    if (state.user && !params.has('google')) loginMetric('return');
    if (params.has('google') && location.pathname === '/community/') {
      loginMetric(state.user ? 'success' : ['cancel','cancelled','denied'].includes(params.get('google')) ? 'cancel' : 'error', 'google');
      if (state.user?.profileComplete) loginMetric('return');
      let next = '';
      try {
        next = safeNext(sessionStorage.getItem('club-login-return'));
        sessionStorage.removeItem('club-login-return');
      } catch {}
      history.replaceState(null, '', '/community/');
      const resume = () => {
        if (next && next !== '/community/' && new URL(next, location.origin).origin === location.origin) location.replace(next);
        else location.reload();
      };
      if (state.user?.profileComplete) {
        if (next && next !== '/community/') resume();
      } else {
        openLogin({onSuccess:resume});
        if (!state.user && params.get('google')!=='cancel') loginModal?.showError('email', 'Google 登入未完成，請重試或改用 Email 驗證碼。');
      }
    }
    if (params.get('login') === '1' && (!state.user || !state.user.profileComplete)) {
      const next = safeNext(params.get('next') || '');
      openLogin({
        next,
        onSuccess: () => {
          const url = new URL(location.href);
          url.searchParams.delete('login');
          url.searchParams.delete('next');
          if (next) {
            location.href = next;
            return;
          }
          history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
          location.reload();
        },
      });
    }
    window.dispatchEvent(new CustomEvent('mellow-community-ready'));
    return ui;
  })();

  window.MellowCommunity = ui;
})();
