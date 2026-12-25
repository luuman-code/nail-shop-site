/* 社區來源的跨頁歸因：只存在 sessionStorage，保留 24 小時。
   社區貼文點擊商品時寫入；商品頁、購物車、結帳頁讀取並發出對應事件。
   不儲存會員資料，也不影響購物車或訂單本身的邏輯。 */
(function () {
  var KEY = 'mellow_community_context_v1';
  var TTL = 24 * 60 * 60 * 1000;

  function read() {
    try {
      var raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.postId || !data.at || Date.now() - data.at > TTL) {
        sessionStorage.removeItem(KEY);
        return null;
      }
      return data;
    } catch (e) {
      return null;
    }
  }

  function write(context) {
    if (!context || !context.postId) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ ...context, at: Date.now() }));
    } catch (e) {
      /* 隱私模式不影響購物 */
    }
  }

  function clear() {
    try {
      sessionStorage.removeItem(KEY);
    } catch (e) {}
  }

  function currentProductSlug() {
    var match = /^\/products\/([^/]+)\/?$/.exec(location.pathname);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function productUrl(post, product) {
    var path = String(product && product.url ? product.url : '/').split(/[?#]/)[0];
    var params = new URLSearchParams();
    params.set('utm_source', 'community');
    params.set('utm_medium', 'community_post');
    params.set('utm_campaign', 'community_share');
    if (post && post.id) params.set('utm_content', String(post.id));
    if (product && product.id) params.set('utm_term', String(product.id));
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + params.toString();
  }

  function track(type, meta) {
    try {
      window.MellowEngagement?.track?.(type, meta || {});
    } catch (e) {}
  }

  function trackLanding() {
    var ctx = read();
    if (!ctx) return;
    if (location.pathname.indexOf('/checkout') === 0) {
      if (!ctx.checkoutTracked) {
        track('community_begin_checkout', { postId: ctx.postId, productId: ctx.productId || '' });
      }
      return;
    }
    var slug = currentProductSlug();
    if (slug && ctx.productSlug && slug === ctx.productSlug) {
      track('community_product_view', { postId: ctx.postId, productId: ctx.productId || '', sku: ctx.productSku || '' });
    }
  }

  window.MellowCommunityContext = {
    read: read,
    set: write,
    clear: clear,
    productUrl: productUrl,
    currentProductSlug: currentProductSlug,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', trackLanding, { once: true });
  } else {
    trackLanding();
  }
})();
