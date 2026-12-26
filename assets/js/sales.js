/* BeeMarket Stock Monitor — раздел «Продажи».
   Повторяет Google-таблицу аналитики продаж:
   Raw Data → Filtered Data (сумма > 0, без отмен и списаний) → недели (WEEKNUM(дата;2): неделя с понедельника,
   1-я неделя содержит 1 января) и месяцы по 5 каналам и ключевым брендам, с маркетплейсами и без, план/факт.
   Каналы (колонка «Каналы продаж» таблицы):
     Superapps   — источник hambi_app / oq_app
     Marketplace — источник uzum_market / yandex_market
     B2B         — оплата «Перечислением через банк» и пустой источник
     Online      — онлайн-филиал (список в параметрах), источник пустой / alif_market / ozon_market
     Offline     — остальные филиалы, источник пустой / alif_market / ozon_market */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, {el,$,sum,css,fmtM,fmtI,fmtP,fmtD,toNum}=BM.H;
const CH=["Offline","Online","Superapps","Marketplace","B2B"], CHX="Другое";
const TYPES=["Alif","TBC","Marketplace","Beepul","B2B","Касса"];
const MON=["Янв","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"];
const MON_FULL=["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"];
const CASH=new Set(["наличными","картой","корпоративной картой","смешанная (наличные + карта)","оплата при получении"]);
const lc=s=>String(s==null?"":s).trim().toLowerCase();
const iso=t=>new Date(t).toISOString().slice(0,10);
const cloudOn=()=>!!(BM.cloud&&BM.cloud.enabled);
const editor=()=>BM.can("params"); // в общей базе — администратор и аналитик; локально — всегда

/* ---------- цвета: категориальная палитра, проверенная на различимость (в т.ч. при дальтонизме), свои шаги для тёмной темы ---------- */
/* тёмная ли текущая тема — по color-scheme, который задаёт каждая тема (Графит, Полночь — тёмные) */
const dark=()=>/dark/.test(getComputedStyle(document.documentElement).colorScheme||"");
const SLOTS={light:["#257de0","#f47230","#00b894","#f2a600","#ee7fac","#008a17","#6a4ce2","#ec4647"],dark:["#338ced","#e76624","#00a888","#d28e05","#e24d8b","#0aac23","#9887ef","#eb6263"]};
const GRAY={light:"#a3a7ad",dark:"#5f636b"};
const pal=()=>SLOTS[dark()?"dark":"light"];
const gray=()=>GRAY[dark()?"dark":"light"];
/* каналы: синий, оранжевый, бирюзовый, фиолетовый, зелёный — порядок проверен для соседних сегментов в стеке */
const chColor=c=>{ const p=pal(); return {Offline:p[0],Online:p[1],Superapps:p[2],Marketplace:p[6],B2B:p[5]}[c]||gray(); };
/* бренды: цвет закреплён за позицией бренда в списке параметров, Прочие — нейтральный серый */
const brColor=(b,top)=>{ const i=top.indexOf(b); return i>=0&&i<8 ? pal()[i] : gray(); };
const tyColor=t=>{ const i=TYPES.indexOf(t); return i>=0 ? pal()[i] : gray(); };

/* ---------- недели как WEEKNUM(дата;2) в Excel/Google ---------- */
const wkCache=new Map();
function weekOf(d){
  let w=wkCache.get(d); if(w) return w;
  const y=+d.slice(0,4), t=Date.UTC(y,+d.slice(5,7)-1,+d.slice(8,10)), j1=Date.UTC(y,0,1);
  const off=(new Date(j1).getUTCDay()+6)%7;             // понедельник = 0
  const n=Math.floor(((t-j1)/864e5+off)/7)+1;
  const st=j1+((n-1)*7-off)*864e5;
  const a=Math.max(j1,st), b=Math.min(Date.UTC(y,11,31),st+6*864e5), days=Math.round((b-a)/864e5)+1;
  /* mon — понедельник календарной недели; cut — неделя разрезана Новым годом (53-я и 1-я — части одной недели) */
  w={k:y+"-"+String(n).padStart(2,"0"),y,n,from:iso(a),to:iso(b),days,cut:days<7,mon:iso(st)};
  wkCache.set(d,w); return w;
}
const daysIn=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const monLabel=(k,multi)=>MON[+k.slice(5,7)-1]+(multi?" "+k.slice(2,4):"");

/* ---------- нормализованные строки продаж (кэш до смены данных, параметров или фильтров) ---------- */
let C=null;
function base(){
  const D=BM.vd(), P=S.params, F=S.filt;
  const sig=JSON.stringify([S.basis,P.vat,P.salesOnline,P.branches,P.salesBrands,P.salesExclude,P.keyBrands,F.cat,F.brand]);
  if(C&&C.D===D&&C.sig===sig) return C;
  const top=[]; (P.salesBrands||[]).forEach(b=>{ b=String(b).trim(); if(b&&!top.some(x=>lc(x)===lc(b))) top.push(b); });
  const topM=new Map(top.map(b=>[lc(b),b])), kb=new Set(P.keyBrands);
  const skuOK=D.skus.map(s=>BM.catOK(s[3],F.cat));
  const stOK=BM.saleFlags(D), src=D.lists.src.map(lc), pay=D.lists.pay.map(lc), onB=D.branches.map(BM.isOnline);
  const commPt=D.lists.pt.map(p=>/^комисс|^commission/i.test(p)); // комиссионный товар (GMV)
  const lBr=D.lists.br||[], lPn=D.lists.pn||[];
  const rows=[]; let d0="", d1="";
  for(const r of D.sales){
    const d=r[0]; if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if(r[12]===0||(r[12]==null&&!(r[9]>0))) continue;     // сумма ≤ 0 (у старых снимков признака нет — смотрим на сумму)
    if(!stOK[r[3]]||!skuOK[r[2]]) continue;                   // отмены и списания, фильтры шапки
    const q=src[r[5]]||"", m=pay[r[4]]||"";
    const ch = (q==="hambi_app"||q==="oq_app") ? "Superapps"
      : (q==="uzum_market"||q==="yandex_market") ? "Marketplace"
      : (m==="перечислением через банк"&&q==="") ? "B2B"
      : (q===""||q==="alif_market"||q==="ozon_market") ? (onB[r[1]]?"Online":"Offline") : CHX;
    const ty = m.startsWith("alif") ? "Alif" : m.startsWith("tbc") ? "TBC" : ch==="Marketplace" ? "Marketplace"
      : m==="оплата онлайн через beepul" ? "Beepul" : ch==="B2B" ? "B2B" : CASH.has(m) ? "Касса" : CHX;
    const sk=D.skus[r[2]], brand=r[13]>=0&&lBr[r[13]]!=null?lBr[r[13]]:sk[2], pn=r[14]>=0&&lPn[r[14]]!=null?lPn[r[14]]:sk[1];
    if(F.brand&&(kb.has(brand)?brand:"Прочие")!==F.brand) continue;     // фильтр «Бренд» в шапке — по бренду строки
    rows.push({d,w:weekOf(d).k,m:d.slice(0,7),ch,b6:topM.get(lc(brand))||"Прочие",br:brand||"(без бренда)",pn,s:r[2],bi:r[1],c:sk[3]||"(без категории)",v:r[9],q:r[8],mar:r[11]?r[10]:0,mrev:r[11]?r[9]:0,ty,bn:/alif|tbc/.test(m),src:q,pay:pay[r[4]]||"",cm:commPt[r[6]],o:r[15]||0,sl:r[16]>=0&&r[16]!=null?r[16]:-1,fis:r[17]==null?-1:r[17]});
    if(!d0||d<d0) d0=d; if(d>d1) d1=d;
  }
  // непрерывный ряд недель и месяцев от первой до последней даты
  const weeks=[], months=[];
  if(d0){ for(let t=Date.parse(d0+"T00:00:00Z"), e=Date.parse(d1+"T00:00:00Z"); t<=e; t+=864e5){ const d=iso(t), w=weekOf(d);
    if(!weeks.length||weeks[weeks.length-1].k!==w.k) weeks.push(Object.assign({},w,{part:w.cut||w.from<d0||w.to>d1}));
    const mk=d.slice(0,7); if(months[months.length-1]!==mk) months.push(mk); } }
  /* календарные недели Пн–Вс для сравнения «неделя к неделе»: 53-я и 1-я складываются в одну, остальные как есть.
     lost — разрезанная неделя, от которой в данных есть только часть: сравнивать с ней нельзя */
  const cal=[];
  weeks.forEach(w=>{ const p=cal[cal.length-1];
    if(p&&p.mon===w.mon){ p.k+="+"+w.k; p.n+="/"+w.n; p.keys.push(w.k); p.to=w.to; }
    else cal.push(Object.assign({},w,{keys:[w.k]})); });
  cal.forEach(w=>{ if(!w.cut) return; const e=iso(Date.parse(w.mon+"T00:00:00Z")+6*864e5); w.part=w.mon<d0||e>d1; w.lost=w.part; if(w.keys.length===1&&e>d1) w.to=e; });
  C={D,sig,rows,d0,d1,top,weeks,cal,months,multiYear:!!d0&&d0.slice(0,4)!==d1.slice(0,4)};
  return C;
}

