// Local search suggestions shared by the list and the card sheet.
(function () {
  'use strict';
  const samples = ['短甲', '裸粉', '貓眼', '法式', '250元以下'];
  const sizeOrder = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const catalogSizes = new WeakMap();

  // Presets are ordinary query terms. Keep typed budgets, exclusions and
  // sizes in place when switching from one shorthand to another.
  const shortcutBindings = new WeakMap();
  function bindStyles(host, input, engine) {
    const presets = engine.stylePresets;
    const shortcuts = [];
    let current;
    const make = (tag, text, cls) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (cls) node.className = cls;
      return node;
    };
    function replace(label, toggle = false) {
      const {active, raw} = current;
      if (!active) return (label+' '+raw).trim();
      // Do not reconstruct prices from display strings or change an OR group.
      const comparable = raw.normalize('NFKC').toLowerCase().split('').map(ch =>
        engine.normalizeText(ch) || ch).join('');
      const i = comparable.indexOf(active.key);
      if (i < 0) return (label+' '+raw).trim();
      const value = toggle && label === active.label ? '' : label;
      return (raw.normalize('NFKC').slice(0,i) + ' ' + value + ' ' +
        raw.normalize('NFKC').slice(i+active.key.length)).trim().replace(/\s+/g,' ');
    }
    function apply(label) {
      const value = replace(label,true);
      if (value.length > 80) return;
      input.value = value;
      input.dispatchEvent(new Event('input', {bubbles:true}));
    }
    const trigger = make('button','更多風格','style-more');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup','dialog');
    const dialog = make('dialog',null,'style-sheet');
    dialog.setAttribute('aria-label','依風格找款');
    const bar = make('div',null,'style-sheet-bar');
    const close = make('button','關閉');
    close.type = 'button';
    close.onclick = () => dialog.close();
    bar.append(make('h2','依風格找款'),close);
    const content = make('div',null,'style-options');
    dialog.append(bar,content);
    document.body.append(dialog);
    dialog.addEventListener('click',e=>{ if (e.target===dialog) dialog.close(); });
    dialog.addEventListener('close',()=>document.documentElement.classList.remove('style-sheet-open'));
    trigger.onclick = () => {
      const {entries,query,active} = current;
      const groups = new Map();
      for (const preset of presets) {
        const text = replace(preset.label);
        const results = text.length <= 80 ? engine.searchV2(entries,{...query,text}) : [];
        const on = active?.label===preset.label;
        const row = make('button',null,'style-choice');
        row.type = 'button';
        row.disabled = !results.length && !on;
        row.dataset.style = preset.label;
        row.setAttribute('aria-pressed',String(on));
        const title = make('strong',preset.label);
        title.append(make('span',on ? '移除' : results.length+' 款'));
        const box = make('span');
        box.append(title,make('small',preset.note));
        const item = results[0]?.item;
        const src = item?.card?.cover || item?.image;
        if (src) {
          const img = make('img');
          img.alt=''; img.loading='lazy'; img.decoding='async'; img.width=54; img.height=54;
          img.src=src;
          row.append(img);
        }
        row.append(box);
        row.onclick = () => {dialog.close();apply(preset.label)};
        if (!groups.has(preset.group)) {
          const section = make('section');
          section.append(make('h3',preset.group));
          groups.set(preset.group,section);
        }
        groups.get(preset.group).append(row);
      }
      const note = make('p', '依外觀搭配標籤，款數會隨篩選條件更新。');
      content.replaceChildren(note,...groups.values());
      document.documentElement.classList.add('style-sheet-open');
      dialog.showModal();
      content.scrollTop=0;
    };
    for (const {label,note} of presets.slice(0,3)) {
      const b = make('button',label,'style-quick');
      b.type='button';
      b.dataset.style=label;
      b.title=note;
      b.onclick=()=>apply(label);
      shortcuts.push(b);
    }
    host.replaceChildren(...shortcuts,trigger);
    host.hidden=false;
    return (query,entries,plan) => {
      const styles = plan?.groups.filter(g=>g.some(t=>t.kind==='style')) || [];
      const active = styles.length===1 && styles[0].length===1 && !plan.exclude.some(t=>t.kind==='style' && t.label===styles[0][0].label)
        ? styles[0][0] : null;
      current = {query,entries,active,raw:query.text || ''};
      for (const b of shortcuts) {
        b.disabled=replace(b.dataset.style,true).length>80;
        b.setAttribute('aria-pressed',String(active?.label===b.dataset.style));
      }
      trigger.classList.toggle('has-style',!!active && !shortcuts.some(b=>b.dataset.style===active.label));
    };
  }

  function paint(box, input, engine, query, entries, count) {
    if (!box || !input) return;
    const plan = query.text ? engine.parsePhrase(query.text) : null;
    const isList = box.id==='shopSuggestions';
    const styles = document.getElementById(isList?'shopStyles':'cardStyles');
    if (styles && engine.stylePresets) {
      if (!shortcutBindings.has(styles)) shortcutBindings.set(styles,bindStyles(styles,input,engine));
      shortcutBindings.get(styles)(query,entries,plan);
    }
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
    const sizeField = document.getElementById(isList ? 'shopSizeField' : 'cardSizeField');
    if (sizeField) {
      const index = nodes.findIndex(n=>n.tagName==='SELECT');
      sizeField.querySelector('select')?.remove();
      sizeField.hidden=index<0;
      if (index>=0) {
        const select = nodes.splice(index,1)[0];
        select.options[0].textContent='不限';
        select.id = isList ? 'shopSize' : 'cardSize';
        sizeField.append(select);
      }
    }
    const terms = isList && document.getElementById('searchTerms');
    if (terms) {
      const chips = nodes.filter(b=>b.tagName==='BUTTON' && !b.dataset.sample);
      terms.replaceChildren(...chips);
      terms.hidden = !chips.length;
      terms.classList.toggle('is-recovery',!count);
      for (const chip of chips) nodes.splice(nodes.indexOf(chip),1);
    }
    box.classList.toggle('is-recovery', count === 0);
    box.replaceChildren(...nodes);
    box.hidden = !nodes.length;
  }

  window.MellowStyleHints = { paint };
})();
