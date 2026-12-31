/* Reuse ProductCard's server-rendered layout. Build only the tiles being shown.
   The template stays inert until all responsive image attributes are set. */
(function () {
  const template = document.getElementById('tileTemplate');
  if (!template) return;
  function tile(row, context) {
    const { card, name, sku, price } = row;
    const root = template.content.cloneNode(true).querySelector('.product-card-wrap');
    const link = root.querySelector('.product-card');
    link.href = '/products/' + encodeURIComponent(card.slug) + '/';
    link.dataset.sku = sku;
    link.dataset.context = context;
    const img = root.querySelector('img');
    if (img && card.cover) {
      img.alt = card.alt || name + ' 商品圖片';
      if (card.large) img.srcset = card.cover + ' 800w, ' + card.large + ' 1600w';
      else img.removeAttribute('srcset');
      img.src = card.cover;
    } else {
      root.querySelector('.product-card__media').textContent = '商品圖待上傳';
    }
    root.querySelector('.product-card__name').textContent = name;
    const badge = document.createElement('span');
    const style = {in_stock:'stock',preorder:'preorder',sold_out:'soldout'}[card.availability];
    badge.className = style && !card.draft ? 'badge badge--' + style : 'badge';
    badge.textContent = card.badge;
    const meta = root.querySelector('.product-card__meta');
    meta.replaceChildren(badge);
    if (card.draft) {
      const draft = document.createElement('span');
      draft.className = 'badge badge--draft';
      draft.textContent = '草稿';
      meta.prepend(draft);
    }
    const foot = root.querySelector('.product-card__foot');
    foot.querySelector('.price').textContent = card.priceText || '價格待確認';
    foot.querySelector('.small').textContent = card.sellable ? '可購買 →' : '尚未開放購買';
    if (context === 'shop') {
      const labels = [...new Set([...row.primaryTags,...row.tags])].slice(0,3);
      if (labels.length) {
        const tags = document.createElement('div');
        tags.className = 'product-card__tags';
        tags.setAttribute('aria-label','商品標籤');
        for (const label of labels) {
          const tag = document.createElement('span');
          tag.className = 'tag tag--mini' + (row.primaryTags.includes(label) ? ' tag--primary' : '');
          tag.textContent = label;
          tags.append(tag);
        }
        foot.before(tags);
      }
    }
    const favorite = root.querySelector('[data-favorite-sku]');
    favorite.dataset.favoriteSku = sku;
    favorite.dataset.favoriteName = name;
    favorite.dataset.favoritePrice = price || '';
    favorite.dataset.favoriteSource = context;
    const liked = Boolean(window.MellowLibrary?.isFavorite(sku));
    favorite.setAttribute('aria-pressed',String(liked));
    favorite.title = liked ? '已收藏' : '收藏';
    favorite.setAttribute('aria-label',favorite.title+' '+name);
    link.dataset.prList = price || "";
    window.MellowPromotions?.decorate(link);
    return root;
  }

  function fill(item, row) {
    if (!item || !row || item.firstElementChild?.classList.contains('product-card-wrap')) return;
    Object.assign(item.dataset,{
      name:row.name,price:row.price,category:row.category,shapes:row.shapes.join('|'),
      tags:row.tags.join('|'),primaryTags:row.primaryTags.join('|'),secondaryTags:row.secondaryTags.join('|'),
      order:row.order,
    });
    item.replaceChildren(tile(row,'shop'));
  }
  window.MellowTiles = {tile, fill};
})();