/* ---------- агрегаты ---------- */
const keysCh=rows=>rows.some(r=>r.ch===CHX)?[...CH,CHX]:CH;
/* по неделям: строка = неделя, колонки = значения keyFn; W2W — к предыдущей неделе полного ряда.
   Неделя, разрезанная Новым годом, сама не сравнивается, а следующая за ней сравнивается с целой (53-я + 1-я) */
function byWeek(rows,keyFn,keys){
  const per=new Map(C.weeks.map(w=>{ const o={wk:w.k,n:w.n,y:w.y,from:w.from,to:w.to,part:w.part,cut:w.cut,days:w.days,T:0}; keys.forEach(k=>o[k]=0); return [w.k,o]; }));
  for(const r of rows){ const o=per.get(r.w); if(!o) continue; const k=keyFn(r); if(k in o) o[k]+=r.v; else o[k]=r.v; o.T+=r.v; }
  const a=[...per.values()];
  calWeeks(a).forEach((c,i,cs)=>{ const p=cs[i-1], ok=p&&!c.cut&&!p.lost; c.keys.forEach(k=>{ const o=per.get(k); o.dW=ok?o.T-p.T:null; o.dWp=ok&&p.T>0?o.T/p.T-1:null; if(ok&&p.cut) o.vs=p.n; }); });
  return a;
}
/* итоги по календарным неделям из строк byWeek */
const calWeeks=a=>{ const T=new Map(a.map(o=>[o.wk,o.T])); return C.cal.map(c=>Object.assign({},c,{T:sum(c.keys,k=>T.get(k)||0)})); };
function byMonth(rows,keyFn,keys,extraMonths){
  const ms=[...new Set([...C.months,...(extraMonths||[])])].sort();
  const per=new Map(ms.map(m=>{ const o={mk:m,T:0,mar:0,mrev:0,bn:0}; keys.forEach(k=>o[k]=0); return [m,o]; }));
  for(const r of rows){ const o=per.get(r.m); if(!o) continue; const k=keyFn(r); if(k in o) o[k]+=r.v; else o[k]=r.v; o.T+=r.v; o.mar+=r.mar; o.mrev+=r.mrev; if(r.bn) o.bn+=r.v; }
  const a=[...per.values()];
  a.forEach((o,i)=>{ const p=a[i-1]; o.dM=p?o.T-p.T:null; o.dMp=p&&p.T>0?o.T/p.T-1:null; o.marP=o.mrev>0?o.mar/o.mrev:null; });
  return a;
}
/* выбранные даты; null — весь период. Неделя или месяц, попавшие в выбор не целиком, считаются только за выбранные дни,
   помечаются и с соседними не сравниваются. Целые сравниваются с предыдущими, даже если те остались вне выбора. */
let RG=null;
function setRange(){ const r=UI.salesRange("revenue"); RG=r.k==="all"||(r.from<=C.d0&&r.to>=C.d1)?null:r; return r; }
const inR=r=>!RG||(r.d>=RG.from&&r.d<=RG.to), perLabel=()=>RG?UI.rangeTxt(RG):"весь период", mx=(a,b)=>a>b?a:b, mn=(a,b)=>a<b?a:b;
const clipOf=(from,to)=>RG.from<=mx(from,C.d0)&&RG.to>=mn(to,C.d1)?null:{from:mx(from,RG.from),to:mn(to,RG.to)};
const inside=(from,to)=>to>=RG.from&&from<=RG.to;
function weeksIn(rows,keyFn,keys){
  const W=byWeek(rows,keyFn,keys); if(!RG) return W; const Q=new Map(byWeek(rows.filter(inR),keyFn,keys).map(w=>[w.wk,w]));
  return W.filter(w=>inside(w.from,w.to)).map(w=>{ const c=clipOf(w.from,w.to); return c?Object.assign(Q.get(w.wk),c,{days:UI.rangeDays(c),part:true,clip:true,dW:null,dWp:null,vs:null}):w; });
}
function monthsIn(rows,keyFn,keys,extra){
  const M=byMonth(rows,keyFn,keys,extra); if(!RG) return M; const Q=new Map(byMonth(rows.filter(inR),keyFn,keys,extra).map(o=>[o.mk,o]));
  return M.map(o=>[o,o.mk+"-01",o.mk+"-"+daysIn(+o.mk.slice(0,4),+o.mk.slice(5,7))]).filter(([o,a,b])=>inside(a,b)).map(([o,a,b])=>{ const c=clipOf(a,b); return c?Object.assign(Q.get(o.mk),{clip:c,dM:null,dMp:null}):o; });
}
const monIn=m=>!RG||(m>=RG.from.slice(0,7)&&m<=RG.to.slice(0,7));
const dRange=c=>+c.from.slice(8)+(c.to>c.from?"–"+(+c.to.slice(8)):"");
const noMP=r=>r.ch!=="Marketplace";

