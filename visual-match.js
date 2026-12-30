export function fits(p,h={}){
 const m=(k)=>h[k]&&Array.isArray(h[k])?h[k]:[];
 return (!m('categoryIds').length||m('categoryIds').includes(p.categoryId))&&
  (!m('shapeIds').length||p.shapeIds.some(s=>m('shapeIds').includes(s)))&&
  (h.priceMin==null||p.price>=h.priceMin)&&(h.priceMax==null||p.price<=h.priceMax);
}
const cap=(n,a,b)=>Math.min(b,Math.max(a,n));
export function scoreViews(rows){
 return rows.map(([clip,whole,cls,area,patch,color,raw,exact,crop=clip],i)=>{
  const visual=.55*clip+.08*whole+.34*crop+.03*color;
  return {visual,i,exact,clip,whole,crop,color,area,patch,raw,cls};
 }).sort((a,b)=>b.exact-a.exact||b.visual-a.visual)
}
export function rerank(catalog,payload,{hard={},signals=payload.signals,mode='all',requireAll=false,limit=6,dry=false}={}){
 const {scores,confidence,count}=payload,{items,palette}=catalog;
 const evidence=signals.filter(s=>s[2]>0);
 const unknown=count<3||confidence<2;
 const pool=[];
 for(let k=0;k<items.length;k++){
  const p=items[k];if(!fits(p,hard))continue;
  const [best,other]=scoreViews(scores[k]);
  if(unknown&&!best.exact&&!dry)continue;
  let gain=0,hit=0,conflict=false;
  const notes=[],hits=[];
  for(const [tag,kind,pred,manual]of evidence){
   const match=p.tags.find(t=>t[0]===tag);
   const fam=kind==='color'&&p.tags.find(t=>t[1]==='color'&&palette[t[0]]===palette[tag]);
   const isShape=kind==='length';
   const found=match||(!requireAll&&fam)||(isShape&&p.style===tag);
   const major=match?match[2]:fam?fam[2]:isShape;
   const force=manual?1.75:.605*cap(pred,.25,.9);
   const mult=mode==='color'&&kind==='color'||mode==='design'&&['motif','technique','finish'].includes(kind)||mode==='shape'&&isShape?2.7:1;
   if(found){
    hit++;const reason=match||isShape?tag:palette[tag];
    if(!notes.includes(reason))notes.push(reason);
    const value=kind==='color'?.018:isShape?.009:kind==='motif'?.023:kind==='technique'?.019:.009;
    gain+=mult*force*value*(major?1:.68)*(match||isShape?1:.6);
    hits.push(kind);
   } else if(kind==='color'&&(pred>=.47||manual)&&p.tags.some(t=>t[1]==='color'&&t[2])){
    gain-=force*.023*mult;conflict=true;
   }else if(isShape&&p.style)gain-=force*.012*mult;
   else if(manual)gain-=.02*mult;
  }
  if(requireAll&&hit<evidence.length)continue;
  if(hits.includes('color'))conflict=false;
  if(mode==='color')gain+=.14*(best.color-.8);
  if(mode==='design')gain+=.085*(best.patch-.65);
  if(mode==='shape')gain+=.065*(best.raw-.66)+.042*(best.area-.45);
  const support=other?cap((other.visual-.75)*.03,0,.008):0;
  const quality=best.visual+support;
  const score=quality+cap(gain,-.062,.055);
  const ok=best.clip>=.805||best.whole>=.9||best.crop>=.868||best.area>=.59&&best.color>.87;
  if(!dry&&!best.exact&&(!ok||quality<.805||score<.805||conflict&&quality<.8&&!hit||best.color<.53&&quality<.795&&!hit))continue;
  pool.push({k,p,score,quality,best,notes,hit,conflict});
 }
 pool.sort((a,b)=>b.best.exact-a.best.exact||b.score-a.score||a.p.sku.localeCompare(b.p.sku));
 if(!pool.length)return [];
 if(!dry&&!pool[0].best.exact&&Math.max(...scores.flat().map(v=>v[1]))<.805&&pool[0].quality<.88)return [];
 const first=pool[0],diff=pool[1]?first.score-pool[1].score:0;
 // Weak stylistic matches are never labeled as the same SKU.
 first.likely=!!first.best.exact||!first.conflict&&first.quality>.942&&diff>.03&&first.best.color>.86&&first.best.clip>.92&&first.best.raw>.78;
 if(dry)return pool;
 const floor=first.likely||first.best.exact? .818:Math.min(.855,first.score-.074);
 return pool.filter((r,i)=>i===0||r.best.exact||r.score>=floor&&(!r.conflict||r.hit>0||r.best.color>.86)).slice(0,limit);
}
