/* 新品按上架時間排列，使用原生捲動，讓顧客自己決定瀏覽速度。 */
(() => {
  const $ = id => document.getElementById(id);
  const section = $('newArrivals');
  const rail = $('newArrivalsGrid');
  if (!section || !rail || !rail.children.length) return;
  const day = section.dataset.day;
  const tools = $('arrivalsTools');
  const expand = $('arrivalsExpand');
  const prev = $('arrivalsPrev');
  const next = $('arrivalsNext');
  const items = rail.children;
  let expanded = false;
  let offset = 0;
  let step = 0;
  let page = 1;
  let paint = 0;
  let midnight;
  function updateDay() {
    const tw = new Date(Date.now() + 28800000);
    const today = tw.toISOString().slice(0, 10) === day;
    document.querySelectorAll('[data-arrival-label]').forEach(el => {
      el.textContent = today ? '今日上新' : '最近上新';
    });
    clearTimeout(midnight);
    midnight = setTimeout(updateDay, 86400000 - tw.getTime() % 86400000 + 250);
  }
  function measure() {
    paint = 0;
    if (expanded) return;
    const max = rail.scrollWidth - rail.clientWidth;
    tools.hidden = max <= 1;
    if (tools.hidden) return;
    step = items[1].offsetLeft - items[0].offsetLeft;
    if (step <= 0) return;
    page = Math.max(1, Math.floor((rail.clientWidth + step - items[0].offsetWidth + 1) / step));
    const left = Math.max(0, Math.min(max, rail.scrollLeft));
    prev.disabled = left < 2;
    next.disabled = max - left < 2;
    const first = Math.max(1, Math.min(items.length, Math.ceil((left - 2) / step) + 1));
    const last = Math.min(items.length, first + page - 1);
    $('arrivalsPosition').textContent = (first === last ? first : first+'–'+last) + ' / ' + items.length;
  }
  const schedule = () => { if (!paint) paint = requestAnimationFrame(measure); };
  function move(direction) {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    const target = Math.round(rail.scrollLeft / step) + page * direction;
    rail.scrollTo({left:Math.max(0,target * step),behavior});
  }
  next.onclick = () => move(1);
  prev.onclick = () => move(-1);
  expand.onclick = () => {
    if (!expanded) offset = rail.scrollLeft;
    expanded = !expanded;
    section.classList.toggle('is-expanded',expanded);
    expand.setAttribute('aria-expanded', String(expanded));
    expand.querySelector('span').textContent = expanded ? '收合清單' : '展開全部';
    if (!expanded) rail.scrollLeft = offset;
    schedule();
  };
  updateDay();
  measure();
  window.addEventListener('pageshow',updateDay);
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) updateDay(); });
  rail.addEventListener('scroll',schedule,{passive:true});
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(rail);
  else window.addEventListener('resize',schedule);
})();
