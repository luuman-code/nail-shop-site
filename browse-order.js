/* 全店總覽與滑卡共用同一個逛店順序。只在這部裝置記住亂數種子及最後看的款號。 */
(() => {
  const key = 'mellow_browse_v1';
  const fresh = () => Math.floor(Math.random() * 0x100000000) >>> 0;
  const read = () => {
    try {
      const data = JSON.parse(localStorage.getItem(key) || 'null');
      if (data && Number.isInteger(data.seed) && typeof data.sku === 'string' &&
          data.at <= Date.now() && Date.now() - data.at < 7 * 86400000) return data;
    } catch { /* 私密瀏覽也可以在本頁換順序。 */ }
    return { seed: fresh(), sku: '' };
  };
  let { seed, sku } = read();
  function remember(value, force = false) {
    if (!force && (!value || value === sku)) return;
    sku = value;
    try { localStorage.setItem(key, JSON.stringify({ seed, sku, at: Date.now() })); } catch {}
  }

  // 各款分開算順序。新增一款時，既有款式在同一組中的相對位置不變。
  function score(id, salt) {
    let v = salt;
    for (let i=0; i<id.length; i++) v = Math.imul(v ^ id.charCodeAt(i), 16777619);
    v = Math.imul(v ^ v >>> 16, 0x7feb352d);
    v = Math.imul(v ^ v >>> 15, 0x846ca68b);
    return (v ^ v >>> 16) >>> 0;
  }
  function order(entries, arrivals = [], salt = seed) {
    const recent = new Set(arrivals);
    const newest = [], rest = [], unavailable = [];
    const ranked = entries.map(entry => ({ entry, rank: score(entry.sku, salt) }));
    ranked.sort((a,b) => a.rank - b.rank || a.entry.sku.localeCompare(b.entry.sku));
    for (const {entry} of ranked) {
      const style = entry.item.card || entry.item;
      if (!style.sellable || style.availability === 'sold_out') unavailable.push(entry);
      else (recent.has(entry.sku) ? newest : rest).push(entry);
    }
    const result = [];
    let a=0, b=0;
    while (a < newest.length || b < rest.length) {
      if (b === rest.length || (a < newest.length && result.length % 4 === (salt % 4))) {
        result.push(newest[a++]);
      } else result.push(rest[b++]);
    }
    return result.concat(unavailable);
  }
  function plan(entries, arrivals, avoid) {
    let next, sorted;
    for (let attempt=0; attempt<8; attempt++) {
      next = fresh();
      sorted = order(entries, arrivals, next);
      if (sorted[0]?.sku !== avoid && next !== seed) break;
    }
    return {seed: next, first: sorted[0]?.sku || ''};
  }
  function activate(next) {
    seed = next.seed;
    remember(next.first, true);
  }
  window.MellowBrowse = { order, remember, plan, activate, get sku() { return sku; } };
})();