/* ---------- форматирование ---------- */
const sgn=(v,f)=>v==null||!isFinite(v)?"—":(v>0?"+":v<0?"−":"")+f(Math.abs(v));
function deltaCell(td,v,f){ td.textContent=sgn(v,f||fmtM); if(v!=null&&isFinite(v)&&v!==0){ td.classList.add(v>0?"up":"down"); td.prepend(v>0?"▲ ":"▼ "); } }
const pctCell=(td,v)=>deltaCell(td,v,x=>(x*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+"%");
function weekCell(td,v,r){
  td.append(el("b",{text:String(r.n)})," ",el("span",{class:"muted small",text:fmtD(r.from).slice(0,5)+"–"+fmtD(r.to).slice(0,5)}));
  if(r.part){ td.append(el("span",{class:"tag warn",text:r.cut||r.clip?"неполная · "+r.days+" дн.":"неполная",title:r.clip?"В выбранный период попало "+r.days+" дн. этой недели, поэтому с соседними не сравнивается":r.cut?"Неделя разрезана Новым годом: в ней "+r.days+" дн. вместо 7, поэтому с соседними не сравнивается":"Данные есть не за все дни недели: "+fmtD(C.d0)+"–"+fmtD(C.d1)})); }
}
const colWeek={key:"wk",label:"Неделя",l:1,render:weekCell};
const colM=(key,label)=>({key,label:label||key,n:1,f:fmtM});
const mlnTick={callback:v=>v.toLocaleString("ru-RU")};

/* ---------- графики ---------- */
function stackCfg(labels,series,opts={}){
  const panel=css("--panel");
  const ds=series.map(s=>({label:s.label,data:s.data,backgroundColor:s.color,borderColor:panel,borderWidth:opts.line?0:{top:1,right:0,bottom:0,left:0},borderRadius:2,borderSkipped:false,stack:"s",categoryPercentage:.86,barPercentage:.92,maxBarThickness:40}));
  const pct=!!opts.pct;
  return {type:"bar",vl:pct?{pct:true}:{},data:{labels,datasets:ds},options:{
    interaction:{mode:"index",intersect:false},
    plugins:{legend:{display:series.length>1,position:"top",align:"start",labels:{color:css("--ink"),boxWidth:12,boxHeight:12,padding:14}},tooltip:{callbacks:{
      title:items=>opts.title?opts.title(items[0].dataIndex):items[0].label,
      label:c=>" "+c.dataset.label+": "+(c.raw==null?"—":c.raw.toLocaleString("ru-RU",{maximumFractionDigits:1})+(pct?"%":" млн")),
      footer:items=>pct?"":"Итого: "+sum(items,i=>i.raw||0).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн"}}},
    scales:{x:{stacked:true,grid:{display:false},ticks:{autoSkip:true,maxRotation:0}},y:{stacked:true,beginAtZero:true,max:pct?100:undefined,ticks:pct?{callback:v=>v+"%"}:mlnTick}}}};
}
function weekChart(id,weeks,keys,colorOf,pct){
  const labels=weeks.map(w=>String(w.n));
  const series=keys.map(k=>({label:k,color:colorOf(k),data:weeks.map(w=>pct?(w.T>0?+(w[k]/w.T*100).toFixed(2):0):+((w[k]||0)/1e6).toFixed(3))}));
  UI.chart(id,stackCfg(labels,series,{pct,title:i=>"Неделя "+weeks[i].n+" · "+fmtD(weeks[i].from).slice(0,5)+"–"+fmtD(weeks[i].to)+(weeks[i].part?" (неполная)":"")}));
}
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id});

/* ---------- сохранение планов и комментариев (в те же общие параметры) ---------- */
async function persist(noteEl){
  const say=t=>{ if(noteEl) noteEl.textContent=t; };
  if(cloudOn()){
    if(!BM.can("params")){ say("Сохранять могут администратор и аналитик"); return false; }
    try{ await BM.cloud.saveParams(S.params); say("Сохранено для всех · "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})); return true; }
    catch(e){ say("Не сохранилось: "+BM.cloud.errText(e)); return false; }
  }
  const ok=BM.app&&BM.app.LS.set("bm-params",S.params);
  say(ok?"Сохранено в этом браузере":"Применено до перезагрузки страницы (хранилище браузера недоступно)"); return !!ok;
}

/* ================= вид: подвкладка → (переключатель внутри) → один большой график → таблица ================= */
const SUBS=[["channels","Каналы"],["brands","Бренды"],["nomp","Без МП"],["online","Онлайн + Хамби"],["months","Месяцы"],["pivot","Бренд × месяц"]];
const INNER={nomp:[["ch","Каналы без МП"],["br","Бренды без МП"],["mp","Заказы МП по брендам"]],months:[["ch","Каналы и план"],["br","Бренды"],["ty","Тип продажи"]]};
let sub="channels"; const inner={nomp:"ch",months:"ch"};
try{ const v=localStorage.getItem("bm-rtab"); if(SUBS.some(([k])=>k===v)) sub=v; }catch(_){}
let show="mln", brandPick="all", editNotes=false, pivotMP="all", chanMode="rows";

/* элементы управления: подпись + кнопки-переключатели */
function seg(label,opts,get,set){
  const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label}));
  const g=el("div",{class:"chips",role:"group","aria-label":label||"Вид"});
  opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t}); b.onclick=()=>{ set(k); renderRevenue(); }; g.append(b); });
  w.append(g); return w;
}
function pick(label,id,opts,get,set){
  const w=el("label",{class:"ctl",for:id}); w.append(el("span",{class:"ctl-lab",text:label}));
  const s=el("select",{id}); opts.forEach(([k,t])=>s.append(el("option",{value:k,text:t}))); s.value=get(); if(s.value!==get()){ set(opts[0][0]); s.value=opts[0][0]; }
  s.onchange=()=>{ set(s.value); renderRevenue(); }; w.append(s); return w;
}

function renderRevenue(){
  const B=base(), host=$("revBody"), ctl=$("revCtl");
  host.textContent=""; ctl.textContent="";
  if(!B.rows.length){ $("kpiRev").textContent=""; host.append(el("div",{class:"empty",text:"Нет продаж для выбранных фильтров. Проверьте категорию и бренд в шапке."})); return; }
  const rg=setRange(); UI.chipRow("revTabs",SUBS,()=>sub,v=>{ sub=v; try{ localStorage.setItem("bm-rtab",v); }catch(_){} },renderRevenue);
  ctl.append(UI.rangeCtl("revenue",rg,renderRevenue));
  if(INNER[sub]) ctl.append(seg("",INNER[sub],()=>inner[sub],v=>inner[sub]=v));
  if(sub==="brands") ctl.append(pick("Бренд на графике","revBrandSel",[["all","Все бренды"],...C.top.map(b=>[b,b]),...(C.top.length>=5?[["pair",C.top[3]+" и "+C.top[4]]]:[])],()=>brandPick,v=>brandPick=v));
  if(sub!=="pivot") ctl.append(seg("Показать",[["mln","млн сум"],["pct","доля, %"]],()=>show,v=>show=v));
  kpis();
  const early=B.d0>B.d0.slice(0,4)+"-01-07";
  $("revNote").textContent=(RG?"Выбрано: "+UI.rangeTxt(RG)+", "+UI.rangeDays(RG)+" дн. · ":"")+"Данные: "+fmtD(B.d0)+"–"+fmtD(B.d1)+" · суммы "+BM.basisTxt()+" · без отмен, списаний и строк с суммой 0"+
    (early?" · Чтобы видеть с начала года, один раз загрузите отчёт по продажам с 01.01 — дальше продажи накапливаются сами.":"");
  if(!B.rows.some(inR)) return host.append(el("div",{class:"empty",text:"За выбранные даты продаж нет. Выберите другой период."}));
  ({channels:vChannels,brands:vBrands,nomp:vNoMP,online:vOnline,months:vMonths,pivot:vPivot}[sub]||vChannels)(host);
}

