/* 分組只影響找款，傳給 Query V2 的仍是各規格的舊 ID。 */
(function (global) {
  const key = value => global.MellowSearchEngine.normalizeText(value).replace(/\s+/g,'');
  function labelFor(value, shapes) {
    if (!value) return '';
    const row = shapes?.find(s=>[s.label,s.id,...(s.aliases || [])].some(k=>key(k)===key(value)));
    return row?.label || value;
  }
  function create(shapes) {
    const groups = new Map();
    for (const s of shapes || []) {
      if (s.id === 'shape-unknown' || s.status === 'deprecated') continue;
      const id = s.group || 'other';
      if (!groups.has(id)) groups.set(id, {id,label:s.groupLabel || '其他',items:[]});
      groups.get(id).items.push(s);
    }
    const all = [...groups.values()];
    const family = ids => ids?.length && all.find(g=>ids.every(id=>g.items.some(s=>s.id===id)));
    function chips(ids = []) {
      const g = family(ids);
      if (g && ids.length > 1 && ids.length === g.items.length) return [{label:g.label,ids}];
      return ids.map(id=>({label:shapes.find(s=>s.id===id)?.label || id,ids:[id]}));
    }
    let select,detail,frame,shown;
    function sync(ids = []) {
      if (!select) return;
      const g = family(ids);
      const group = g?.id || '';
      select.querySelector('option').textContent = !group && ids.length ? '已選 ' + ids.length + ' 種' : '全部甲型';
      select.value = group;
      const show = !!g && g.items.length>1;
      frame.parentElement.classList.toggle('shape-detail', show);
      frame.hidden = !show;
      frame.style.display = show ? '' : 'none';
      if (shown !== group) {
        shown = group;
        detail.replaceChildren(new Option('不限細分',''), ...(g?.items || []).map(s=>new Option(s.label,s.id)));
      }
      detail.options[0].textContent = g && ids.length>1 && ids.length<g.items.length ? '已選 ' + ids.length + ' 種' : '不限細分';
      detail.value = ids.length===1 ? ids[0] : '';
    }
    function attach(input, changed) {
      if (!input || select) return;
      detail = input;
      frame = detail.closest('label');
      const groupField = document.createElement('label');
      groupField.className = frame.className;
      const title = document.createElement('span');
      title.textContent = '甲型';
      select = document.createElement('select');
      select.id = input.id + 'Family';
      select.setAttribute('aria-label','依甲型篩選');
      select.append(new Option('全部甲型',''), ...all.map(g=>new Option(g.label,g.id)));
      groupField.append(title, select);
      frame.before(groupField);
      frame.querySelector('span').textContent='細分甲型';
      detail.setAttribute('aria-label','細分甲型');
      function update(value) {
        const ids = value ? [value] : (groups.get(select.value)?.items || []).map(s=>s.id);
        sync(ids);
        changed(ids, value || select.value);
      }
      select.addEventListener('change',()=>update(''));
      detail.addEventListener('change',()=>update(detail.value));
      sync();
    }
    return {attach,sync,chips};
  }
  global.NailShapePicker = {create,labelFor};
})(window);
