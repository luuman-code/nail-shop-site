/**
 * 商店商品頁輕量預取。
 *
 * 使用者在卡片上 hover／按下時，以及頁面閒置時，預取可見商品頁的 HTML。
 * 只快取 HTML（約 20–30KB），圖片仍由圖片本身的 preload／lazy 流程控制，
 * 避免為了「快一點」一次抓走大量高畫質照片。
 */
(function () {
  var seen = new Set();
  var idleTimer = 0;
  var scrollTimer = 0;
  var earlyTimer = 0;
  var idleJob = 0;
  function limited() {
    var network = navigator.connection;
    return network && (network.saveData || /(^|-)2g/.test(network.effectiveType || ''));
  }

  function eligible(href) {
    if (!href) return '';
    try {
      var url = new URL(href, location.href);
      if (url.origin !== location.origin) return '';
      if (!/^\/products\/[^/]+\/?$/.test(url.pathname)) return '';
      if (url.pathname === location.pathname) return '';
      return url.pathname;
    } catch (error) {
      return '';
    }
  }

  function prefetch(href) {
    var path = eligible(href);
    if (!path || seen.has(path) || limited()) return false;
    seen.add(path);
    var link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = path;
    link.as = 'document';
    document.head.append(link);
    return true;
  }

  function linkFrom(target) {
    return target && target.closest ? target.closest('a[href]') : null;
  }

  document.addEventListener(
    'pointerover',
    function (event) {
      var link = linkFrom(event.target);
      if (link) prefetch(link.getAttribute('href') || '');
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerdown',
    function (event) {
      var link = linkFrom(event.target);
      if (link) prefetch(link.getAttribute('href') || '');
    },
    { passive: true },
  );
  document.addEventListener(
    'focusin',
    function (event) {
      var link = linkFrom(event.target);
      if (link) prefetch(link.getAttribute('href') || '');
    },
    { passive: true },
  );

  function markImageError(img) {
    if (!img || img.tagName !== 'IMG' || !img.closest) return;
    var media = img.closest('.product-card__media');
    if (!media) return;
    media.classList.add('is-error');
    // 替代文字只在使用者真的遇到圖片載入失敗時才建立。
    // 之前把文字寫在 HTML 裡再用 CSS 隱藏，文字型抓取器會把它當成頁面錯誤。
    if (!media.querySelector('.product-card__fallback')) {
      var fallback = document.createElement('span');
      fallback.className = 'product-card__fallback';
      fallback.setAttribute('role', 'img');
      fallback.setAttribute('aria-label', '商品圖片暫時無法載入');
      fallback.textContent = '商品圖片暫時無法載入';
      media.append(fallback);
    }
  }

  function scanBrokenCovers() {
    var images = document.querySelectorAll('.product-card__media img');
    for (var i = 0; i < images.length; i += 1) {
      if (images[i].complete && images[i].naturalWidth === 0) markImageError(images[i]);
    }
  }

  // 商品卡片圖片失敗時，不留下破圖；換成可讀的替代畫面。
  document.addEventListener(
    'error',
    function (event) {
      markImageError(event.target);
    },
    true,
  );

  function visibleProductLinks(limit) {
    if (document.visibilityState === 'hidden' || document.readyState === 'loading' || limited()) return;
    var max = Number(limit) > 0 ? Number(limit) : 4;
    var links = Array.prototype.slice.call(
      document.querySelectorAll('a[data-product-link]:not([aria-hidden="true"]), .library-card a[href^="/products/"]'),
    );
    var chosen = 0;
    for (var i = 0; i < links.length && chosen < max; i += 1) {
      var link = links[i];
      if (!link || link.closest('[hidden],[inert]') || link.offsetParent === null) continue;
      var rect = link.getBoundingClientRect();
      if (rect.bottom < -160 || rect.top > innerHeight * 2 + 300) continue;
      var href = link.getAttribute('href') || '';
      if (eligible(href)) {
        prefetch(href);
        chosen += 1;
      }
    }
  }

  function scheduleIdle() {
    window.clearTimeout(idleTimer);
    window.clearTimeout(earlyTimer);
    if (idleJob && window.cancelIdleCallback) window.cancelIdleCallback(idleJob);
    if (limited()) return;
    var run = function () {
      visibleProductLinks(4);
    };
    // 先抓前兩張可見商品頁（HTML 很小），其餘等閒置再抓；手機點擊前不必等到完全 idle。
    earlyTimer = window.setTimeout(function () {
      visibleProductLinks(2);
    }, 320);
    if (typeof window.requestIdleCallback === 'function') {
      idleJob = window.requestIdleCallback(run, { timeout: 1300 });
    } else {
      idleTimer = window.setTimeout(run, 1300);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      function () {
        scanBrokenCovers();
        scheduleIdle();
      },
      { once: true },
    );
  } else {
    scanBrokenCovers();
    scheduleIdle();
  }

  window.addEventListener(
    'scroll',
    function () {
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(function () {
        visibleProductLinks(4);
      }, 360);
    },
    { passive: true },
  );

  window.MellowPrefetch = {
    href: prefetch,
    visible: visibleProductLinks,
    schedule: scheduleIdle,
  };
})();
