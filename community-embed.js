/* 首頁／商品頁的社區精選嵌入。公開唯讀，不建立 Session、不顯示登入彈窗。 */
(function () {
  'use strict';
  const meta = document.querySelector('meta[name="mellow-api"]');
  const API = String(window.MELLOW_API_BASE || meta?.content || 'https://order.saas.cab').replace(/\/+$/, '');

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function timeText(iso) {
    const date = new Date(iso || '');
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }

  function avatar(author, size = 'sm') {
    const wrap = h('span', { class: `community-avatar community-avatar--${size}`, 'aria-hidden': 'true' });
    if (author?.avatar?.small) wrap.append(h('img', { src: author.avatar.small, alt: '', loading: 'lazy', decoding: 'async' }));
    else wrap.textContent = String(author?.nickname || '會').trim().slice(0, 1) || '會';
    return wrap;
  }

  function track(type, details) {
    try {
      window.MellowEngagement?.track?.(type, details || {});
    } catch {
      /* 追蹤不影響內容顯示 */
    }
  }

  const seen = new Set();
  let observer = null;
  function observe(card, postId) {
    if (!('IntersectionObserver' in window)) return;
    if (!observer) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const id = entry.target.dataset.postId;
            if (!id) continue;
            const key = `mellow_community_imp_${id}`;
            let already = seen.has(id);
            try {
              already = already || Boolean(sessionStorage.getItem(key));
              sessionStorage.setItem(key, '1');
            } catch {}
            if (!already) {
              seen.add(id);
              track('community_post_impression', { postId: id });
            }
            observer.unobserve(entry.target);
          }
        },
        { threshold: 0.45 },
      );
    }
    card.dataset.postId = postId;
    observer.observe(card);
  }

  function productRow(post, product) {
    const url = window.MellowCommunityContext?.productUrl
      ? window.MellowCommunityContext.productUrl(post, product)
      : `${product.url}?utm_source=community&utm_medium=community_post&utm_content=${encodeURIComponent(post.id)}`;
    return h(
      'a',
      {
        class: 'community-product',
        href: url,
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
      h('span', { class: 'community-product__text' }, h('strong', { text: product.name || product.sku }), h('span', { class: 'community-product__meta', text: product.availabilityLabel || '' })),
    );
  }

  function card(post, mode) {
    const article = h('article', { class: 'community-card' });
    const authorLink = h(
      'a',
      { class: 'community-author', href: `/community/profile/?u=${encodeURIComponent(post.author?.handle || '')}` },
      avatar(post.author, 'sm'),
      h('span', { text: post.author?.nickname || '會員' }),
    );
    const header = h('header', { class: 'community-card__header' }, authorLink);
    for (const badge of post.author?.badges || []) {
      if (badge.type === post.relation) continue;
      header.append(h('span', { class: `community-badge community-badge--${badge.type}`, title: badge.text || '' }, badge.label || ''));
    }
    header.append(h('span', { class: `community-badge community-badge--${post.relation || 'community'}`, title: post.disclosureText || '' }, post.relationLabel || '一般分享'));
    article.append(header);

    const postHref = post.sharePath || `/community/post/?id=${encodeURIComponent(post.id)}`;
    if (post.images?.length) {
      const media = h('a', {
        class: 'community-card__media',
        href: postHref,
        'aria-label': `查看 ${post.author?.nickname || '會員'} 的分享`,
        onClick: () => track('community_post_open', { postId: post.id }),
      }, h('img', { src: post.images[0].small, alt: `${post.author?.nickname || '會員'} 的分享圖片`, loading: 'lazy', decoding: 'async' }));
      if (post.images.length > 1) media.append(h('span', { class: 'community-card__count' }, `+${post.images.length - 1}`));
      article.append(media);
    }
    if (post.body) article.append(h('p', { class: 'community-card__body', text: post.body }));
    if (mode === 'home' && post.products?.length) {
      const products = h('div', { class: 'community-card__products' });
      products.append(productRow(post, post.products[0]));
      article.append(products);
    }
    if (post.topics?.length) {
      const topics = h('div', { class: 'community-card__topics' });
      for (const topic of post.topics.slice(0, 3)) topics.append(h('a', { class: 'community-tag', href: `/community/?topic=${encodeURIComponent(topic.slug)}` }, `#${topic.title}`));
      article.append(topics);
    }
    const footer = h('footer', { class: 'community-card__footer' });
    footer.append(
      h('span', { class: 'community-icon-button', style: 'cursor:default' }, `留言 ${post.commentCount ?? 0}`),
      h('a', { class: 'community-card__more', href: postHref, onClick: () => track('community_post_open', { postId: post.id }) }, '查看分享 →'),
    );
    article.append(footer);
    observe(article, post.id);
    return article;
  }

  async function getJson(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    let response, payload;
    try {
      response = await fetch(`${API}${path}`, {
        credentials: 'include', headers: { Accept: 'application/json' }, signal: controller.signal,
      });
      payload = await response.json();
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      const error = new Error(payload.error || '社區內容載入失敗');
      error.code = payload.code || '';
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  async function load(section) {
    if (section.dataset.loaded === '1') return;
    section.dataset.loaded = '1';
    const mode = section.dataset.mode === 'product' ? 'product' : 'home';
    const limit = Number(section.dataset.limit) || 3;
    const productId = section.dataset.productId || '';
    const grid = section.querySelector('[data-community-showcase-grid]');
    const empty = section.querySelector('[data-community-showcase-empty]');
    const loading = section.querySelector('[data-community-showcase-loading]');
    const title = section.querySelector('[data-community-showcase-title]');
    try {
      let posts = [];
      if (mode === 'product') {
        if (!productId) throw new Error('缺少商品編號');
        const data = await getJson(`/api/public/community/products/${encodeURIComponent(productId)}/posts?limit=${limit}`);
        posts = data.items || [];
      } else {
        const featured = await getJson(`/api/public/community/featured?limit=${limit}`);
        posts = featured.items || [];
        if (!posts.length) {
          const latest = await getJson(`/api/public/community/feed?tab=latest&limit=${limit}`);
          posts = latest.items || [];
          if (posts.length && title) title.textContent = '最新社區分享';
        }
      }
      loading.hidden = true;
      if (!posts.length) {
        empty.hidden = false;
        return;
      }
      grid.replaceChildren(...posts.map((post) => card(post, mode)));
    } catch (error) {
      loading.hidden = true;
      if (error.code === 'community_disabled' || error.status === 503) {
        section.hidden = true;
        return;
      }
      const failed = section.querySelector('[data-showcase-error]');
      failed.hidden = false;
      failed.querySelector('button').onclick = () => {
        failed.hidden = true;
        loading.hidden = false;
        delete section.dataset.loaded;
        load(section);
      };
    }
  }

  function boot() {
    for (const section of document.querySelectorAll('[data-community-showcase]')) {
      if (!('IntersectionObserver' in window)) { load(section); continue; }
      let timer;
      const start = () => {
        observer.disconnect();
        clearTimeout(timer);
        load(section);
      };
      const observer = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) start();
      }, { rootMargin: '480px' });
      observer.observe(section);
      // Give the initial gallery, recommendations and buy controls priority.
      if (!navigator.connection?.saveData) timer = setTimeout(start, 2400);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
