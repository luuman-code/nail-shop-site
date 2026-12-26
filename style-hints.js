// Local search suggestions shared by the list and the card sheet.
(function () {
  'use strict';
  const samples = ['短甲', '裸粉', '貓眼', '法式', '250元以下'];
  const sizeOrder = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const catalogSizes = new WeakMap();

  function paint(box, input, engine, query, entries, count) {
    if (!box || !input) return;
    const plan = query.text ? engine.parsePhrase(query.text) : null;
    const parts = plan?.labels || [];
    const nodes = [];
    const change = (text) => {
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const add = (label, text, description) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-label', description);
      button.addEventListener('click', () => change(text));
      nodes.push(button);
      return button;
    };
    if (!input.value && !query.text) {
      for (const sample of samples) {
        if (engine.matchesAnyV2(entries, { ...query, text: sample })) {
          add(sample, sample, '搜尋' + sample).dataset.sample = sample;
        }
      }
    } else if (parts.length > 1 || plan?.approximate || plan?.exclude.length || plan?.sort.startsWith('price-')) {
      // Only suggest relaxations that actually restore results. Never apply one silently.
      for (const [i, part] of parts.slice(0, 8).entries()) {
        const rest = parts.filter((_, j) => j !== i).join(' ');
        if (rest.length > 80) continue;
        if (!count) {
          const n = engine.searchV2(entries, { ...query, text: rest }).length;
          if (n) add('移除' + part + ' · ' + n + ' 款', rest, '移除' + part + '，查看' + n + '款');
          if (nodes.length >= 3) break;
        } else add(part + ' ×', rest, '移除' + part);
      }
    }
    if (!count && input.value && !nodes.length) {
      const digits = input.value.normalize('NFKC').trim().match(/^(\d{2,4})元?$/);
      const candidates = digits ? [digits[1] + '元以下', ...samples] : samples;
      for (const term of candidates) {
        if (engine.matchesAnyV2(entries, { ...query, text: term })) add('改找' + term, term, '改找' + term);
        if (nodes.length === 2) break;
      }
    }
    // The picker inserts an ordinary search term so links, saved searches and the
    // card deck retain the same meaning without a separate, hidden filter.
    if (count && input.value.trim() === query.text && !plan?.name && input.value.length <= 74 &&
        !plan?.groups.some(group => group.some(t => t.kind === 'size')) &&
        !plan?.exclude.some(t => t.kind === 'size')) {
      if (!catalogSizes.has(entries)) {
        catalogSizes.set(entries, sizeOrder.filter(size => entries.some(entry => entry.sizes.includes(size))));
      }
      const sizes = catalogSizes.get(entries);
      if (sizes.length) {
        const select = document.createElement('select');
        select.className = 'style-size';
        select.setAttribute('aria-label', '加入尺寸條件');
        select.add(new Option('尺寸', ''));
        for (const size of sizes) select.add(new Option(size, size));
        select.addEventListener('change', () => {
          if (select.value) change((input.value.trim() + ' ' + select.value + '號').trim());
        });
        nodes.push(select);
      }
    }
    box.classList.toggle('is-recovery', count === 0);
    box.replaceChildren(...nodes);
    box.hidden = !nodes.length;
  }

  window.MellowStyleHints = { paint };
})();