const noPlan=()=>BM.planUnknown()&&S.basis==="net"?"укажите, план с НДС или без":"план не задан";
/* ---------- KPI: 4 плитки, считаются за выбранный период ---------- */
function kpis(){
  const B=C, rows=B.rows.filter(inR), T=sum(rows,r=>r.v);
  /* если последняя неделя ещё идёт — в плитке последняя полная неделя, текущая показана отдельно */
  const all=calWeeks(byWeek(B.rows,r=>r.ch,[])); let lw=all[all.length-1], pw=all[all.length-2], cur=null;
  if(lw.to>B.d1&&all.length>1){ cur=lw; lw=pw; pw=all[all.length-3]; }
  if(pw&&pw.lost) pw=null;
  const lwP=pw&&pw.T>0?lw.T/pw.T-1:null;
  const curDays=cur?Math.round((Date.parse(B.d1)-Date.parse(cur.from))/864e5)+1:0;
  const mk=B.months[B.months.length-1], mT=sum(B.rows.filter(r=>r.m===mk),r=>r.v);
  const plan=BM.plans()[mk], pT=plan&&plan.total;
  const y=+mk.slice(0,4), mm=+mk.slice(5,7), dim=daysIn(y,mm), last=B.d1.slice(0,7)===mk?+B.d1.slice(8,10):dim;
  const MF=BM.mgmt.monthForecast(B), fc=last<dim&&B.d0<=mk+"-01" ? MF.F.fc : null;
  const mp=sum(rows.filter(r=>r.ch==="Marketplace"),r=>r.v);
  const arrow=v=>v==null?"":(v>=0?"▲ +":"▼ −")+(Math.abs(v)*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
  const pl=perLabel(), t1={lab:"Выручка · "+pl,val:fmtM(T),u:"млн",sub:fmtI(sum(rows,r=>r.q))+" шт"}, t4={lab:"Доля МП · "+pl,val:T?fmtP(mp/T):"—",sub:"без МП: "+fmtM(T-mp)+" млн"};
  if(RG){ /* свои даты: вместо последней недели и месяца — такой же отрезок перед ними и средний день */
    const n=UI.rangeDays(RG), pr={from:UI.shiftD(RG.from,-n),to:UI.shiftD(RG.from,-1)}, has=pr.from>=RG.d0, V=sum(B.rows.filter(r=>r.d>=pr.from&&r.d<=pr.to),r=>r.v), byD=new Map(); rows.forEach(r=>byD.set(r.d,(byD.get(r.d)||0)+r.v)); const top=[...byD].sort((a,b)=>b[1]-a[1])[0];
    return UI.tiles("kpiRev",[t1,{lab:"К предыдущим "+n+" дн.",val:has&&V>0?sgn(T/V-1,fmtP):"—",sub:has?UI.rangeTxt(pr)+": "+fmtM(V)+" млн":"за "+UI.rangeTxt(pr)+" данных нет или они неполные"},
      {lab:"В среднем за день",val:fmtM(T/n),u:"млн",sub:n+" дн."+(top?" · больше всего "+fmtD(top[0]).slice(0,5)+": "+fmtM(top[1])+" млн":"")},t4]);
  }
  UI.tiles("kpiRev",[t1,
    {lab:"Неделя "+lw.n+" · "+fmtD(lw.from).slice(0,5)+"–"+fmtD(lw.to).slice(0,5),val:fmtM(lw.T),u:"млн",cls:"attn",
      sub:(pw?"к неделе "+pw.n+": "+arrow(lwP):"")+(cur?" · нед. "+cur.n+" идёт: "+fmtM(cur.T)+" млн за "+curDays+" дн.":"")},
    {lab:MON_FULL[mm-1][0].toUpperCase()+MON_FULL[mm-1].slice(1)+(last<dim?" (по "+fmtD(B.d1).slice(0,5)+")":""),val:fmtM(mT),u:"млн",
      sub: pT ? "план "+fmtM(pT)+" млн · выполнено "+fmtP(mT/pT)+(fc?" · прогноз "+fmtP(fc/pT):"") : (fc?"прогноз "+fmtM(fc)+" млн · "+noPlan():noPlan()),
      cls: pT&&(fc||mT)/pT<1 ? "warn" : ""},
    t4
  ]);
}

/* ---------- общие блоки ---------- */
function chartCard(host,title,note,id){
  const c=el("div",{class:"card chartcard"}); c.append(el("h3",{text:title})); if(note) c.append(el("p",{class:"note",text:note}));
  const b=el("div",{class:"chartbox big"}); b.append(el("canvas",{id,role:"img","aria-label":title})); c.append(b); host.append(c);
}
const unitNote=()=>show==="pct"?"доля в выручке недели, %":"млн сум по неделям; наведите на столбец — итог недели";
/* таблица по неделям: в режиме «доля, %» — доли колонок, TOTAL всегда в млн */
function weekTable(host,id,W,keys,opts={}){
  const pc=show==="pct", head=el("div",{class:"tblhead"});
  head.append(el("h2",{text:opts.title||"По неделям"}));
  if(opts.tools) head.append(opts.tools);
  host.append(head); const box=tbox(id); host.append(box);
  if(opts.box) return opts.box(box);
  const cols=[colWeek,...keys.map(k=>pc?{key:k,label:k,n:1,get:r=>r.T>0?r[k]/r.T:null,f:fmtP}:colM(k)),{key:"T",label:"Итого, млн",n:1,f:fmtM,cls:"strong"},
    {key:"dWp",label:"К прошлой неделе",n:1,render:(td,v,r)=>{ pctCell(td,v); if(r&&r.vs) td.title="К целой неделе "+r.vs; }},...(opts.extra||[])];
  const foot=Object.assign(pc?{}:Object.fromEntries(keys.map(k=>[k,sum(W,w=>w[k])])),{T:sum(W,w=>w.T)},opts.foot||{});
  UI.table(id,cols,W,{sort:"wk",dir:-1,bar:pc?false:"T",foot});
}

/* ---------- Каналы (листы «Отчет», «Коммерция», «Сводная 2») ---------- */
function vChannels(host){
  const keys=keysCh(C.rows), W=weeksIn(C.rows,r=>r.ch,keys);
  chartCard(host,"Продажи по каналам",unitNote(),"chRev");
  weekChart("chRev",W,keys,chColor,show==="pct");
  const tools=el("div",{class:"toolbar"}); const note=el("span",{class:"small muted",id:"revSaveNote"});
  tools.append(seg("",[["rows","Недели строками"],["cols","Сводная"]],()=>chanMode,v=>{ chanMode=v; editNotes=false; }));
  if(editor()&&chanMode==="rows"){
    const b=el("button",{type:"button",class:"btn ghost",text:editNotes?"Сохранить комментарии":"Комментарии к неделям"});
    b.onclick=async()=>{ if(!editNotes){ editNotes=true; renderRevenue(); return; }
      const nn=Object.assign({},S.params.salesNotes||{}); host.querySelectorAll("input[data-wk]").forEach(i=>{ const v=i.value.trim().slice(0,200); if(v) nn[i.dataset.wk]=v; else delete nn[i.dataset.wk]; });
      S.params.salesNotes=nn; editNotes=false; renderRevenue(); await persist($("revSaveNote")); };
    tools.append(b);
    if(editNotes){ const c=el("button",{type:"button",class:"btn ghost",text:"Отмена"}); c.onclick=()=>{ editNotes=false; renderRevenue(); }; tools.append(c); }
  }
  tools.append(note);
  const notes=S.params.salesNotes||{};
  weekTable(host,"tRevCh",W,keys,{title:"Каналы по неделям",tools,
    box: chanMode==="cols" ? box=>pivotTable(box,W,keys) : null,
    extra:[{key:"note",label:"Комментарий",l:1,cls:"note-cell",get:r=>notes[r.wk]||"",render:(td,v,r)=>{ if(editNotes){ const i=el("input",{type:"text","data-wk":r.wk,maxlength:"200","aria-label":"Комментарий к неделе "+r.n,placeholder:"событие недели"}); i.value=v; td.append(i); } else td.textContent=v||""; }}]});
}
/* «Сводная 2»: каналы в строках, недели в столбцах */
function pivotTable(box,W,keys){
  box.textContent=""; const t=el("table"), hd=el("thead"), hr=el("tr"), pc=show==="pct";
  hr.append(el("th",{class:"l",text:"Канал \\ неделя"})); W.forEach(w=>hr.append(el("th",{class:"n",text:String(w.n),title:fmtD(w.from)+"–"+fmtD(w.to)}))); hr.append(el("th",{class:"n",text:"Итого"}));
  hd.append(hr); t.append(hd); const tb=el("tbody"), TT=sum(W,w=>w.T);
  for(const k of [...keys,"T"]){ const tr=el("tr"); tr.append(el("td",{class:"l"+(k==="T"?" strong":""),text:k==="T"?"Итого, млн":k}));
    W.forEach(w=>tr.append(el("td",{class:"n",text:pc&&k!=="T"?fmtP(w.T>0?w[k]/w.T:null):fmtM(w[k])}))); const s=sum(W,w=>w[k]);
    tr.append(el("td",{class:"n strong",text:pc&&k!=="T"?fmtP(TT>0?s/TT:null):fmtM(s)})); tb.append(tr); }
  t.append(tb); box.append(t); requestAnimationFrame(()=>{ box.scrollLeft=box.scrollWidth; }); // свежие недели справа, с них и начинаем
}

/* ---------- Бренды (листы «Бренды», «Коммерция»): один график, бренд выбирается ---------- */
function brandKeys(){ return [...C.top,"Прочие"]; }
function vBrands(host){
  const keys=brandKeys(), W=weeksIn(C.rows,r=>r.b6,keys), col=k=>brColor(k,C.top);
  const sel = brandPick==="pair" ? C.top.slice(3,5) : (brandPick!=="all"&&C.top.includes(brandPick)) ? [brandPick] : keys;
  const one=sel.length<keys.length;
  chartCard(host, one?sel.join(" и "):"Продажи по брендам", one&&show==="pct"?"доля в общей выручке недели, %":unitNote(), "chRev");
  if(one&&show==="pct"){ // доля выбранного бренда в общей выручке недели
    UI.chart("chRev",stackCfg(W.map(w=>String(w.n)),sel.map(k=>({label:k,color:col(k),data:W.map(w=>w.T>0?+(w[k]/w.T*100).toFixed(2):0)})),{pct:true,title:i=>"Неделя "+W[i].n+" · "+fmtD(W[i].from).slice(0,5)+"–"+fmtD(W[i].to)}));
    charts_unclamp();
  } else weekChart("chRev",W,sel,col,show==="pct");
  weekTable(host,"tRevBr",W,keys,{title:"Бренды по неделям"});
}
/* у одного бренда доля редко выше 60% — шкалу до 100% не фиксируем */
function charts_unclamp(){ const c=window.Chart&&Chart.getChart&&Chart.getChart("chRev"); if(c){ c.options.scales.y.max=undefined; c.update(); } }

/* ---------- Без МП (листы «Отчет без МП», «Без МП», «Анализ по Брендам без МП») ---------- */
function vNoMP(host){
  const v=inner.nomp, col=k=>brColor(k,C.top), keysB=brandKeys();
  const T=sum(C.rows.filter(inR),r=>r.v), mpT=sum(C.rows.filter(r=>r.ch==="Marketplace"&&inR(r)),r=>r.v);
  host.append(el("p",{class:"small muted lead",text:"Маркетплейсы (Uzum, Yandex Market) — отдельный канал со своим трафиком. За период: МП "+fmtM(mpT)+" млн ("+fmtP(mpT/(T||1))+"), без МП "+fmtM(T-mpT)+" млн."}));
  if(v==="ch"){
    const keys=keysCh(C.rows).filter(k=>k!=="Marketplace"), W=weeksIn(C.rows.filter(noMP),r=>r.ch,keys);
    chartCard(host,"Продажи по каналам без МП",unitNote(),"chRev"); weekChart("chRev",W,keys,chColor,show==="pct");
    weekTable(host,"tRevN",W,keys,{title:"Каналы без МП по неделям"});
  } else if(v==="br"){
    const W=weeksIn(C.rows.filter(noMP),r=>r.b6,keysB);
    chartCard(host,"Бренды без МП",unitNote(),"chRev"); weekChart("chRev",W,keysB,col,show==="pct");
    weekTable(host,"tRevN",W,keysB,{title:"Бренды без МП по неделям"});
  } else {
    const W=weeksIn(C.rows.filter(r=>r.ch==="Marketplace"),r=>r.b6,keysB);
    chartCard(host,"Заказы МП по брендам","только Uzum и Yandex Market · "+unitNote(),"chRev"); weekChart("chRev",W,keysB,col,show==="pct");
    weekTable(host,"tRevN",W,keysB,{title:"Заказы МП по брендам по неделям"});
  }
}

/* ---------- Онлайн + Хамби (лист «Хамби +Онлайн») ---------- */
function vOnline(host){
  const rows=C.rows.filter(r=>r.ch==="Online"||r.ch==="Superapps"), keys=brandKeys(), col=k=>brColor(k,C.top);
  const W=weeksIn(rows,r=>r.b6,keys);
  const split=new Map(weeksIn(rows,r=>r.ch,["Online","Superapps"]).map(w=>[w.wk,w]));
  W.forEach(w=>{ const s=split.get(w.wk); w.on=s?s.Online:0; w.sa=s?s.Superapps:0; });
  chartCard(host,"Бренды в Онлайн + Хамби","онлайн-склад и суперапп (Hambi, OQ) · "+unitNote(),"chRev");
  weekChart("chRev",W,keys,col,show==="pct");
  weekTable(host,"tRevOn",W,keys,{title:"Онлайн + Хамби по неделям",extra:[{key:"on",label:"из них Online",n:1,f:fmtM},{key:"sa",label:"из них Хамби/OQ",n:1,f:fmtM}],foot:{on:sum(W,w=>w.on),sa:sum(W,w=>w.sa)}});
}

/* ---------- Месяцы (лист «Месяц») ---------- */
function planMonths(){
  const P=BM.plans(), ys=new Set(C.months.map(m=>m.slice(0,4)));
  return Object.keys(P).filter(m=>/^\d{4}-\d{2}$/.test(m)&&ys.has(m.slice(0,4))&&(P[m].total>0||Object.keys(P[m].brands||{}).length));
}
function monthChart(M,keys,colorOf,opts={}){
  const pc=show==="pct", multi=C.multiYear, live=M.filter(o=>o.T!=null);
  const data=k=>M.map(o=>o.T==null?null:pc?(o.T>0?+(o[k]/o.T*100).toFixed(2):0):+((o[k]||0)/1e6).toFixed(3));
  const cfg=stackCfg(M.map(o=>monLabel(o.mk,multi)+(o.clip?" ("+dRange(o.clip)+")":"")),keys.map(k=>({label:k,color:colorOf(k),data:data(k)})),{pct:pc,title:i=>MON_FULL[+M[i].mk.slice(5,7)-1]+" "+M[i].mk.slice(0,4)});
  if(opts.plan&&!pc&&M.some(o=>o.plan)){
    cfg.data.datasets.push({type:"line",label:"План",data:M.map(o=>o.plan?+(o.plan/1e6).toFixed(3):null),borderColor:css("--c-ok"),backgroundColor:css("--c-ok"),borderWidth:2.5,borderDash:[6,4],pointRadius:4,pointHoverRadius:6,spanGaps:true,stack:"plan"});
    cfg.options.plugins.tooltip.callbacks.footer=items=>{ const f=items.filter(i=>i.dataset.stack==="s"); return "Факт: "+sum(f,i=>i.raw||0).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн"; };
  }
  cfg.data.datasets.forEach(d=>{ if(d.type!=="line") d.maxBarThickness=56; });
  UI.chart("chRev",cfg); return live;
}
function vMonths(host){
  const P=BM.plans(), multi=C.multiYear, v=inner.months, pc=show==="pct";
  const lastM=C.d1.slice(0,7), dim=daysIn(+lastM.slice(0,4),+lastM.slice(5,7)), lastD=+C.d1.slice(8,10);
  const colMon={key:"mk",label:"Месяц",l:1,render:(td,x,o)=>{ td.textContent=monLabel(x,multi)+(o.clip?" ("+dRange(o.clip)+")":x===lastM&&lastD<dim?" (по "+lastD+"-е)":""); if(o.clip) td.title="В выбранный период месяц попал не целиком, поэтому с планом и соседними не сравнивается"; }};
  const share=k=>pc?{key:k,label:k,n:1,get:o=>o.T>0?o[k]/o.T:null,f:fmtP}:colM(k);
  const head=t=>{ const h=el("div",{class:"tblhead"}); h.append(el("h2",{text:t})); host.append(h); };
  if(v==="ch"){
    const keys=keysCh(C.rows), M=monthsIn(C.rows,r=>r.ch,keys,planMonths());
    M.forEach(o=>{ const pl=o.clip?null:P[o.mk]; o.plan=pl&&pl.total>0?pl.total:null; o.fp=o.plan?o.T/o.plan:null;
      o.fc = (!o.clip&&o.mk===lastM&&lastD<dim&&C.d0<=o.mk+"-01") ? BM.mgmt.monthForecast(C).F.fc : null; o.fcp=o.fc&&o.plan?o.fc/o.plan:null;
      if(o.mk>lastM){ o.dM=null; o.dMp=null; o.fp=null; o.T=null; o.marP=null; keys.forEach(k=>o[k]=null); } });
    chartCard(host,"Продажи по каналам и план",pc?"доля канала в выручке месяца, %":"млн сум по месяцам; пунктир — план","chRev"); monthChart(M,keys,chColor,{plan:true});
    head("Каналы по месяцам"); host.append(tbox("tRevMo"));
    const done=M.filter(o=>o.mk<=lastM), pYtd=sum(done,o=>o.plan||0), tYtd=sum(done.filter(o=>o.plan),o=>o.T||0);
    UI.table("tRevMo",[colMon,...keys.map(share),{key:"T",label:"Итого, млн",n:1,f:fmtM,cls:"strong"},{key:"dMp",label:"К прошлому месяцу",n:1,render:pctCell},
      {key:"plan",label:"План, млн",n:1,f:fmtM},{key:"fp",label:"Факт / план",n:1,f:fmtP,render:(td,x)=>planCell(td,x)},{key:"fc",label:"Прогноз, млн",n:1,f:fmtM},{key:"fcp",label:"Прогноз / план",n:1,render:(td,x)=>planCell(td,x)},...(BM.can("margin")?[{key:"marP",label:"Маржа, %",n:1,f:fmtP}]:[])],M,
      {sort:"mk",limit:0,dir:1,foot:Object.assign(pc?{}:Object.fromEntries(keys.map(k=>[k,sum(M,o=>o[k]||0)])),{T:sum(M,o=>o.T||0),plan:pYtd||null,fp:pYtd?tYtd/pYtd:null})});
    host.append(el("p",{class:"small muted",text:"Прогноз тот же, что в «Плане и прогнозе»: темп месяца с поправкой на дни недели. В строке «Итого» план и факт/план — "+(RG?"за целые месяцы выбранного периода.":"с начала года по текущий месяц.")}));
    planEditor(host);
  } else if(v==="br"){
    const kb=brandKeys(), MB=monthsIn(C.rows,r=>r.b6,kb);
    chartCard(host,"Бренды по месяцам",pc?"доля бренда в выручке месяца, %":"млн сум по месяцам","chRev"); monthChart(MB,kb,k=>brColor(k,C.top));
    head("Бренды по месяцам"); host.append(tbox("tRevMoB"));
    UI.table("tRevMoB",[colMon,...kb.map(share),{key:"T",label:"Итого, млн",n:1,f:fmtM,cls:"strong"},{key:"dMp",label:"К прошлому месяцу",n:1,render:pctCell}],MB,{sort:"mk",limit:0,dir:1,foot:Object.assign(pc?{}:Object.fromEntries(kb.map(k=>[k,sum(MB,o=>o[k])])),{T:sum(MB,o=>o.T)})});
    const bp=MB.filter(o=>!o.clip&&P[o.mk]&&P[o.mk].brands&&Object.keys(P[o.mk].brands).length);
    if(bp.length){ head("Выполнение плана по брендам"); host.append(tbox("tRevMoBP"));
      UI.table("tRevMoBP",[colMon,...C.top.map(b=>({key:b,label:b,n:1,get:o=>{ const pl=(P[o.mk].brands||{})[b]; return pl>0?o[b]/pl:null; },render:(td,x)=>planCell(td,x)}))],bp,{sort:"mk",limit:0,dir:1}); }
  } else {
    const tk=C.rows.some(r=>r.ty===CHX)?[...TYPES,CHX]:TYPES, MT=monthsIn(C.rows,r=>r.ty,tk);
    chartCard(host,"Тип продажи по месяцам","Alif и TBC — рассрочка · Касса — наличные и карты · B2B — перечисление через банк","chRev"); monthChart(MT,tk,tyColor);
    head("Тип продажи по месяцам"); host.append(tbox("tRevTy"));
    UI.table("tRevTy",[colMon,...tk.map(share),{key:"T",label:"Итого, млн",n:1,f:fmtM,cls:"strong"},{key:"bn",label:"Рассрочка, доля",n:1,get:o=>o.T>0?o.bn/o.T:null,f:fmtP}],MT,{sort:"mk",limit:0,dir:1,foot:Object.assign(pc?{}:Object.fromEntries(tk.map(k=>[k,sum(MT,o=>o[k])])),{T:sum(MT,o=>o.T)})});
  }
}
function planCell(td,v){ if(v==null){ td.textContent="—"; return; } td.textContent=fmtP(v); td.classList.add(v>=1?"up":"down"); td.prepend(v>=1?"✓ ":"✕ "); }

/* редактор плана: месяцы × (итого + бренды), в млн сум; можно вставить колонку из Excel */
function planEditor(host){
  if(!editor()) return;
  const years=[...new Set(C.months.map(m=>m.slice(0,4)))]; const y=years[years.length-1];
  const P=S.params.salesPlans||{}, cols=["total",...C.top,...CH.map(c=>"ch:"+c)];
  const wrap=el("details",{class:"card mt12 plan-ed"}); wrap.append(el("summary",{text:"План продаж на "+y+" год — редактировать"+(BM.planUnknown()?" · укажите, с НДС он или без":"")}));
  const vp=(S.params.vat||{}).plans, bs=el("select",{id:"planBasis","aria-label":"План внесён с НДС или без"});
  [["","не указано"],["gross","с НДС"],["net","без НДС"]].forEach(([k,x])=>bs.append(el("option",{value:k,text:x}))); bs.value=vp||(BM.plansEntered()?"":S.basis);
  const bl=el("label",{class:"ctl"}); bl.append(el("span",{class:"ctl-lab",text:"Суммы плана в этой таблице"}),bs); wrap.append(bl);
  wrap.append(el("p",{class:"note",text:"В млн сум, как вы их внесли: переключатель НДС в шапке таблицу не пересчитывает. Итого, бренды и каналы — независимые цели (каналы нужны для раздела «План и прогноз»). Можно вставить колонку прямо из Excel (Ctrl+V в первую ячейку) — числа больше миллиона считаются суммами в сумах и переводятся в млн. Пустая ячейка — плана нет. "+(cloudOn()?"План увидят все пользователи.":"План сохранится в этом браузере.")}));
  const tb=el("div",{class:"tablebox"}), t=el("table",{class:"plan"}), hr=el("tr");
  hr.append(el("th",{class:"l",text:"Месяц"})); cols.forEach(c=>hr.append(el("th",{class:"n"+(c==="ch:Offline"?" grp":""),text:c==="total"?"Итого":c.startsWith("ch:")?c.slice(3):c,title:c.startsWith("ch:")?"Канал "+c.slice(3):c==="total"?"План месяца":"Бренд "+c}))); const hd=el("thead"); hd.append(hr); t.append(hd);
  const body=el("tbody");
  for(let m=1;m<=12;m++){ const mk=y+"-"+String(m).padStart(2,"0"), tr=el("tr"); tr.append(el("td",{class:"l",text:MON_FULL[m-1]}));
    cols.forEach((c,j)=>{ const v=c==="total"?(P[mk]||{}).total:c.startsWith("ch:")?((P[mk]||{}).channels||{})[c.slice(3)]:((P[mk]||{}).brands||{})[c]; const i=el("input",{type:"text",inputmode:"decimal","data-mk":mk,"data-c":c,"data-r":String(m-1),"data-j":String(j),"aria-label":"План "+MON_FULL[m-1]+" — "+(c==="total"?"итого":c.startsWith("ch:")?"канал "+c.slice(3):c)});
      i.value=v>0?String(+(v/1e6).toFixed(3)).replace(".",","):""; const td=el("td",{class:"n"+(c==="ch:Offline"?" grp":"")}); td.append(i); tr.append(td); });
    body.append(tr); }
  t.append(body); tb.append(t); wrap.append(tb);
  // вставка блока из Excel: строки — месяцы, столбцы — колонки сетки
  t.addEventListener("paste",e=>{ const i=e.target; if(!i.matches||!i.matches("input[data-r]")) return; const txt=(e.clipboardData||window.clipboardData).getData("text");
    if(!/[\t\n]/.test(txt.trim())) return; e.preventDefault();
    const r0=+i.dataset.r, j0=+i.dataset.j; txt.replace(/\r/g,"").replace(/\n$/,"").split("\n").forEach((line,ri)=>line.split("\t").forEach((cell,ci)=>{ const x=t.querySelector('input[data-r="'+(r0+ri)+'"][data-j="'+(j0+ci)+'"]'); if(x) x.value=cell.trim(); })); });
  const bar=el("div",{class:"toolbar mt12"}), save=el("button",{type:"button",class:"btn",text:cloudOn()?"Сохранить план для всех":"Сохранить план"}), note=el("span",{class:"small muted"});
  save.onclick=async()=>{
    if(!bs.value){ note.textContent="Сначала укажите, план с НДС или без НДС"; bs.focus(); return; }
    const np=JSON.parse(JSON.stringify(S.params.salesPlans||{}));
    t.querySelectorAll("input[data-mk]").forEach(i=>{ const mk=i.dataset.mk, c=i.dataset.c; let v=toNum(i.value); if(v!=null&&v<1e6) v=v*1e6; // млн → сум
      const o=np[mk]||(np[mk]={}); if(c==="total"){ if(v>0) o.total=Math.round(v); else delete o.total; }
      else if(c.startsWith("ch:")){ const k=c.slice(3); o.channels=o.channels||{}; if(v>0) o.channels[k]=Math.round(v); else delete o.channels[k]; if(!Object.keys(o.channels).length) delete o.channels; } else { o.brands=o.brands||{}; if(v>0) o.brands[c]=Math.round(v); else delete o.brands[c]; if(!Object.keys(o.brands).length) delete o.brands; }
      if(!Object.keys(o).length) delete np[mk]; });
    S.params.salesPlans=np; S.params.vat=Object.assign({},S.params.vat,{plans:bs.value}); save.disabled=true; const ok=await persist(note); save.disabled=false; if(ok!==false){ const keep=note.textContent; UI.rerender(); const n=document.querySelector(".view.on .plan-ed"); if(n){ n.open=true; const s=n.querySelector(".toolbar .small"); if(s) s.textContent=keep; } } };
  bar.append(save,note); wrap.append(bar); host.append(wrap);
}

/* ---------- Бренд × месяц (листы «Анализ по Брендам» и «… без МП»): все бренды, раскрытие до моделей ---------- */
const openBrands=new Set();
function vPivot(host){
  const tb=el("div",{class:"toolbar mt12"});
  tb.append(seg("Маркетплейсы",[["all","вместе"],["nomp","без МП"],["mp","только МП"]],()=>pivotMP,v=>pivotMP=v));
  const q=el("input",{type:"search",id:"pivotQ",placeholder:"Найти бренд или модель","aria-label":"Поиск по бренду или модели"}); tb.append(q);
  host.append(tb,h2("Бренды по месяцам, млн сум","нажмите на бренд, чтобы раскрыть модели"),tbox("tRevPv"));
  const draw=()=>{
    const rows=pivotMP==="nomp"?C.rows.filter(r=>noMP(r)&&inR(r)):pivotMP==="mp"?C.rows.filter(r=>r.ch==="Marketplace"&&inR(r)):C.rows.filter(inR);
    const ms=C.months.filter(monIn), B=new Map(); let T=0; const mt={};
    for(const r of rows){ let b=B.get(r.br); if(!b){ b={k:r.br,T:0,m:{},p:new Map()}; B.set(r.br,b); } b.T+=r.v; b.m[r.m]=(b.m[r.m]||0)+r.v; T+=r.v; mt[r.m]=(mt[r.m]||0)+r.v;
      let p=b.p.get(r.pn); if(!p){ p={k:r.pn,T:0,m:{}}; b.p.set(r.pn,p); } p.T+=r.v; p.m[r.m]=(p.m[r.m]||0)+r.v; }
    const qq=$("pivotQ").value.trim().toLowerCase();
    const box=$("tRevPv"); box.textContent=""; const t=el("table",{class:"pivot"}), hd=el("thead"), hr=el("tr");
    hr.append(el("th",{class:"l",text:"Бренд / модель"})); ms.forEach(m=>hr.append(el("th",{class:"n",text:monLabel(m,C.multiYear)}))); hr.append(el("th",{class:"n",text:"Итого"}),el("th",{class:"n",text:"Доля"})); hd.append(hr); t.append(hd);
    const tb=el("tbody");
    const line=(o,lvl)=>{ const tr=el("tr",{class:lvl?"sub":"grp"}); const td=el("td",{class:"l"});
      if(!lvl){ const open=openBrands.has(o.k)||!!qq; const bt=el("button",{type:"button",class:"tog","aria-expanded":String(open),text:(open?"▾ ":"▸ ")+o.k}); bt.onclick=()=>{ if(openBrands.has(o.k)) openBrands.delete(o.k); else openBrands.add(o.k); draw(); }; td.append(bt); }
      else td.textContent=o.k;
      tr.append(td); ms.forEach(m=>tr.append(el("td",{class:"n",text:o.m[m]?fmtM(o.m[m]):""}))); tr.append(el("td",{class:"n strong",text:fmtM(o.T)}),el("td",{class:"n",text:fmtP(o.T/(T||1))})); return tr; };
    const list=[...B.values()].sort((a,b)=>b.T-a.T);
    let shown=0;
    for(const b of list){
      const bm=b.k.toLowerCase().includes(qq), ps=[...b.p.values()].sort((x,y)=>y.T-x.T), pm=qq?ps.filter(p=>p.k.toLowerCase().includes(qq)):ps;
      if(qq&&!bm&&!pm.length) continue;
      tb.append(line(b,0)); shown++;
      if(openBrands.has(b.k)||qq) (qq&&!bm?pm:ps).slice(0,300).forEach(p=>tb.append(line(p,1)));
    }
    t.append(tb);
    const tf=el("tfoot"), fr=el("tr"); fr.append(el("td",{class:"l",text:"Общий итог"})); ms.forEach(m=>fr.append(el("td",{class:"n",text:fmtM(mt[m]||0)}))); fr.append(el("td",{class:"n",text:fmtM(T)}),el("td",{class:"n",text:"100,0%"})); tf.append(fr); t.append(tf);
    if(!shown) box.append(el("div",{class:"empty",text:"Ничего не найдено"})); else box.append(t);
  };
  q.oninput=draw; draw();
}

/* ================= выгрузка в Excel: все таблицы раздела, суммы в сумах ================= */
async function exportXlsx(btn){
  if(!BM.can("export")) return;
  if(!S.data) return; const B=base(); if(!B.rows.length) return;
  setRange(); const RW=B.rows.filter(inR); btn.disabled=true; const old=btn.textContent; btn.textContent="Готовлю файл…";
  try{
    const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(), r0=v=>v==null||!isFinite(v)?null:Math.round(v);
    const add=(name,head,rows)=>{ const ws=X.utils.aoa_to_sheet([head,...rows]); ws["!cols"]=head.map((h,i)=>({wch:i===0?12:Math.max(10,String(h).length+2)})); X.utils.book_append_sheet(wb,ws,name.slice(0,31)); };
    const wkHead=["Неделя","С","По"], wkRow=w=>[w.n,w.from,w.to];
    const keys=keysCh(B.rows), kb=brandKeys(), notes=S.params.salesNotes||{};
    const Wc=weeksIn(B.rows,r=>r.ch,keys);
    add("Каналы",[...wkHead,...keys,"TOTAL","W2W","W2W %","Комментарий"],Wc.map(w=>[...wkRow(w),...keys.map(k=>r0(w[k])),r0(w.T),r0(w.dW),w.dWp==null?null:+w.dWp.toFixed(4),notes[w.wk]||""]));
    const Wb=weeksIn(B.rows,r=>r.b6,kb); add("Бренды",[...wkHead,...kb,"TOTAL"],Wb.map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    const nm=B.rows.filter(noMP), kc2=keys.filter(k=>k!=="Marketplace");
    add("Без МП - каналы",[...wkHead,...kc2,"Total"],weeksIn(nm,r=>r.ch,kc2).map(w=>[...wkRow(w),...kc2.map(k=>r0(w[k])),r0(w.T)]));
    add("Без МП - бренды",[...wkHead,...kb,"TOTAL"],weeksIn(nm,r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    add("МП по брендам",[...wkHead,...kb,"TOTAL"],weeksIn(B.rows.filter(r=>r.ch==="Marketplace"),r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    add("Онлайн + Хамби",[...wkHead,...kb,"TOTAL"],weeksIn(B.rows.filter(r=>r.ch==="Online"||r.ch==="Superapps"),r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    const P=BM.plans(), M=monthsIn(B.rows,r=>r.ch,keys,planMonths());
    add("Месяцы",["Месяц",...keys,"TOTAL","M2M","План","Факт/План","Маржа %"],M.map(o=>{ const pl=!o.clip&&P[o.mk]&&P[o.mk].total, fut=o.mk>B.d1.slice(0,7); /* будущий месяц: только план */
      return fut ? [o.mk,...keys.map(()=>null),null,null,pl||null,null,null] : [o.mk,...keys.map(k=>r0(o[k])),r0(o.T),r0(o.dM),pl||null,pl?+(o.T/pl).toFixed(4):null,o.marP==null?null:+o.marP.toFixed(4)]; }));
    add("Бренды по месяцам",["Месяц",...kb,"TOTAL"],monthsIn(B.rows,r=>r.b6,kb).map(o=>[o.mk,...kb.map(k=>r0(o[k])),r0(o.T)]));
    const tk=B.rows.some(r=>r.ty===CHX)?[...TYPES,CHX]:TYPES;
    add("Тип продажи",["Месяц",...tk,"Итого"],monthsIn(B.rows,r=>r.ty,tk).map(o=>[o.mk,...tk.map(k=>r0(o[k])),r0(o.T)]));
    const piv=(rows,name)=>{ const ms=B.months.filter(monIn), m=new Map(); for(const r of rows){ let b=m.get(r.br); if(!b){ b={T:0}; m.set(r.br,b); } b[r.m]=(b[r.m]||0)+r.v; b.T+=r.v; }
      add(name,["Бренд",...ms,"Итого"],[...m].sort((a,b)=>b[1].T-a[1].T).map(([k,b])=>[k,...ms.map(x=>r0(b[x]||0)),r0(b.T)])); };
    piv(RW,"Бренд x месяц"); piv(RW.filter(noMP),"Бренд x месяц без МП");
    add("О файле",["Параметр","Значение"],[["Суммы",BM.basisTxt()+", в сумах"],["Период",(RG?RG.from:B.d0)+" – "+(RG?RG.to:B.d1)],["Фильтр",[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", ")||"нет"],["Планы",BM.planUnknown()?"не указано, с НДС или без":BM.basisTxt()]]);
    X.writeFile(wb,"beemarket-sales-"+(RG?RG.from+"_"+RG.to:B.d1)+BM.fileBasis()+".xlsx");
  }catch(e){ console.error(e); window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  finally{ btn.disabled=false; btn.textContent=old; }
}
const xb=$("btnRevXlsx"); if(xb) xb.addEventListener("click",e=>exportXlsx(e.currentTarget)); // null — если закэширована старая страница

UI.register("revenue",renderRevenue);
BM.sales={base,weekOf,CH,CHX,MON,MON_FULL,daysIn,chColor,brColor,planEditor:h=>{ base(); planEditor(h); },byWeek:(...a)=>{ base(); return byWeek(...a); },byMonth:(...a)=>{ base(); return byMonth(...a); }};
})();
