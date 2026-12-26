/* 首頁「質感選款」：從全部可販售商品隨機挑 4 款，固定雙數；定期換一批，滑鼠／鍵盤停留時暫停。
   換批時先預載下一批圖片，再用交錯淡出／淡入與輕微上浮動畫，避免卡片突然跳換。 */
(function () {
  function initCarousel(grid, pool) {
  if (!grid || !pool || !window.MellowTiles) return;

  const cards = [...pool.querySelectorAll('.product-card-wrap, [data-card]')];
  const asTile = (node) => node.dataset.card
    ? window.MellowTiles.tile({sku:node.dataset.sku, ...JSON.parse(node.dataset.card)}, node.dataset.context || 'featured')
    : node.cloneNode(true);
  if (!cards.length) return;

  const COUNT = Math.min(4, cards.length);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ROTATE_MS = 15000;
  const PRELOAD_LEAD_MS = 2000;
  let timer = 0;
  let preloadTimer = 0;
  let hovered = false;
  let visible = !('IntersectionObserver' in window);
  let focused = false;
  let queued = null;
  let preloadPromise = Promise.resolve();
  let swapping = false;

  const signature = (list) =>
    list
      .map(
        (card) =>
          card.querySelector('.product-card')?.getAttribute('href') || card.getAttribute('href') || '',
      )
      .join('|');
  const shuffle = (list) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const pick = (previous) => {
    let chosen = shuffle(cards).slice(0, COUNT);
    for (let i = 0; i < 6 && cards.length > COUNT && signature(chosen) === previous; i += 1) {
      chosen = shuffle(cards).slice(0, COUNT);
    }
    return chosen.map(asTile);
  };

  const imageOf = (card) => card.querySelector('.product-card__media img');
  const preload = (list) =>
    Promise.all(
      list.map((card) => {
        const img = imageOf(card);
        if (!img || (img.complete && img.naturalWidth > 0)) return Promise.resolve();
        const src = img.getAttribute('src');
        if (!src) return Promise.resolve();
        return new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            resolve();
          };
          const loader = new Image();
          loader.onload = finish;
          loader.onerror = finish;
          loader.fetchPriority = 'low';
          loader.sizes = img.sizes;
          if (img.srcset) loader.srcset = img.srcset;
          loader.src = src;
          window.setTimeout(finish, 1600);
        });
      }),
    );

  let current = signature([...grid.querySelectorAll('.product-card-wrap')]);
  const render = (list) => {
    current = signature(list);
    grid.replaceChildren(...list);
    window.MellowLibrary?.paintFavoriteButtons?.();
  };

  const canAnimate = () => !reduceMotion.matches && typeof Element.prototype.animate === 'function';
  const swap = async (list) => {
    const oldCards = [...grid.querySelectorAll('.product-card-wrap')];
    if (canAnimate() && oldCards.length) {
      oldCards.forEach((card) => {
        card.style.willChange = 'transform, opacity';
      });
      const out = oldCards.map((card, i) =>
        card.animate(
          [
            { opacity: 1, transform: 'translateY(0) scale(1)' },
            { opacity: 0, transform: 'translateY(-8px) scale(0.985)' },
          ],
          {
            duration: 240,
            delay: i * 28,
            easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
            fill: 'forwards',
          },
        ),
      );
      await Promise.all(out.map((animation) => animation.finished.catch(() => {})));
    }
    render(list);
    if (canAnimate()) {
      [...grid.querySelectorAll('.product-card-wrap')].forEach((card, i) => {
        card.style.willChange = 'transform, opacity';
        const animation = card.animate(
          [
            { opacity: 0, transform: 'translateY(14px) scale(0.985)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          {
            duration: 560,
            delay: i * 45,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          },
        );
        animation.finished
          .catch(() => {})
          .finally(() => {
            card.style.willChange = '';
          });
      });
    }
  };

  const rotate = async () => {
    if (swapping || document.hidden || hovered || focused) return;
    swapping = true;
    try {
      const list = queued || pick(current);
      await preloadPromise.catch(() => {});
      if (document.hidden || !visible || hovered || focused) return;
      if (canAnimate()) await swap(list);
      else render(list);
    } finally {
      queued = null;
      swapping = false;
    }
  };

  const stop = () => {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (preloadTimer) {
      window.clearTimeout(preloadTimer);
      preloadTimer = 0;
    }
  };
  const schedule = () => {
    stop();
    if (!visible || document.hidden || reduceMotion.matches || navigator.connection?.saveData || cards.length <= COUNT) return;
    preloadTimer = window.setTimeout(() => {
      queued ||= pick(current);
      preloadPromise = preload(queued);
    }, Math.max(0, ROTATE_MS - PRELOAD_LEAD_MS));
    timer = window.setTimeout(async () => {
      await rotate();
      schedule();
    }, ROTATE_MS);
  };

  // Keep the four already served covers for the first view. Replacing them
  // here fetches two batches before the shopper reaches the section.
  // Rotation still draws from the full eligible pool once it is in view.
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([item]) => {
      visible = item.isIntersecting;
      schedule();
    });
    observer.observe(grid);
  }
  document.addEventListener('visibilitychange', schedule);
  schedule();

  grid.addEventListener('mouseenter', () => {
    hovered = true;
  });
  grid.addEventListener('mouseleave', () => {
    hovered = false;
  });
  grid.addEventListener('focusin', () => {
    focused = true;
  });
  grid.addEventListener('focusout', (event) => {
    const next = event.relatedTarget;
    if (!next || !grid.contains(next)) focused = false;
  });
  reduceMotion.addEventListener('change', schedule);
  }

  for (const [gridId, poolId] of [
    ['featuredGrid', 'featuredPool'],
    ['newArrivalsGrid', 'newArrivalsPool'],
  ]) {
    initCarousel(document.getElementById(gridId), document.getElementById(poolId));
  }
})();
