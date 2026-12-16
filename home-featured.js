/* 首頁「質感選款」：從全部可販售商品隨機挑 4 款，固定雙數；定期換一批，滑鼠／鍵盤停留時暫停。 */
(function () {
  const grid = document.getElementById('featuredGrid');
  const pool = document.getElementById('featuredPool');
  if (!grid || !pool) return;

  const cards = [...pool.querySelectorAll('.product-card')];
  if (!cards.length) return;

  const COUNT = Math.min(4, cards.length);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ROTATE_MS = 15000;
  let timer = 0;
  let hovered = false;
  let focused = false;

  const signature = (list) => list.map((card) => card.getAttribute('href') || '').join('|');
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
    return chosen;
  };

  let current = signature([...grid.querySelectorAll('.product-card')]);
  const render = (list) => {
    current = signature(list);
    grid.replaceChildren(...list.map((card) => card.cloneNode(true)));
  };
  const rotate = () => {
    if (document.hidden || hovered || focused) return;
    render(pick(current));
  };
  const stop = () => {
    if (timer) {
      window.clearInterval(timer);
      timer = 0;
    }
  };
  const schedule = () => {
    stop();
    if (reduceMotion.matches || cards.length <= COUNT) return;
    timer = window.setInterval(rotate, ROTATE_MS);
  };

  render(pick(current));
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
})();
