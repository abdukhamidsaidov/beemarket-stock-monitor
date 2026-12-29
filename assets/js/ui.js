/* BeeMarket Stock Monitor — UI: tables, charts, views */
(function(){
"use strict";
const {S,H}=window.BM, {fmtM,fmtI,fmtP,fmt1,fmt2,fmtD,el,$,sum,css,MATRIX,STATUS,statusClass}=H;
const charts={};
let M=null;
const narrow=()=>window.matchMedia("(max-width:640px)").matches;
const trunc=(s,n)=>{ s=String(s==null?"":s); return s.length>n ? s.slice(0,n-1)+"…" : s; };

/* ================= generic sortable table ================= */
/* справочные колонки на телефоне прячутся, чтобы цифры были рядом с названием; в Excel и на компьютере они есть всегда */
const PHONE_HIDE=new Set(["ESS ID","Категория","Матрица","Тип","Город","Бренд","Онлайн","ABC по марже"]);
/* Таблица показывает первые строки и главные колонки, остальное открывается кнопками под ней. Второй прокрутки внутри нет.
   opts: sort, dir, foot, empty; limit:0 — всегда все строки; page — сколько строк сначала (10); more — ключи второстепенных колонок;
   bar — колонка с полоской (по умолчанию та, по которой сортировка, если это «млн»; false — без полоски). */
const tblState={}, PAGE=10;
const NOUN={"Бренд":["бренд","бренда","брендов"],"Канал":["канал","канала","каналов"],"Филиал":["филиал","филиала","филиалов"],"Точка":["точка","точки","точек"],"Категория":["категория","категории","категорий"],"Регион":["регион","региона","регионов"],"Источник":["источник","источника","источников"],"Источник заказа":["источник","источника","источников"],"Товар":["товар","товара","товаров"],"Модель":["модель","модели","моделей"],"Месяц":["месяц","месяца","месяцев"],"Матрица":["статус","статуса","статусов"],"Тариф":["тариф","тарифа","тарифов"],"Статус":["статус","статуса","статусов"],"Продавец":["продавец","продавца","продавцов"],"Способ оплаты":["способ","способа","способов"],"Оплата":["способ","способа","способов"]};
const plr=(n,f)=>{ const m=n%10, h=n%100; return m===1&&h!==11?f[0]:m>=2&&m<=4&&(h<12||h>14)?f[1]:f[2]; };
function table(host, cols, rows, opts={}){
  const box=$(host), st=tblState[host]||(tblState[host]={}), ALL=cols, hide=new Set(opts.more||[]);
  box.textContent=""; box._lead=null;
  if(!rows.length){ box.append(el("div",{class:"empty",text:opts.empty||"Нет данных для выбранных фильтров"})); return; }
  const second=ALL.filter(c=>hide.has(c.key)); let mh=0;
  if(!st.cols){ cols=ALL.filter(c=>!hide.has(c.key)); if(cols.length>=5) cols=cols.map((c,i)=>i&&PHONE_HIDE.has(c.label)?(mh++,Object.assign({},c,{mh:1,cls:(c.cls?c.cls+" ":"")+"mh"})):c); }
  else mh=ALL.filter((c,i)=>i&&PHONE_HIDE.has(c.label)&&!hide.has(c.key)).length;
  const val=(c,r)=>(c.get||(x=>x[c.key]))(r), byKey=k=>ALL.find(c=>c.key===k);
  let sortKey=opts.sort!=null?opts.sort:null, dir=opts.dir||-1;
  /* полоска показывает размер строки относительно самой большой: видно без чтения цифр */
  const mlnC=c=>c&&c.n&&/млн/.test(c.label||""), sc0=sortKey!=null?byKey(sortKey):null;
  let bar=opts.bar===false?null:opts.bar?byKey(opts.bar):mlnC(sc0)?sc0:ALL.find(c=>mlnC(c)&&!hide.has(c.key))||null, mx=0;
  if(bar){ const V=rows.map(r=>val(bar,r)); if(rows.length<3||V.some(v=>v!=null&&!(v>=0))) bar=null; else mx=Math.max(...V.map(v=>v||0)); if(!(mx>0)) bar=null; }
  const sorted=()=>{ const rs=rows.slice(); if(sortKey!=null){ const c=byKey(sortKey); if(c) rs.sort((a,b)=>{ const x=val(c,a),y=val(c,b); if(x==null&&y==null) return 0; if(x==null) return 1; if(y==null) return -1; return (x<y?-1:x>y?1:0)*dir; }); } return rs; };
  const cell=(c,r)=>{ const v=val(c,r), td=el("td",{class:(c.n?"n ":"")+(c.l?"l ":"")+(c.cls||"")}); if(c.render) c.render(td,v,r); else td.textContent=v==null?"—":(c.f?c.f(v):v); return td; };
  /* главная строка для заголовка свёрнутого блока */
  { const byNum=!!(sc0&&sc0.n), time=!byNum&&/^(Месяц|Дата|Неделя|Период|На месяц|Сток на|Когда)/.test(ALL[0].label||""), c=byNum?sc0:bar||(time?ALL.find(c=>c.n&&!hide.has(c.key)):null), rs=sorted();
    box._lead={n:rows.length,noun:NOUN[ALL[0].label]||["строка","строки","строк"]};
    if(c){ const none=!byNum&&!time, r=none?rs.slice().sort((a,b)=>(val(c,b)||0)-(val(c,a)||0))[0]:byNum||dir<0?rs[0]:rs[rs.length-1], u=(c.label||"").split(", ")[1]||"";
      box._lead={name:cell(ALL[0],r).textContent,v:cell(c,r).textContent,u:/^(млн|шт|тыс\.|дн\.|сум|мес)/.test(u)?u:"",what:c.label.split(",")[0],n:rows.length,noun:box._lead.noun,time,low:byNum&&dir>0}; } }
  /* «Продажи» отвечают на вопрос «кто больше»: полоска стоит сразу за названием и читается как график */
  const rank=!!bar&&opts.rank!==false&&!dlgHost(box)&&(groupOf(S.page)||[])[0]==="rev"&&!/^(Месяц|Дата|Неделя)/.test(ALL[0].label||"");
  if(rank) cols=[cols[0],...cols.filter(c=>c.key===bar.key),...cols.slice(1).filter(c=>c.key!==bar.key)];
  const t=el("table",{class:rank?"rank":""}), thead=el("thead"), tr=el("tr"), ths=[];
  cols.forEach(c=>{ const th=el("th",{class:(c.n?"n ":"")+(c.l?"l":"")+(c.mh?" mh":""),text:c.label,scope:"col",tabindex:"0"}); if(c.title) th.title=c.title; th.addEventListener("click",()=>{ if(sortKey===c.key) dir=-dir; else {sortKey=c.key; dir=c.n?-1:1;} draw(); }); th.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();th.click();}}); ths.push([th,c]); tr.append(th); });
  thead.append(tr); t.append(thead); const tb=el("tbody"); t.append(tb);
  const page=opts.page||PAGE, long=opts.limit!==0&&rows.length>page+3, more=el("div",{class:"tbl-more"});
  if(opts.foot){ const tf=el("tfoot"); const r=el("tr"); cols.forEach((c,i)=>{ const v=opts.foot[c.key]; r.append(el("td",{class:(c.n?"n":"")+(c.l?" l":"")+(c.mh?" mh":""),text: i===0?"Итого": v==null?"":typeof v==="string"?v:c.f?c.f(v):fmtI(v)})); }); tf.append(r); t.append(tf); }
  function draw(){
    ths.forEach(([th,c])=>{ if(c.key===sortKey) th.setAttribute("aria-sort",dir>0?"ascending":"descending"); else th.removeAttribute("aria-sort"); });
    let rs=sorted(); more.textContent=""; more.hidden=!long&&!second.length&&!mh; more.classList.toggle("ph",!long&&!second.length);
    const lb=(text,fn,cls)=>{ const b=el("button",{type:"button",class:"linkbtn "+(cls||""),text}); b.onclick=fn; return b; };
    if(long){ const g=el("span"); if(!st.all){ g.append("Показано "+fmtI(page)+" из "+fmtI(rs.length)+(opts.foot?", «Итого» посчитано по всем. ":". "),lb("Показать все "+fmtI(rs.length),()=>{ st.all=1; draw(); },"tbl-all")); rs=rs.slice(0,page); }
      else g.append("Показаны все "+fmtI(rs.length)+". ",lb("Свернуть до "+page,()=>{ st.all=0; draw(); const y=box.getBoundingClientRect().top; if(y<0) window.scrollBy(0,y-120); })); more.append(g); }
    if(second.length||mh){ const n=second.length, b=lb(st.cols?"Меньше колонок":n?"Ещё "+n+" "+plr(n,["колонка","колонки","колонок"]):"Все колонки",()=>{ st.cols=st.cols?0:1; if(st.all===undefined) st.all=0; table(host,ALL,rows,Object.assign({},opts,{sort:sortKey,dir})); },"tbl-cols"); b.title=(second.length?second:ALL.filter(c=>PHONE_HIDE.has(c.label))).map(c=>c.label).join(", "); if(!n) b.classList.add("ph"); more.append(b); }
    tb.textContent="";
    const frag=document.createDocumentFragment();
    for(const r of rs){ const row=el("tr"); for(const c of cols){ const td=cell(c,r); if(bar&&c.key===bar.key){ td.classList.add("bar"); td.style.setProperty("--w",(100*(val(bar,r)||0)/mx).toFixed(1)+"%"); } row.append(td); } frag.append(row); }
    tb.append(frag); fitBox(box);
  }
  box.append(t,more); draw(); watchBox(box);
}
const dlgHost=b=>!!(b.closest&&b.closest("dialog"));
/* широкая таблица листается вбок, первая колонка остаётся на месте; остальные без своей прокрутки, шапка держится под меню */
const topBar=document.querySelector("header.top");
function fitBox(b){ const t=b.querySelector("table"); if(!t||!b.clientWidth) return; const w=t.scrollWidth>b.clientWidth+1||t.offsetWidth>b.clientWidth+1; if(b.classList.contains("wide")!==w){ b.classList.toggle("wide",w); const h=t.querySelector("thead"); if(h) h.style.transform=""; } if(w) requestAnimationFrame(stickWide); }
const boxRO=window.ResizeObserver?new ResizeObserver(es=>es.forEach(e=>fitBox(e.target))):null, watched=new WeakSet();
function watchBox(b){ if(watched.has(b)) return; watched.add(b); if(boxRO) boxRO.observe(b); }
function stickWide(){ const top=topBar?Math.max(0,topBar.getBoundingClientRect().bottom):0; document.querySelectorAll(".view.on .tablebox.wide").forEach(b=>{ const h=b.querySelector("thead"); if(!h) return; const r=b.getBoundingClientRect(), y=r.top<top&&r.bottom>top+90?Math.round(top-r.top):0; h.style.transform=y?"translateY("+y+"px)":""; }); }
window.addEventListener("scroll",stickWide,{passive:true});

/* ================= переключатель разрезов =================
   Одни и те же деньги по каналам, брендам, филиалам — это один вопрос «кто больше», поэтому на экране одна таблица, а разрезы — вкладки над ней.
   Раскрывающиеся блоки остались только в «Решениях»: там это список дел. h2 с data-solo — отдельный вопрос, остаётся обычным разделом;
   data-g — номер группы, если на странице два переключателя. */
const cutOn={};
const isHead=n=>n.nodeType===1&&(n.tagName==="H2"||n.classList.contains("tblhead")), headH=n=>n.tagName==="H2"?n:n.querySelector("h2");
const pageLevel=n=>n.nodeType===1&&(n.dataset.page||n.classList.contains("method")||n.classList.contains("plan-ed"));
function cutHost(host){
  const heads=[...host.children].filter(isHead).filter(h=>!headH(h).dataset.solo), G=new Map(); heads.forEach(h=>{ const g=headH(h).dataset.g||"1"; if(!G.has(g)) G.set(g,[]); G.get(g).push(h); });
  G.forEach((H,g)=>{ if(H.length<2) return;
    const key=S.page+"|"+g, w=el("section",{class:"cuts"}), bar=el("div",{class:"cut-bar",role:"tablist","aria-label":"Разрез"}), lead=el("p",{class:"cut-lead",role:"status"}), tail=[], P=[];
    H[0].before(w); w.append(bar,lead); w._k=key;
    H.forEach((h,i)=>{ const h2=headH(h), sm=h2.querySelector("small"), t=(h2.firstChild&&h2.firstChild.nodeType===3?h2.firstChild.textContent:h2.textContent).trim(), pn=el("div",{class:"cut",role:"tabpanel","aria-label":t}), b=el("button",{type:"button",role:"tab",class:"cut-tab",text:t}); pn.dataset.t=t;
      if(sm&&sm.textContent.trim()) pn.append(el("p",{class:"small muted cut-note",text:sm.textContent.trim().replace(/^./,c=>c.toUpperCase())}));
      let n=h.nextSibling; if(h!==h2){ const x=[...h.children].filter(c=>c!==h2); if(x.length) bar.append(...x); } h.remove();
      while(n&&!isHead(n)){ const x=n; n=n.nextSibling; if(x.nodeType===1&&x.classList.contains("cuts")) break; if(pageLevel(x)){ if(x.classList.contains("method")) tail.push(x); else break; } else pn.append(x); }
      b.onclick=()=>{ cutOn[key]=t; pick(); }; b.addEventListener("keydown",e=>{ if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft") return; e.preventDefault(); const q=P[(i+(e.key==="ArrowRight"?1:-1)+P.length)%P.length][1]; q.click(); q.focus(); }); P.push([t,b,pn]); w.append(pn); });
    const tb=P.map(x=>x[1]); bar.prepend(...tb);
    const pick=()=>{ const on=P.some(x=>x[0]===cutOn[key])?cutOn[key]:P[0][0]; P.forEach(([t,b,pn])=>{ const a=t===on; b.setAttribute("aria-selected",String(a)); b.tabIndex=a?0:-1; pn.hidden=!a; }); w._sig=null; cutLead(w); };
    pick(); const pe=[...host.children].find(x=>x.classList.contains("plan-ed")); tail.forEach(x=>pe?pe.before(x):host.append(x)); });
}
/* вывод одной строкой над таблицей: кто первый и сколько */
function cutLead(w){
  const p=w.querySelector(".cut-lead"), pn=[...w.children].find(x=>x.classList.contains("cut")&&!x.hidden), b=pn&&pn.querySelector(".tablebox"), L=b&&b._lead, sig=L?JSON.stringify(L):"-"; if(w._sig===sig) return; w._sig=sig; p.textContent="";
  if(!L||!L.name){ p.hidden=true; return; } p.hidden=false;
  p.append((L.time?"Последнее: ":L.low?"Меньше всего: ":"Больше всего: "),el("b",{text:trunc(L.name,70)}),", "+(L.u==="млн"?"":L.what[0].toLowerCase()+L.what.slice(1)+" "),el("b",{text:L.v+(L.u?" "+L.u:"")}),el("span",{class:"muted",text:" · всего "+fmtI(L.n)+" "+plr(L.n,L.noun)}));
}
let tidyBusy=false;
function tidy(){ if(tidyBusy) return; const v=document.querySelector(".view.on"); if(!v) return; tidyBusy=true;
  if(v.id!=="v-settings"&&v.id!=="v-actions"){ [v,...v.children].forEach(h=>{ if(h===v||/Body$/.test(h.id)) cutHost(h); }); v.querySelectorAll(".cuts").forEach(cutLead); }
  v.querySelectorAll(".tablebox").forEach(b=>{ watchBox(b); fitBox(b); });
  mainMO.takeRecords(); tidyBusy=false; }
const mainMO=new MutationObserver(tidy); mainMO.observe($("main"),{childList:true,subtree:true});
/* при печати открываем все блоки страницы, разрезы печатаются подряд (styles.css) */
let printed=[]; window.addEventListener("beforeprint",()=>{ printed=[...document.querySelectorAll(".view.on details.act-sec:not([open])")]; printed.forEach(d=>d.open=true); }); window.addEventListener("afterprint",()=>{ printed.forEach(d=>d.open=false); printed=[]; });
const pill=(td,v)=>{ td.append(el("span",{class:"pill "+statusClass(v),text:v})); };
const covCell=(td,v,r)=>{ td.textContent=v==null?"—":fmt1(v); if(v!=null&&r.tgt!=null){ td.style.color = v>r.tgt*S.params.K? css("--bad") : v<r.min? css("--info") : css("--ok"); } };
const C={
  name:{key:"n",label:"Товар",l:1,cls:"name"}, ess:{key:"k",label:"ESS ID",l:1,get:r=>r.k.startsWith("N:")?"—":r.k},
  brand:{key:"kb",label:"Бренд",l:1}, cat:{key:"c",label:"Категория",l:1}, m:{key:"m",label:"Матрица",l:1},
  status:{key:"status",label:"Статус",l:1,render:pill}, abc:{key:"abc",label:"ABC",l:1},
  q:{key:"q",label:"Остаток, шт",n:1,f:fmtI}, st:{key:"st",label:"Сток, млн",n:1,f:fmtM}, on:{key:"onShare",label:"Онлайн",n:1,f:fmtP},
  sq:{key:"sq",label:"Продано, шт",n:1,f:fmtI}, rev:{key:"rev",label:"Выручка, млн",n:1,f:fmtM}, cogs:{key:"cogs",label:"Себестоимость, млн",n:1,f:fmtM},
  cov:{key:"cov",label:"Покрытие, мес",n:1,render:covCell}, tgt:{key:"tgt",label:"Норма, мес",n:1,f:fmt1}, doh:{key:"doh",label:"Дней запаса",n:1,f:fmtI},
  turn:{key:"turn",label:"Оборот, раз/год",n:1,f:fmt1}, ex:{key:"excess",label:"Сверх нормы, млн",n:1,f:fmtM}, need:{key:"need",label:"Дозаказ, млн",n:1,f:fmtM},
  carry:{key:"carry",label:"Владение, млн/мес",n:1,f:v=>(v/1e6).toLocaleString("ru-RU",{maximumFractionDigits:2})}, mar:{key:"mar",label:"Маржа, млн",n:1,f:fmtM}, marP:{key:"marP",label:"Маржа, %",n:1,f:fmtP},
  spread:{key:"spread",label:"Разброс себест.",n:1,f:fmtP}, ppv:{key:"ppv",label:"Переплата, млн",n:1,f:fmtM},
  ucMin:{key:"ucMin",label:"Мин. себест.",n:1,f:fmtI}, ucMax:{key:"ucMax",label:"Макс. себест.",n:1,f:fmtI}
};

/* ================= charts ================= */
/* Суммы прямо на графике: над столбцом, у конца горизонтальной полосы, внутри доли в процентах, у конца линии (endLabel).
   Если подпись не помещается по ширине, она поворачивается, а совсем тесно — подписываются только самые большие столбцы.
   cfg.vl: false — без подписей; {text:i=>…} — свой текст; {only:n} — подписать один ряд; {pct:true} — доли внутри столбца. */
const vlNum=v=>Math.abs(v).toLocaleString("ru-RU",{maximumFractionDigits:Math.abs(v)>=9.95?0:1});
const vlFmt=v=>(v<0?"−":"")+vlNum(v);
const lum=h=>{ const m=/^#(..)(..)(..)$/.exec(h||""); if(!m) return 1; const f=x=>{ x=parseInt(x,16)/255; return x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4); }; return .2126*f(m[1])+.7152*f(m[2])+.0722*f(m[3]); };
const valueLabels={id:"valueLabels",afterDatasetsDraw(c){
  const o=c.config._config.vl; if(o===false) return; const vl=o||{}, x=c.ctx, ink=css("--ink"), panel=css("--panel"), H=c.options.indexAxis==="y", A=c.chartArea, metas=c.getSortedVisibleDatasetMetas(), bars=metas.filter(m=>m.type==="bar"&&(vl.only==null||m.index===vl.only));
  const font=(s,w)=>{ x.font=(w||600)+" "+s+"px "+css("--f-body"); };
  /* светлая обводка цвета карточки: цифра читается поверх линий и сетки */
  const put=(t,px,py,al,bl)=>{ x.textAlign=al; x.textBaseline=bl; x.lineWidth=3; x.lineJoin="round"; x.strokeStyle=panel; x.strokeText(t,px,py); x.fillStyle=ink; x.fillText(t,px,py); };
  x.save();
  if(vl.pct){ font(11); bars.forEach(m=>{ const ds=c.data.datasets[m.index]; m.data.forEach((b,i)=>{ const v=ds.data[i], h=Math.abs(b.base-b.y); if(v==null||h<16||b.width<30) return; const col=Array.isArray(ds.backgroundColor)?ds.backgroundColor[i]:ds.backgroundColor; x.textAlign="center"; x.textBaseline="middle"; x.fillStyle=lum(col)>.3?"#17181b":"#ffffff"; x.fillText(Math.round(v)+"%",b.x,(b.base+b.y)/2); }); }); x.restore(); return; }
  if(bars.length){
    const val=c.scales[bars[0].vAxisID||(H?"x":"y")], stacked=!!(val&&val.options.stacked), n=c.data.labels.length, L=[];
    if(stacked) for(let i=0;i<n;i++){ let s=0, end=null, b0=null, any=false; bars.forEach(m=>{ const v=c.data.datasets[m.index].data[i], b=m.data[i]; if(v==null||!b) return; any=true; s+=+v; const e=H?b.x:b.y; if(end==null||(H?e>end:e<end)){ end=e; b0=b; } }); if(any&&s) L.push({v:s,x:b0.x,y:b0.y,i,neg:false}); }
    else bars.forEach(m=>{ const ds=c.data.datasets[m.index]; m.data.forEach((b,i)=>{ const r=ds.data[i], v=Array.isArray(r)?r[1]-r[0]:r; if(v==null||!isFinite(v)||(!v&&!vl.text)) return; L.push({v:+v,x:b.x,y:Array.isArray(r)?Math.min(b.y,b.base):b.y,i,neg:!Array.isArray(r)&&v<0}); }); });
    L.forEach(l=>{ l.t=vl.text?vl.text(l.i):vlFmt(l.v); if(vl.mark&&val){ const y=val.getPixelForValue(vl.mark(l.i)); if(y<=l.y+2&&y>l.y-24) l.y=y-1; } }); const T=L.filter(l=>l.t);
    if(H){ font(12); T.forEach(l=>put(l.t,l.x+(l.neg?-6:6),l.y,l.neg?"right":"left","middle")); }
    else if(T.length){
      const groups=stacked||bars.length<2?1:bars.length, slot=(A.right-A.left)/Math.max(1,n)*(groups>1?.8/groups:1); let fs=12; font(fs);
      const ls=l=>l.t.split("\n"), wide=()=>Math.max(...T.map(l=>Math.max(...ls(l).map(s=>x.measureText(s).width)))); if(wide()+4>slot){ fs=11; font(fs); }
      if(wide()+2<=slot) T.forEach(l=>ls(l).reverse().forEach((s,k)=>put(s,l.x,l.y+(l.neg?5:-5)-k*14,"center",l.neg?"top":"bottom")));
      else if(slot>=12) T.forEach(l=>{ x.save(); x.translate(l.x,l.y+(l.neg?5:-5)); x.rotate(-Math.PI/2); put(l.t.replace("\n"," · "),0,0,l.neg?"right":"left","middle"); x.restore(); });
      else { const used=[]; T.slice().sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).forEach(l=>{ const w=x.measureText(l.t).width/2+3; if(used.length>=6||used.some(u=>Math.abs(u[0]-l.x)<u[1]+w)) return; used.push([l.x,w]); put(l.t,l.x,l.y+(l.neg?5:-5),"center",l.neg?"top":"bottom"); }); }
    } }
  font(12);
  metas.filter(m=>m.type==="line").forEach(m=>{ const ds=c.data.datasets[m.index]; if(ds.topLabel){ const f=ds.dotLabel||(v=>v.toLocaleString("ru-RU")+(ds.label.includes("%")?"%":"")); let used=-1e9; m.data.forEach((p,i)=>{ const v=ds.data[i]; if(v==null) return; const t=f(v), w=x.measureText(t).width; if(p.x-w/2<used+4) return; used=p.x+w/2; put(t,p.x,p.y-7,"center","bottom"); }); } else if(ds.dotLabel) m.data.forEach((p,i)=>{ const v=ds.data[i]; if(v!=null) put(ds.dotLabel(v),p.x+9,p.y,"left","middle"); });
    if(ds.endLabel){ let i=ds.data.length-1; while(i>=0&&ds.data[i]==null) i--; const p=m.data[i]; if(!p) return; const t=vlFmt(ds.data[i]), w=x.measureText(t).width/2+2; put(t,Math.min(Math.max(p.x,A.left+w),A.right-w),p.y-7,"center","bottom"); } });
  x.restore();
}};
/* столбцы и линия в разных единицах: столбцы занимают нижние две трети, линия идёт отдельно над ними и не перекрывает цифры */
const overBars=(bar,ln)=>{ const m=Math.max(0,...bar.filter(isFinite))||1, a=ln.filter(v=>v!=null&&isFinite(v)), hi=Math.max(...a,0)||1; return {y:{beginAtZero:true,suggestedMax:m*1.55,grace:0,ticks:{callback:v=>v>m*1.2?"":v.toLocaleString("ru-RU")}},y1:{position:"right",min:-3.6*hi,max:hi*1.7,grid:{display:false},ticks:{display:false},border:{display:false}}}; };
function chart(id,cfg){
  if(charts[id]){ charts[id].destroy(); delete charts[id]; }
  const cv=$(id); if(!cv) return;
  if(typeof window.Chart==="undefined"){ // библиотека графиков не загрузилась — показываем заглушку, а не падаем
    const box=cv.parentElement; if(!box.querySelector(".nochart")) box.append(el("div",{class:"nochart",text:"График недоступен: не загрузилась библиотека Chart.js"})); return;
  }
  const ink=css("--ink"), mut=css("--muted"), line=css("--line");
  Chart.defaults.locale="ru-RU"; Chart.defaults.font.family=css("--f-body"); Chart.defaults.color=mut;
  cfg.options=Object.assign({responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{labels:{color:ink,boxWidth:12}},tooltip:{}}},cfg.options||{});
  const sc=cfg.options.scales||{}; for(const k in sc){ sc[k].grid=Object.assign({color:line},sc[k].grid||{}); sc[k].ticks=Object.assign({color:mut},sc[k].ticks||{}); }
  /* запас места под подписи на оси значений, меньше делений на оси */
  const H=cfg.options.indexAxis==="y", vk=H?"x":"y", w=cv.parentElement.clientWidth||600, tight=!H&&w/Math.max(1,cfg.data.labels.length)<36;
  if(cfg.type==="bar"&&cfg.vl!==false&&!(cfg.vl&&cfg.vl.pct)){ const s=sc[vk]=sc[vk]||{grid:{color:line},ticks:{color:mut}}; if(s.max==null&&s.grace==null) s.grace=H?(w<480?"55%":"26%"):(tight?"46%":"20%"); }
  if(sc[vk]&&sc[vk].ticks.maxTicksLimit==null) sc[vk].ticks.maxTicksLimit=6;
  cfg.plugins=(cfg.plugins||[]).concat(valueLabels);
  charts[id]=new Chart(cv,cfg);
}
const mln=v=>v/1e6;
const PAL=()=>({ok:css("--ok"),warn:css("--warn"),bad:css("--bad"),info:css("--info"),violet:css("--violet"),accent:css("--accent"),ink:css("--ink"),muted:css("--muted"),soft:css("--soft"),c1:css("--c1"),c1s:css("--c1-soft"),c2:css("--c2"),c3:css("--c3"),g:css("--c-ok"),w:css("--c-warn"),b:css("--c-bad")});
const statusColor=s=>{const p=PAL();return {"Норма":p.g,"Излишек":p.w,"Дефицит":p.c1,"Нет в наличии":p.violet,"Новинка без продаж":p.c3,"Без продаж":p.b}[s];};
const mlnTick={callback:v=>v.toLocaleString("ru-RU")};
/* длинная подпись под столбцом — в две-три строки */
const wrapTxt=(t,n)=>{ const o=[""]; String(t).split(" ").forEach(w=>{ const l=o[o.length-1]; if(l&&(l+" "+w).length>n) o.push(w); else o[o.length-1]=l?l+" "+w:w; }); return o; };
/* длинные названия филиалов/категорий на узком экране обрезаем на оси, полное имя — в подсказке */
const catTick=()=>({autoSkip:false,callback:function(v){ return trunc(this.getLabelForValue(v), narrow()?16:34); }});

/* ================= KPI tiles ================= */
/* t.drill — функция, открывающая детализацию: карточка становится кнопкой («Подробнее →») */
function tiles(host,list){ const b=$(host); b.textContent=""; b.dataset.n=String(list.length); for(const t of list){ const d=el("div",{class:"kpi "+(t.cls||"")}); d.append(el("span",{class:"lab",text:t.lab})); const v=el("span",{class:"val"}); v.append(t.val); if(t.u) v.append(el("small",{text:t.u})); d.append(v); if(t.ch) d.append(el("span",{class:"chg "+(t.ch[1]||""),text:t.ch[0]})); if(t.sub) d.append(el("span",{class:"sub",text:t.sub}));
  if(t.drill){ d.classList.add("drill"); d.setAttribute("role","button"); d.setAttribute("tabindex","0"); d.setAttribute("aria-label",t.lab+": "+t.val+(t.u?" "+t.u:"")+" — открыть список");
    d.append(el("span",{class:"more","aria-hidden":"true",text:"Подробнее →"}));
    d.addEventListener("click",()=>t.drill()); d.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); t.drill(); } }); }
  b.append(d);} }

/* ================= провал в карточку: окно со списком SKU → продажи одного SKU =================
   spec: {title, note, rows, cols, sort, dir, foot:[ключи для суммы], file}. Итог в строке «Итого» = значению карточки. */
let drillDlg=null, drillSpec=null;
const periodTxt=()=>"суммы "+window.BM.basisTxt()+" · продажи "+fmtD(M.dFrom)+"–"+fmtD(M.dTo)+" ("+M.days+" дн.)";
const filtTxt=()=>{ const f=[window.BM.catLabel(S.filt.cat),S.filt.brand,S.filt.chan==="Online"?"онлайн-склады":S.filt.chan==="Offline"?"офлайн":""].filter(Boolean); return f.length?" · фильтр: "+f.join(", "):""; };
function drillBox(){
  if(drillDlg&&document.body.contains(drillDlg)) return drillDlg;
  drillDlg=el("dialog",{class:"dlg",id:"drillDlg","aria-labelledby":"drillTitle"});
  drillDlg.addEventListener("click",e=>{ if(e.target===drillDlg) drillDlg.close(); });   // клик по затемнению — закрыть
  document.body.append(drillDlg); return drillDlg;
}
const drillReset=()=>{ delete tblState.drillTable; };
const rawOf=(c,r)=>(c.get||(x=>x[c.key]))(r);
async function drillXlsx(btn,cols,rows,name){
  const old=btn.textContent; btn.disabled=true; btn.textContent="Готовлю файл…";
  try{
    const X=await window.BM.parse.loadXLSX(), cs=cols.filter(c=>c.x!==false);
    const hdr=c=>{ const h=c.xl||c.label; return /сум(\/|$)|, млн/.test(h)?h+" "+window.BM.basisTxt():h; };
    const aoa=[cs.map(hdr),...rows.map(r=>cs.map(c=>{ const v=rawOf(c,r); return typeof v==="number"?(isFinite(v)?((c.pct||c.f===fmtP)?+v.toFixed(4):Math.round(v*100)/100):null):(v==null?"":v); }))];
    const ws=X.utils.aoa_to_sheet(aoa); ws["!cols"]=cs.map((c,i)=>({wch:i===0?48:Math.max(10,String(c.xl||c.label).length+2)}));
    const wb=X.utils.book_new(); X.utils.book_append_sheet(wb,ws,"Детализация"); X.writeFile(wb,"beemarket-"+name+"-"+M.dTo+window.BM.fileBasis()+".xlsx");
  }catch(e){ window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  finally{ btn.disabled=false; btn.textContent=old; }
}
function drillHead(f,title,note,back){
  const h=el("div",{class:"drill-head"});
  if(back){ const b=el("button",{type:"button",class:"linkbtn",text:"← К списку"}); b.onclick=back; h.append(b); }
  h.append(el("h3",{id:"drillTitle",text:title}));
  const x=el("button",{type:"button",class:"dlg-x","aria-label":"Закрыть",text:"×"}); x.onclick=()=>drillDlg.close(); h.append(x);
  f.append(h); if(note) f.append(el("p",{class:"small muted",text:note}));
}
const COSTK=new Set(["cogs","mar","marP","uc","cr","ms","st","carry","excess","gm","lu","ppv","ucMin","ucMax","need"]);
function drill(spec){
  if(!window.BM.can("margin")) spec=Object.assign({},spec,{cols:spec.cols.filter(c=>!COSTK.has(c.key)),foot:(spec.foot||[]).filter(k=>!COSTK.has(k)),sort:COSTK.has(spec.sort)?"rev":spec.sort});
  drillSpec=spec; drillReset(); const dlg=drillBox(); dlg.textContent="";
  const f=el("div",{class:"dlg-box drill-box"});
  drillHead(f,spec.title,(spec.note?spec.note+" · ":"")+periodTxt()+filtTxt());
  const bar=el("div",{class:"toolbar"}), q=el("input",{type:"search",placeholder:"Найти товар, ESS ID или бренд","aria-label":"Поиск в списке"}), cnt=el("span",{class:"small muted",role:"status"});
  bar.append(q,cnt);
  let shown=spec.rows;
  if(window.BM.can("export")){ const xb=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); xb.onclick=()=>drillXlsx(xb,spec.cols,shown,spec.file); bar.append(xb); }
  f.append(bar,el("div",{class:"tablebox drill-table",id:"drillTable"}));
  if(M.rows) f.append(el("p",{class:"small muted",text:"Нажмите на название товара — откроются все его продажи за период: дата, филиал, способ оплаты, цена и маржа."}));
  dlg.append(f);
  const draw=()=>{
    const t=q.value.trim().toLowerCase();
    shown=t?spec.rows.filter(a=>(a.n+" "+a.k+" "+a.b+" "+a.c).toLowerCase().includes(t)):spec.rows;
    const foot={}; (spec.foot||[]).forEach(k=>{ const c=spec.cols.find(x=>x.key===k); foot[k]=sum(shown,r=>rawOf(c,r)||0); });
    table("drillTable",spec.cols,shown,{sort:spec.sort,dir:spec.dir||-1,page:20,more:["k","c","m","tgt"],foot:spec.foot?foot:null,empty:"Ничего не найдено"});
    cnt.textContent=(t?"найдено "+shown.length.toLocaleString("ru-RU")+" из ":"")+spec.rows.length.toLocaleString("ru-RU")+" SKU";
  };
  q.oninput=draw; draw();
  if(!dlg.open) dlg.showModal();
  setTimeout(()=>q.focus(),30);
}
/* колонка «Товар»: название — ссылка на продажи этого SKU */
const skuCol={key:"n",label:"Товар",l:1,cls:"name",xl:"Товар",render:(td,v,a)=>{ if(!M.rows){ td.textContent=v; return; } const b=el("button",{type:"button",class:"skulink",text:v,title:"Все продажи товара за период"}); b.onclick=()=>drillSku(a); td.append(b); }};
const essCol={key:"k",label:"ESS ID",l:1,get:r=>r.k.startsWith("N:")?"":r.k};
function drillSku(a){
  const D=S.data, dlg=drillBox(), back=drillSpec?()=>drill(drillSpec):null; drillReset(); dlg.textContent="";
  const g=new Map();
  for(const r of M.rows){ if(r[2]!==a.i) continue;
    const key=r[0]+"|"+r[1]+"|"+r[4]+"|"+r[5]+"|"+(r[15]||""); let o=g.get(key);
    if(!o){ o={d:r[0],br:D.branches[r[1]],pay:D.lists.pay[r[4]]||"—",src:D.lists.src[r[5]]||"Прямая продажа",ord:r[15]?String(r[15]):"",q:0,rev:0,cogs:0,erp:true}; g.set(key,o); }
    o.q+=r[8]; o.rev+=r[9]; o.cogs+=M.cogsOf(r); if(!r[11]) o.erp=false; }
  const L=[...g.values()]; L.forEach(o=>{ o.mar=o.rev-o.cogs; o.marP=o.rev>0?o.mar/o.rev:null; o.price=o.q>0?o.rev/o.q:null; o.uc=o.q>0?o.cogs/o.q:null; });
  const f=el("div",{class:"dlg-box drill-box"});
  drillHead(f,a.n,[a.b,a.c,a.m,a.k.startsWith("N:")?"":"ESS "+a.k].filter(Boolean).join(" · ")+" · "+periodTxt()+filtTxt(),back);
  const k=el("div",{class:"grid kpis drill-kpis",id:"drillKpi"}); f.append(k);
  /* где сосредоточен убыток / прибыль: худшие филиалы и способы оплаты по марже */
  const by=fn=>{ const m=new Map(); L.forEach(o=>{ const x=fn(o); m.set(x,(m.get(x)||0)+o.mar); }); return [...m].sort((x,y)=>x[1]-y[1]); };
  const worst=(arr)=>arr.filter(x=>x[1]<0).slice(0,3).map(x=>x[0]+" "+(x[1]<0?"−":"")+fmtM(Math.abs(x[1]))).join(", ");
  const wb=worst(by(o=>o.br)), wp=worst(by(o=>o.pay));
  const mg=window.BM.can("margin"); if(mg&&(wb||wp)) f.append(el("p",{class:"small",text:"Минус по марже — филиалы: "+(wb||"нет")+"; оплата: "+(wp||"нет")+" (млн сум)."}));
  if(mg&&L.some(o=>!o.erp)) f.append(el("p",{class:"small muted",text:"В части строк нет колонки «Разница» — себестоимость в них оценена по остаткам."}));
  const bar=el("div",{class:"toolbar"}), cnt=el("span",{class:"small muted",text:L.length.toLocaleString("ru-RU")+" строк"}); bar.append(cnt);
  const cols0=[{key:"d",label:"Дата",l:1,f:fmtD},...(L.some(o=>o.ord)?[{key:"ord",label:"Заказ",l:1}]:[]),{key:"br",label:"Филиал",l:1},{key:"pay",label:"Оплата",l:1},{key:"src",label:"Источник",l:1},
    {key:"q",label:"Шт",n:1,f:fmtI},{key:"price",label:"Цена за шт, сум",n:1,f:fmtI},{key:"uc",label:"Себест. за шт, сум",n:1,f:fmtI},
    {key:"rev",label:"Выручка, млн",n:1,f:fmtM,xl:"Выручка, сум"},{key:"cogs",label:"Себестоимость, млн",n:1,f:fmtM,xl:"Себестоимость, сум"},
    {key:"mar",label:"Маржа, млн",n:1,xl:"Маржа, сум",f:fmtM,render:(td,v)=>{ td.textContent=fmtM(v); if(v<0) td.classList.add("down"); }},{key:"marP",label:"Маржа, %",n:1,f:fmtP,pct:1}], cols=mg?cols0:cols0.filter(c=>!COSTK.has(c.key));
  if(window.BM.can("export")){ const xb=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); xb.onclick=()=>drillXlsx(xb,cols,L,"sku-"+(a.k.startsWith("N:")?"noess":a.k)); bar.append(xb); }
  f.append(bar,el("div",{class:"tablebox drill-table",id:"drillTable"})); dlg.append(f);
  const T={q:sum(L,o=>o.q),rev:sum(L,o=>o.rev),cogs:sum(L,o=>o.cogs)}; T.mar=T.rev-T.cogs;
  tiles("drillKpi",[{lab:"Продано",val:fmtI(T.q),u:"шт",sub:"средняя цена "+fmtI(T.q?T.rev/T.q:null)+" сум"},{lab:"Выручка",val:fmtM(T.rev),u:"млн"},...(mg?[
    {lab:"Себестоимость",val:fmtM(T.cogs),u:"млн",sub:"за шт "+fmtI(T.q?T.cogs/T.q:null)+" сум"},
    {lab:"Маржа",val:fmtM(T.mar),u:"млн",sub:fmtP(T.rev>0?T.mar/T.rev:null)+" выручки",cls:T.mar<0?"bad":""}]:[]),
    {lab:"Остаток",val:fmtI(a.q),u:"шт",sub:mg?"сток "+fmtM(a.st)+" млн":""}]);
  table("drillTable",cols,L,{sort:"d",dir:-1,foot:{q:T.q,rev:T.rev,cogs:T.cogs,mar:T.mar},page:20,empty:"Продаж за период нет"});
  if(!dlg.open) dlg.showModal();
}

/* ================= views ================= */
/* предыдущая точка истории загрузок: с ней сравниваются карточки стока */
function prevHist(){ const d=S.data&&S.data.meta.stockDate, f=S.filt; if(!d||f.cat||f.brand||f.chan||!window.BM.can("company")) return null;
  return histView().filter(x=>x.date<d&&x.st>0).sort((a,b)=>a.date<b.date?1:-1)[0]||null; }
const chg=(v,p,rel,good)=>{ if(v==null||p==null||!isFinite(v)||!isFinite(p)||(rel&&!(p>0))) return null; const d=rel?v/p-1:v-p; if(Math.abs(d)<(rel?0.0005:0.05)) return ["без изменений",""];
  return [(d>0?"▲ +":"▼ −")+(rel?fmtP(Math.abs(d)):fmt1(Math.abs(d))),good===0?"":(d>0)===(good>0)?"up":"down"]; };
const dDM=d=>fmtD(d).slice(0,5);
/* сколько закупать — один расчёт на весь сайт, из раздела «Закуп» */
function buyInfo(){ const P=window.BM.purchase, R=P&&P.model(); if(!R) return null; const b=R.rows.filter(r=>r.need>0&&r.st!=="check"); return {R,n:b.length,q:sum(b,r=>r.need),cost:sum(b,r=>r.cost),rows:b}; }
function idleTxt(a){ return a.idle==null?"—":(a.idleMin?"больше ":"")+fmtI(a.idle); }
function renderOverview(){
  const T=M.T, P=S.params, H=prevHist(), to=H?" к "+dDM(H.date):"", ch=(v,p,rel,good)=>{ const x=H?chg(v,p,rel,good):null; if(x&&x[0]!=="без изменений") x[0]+=to; return x; };
  const buy=buyInfo(), i90=T.idle[90];
  const main=[
    {lab:"Сток по себестоимости",val:fmtM(T.st),u:"млн",ch:ch(T.st,H&&H.st,1,0),sub:fmtI(T.q)+" шт · онлайн-склады "+fmtP(T.on),drill:dr("stock")},
    {lab:"На сколько хватит стока",val:fmt1(T.cov),u:"мес",ch:ch(T.cov,H&&H.cov,0,-1),sub:fmtI(T.doh)+" дн. при нынешних продажах",cls:T.cov>3?"attn":""},
    {lab:"Без продаж "+M.wDays+" дн.",val:fmtM(T.dead),u:"млн",ch:ch(T.dead,H&&H.dead,1,-1),sub:fmtP(T.dead/(T.st||1))+" стока"+(T.hist>=90?" · дольше 90 дн. "+fmtM(i90.dead)+" млн":""),cls:"bad attn",drill:dr("dead")},
    {lab:"Сверх норматива",val:fmtM(T.excess),u:"млн",sub:T.carry>0?"держать обходится в "+fmtM(T.carry)+" млн в месяц":"",cls:"warn",drill:dr("excess")},
    {lab:"Спрос есть, товара нет",val:fmtI(T.oosN),u:"SKU",sub:"продали за "+M.wDays+" дн. на "+fmtM(sum(M.L.filter(a=>a.status==="Нет в наличии"),a=>a.wrev))+" млн",cls:T.oosN?"attn":"",drill:dr("oos")},
    {lab:"К закупу",val:buy?fmtM(buy.cost):"—",u:buy?"млн":"",sub:buy?fmtI(buy.n)+" SKU, "+fmtI(buy.q)+" шт · расчёт из «Закупа»":"нет продаж для расчёта",drill:()=>selectTab("purchase")}
  ];
  const more=[
    {lab:"Оборачиваемость",val:fmt1(T.turn),u:"раз в год",sub:"сколько раз в год обновляется склад"},
    {lab:"Выручка за период",val:fmtM(T.rev),u:"млн",sub:fmtI(T.sq)+" шт · "+M.days+" дн.",drill:dr("rev")},
    {lab:"Валовая маржа",val:fmtP(T.marP),sub:fmtM(T.mar)+" млн до комиссий",cls:(T.marP!=null&&T.marP<0.05)?"warn":"",drill:dr("mar")},
    {lab:"Новинки без продаж",val:fmtM(T.newNo),u:"млн",sub:"ещё не стартовали",drill:dr("newNo")},
    {lab:"Рассрочка Alif и TBC",val:fmtP(T.inst),sub:"доля выручки · онлайн-склады "+fmtP(T.onRev)},
    {lab:"Комиссионный сток",val:fmtM(T.comm),u:"млн",sub:"товар поставщика, входит в сток"}
  ];
  tiles("kpiMain",main); tiles("kpiMore",more);
  // что требует внимания
  const I=[]; const L=M.L;
  if(window.BM.can("params")) window.BM.newBranches().forEach(x=>I.push(["warn",`Филиала «${x.b}» нет в списке названий. Сейчас это отдельная точка${x.v>0?" с продажами на "+fmtM(x.v)+" млн":""}. Если это старое название другой точки, укажите это в «Настройках».`]));
  if(window.BM.can("params")) window.BM.newStatuses().forEach(x=>I.push(["warn",`Статус заказа «${x.s}» не указан в параметрах (строк: ${fmtI(x.n)}, сумма ${fmtM(x.v)} млн). Сейчас это продажа на всех вкладках. Отнесите его к одному из списков в «Настройках».`]));
  const topDead=L.filter(a=>a.status==="Без продаж").sort((a,b)=>b.st-a.st)[0];
  if(topDead) I.push(["bad",`Самый дорогой товар без продаж: ${topDead.n}, ${fmtI(topDead.q)} шт на ${fmtM(topDead.st)} млн. Не продаётся ${topDead.idleMin?"больше ":""}${fmtI(topDead.idle)} дн.`]);
  const mx=MATRIX.map(m=>{const r=L.filter(a=>a.m===m);const st=sum(r,a=>a.st),mc=sum(r,a=>a.mcogs);return {m,cov:mc>0?st/mc:null,st,tgt:(S.params.norms[m]||[1])[0]};}).filter(x=>x.cov!=null&&x.st>0&&x.tgt>0&&x.cov>x.tgt).sort((a,b)=>b.cov/b.tgt-a.cov/a.tgt)[0];
  if(mx){ const k=mx.cov/mx.tgt; I.push(["warn",`Матрица ${mx.m}: товара на ${fmt1(mx.cov)} мес при норме ${fmt1(mx.tgt)}. Это ${k>=2?"в "+(k>=10?fmtI(k):k.toLocaleString("ru-RU",{maximumFractionDigits:1}))+" раз"+(k<10&&(k*10%10>=0.5||(Math.round(k)>=2&&Math.round(k)<=4))?"а":"")+" больше":"на "+fmtP(k-1)+" больше"}.`]); }
  if(T.lossQ){ const RL=window.BM.real&&window.BM.real.note(M.dFrom,M.dTo); I.push(["bad",`Ниже себестоимости по ERP продано ${fmtI(T.lossQ)} шт, минус ${fmtM(-T.lossS)} млн. `+(RL?`С сертификатами и компенсациями за ${RL.txt} в убытке ${fmtI(RL.ln)} шт, минус ${fmtM(-RL.ls)} млн. Список — «Прибыль» → «Реальная маржа».`:"Список — «Прибыль» → «Маржа и оплаты».")]); }
  const brw=M.branches.filter(b=>b.cov!=null&&b.st>50e6).sort((a,b)=>b.cov-a.cov)[0];
  if(brw&&brw.cov>3) I.push(["warn",`Филиал ${brw.name}: ${fmtM(brw.st)} млн стока, при его продажах хватит на ${fmt1(brw.cov)} мес. Часть товара можно переместить.`]);
  const pay=M.byPay.filter(p=>p.rev>0.03*T.rev&&p.marP!=null).sort((a,b)=>a.marP-b.marP)[0];
  if(pay) I.push(["info",`Самая низкая маржа по оплате: ${pay.k}, ${fmtP(pay.marP)} до комиссий (${fmtP(pay.rev/(T.rev||1))} выручки).`]);
  if(T.oosN&&buy) I.push(["info",`${fmtI(T.oosN)} SKU продаются, но закончились на складе. Всего к закупу ${fmtM(buy.cost)} млн.`]);
  const ib=$("insights"); ib.textContent="";
  if(!I.length) ib.append(el("div",{class:"insight"},el("span",{class:"sev good","aria-hidden":"true"}),el("span",{text:"Критичных отклонений не найдено."})));
  const sev={bad:0,warn:1,info:2}; I.sort((a,b)=>sev[a[0]]-sev[b[0]]);
  I.forEach(([s,t])=>{ const m=/^([^(.:]{3,70}): /.exec(t)||/^([^.]*?[^.\d])\. /.exec(t), x=el("span"), d=el("div",{class:"insight"}); if(m&&m[1].length<130){ x.append(el("b",{text:m[1]}),el("small",{text:t.slice(m[0].length).replace(/^./,c=>c.toUpperCase())})); } else x.append(el("b",{text:t})); d.append(el("span",{class:"sev "+s,"aria-hidden":"true"}),x); ib.append(d); });
  const p=PAL(); const sts=STATUS.map(s=>({s,v:sum(L.filter(a=>a.status===s),a=>a.st)})).filter(x=>x.s!=="Нет в наличии");
  chart("chStatus",{type:"bar",data:{labels:sts.map(x=>x.s),datasets:[{data:sts.map(x=>mln(x.v)),backgroundColor:sts.map(x=>statusColor(x.s)),borderRadius:4}]},options:{indexAxis:"y",plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>fmt1(c.raw)+" млн · "+fmtP(sts[c.dataIndex].v/(T.st||1))}}},scales:{x:{ticks:mlnTick},y:{grid:{display:false}}}}});
  drawCovMx(L);
  const kbs=[...S.params.keyBrands,"Прочие"].map(b=>{const r=L.filter(a=>a.kb===b);const st=sum(r,a=>a.st),ex=sum(r,a=>a.excess);return {b,norm:st-ex,ex};}).sort((a,b)=>(b.norm+b.ex)-(a.norm+a.ex));
  chart("chBrands",{type:"bar",data:{labels:kbs.map(x=>x.b),datasets:[{label:"В пределах норматива",data:kbs.map(x=>mln(x.norm)),backgroundColor:p.c1,borderRadius:3},{label:"Сверх норматива",data:kbs.map(x=>mln(x.ex)),backgroundColor:p.c2,borderRadius:3}]},options:{scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,ticks:mlnTick}}}});
  const h=histView().sort((a,b)=>a.date<b.date?-1:1);
  const tn=$("trendNote"); if(tn) tn.textContent=window.BM.can("company")?"Каждая загрузка добавляет точку: столбцы — сток, млн сум; линия — на сколько месяцев хватит":"История по всей компании для вашей роли недоступна";
  { const c=$("chTrend"), bx=c&&c.parentElement; if(bx){ bx.querySelectorAll(".nochart").forEach(x=>x.remove()); c.hidden=!h.length; if(!h.length) bx.append(el("div",{class:"nochart",text:"График появится после первой загрузки"})); } }
  chart("chTrend",{type:"bar",data:{labels:h.map(x=>fmtD(x.date).slice(0,5)),datasets:[{type:"bar",label:"Сток, млн",data:h.map(x=>mln(x.st)),backgroundColor:p.c1,yAxisID:"y",borderRadius:3,maxBarThickness:48,order:2},{type:"line",label:"Хватит, мес",data:h.map(x=>x.cov!=null?+x.cov.toFixed(2):null),borderColor:p.c2,backgroundColor:p.c2,yAxisID:"y1",tension:.25,pointRadius:4,order:1,topLabel:true,dotLabel:v=>vlFmt(v)+" мес"}]},options:{interaction:{mode:"index",intersect:false},scales:Object.assign({x:{grid:{display:false}}},overBars(h.map(x=>mln(x.st)),h.map(x=>x.cov)))}});
}

let agingChip="all", skuChip="all", idleMin=0;
function chipRow(host,opts,get,set,draw){
  const chips=typeof host==="string"?$(host):host; chips.textContent="";
  if(!opts.some(([k])=>k===get())) set(opts[0][0]);
  opts.forEach(([k,t])=>{const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t});b.onclick=()=>{set(k);[...chips.children].forEach(c=>c.setAttribute("aria-pressed",String(c===b)));draw();};chips.append(b);});
}
const idleCol={key:"idle",label:"Без продаж, дн.",n:1,render:(td,v,a)=>{ td.textContent=idleTxt(a); if(a.idleMin) td.title="Продаж нет во всей загруженной истории"; if(v>=180) td.classList.add("down"); }};
const lastCol={key:"last",label:"Последняя продажа",l:1,get:a=>a.last||"",render:(td,v,a)=>{ td.textContent=v?fmtD(v):a.seen?"не продавался, на складе с "+fmtD(a.seen):"не было"; if(!v) td.classList.add("muted"); }};
function renderAging(){
  const L=M.L, T=M.T, dead=L.filter(a=>a.q>0&&(a.status==="Без продаж"||a.status==="Новинка без продаж"));
  const long=T.hist, B=[[0,"до 30"],[30,"30–59"],[60,"60–89"],[90,"90–179"],[180,"180 и больше"]], bi=a=>{ let k=0; B.forEach(([d],i)=>{ if(a.idle>=d) k=i; }); return k; };
  const bk=B.map((b,i)=>{ const r=dead.filter(a=>bi(a)===i); return {l:b[1],n:r.length,v:sum(r,a=>a.st)}; });
  tiles("kpiAging",[
    {lab:"Без продаж "+M.wDays+" дн. и новинки",val:fmtM(sum(dead,a=>a.st)),u:"млн",sub:fmtI(dead.length)+" SKU · "+fmtI(sum(dead,a=>a.q))+" шт",cls:"attn"},
    {lab:"Дольше 60 дней",val:fmtM(T.idle[60].v),u:"млн",sub:fmtI(T.idle[60].n)+" SKU · пора решать про цену",cls:T.idle[60].v?"warn":""},
    {lab:"Неликвид: дольше 90 дней",val:fmtM(T.idle[90].v),u:"млн",sub:long<90?"истории продаж только "+fmtI(long)+" дн.":fmtI(T.idle[90].n)+" SKU · уценка или возврат",cls:T.idle[90].v?"bad attn":""},
    {lab:"Дольше 180 дней",val:fmtM(T.idle[180].v),u:"млн",sub:long<180?"истории продаж только "+fmtI(long)+" дн.":fmtI(T.idle[180].n)+" SKU · списать или вернуть",cls:T.idle[180].v?"bad":""},
    {lab:"Стоимость владения",val:fmtM(sum(dead,a=>a.carry)),u:"млн/мес",sub:"цена денег, без комиссионного товара"}
  ]);
  $("agingNote").textContent="Окно "+fmtD(M.wFrom)+" – "+fmtD(M.dataTo)+", "+M.wDays+" дн. · срок считается от последней продажи или от прихода на склад";
  const p=PAL(); chart("chIdle",{type:"bar",data:{labels:bk.map(x=>x.l+" дн."),datasets:[{data:bk.map(x=>mln(x.v)),backgroundColor:[p.c1s,p.w,p.w,p.b,p.b],borderRadius:4,maxBarThickness:80}]},options:{plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>" "+fmt1(c.raw)+" млн · "+fmtI(bk[c.dataIndex].n)+" SKU"}}},scales:{x:{grid:{display:false}},y:{ticks:mlnTick,beginAtZero:true}}}});
  const draw=()=>{ const q=$("agingSearch").value.trim().toLowerCase(); let r=dead; if(agingChip.startsWith("m:")) r=r.filter(a=>a.m===agingChip.slice(2)); else if(agingChip!=="all") r=r.filter(a=>a.status===agingChip); if(idleMin) r=r.filter(a=>a.idle>=idleMin); if(q) r=r.filter(a=>a.n.toLowerCase().includes(q)||a.k.toLowerCase().includes(q));
    table("agingTable",[skuCol,C.ess,C.brand,C.m,C.status,idleCol,lastCol,C.q,C.st,C.on,C.carry],r,{sort:"st",page:15,more:["k","kb","m","onShare","carry"],foot:{q:sum(r,a=>a.q),st:sum(r,a=>a.st),carry:sum(r,a=>a.carry)}}); };
  chipRow("agingDays",[[0,"Любой срок"],[30,"30+ дн."],[60,"60+"],[90,"90+"],[180,"180+"]],()=>idleMin,v=>idleMin=v,draw);
  chipRow("agingChips",[["all","Все"],["Без продаж","Без продаж"],["Новинка без продаж","Новинки"],...MATRIX.filter(m=>dead.some(a=>a.m===m)).map(m=>["m:"+m,m])],()=>agingChip,v=>agingChip=v,draw);
  $("agingSearch").oninput=draw; draw();
  const cats=[...new Set(dead.map(a=>a.c))].map(c=>({c,v:sum(dead.filter(a=>a.c===c),a=>a.st)})).sort((a,b)=>b.v-a.v).slice(0,12);
  chart("chDeadCat",{type:"bar",data:{labels:cats.map(x=>x.c),datasets:[{data:cats.map(x=>mln(x.v)),backgroundColor:p.b,borderRadius:4}]},options:{indexAxis:"y",plugins:{legend:{display:false}},scales:{x:{ticks:mlnTick},y:{grid:{display:false},ticks:catTick()}}}});
}

function groupRows(key,items){
  const L=M.L; const tot=M.T.st||1;
  return items.map(k=>{const r=L.filter(a=>a[key]===k);const st=sum(r,a=>a.st),cg=sum(r,a=>a.cogs),mc=sum(r,a=>a.mcogs),rev=sum(r,a=>a.rev);
    return {k,st,share:st/tot,rev,cogs:cg,marP:rev>0?(rev-cg)/rev:null,cov:mc>0?st/mc:null,tgt:key==="m"?(S.params.norms[k]||[null])[0]:null,min:key==="m"?(S.params.norms[k]||[0,0])[1]:null,dead:sum(r.filter(a=>a.status==="Без продаж"),a=>a.st),ex:sum(r,a=>a.excess),exP:st>0?sum(r,a=>a.excess)/st:null,n:r.length};}).filter(x=>x.n);
}
function renderMatrix(){
  const gcols=lab=>[{key:"k",label:lab,l:1},{key:"n",label:"SKU",n:1,f:fmtI},{key:"st",label:"Сток, млн",n:1,f:fmtM},{key:"share",label:"Доля стока",n:1,f:fmtP},{key:"rev",label:"Выручка, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP},{key:"cov",label:"Покрытие, мес",n:1,render:covCell},{key:"tgt",label:"Норма, мес",n:1,f:fmt1},{key:"dead",label:"Без продаж, млн",n:1,f:fmtM},{key:"ex",label:"Сверх нормы, млн",n:1,f:fmtM},{key:"exP",label:"Доля сверх нормы",n:1,f:fmtP}];
  const foot=rs=>({n:sum(rs,x=>x.n),st:sum(rs,x=>x.st),share:1,rev:sum(rs,x=>x.rev),dead:sum(rs,x=>x.dead),ex:sum(rs,x=>x.ex)});
  const mr=groupRows("m",MATRIX); table("matrixTable",gcols("Матрица"),mr,{more:["n","dead","exP"],foot:foot(mr)});
  const br=groupRows("kb",[...S.params.keyBrands,"Прочие"]); table("brandTable",gcols("Бренд").filter(c=>c.key!=="tgt"),br,{sort:"st",more:["n","dead","exP"],foot:foot(br)});
  const cats=[...new Set(M.L.map(a=>a.c))]; const cr=groupRows("c",cats); table("catTable",gcols("Категория").filter(c=>c.key!=="tgt"),cr,{sort:"st",more:["n","dead","exP"],foot:foot(cr)});
  // heat: coverage
  const box=$("heatTable"); box.textContent=""; const t=el("table"); const th=el("tr"); th.append(el("th",{class:"l",text:"Бренд \\ матрица"})); MATRIX.forEach(m=>th.append(el("th",{class:"n",text:m}))); th.append(el("th",{class:"n",text:"Итого"})); const hd=el("thead"); hd.append(th); t.append(hd);
  const tb=el("tbody"); const p=PAL();
  for(const b of [...S.params.keyBrands,"Прочие"]){ const tr=el("tr"); tr.append(el("td",{class:"l",text:b}));
    for(const m of [...MATRIX,"*"]){ const r=M.L.filter(a=>a.kb===b&&(m==="*"||a.m===m)); const st=sum(r,a=>a.st),mc=sum(r,a=>a.mcogs); const cov=mc>0?st/mc:null;
      /* «Итого»: норма взвешена по матрице товаров бренда (по себестоимости продаж), а не одна на всех */
      const nrm=x=>(S.params.norms[x]||[1])[0]||1, tgt=m==="*"?(mc>0?sum(r,a=>a.mcogs*nrm(a.m))/mc:1):nrm(m);
      const td=el("td",{class:"n h"}); if(st===0){td.textContent="";} else if(cov==null){td.textContent="∞";td.style.background=css("--bad-soft");td.style.color=p.bad;td.title="Есть сток, нет продаж";} else {td.textContent=fmt1(cov); const x=cov/tgt; td.style.background= x<=1?css("--ok-soft"): x<=2?css("--warn-soft"):css("--bad-soft"); td.style.color= x<=1?p.ok:x<=2?p.warn:p.bad; td.title=b+" · "+(m==="*"?"все матрицы":m)+": хватит на "+fmt1(cov)+" мес, норма "+fmt1(tgt); }
      tr.append(td);} tb.append(tr);} t.append(tb); box.append(t);
  heatStock();
}
function heatStock(){
  const box=$("heatStock"); box.textContent=""; const t=el("table");
  const rowsK=[...S.params.keyBrands,"Прочие"], cols=[...MATRIX,"*"];
  const v=(b,m)=>sum(M.L.filter(a=>(b==="*"||a.kb===b)&&(m==="*"||a.m===m)),a=>a.st);
  const tot=v("*","*")||1;
  let mx=0; rowsK.forEach(b=>MATRIX.forEach(m=>{mx=Math.max(mx,v(b,m));}));
  const hd=el("thead"), th=el("tr"); th.append(el("th",{class:"l",text:"Бренд \\ матрица"})); MATRIX.forEach(m=>th.append(el("th",{class:"n",text:m}))); th.append(el("th",{class:"n",text:"Итого"}),el("th",{class:"n",text:"Доля"})); hd.append(th); t.append(hd);
  const tb=el("tbody");
  for(const b of rowsK){ const tr=el("tr"); tr.append(el("td",{class:"l",text:b}));
    for(const m of cols){ const x=v(b,m); const td=el("td",{class:"n h",text:x?fmtM(x):""});
      if(x){ td.title=b+" · "+(m==="*"?"все матрицы":m)+": "+fmtM(x)+" млн, "+fmtP(x/tot)+" стока"; if(m!=="*"){ const k=Math.round(8+72*Math.sqrt(x/(mx||1))); td.style.background="color-mix(in srgb, var(--accent) "+k+"%, var(--panel))"; } else td.style.fontWeight="600"; }
      tr.append(td);}
    tr.append(el("td",{class:"n",text:fmtP(v(b,"*")/tot)})); tb.append(tr);}
  t.append(tb);
  const tf=el("tfoot"), fr=el("tr"); fr.append(el("td",{class:"l",text:"Итого"})); cols.forEach(m=>fr.append(el("td",{class:"n",text:fmtM(v("*",m))}))); fr.append(el("td",{class:"n",text:"100,0%"})); tf.append(fr);
  const sr=el("tr"); sr.append(el("td",{class:"l",text:"Доля"})); cols.forEach(m=>sr.append(el("td",{class:"n",text:fmtP(v("*",m)/tot)}))); sr.append(el("td",{class:"n",text:""})); tf.append(sr); t.append(tf);
  box.append(t);
}

let abcBy="rev";
function renderCoverage(){
  const L=M.L.filter(a=>a.st>0), p=PAL();
  const bins=[["0–1",0,1],["1–2",1,2],["2–3",2,3],["3–6",3,6],["6–12",6,12],["12+",12,1e9],["без продаж",null,null]];
  const bv=bins.map(([l,a,b])=>({l,v:sum(L.filter(x=>a==null?x.cov==null:(x.cov!=null&&x.cov>=a&&x.cov<b)),x=>x.st)}));
  tiles("kpiCov",[
    {lab:"Покрытие стока",val:fmt1(M.T.cov),u:"мес",sub:fmtI(M.T.doh)+" дней"},
    {lab:"Сток с покрытием > 6 мес",val:fmtM(sum(L.filter(a=>a.cov!=null&&a.cov>6),a=>a.st)),u:"млн",cls:"warn"},
    {lab:"Сток без продаж",val:fmtM(bv[6].v),u:"млн",cls:"bad"},
    {lab:"A-товары: мало или нет",val:fmtI(M.L.filter(a=>a.abc==="A"&&(a.status==="Дефицит"||a.status==="Нет в наличии")).length),u:"SKU",sub:"на них 80% выручки",cls:"attn"}
  ]);
  chart("chCovHist",{type:"bar",data:{labels:bv.map(x=>x.l+(x.l.includes("без")?"":" мес")),datasets:[{data:bv.map(x=>mln(x.v)),backgroundColor:bv.map((x,i)=>i<2?p.g:i<4?p.w:p.b),borderRadius:4}]},options:{plugins:{legend:{display:false}},scales:{y:{ticks:mlnTick},x:{grid:{display:false}}}}});
  const abc=["A","B","C","—"]; const sts=["Норма","Излишек","Дефицит","Новинка без продаж","Без продаж"], ak=abcBy==="mar"?"abcM":"abc";
  chipRow("abcBy",[["rev","по выручке"],["mar","по марже"]],()=>abcBy,v=>abcBy=v,renderCoverage);
  $("abcNote").textContent=(abcBy==="mar"?"A — товары, которые дают 80% маржи, B — следующие 15%, C — остальные и убыточные":"A — 80% выручки, B — следующие 15%, C — остальные")+". Сток, млн сум";
  chart("chAbc",{type:"bar",data:{labels:abc.map(x=>x==="—"?"Нет продаж":x),datasets:sts.map(s=>({label:s,data:abc.map(c=>mln(sum(M.L.filter(a=>a[ak]===c&&a.status===s),a=>a.st))),backgroundColor:statusColor(s),borderRadius:2}))},options:{scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,ticks:mlnTick}}}});
  const draw=()=>{const q=$("skuSearch").value.trim().toLowerCase(); let r=M.L; if(skuChip!=="all") r=r.filter(a=>a.status===skuChip); if(q) r=r.filter(a=>a.n.toLowerCase().includes(q)||a.k.toLowerCase().includes(q));
    table("skuTable",[skuCol,C.ess,C.brand,C.m,C.status,C.abc,{key:"abcM",label:"ABC по марже",l:1},C.q,C.st,idleCol,C.sq,C.rev,C.marP,C.cov,C.tgt,C.turn,C.ex],r,{sort:"st",page:15,more:["k","kb","m","abcM","idle","tgt","turn","excess"],foot:{q:sum(r,a=>a.q),st:sum(r,a=>a.st),sq:sum(r,a=>a.sq),rev:sum(r,a=>a.rev),excess:sum(r,a=>a.excess)}});};
  chipRow("skuChips",[["all","Все"],...STATUS.map(s=>[s,s])],()=>skuChip,v=>skuChip=v,draw);
  $("skuSearch").oninput=draw; draw();
}

function renderBranches(){
  const B=M.branches, p=PAL();
  const top=B.slice(0,20);
  chart("chBranchCov",{type:"bar",data:{labels:top.map(b=>b.name),datasets:[{data:top.map(b=>b.cov==null?0:+b.cov.toFixed(2)),backgroundColor:top.map(b=>b.cov==null||b.cov>4.5?p.b:b.cov>2.25?p.w:p.g),borderRadius:3}]},options:{indexAxis:"y",plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>top[c.dataIndex].cov==null?"нет продаж":fmt1(top[c.dataIndex].cov)+" мес · сток "+fmtM(top[c.dataIndex].st)+" млн"}}},scales:{y:{grid:{display:false},ticks:catTick()}}}});
  const td=B.slice().sort((a,b)=>b.dead-a.dead).slice(0,20);
  chart("chBranchDead",{type:"bar",vl:{text:i=>vlFmt(mln(td[i].dead))+" из "+vlFmt(mln(td[i].st))},data:{labels:td.map(b=>b.name),datasets:[{label:"Без продаж",data:td.map(b=>mln(b.dead)),backgroundColor:p.b,borderRadius:3},{label:"Остальной сток",data:td.map(b=>mln(b.st-b.dead)),backgroundColor:p.c1s,borderRadius:3}]},options:{indexAxis:"y",scales:{x:{stacked:true,ticks:mlnTick},y:{stacked:true,grid:{display:false},ticks:catTick()}}}});
  table("branchTable",[{key:"name",label:"Филиал",l:1},{key:"ch",label:"Канал",l:1},{key:"rows",label:"Позиций",n:1,f:fmtI},{key:"q",label:"Остаток, шт",n:1,f:fmtI},{key:"st",label:"Сток, млн",n:1,f:fmtM},{key:"dead",label:"Без продаж, млн",n:1,f:fmtM},{key:"deadP",label:"Без продаж, %",n:1,f:fmtP},{key:"old",label:"EOL+OLD, млн",n:1,f:fmtM},{key:"sq",label:"Продано, шт",n:1,f:fmtI},{key:"rev",label:"Выручка, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP},{key:"cov",label:"Покрытие, мес",n:1,render:(td,v)=>{td.textContent=v==null?"нет продаж":fmt1(v);td.style.color=v==null||v>4.5?css("--bad"):v>2.25?css("--warn"):css("--ok");}}],B,{sort:"st",page:15,more:["ch","rows","old","sq","marP"],foot:{rows:sum(B,b=>b.rows),q:sum(B,b=>b.q),st:sum(B,b=>b.st),dead:sum(B,b=>b.dead),old:sum(B,b=>b.old),sq:sum(B,b=>b.sq),rev:sum(B,b=>b.rev)}});
}

/* ---------- детализация карточек: списки SKU (суммы в «Итого» равны значению карточки) ---------- */
const mc=(key,label,o)=>Object.assign({key,label:label+", млн",xl:label+", сум",n:1,f:fmtM},o||{});
const pc=(key,label,get)=>({key,label,n:1,f:fmtP,pct:1,get});
const bCol={key:"b",label:"Бренд",l:1}, cCol={key:"c",label:"Категория",l:1}, sqCol={key:"sq",label:"Продано, шт",n:1,f:fmtI};
const marCell=(td,v)=>{ td.textContent=fmtM(v); if(v<0) td.classList.add("down"); };
const DR={
  rev:()=>({title:"Выручка по SKU",file:"revenue",rows:M.L.filter(a=>a.rev>0),sort:"rev",foot:["sq","rev","mar"],
    cols:[skuCol,essCol,bCol,cCol,sqCol,mc("rev","Выручка"),pc("sh","Доля выручки",a=>a.rev/(M.T.rev||1)),{key:"avg",label:"Ср. цена, сум",n:1,f:fmtI,get:a=>a.sq>0?a.rev/a.sq:null},mc("mar","Маржа",{render:marCell}),C.marP]}),
  cogs:()=>({title:"Себестоимость продаж по SKU",file:"cogs",rows:M.L.filter(a=>a.rev>0||a.cogs>0),sort:"cogs",foot:["sq","rev","cogs"],
    cols:[skuCol,essCol,bCol,cCol,sqCol,mc("rev","Выручка"),mc("cogs","Себестоимость"),{key:"uc",label:"Себест. за шт, сум",n:1,f:fmtI,get:a=>a.sq>0?a.cogs/a.sq:null},pc("cr","Себест. / выручка",a=>a.rev>0?a.cogs/a.rev:null)]}),
  mar:()=>({title:"Валовая маржа по SKU",note:"Отсортируйте «Маржу» по возрастанию — наверху окажутся товары, которые тянут маржу вниз",file:"margin",rows:M.L.filter(a=>a.rev>0),sort:"mar",foot:["sq","rev","mar"],
    cols:[skuCol,essCol,bCol,cCol,sqCol,mc("rev","Выручка"),mc("mar","Маржа",{render:marCell}),C.marP,pc("ms","Доля маржи",a=>M.T.mar?a.mar/M.T.mar:null)]}),
  loss:()=>({title:"Продано ниже себестоимости",note:"SKU, у которых за период выручка меньше себестоимости; «Итого» по марже — сумма потерь из карточки",file:"loss",rows:M.L.filter(a=>a.rev>0&&a.mar<0),sort:"mar",dir:1,foot:["sq","rev","cogs","mar","st"],
    cols:[skuCol,essCol,bCol,cCol,C.m,sqCol,mc("rev","Выручка"),mc("cogs","Себестоимость"),mc("mar","Убыток",{render:marCell}),C.marP,{key:"lu",label:"Убыток на шт, сум",n:1,f:fmtI,get:a=>a.sq>0?a.mar/a.sq:null},{key:"q",label:"Остаток, шт",n:1,f:fmtI},mc("st","Сток")]}),
  stock:()=>({title:"Сток по SKU",file:"stock",rows:M.L.filter(a=>a.st>0),sort:"st",foot:["q","st"],cols:[skuCol,essCol,bCol,cCol,C.m,C.status,C.q,mc("st","Сток"),C.cov,C.tgt]}),
  dead:()=>({title:"Сток без продаж",file:"dead-stock",rows:M.L.filter(a=>a.status==="Без продаж"),sort:"st",foot:["q","st","carry"],cols:[skuCol,essCol,bCol,cCol,C.m,C.q,mc("st","Сток"),Object.assign({},C.carry,{xl:"Владение, сум/мес"})]}),
  newNo:()=>({title:"Новинка без продаж",file:"new-no-sales",rows:M.L.filter(a=>a.status==="Новинка без продаж"),sort:"st",foot:["q","st"],cols:[skuCol,essCol,bCol,cCol,C.q,mc("st","Сток")]}),
  excess:()=>({title:"Сток сверх норматива",note:"Сверх нормы = сток − норматив покрытия × месячная себестоимость продаж; у товаров без продаж — весь сток",file:"excess",rows:M.L.filter(a=>a.excess>0),sort:"excess",foot:["st","excess","carry"],cols:[skuCol,bCol,cCol,C.m,C.status,mc("st","Сток"),C.cov,C.tgt,mc("excess","Сверх нормы"),Object.assign({},C.carry,{xl:"Владение, сум/мес"})]}),
  oos:()=>({title:"Продавались, но сейчас нет в наличии",file:"oos",rows:M.L.filter(a=>a.status==="Нет в наличии"),sort:"cogs",foot:["sq","rev","cogs"],cols:[skuCol,essCol,bCol,cCol,C.m,C.abc,sqCol,mc("rev","Выручка"),mc("cogs","Себестоимость продаж")]}),
  need:()=>({title:"Потребность дозаказа",note:"До норматива покрытия по статусу матрицы; учитываются товары в дефиците и те, которых уже нет",file:"reorder",rows:M.L.filter(a=>a.need>0),sort:"need",foot:["st","need"],cols:[skuCol,bCol,cCol,C.m,C.status,C.abc,sqCol,C.q,mc("st","Сток"),C.cov,C.tgt,mc("need","Дозаказ")]})
};
const dr=k=>()=>drill(DR[k]());

function renderSales(){
  const T=M.T, p=PAL(), RL=window.BM.real&&window.BM.real.note(M.dFrom,M.dTo);
  tiles("kpiSales",[
    {lab:"Выручка",val:fmtM(T.rev),u:"млн",sub:fmtI(T.sq)+" шт · средняя цена "+fmtM(T.rev/(T.sq||1))+" млн",drill:dr("rev")},
    {lab:"Себестоимость продаж",val:fmtM(T.cogs),u:"млн",sub:"из ERP: "+fmtP(T.srcErp)+" выручки",drill:dr("cogs")},
    {lab:"Валовая маржа",val:fmtM(T.mar),u:"млн",sub:fmtP(T.marP)+" от выручки"+(T.zq&&T.zc>=5e4?" · из неё −"+fmtM(T.zc)+" млн: "+fmtI(T.zq)+" шт отданы по цене 0, в «Продажах» и «Сегодня» их нет":""),cls:(T.marP!=null&&T.marP<0.05)?"warn":"",drill:dr("mar")},
    {lab:RL?"В минусе по ERP":"Продано в убыток",val:fmtI(T.lossQ),u:"шт",sub:RL?"потери "+fmtM(Math.abs(T.lossS))+" млн без сертификатов и компенсаций. С ними за "+RL.txt+": "+fmtI(RL.ln)+" шт на "+fmtM(-RL.ls)+" млн, см. «Реальная маржа»":"потери "+fmtM(Math.abs(T.lossS))+" млн · целиком в минусе "+fmtI(T.lossN)+" SKU",cls:T.lossQ?"bad":"",drill:dr("loss")}
  ]);
  const d=M.byDay;
  chart("chDays",{type:"bar",vl:{only:0},data:{labels:d.map(x=>fmtD(x.k).slice(0,5)),datasets:[{type:"bar",label:"Выручка",data:d.map(x=>mln(x.rev)),backgroundColor:p.c1,yAxisID:"y",borderRadius:3},{type:"line",label:"Маржа, %",data:d.map(x=>x.marP==null?null:+(x.marP*100).toFixed(1)),borderColor:p.c2,backgroundColor:p.c2,yAxisID:"y1",tension:.25,pointRadius:3,dotLabel:d.length<=10&&!narrow()?v=>v.toLocaleString("ru-RU")+"%":null,topLabel:true}]},options:{interaction:{mode:"index",intersect:false},plugins:{legend:{labels:{color:p.ink,boxWidth:12}},tooltip:{callbacks:{afterBody:it=>{ const x=d[it[0].dataIndex]; return "Маржа: "+fmtM(x.mar)+" млн"; }}}},scales:Object.assign({x:{grid:{display:false}}},overBars(d.map(x=>mln(x.rev)),d.map(x=>x.marP==null?null:x.marP*100)))}});
  const pay=M.byPay.slice(0,9);
  chart("chPay",{type:"bar",vl:{text:i=>vlFmt(mln(pay[i].rev))+(pay[i].marP==null?"":"\n"+fmtP(pay[i].marP))},data:{labels:pay.map(x=>x.k),datasets:[{type:"bar",label:"Выручка, млн",data:pay.map(x=>mln(x.rev)),backgroundColor:pay.map(x=>x.k.endsWith("nasiya")?p.c1:p.c1s),borderRadius:3}]},options:{plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>" "+fmt1(c.raw)+" млн · маржа "+fmtP(pay[c.dataIndex].marP)}}},scales:{y:{ticks:mlnTick,grace:narrow()?"80%":"34%"},x:{grid:{display:false},ticks:{autoSkip:false,maxRotation:narrow()?60:0,callback:function(v){ const t=this.getLabelForValue(v); return narrow()?trunc(t,10):wrapTxt(t,16); }}}}}});
  const sc=lab=>[{key:"k",label:lab,l:1},{key:"q",label:"Шт",n:1,f:fmtI},{key:"rev",label:"Выручка, млн",n:1,f:fmtM},{key:"share",label:"Доля",n:1,f:fmtP,get:r=>r.rev/(T.rev||1)},{key:"mar",label:"Маржа, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP},{key:"avg",label:"Ср. цена, млн",n:1,f:fmtM}];
  const ft=rs=>({q:sum(rs,x=>x.q),rev:sum(rs,x=>x.rev),share:1,mar:sum(rs,x=>x.mar)});
  table("tChannel",sc("Канал"),M.byCh,{sort:"rev",foot:ft(M.byCh)}); table("tSource",sc("Источник заказа"),M.bySrc,{sort:"rev",foot:ft(M.bySrc)});
  table("tPay",sc("Способ оплаты"),M.byPay,{sort:"rev",foot:ft(M.byPay)}); table("tPtype",sc("Тип поставщика"),M.byPt,{sort:"rev",foot:ft(M.byPt)});
}

/* ================= действия: рекомендации + отметки решений (общая база, bm_actions) ================= */
const DEC={markdown:"Уценить",promo:"Промо или бандл",move:"Переместить",return:"Вернуть поставщику",stop:"Стоп закупа",order:"Заказать",keep:"Оставить как есть",done:"Выполнено"};
const DEC_CLS={markdown:"warn",promo:"info",move:"info",return:"warn",stop:"bad",order:"ok",keep:"muted",done:"ok"};
const fmtDT=t=>{ const d=new Date(t); return isNaN(d)?"—":d.toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}); };
let actView="all";
const actsOn=()=>{ const c=window.BM.cloud; return !!S.demo||!!(c&&c.enabled&&c.actionsOn!==false); };
/* S.actions — журнал от новых к старым: первая запись по SKU и есть текущее решение («снять отметку» — его отмена) */
function lastActs(){ const m=new Map(); (S.actions||[]).forEach(a=>{ if(!m.has(a.sku)) m.set(a.sku,a); }); m.forEach((v,k)=>{ if(v.decision==="clear"||(v.decision==="done"&&Date.now()-Date.parse(v.created_at)>14*864e5)) m.delete(k); }); return m; }
function decChip(x){ const c=el("span",{class:"dec "+(DEC_CLS[x.decision]||""),text:DEC[x.decision]||x.decision}); c.title=fmtDT(x.created_at)+" · "+x.created_by+(x.comment?"\n"+x.comment:""); return c; }
function markCol(last,rec,def){
  return {key:"mark",label:"Отметка",l:1,get:a=>{ const x=last.get(a.k); return x?DEC[x.decision]:null; },render:(td,v,a)=>{
    const x=last.get(a.k);
    if(x){ td.append(decChip(x),el("span",{class:"dec-meta",text:" "+fmtD(String(x.created_at).slice(0,10)).slice(0,5)})); }
    if(window.BM.can("act")){ const b=el("button",{type:"button",class:"linkbtn",text:x?"Изменить":"Отметить"}); b.onclick=()=>openAct(a,typeof rec==="function"?rec(a):rec,x,def); if(x) td.append(" "); td.append(b); }
    else if(!x) td.textContent="—";
  }};
}
function openAct(a,rec,cur,def){
  const dlg=$("actDlg"); if(!dlg||!dlg.showModal) return;
  dlg.textContent="";
  const f=el("form",{class:"dlg-box",method:"dialog"});
  f.append(el("h3",{text:"Решение по товару"}));
  const head=el("p",{class:"dlg-sku"}); head.append(el("b",{text:a.n}),el("span",{class:"small muted",text:[a.kb,a.c,a.k.startsWith("N:")?"":"ESS "+a.k].filter(Boolean).join(" · ")})); f.append(head);
  if(rec) f.append(el("p",{class:"small muted",text:"Рекомендация: "+rec}));
  if(cur) f.append(el("p",{class:"small",text:"Сейчас: "+DEC[cur.decision]+" · "+fmtDT(cur.created_at)+" · "+cur.created_by+(cur.comment?" — «"+cur.comment+"»":"")}));
  const pick=el("div",{class:"dec-pick",role:"radiogroup","aria-label":"Решение"}); let chosen=cur?cur.decision:(def||"");
  const opts=Object.keys(DEC).filter(k=>k!=="done").concat(cur?["clear"]:[]);
  opts.forEach(k=>{ const lab=el("label",{class:"dec-opt"+(k==="clear"?" clear":"")}); const r=el("input",{type:"radio",name:"dec",value:k}); r.checked=k===chosen; r.onchange=()=>{ chosen=k; };
    lab.append(r,el("span",{text:k==="clear"?"Снять отметку":DEC[k]})); pick.append(lab); });
  const v2=window.BM.cloud.v>=2, fl=(t,i)=>{ const l=el("label",{class:"field"}); l.append(t,i); return l; }, due=el("input",{type:"date"}), own=el("input",{type:"text",maxlength:"120",list:"actOwners",placeholder:"имя или почта"}), two=el("div",{class:"dlg-two"});
  if(v2){ const dl=el("datalist",{id:"actOwners"}); [...new Set((S.actions||[]).map(x=>x.owner).filter(Boolean))].slice(0,50).forEach(o=>dl.append(el("option",{value:o}))); due.value=cur&&cur.due||""; due.min=window.BM.H.todayISO(); own.value=cur&&cur.owner||""; two.append(fl("Срок",due),fl("Ответственный",own),dl); }
  const com=el("textarea",{maxlength:"300",rows:"2",placeholder:"Например: −15% до конца месяца, согласовано с коммерцией"}); 
  const lab=el("label",{class:"field"}); lab.append("Комментарий (необязательно)",com);
  const msg=el("div",{role:"status"});
  const bar=el("div",{class:"toolbar"}); const save=el("button",{type:"submit",class:"btn",text:"Сохранить"}); const cancel=el("button",{type:"button",class:"btn ghost",text:"Отмена"});
  cancel.onclick=()=>dlg.close(); bar.append(save,cancel,el("span",{class:"small muted",text:"Отметку увидят все, у кого есть доступ к этому товару"}));
  f.append(pick,...(v2?[two]:[]),lab,msg,bar);
  f.addEventListener("submit",async e=>{
    e.preventDefault();
    if(!chosen){ msg.textContent=""; msg.append(el("div",{class:"msg err",text:"Выберите решение"})); return; }
    save.disabled=true; save.textContent="Сохраняю…";
    try{ await window.BM.cloud.addAction(a.k,chosen,com.value.trim(),{due:due.value,owner:own.value.trim()}); await window.BM.cloud.reloadActions(); dlg.close(); renderActions(); }
    catch(err){ msg.textContent=""; msg.append(el("div",{class:"msg err",text:"Не сохранилось: "+window.BM.cloud.errText(err)})); }
    finally{ save.disabled=false; save.textContent="Сохранить"; }
  });
  dlg.append(f); dlg.showModal(); setTimeout(()=>{ const r=f.querySelector("input:checked")||f.querySelector("input"); if(r) r.focus(); },30);
}
/* решения в работе: срок, ответственный, результат */
function renderOpen(on,last){
  const h=$("actOpen"); if(!h) return; h.textContent=""; if(!on||window.BM.cloud.v<2) return;
  const T=window.BM.H.todayISO(), L=[...last.values()].filter(x=>x.decision!=="done"&&x.decision!=="keep"), od=L.filter(x=>x.due&&x.due<T), from=new Date(Date.now()-30*864e5).toISOString(), D=(S.actions||[]).filter(x=>x.decision==="done"&&x.created_at>=from), dd=D.filter(x=>x.due), ot=dd.filter(x=>String(x.created_at).slice(0,10)<=x.due);
  h.append(el("div",{class:"grid kpis",id:"kpiAct"})); tiles("kpiAct",[{lab:"Решений в работе",val:fmtI(L.length),cls:"attn",sub:"без срока "+fmtI(L.filter(x=>!x.due).length)},{lab:"Просрочено",val:fmtI(od.length),cls:od.length?"bad attn":"",sub:od.length?"самое давнее со сроком "+fmtD(od.map(x=>x.due).sort()[0]):"просроченных нет"},{lab:"Выполнено за 30 дней",val:fmtI(D.length),sub:dd.length?"в срок "+fmtP(ot.length/dd.length):"доля в срок появится, когда у решений будут сроки"}]);
  if(!L.length) return; h.append(el("h2",{text:"Решения в работе"}),el("div",{class:"tablebox",id:"actOpenT"}));
  table("actOpenT",[{key:"due",label:"Срок",l:1,get:x=>x.due||"9999",render:(td,v,x)=>{ td.textContent=x.due?fmtD(x.due):"без срока"; if(x.due&&x.due<T) td.classList.add("down"); }},{key:"sku_name",label:"Товар",l:1,cls:"name"},{key:"decision",label:"Решение",l:1,get:x=>DEC[x.decision],render:(td,v,x)=>td.append(decChip(x))},{key:"owner",label:"Ответственный",l:1,get:x=>x.owner||x.created_by},{key:"comment",label:"Комментарий",l:1,cls:"note-cell"},{key:"created_at",label:"Принято",l:1,f:v=>fmtD(String(v).slice(0,10))},
    ...(window.BM.can("act")?[{key:"b",label:"",l:1,render:(td,v,x)=>{ const b=el("button",{type:"button",class:"mk",text:"Выполнено"}); b.onclick=()=>openDone(x); td.append(b); }}]:[])],L,{sort:"due",dir:1,limit:25});
}
function openDone(x){
  const dlg=$("actDlg"); dlg.textContent=""; const f=el("form",{class:"dlg-box",method:"dialog"}), com=el("textarea",{maxlength:"300",rows:"3",placeholder:"Например: продали 12 из 15 шт со скидкой 10%"}), lab=el("label",{class:"field"}), msg=el("div",{role:"status"}), bar=el("div",{class:"toolbar"}), s=el("button",{type:"submit",class:"btn",text:"Отметить выполненным"}), c=el("button",{type:"button",class:"btn ghost",text:"Отмена"}); lab.append("Что получилось",com); c.onclick=()=>dlg.close(); bar.append(s,c);
  f.append(el("h3",{text:"Решение выполнено"}),el("p",{class:"dlg-sku"},el("b",{text:x.sku_name}),el("span",{class:"small muted",text:DEC[x.decision]+(x.due?" · срок "+fmtD(x.due):"")})),lab,msg,bar);
  f.addEventListener("submit",async e=>{ e.preventDefault(); s.disabled=true; try{ await window.BM.cloud.addAction(x.sku,"done",com.value.trim(),{due:x.due,owner:x.owner}); await window.BM.cloud.reloadActions(); dlg.close(); renderActions(); }catch(err){ msg.textContent=""; msg.append(el("div",{class:"msg err",text:"Не сохранилось: "+window.BM.cloud.errText(err)})); } finally{ s.disabled=false; } });
  dlg.append(f); dlg.showModal();
}
function renderActions(){
  const L=M.L, on=actsOn(), last=on?lastActs():new Map();
  /* журнал: свежий при открытии вкладки, а при перерисовках (фильтры, сортировка) — не чаще раза в минуту */
  if(on&&Date.now()-(S.actionsAt||0)>60000){ S.actionsAt=Date.now(); window.BM.cloud.reloadActions().then(()=>{ if(S.tab==="actions") renderActions(); }).catch(()=>{}); }
  const bar=$("actBar"); if(bar){ bar.hidden=!on;
    if(on){ const n=L.filter(a=>last.has(a.k)).length;
      chipRow("actChips",[["all","Все"],["todo","Без отметки"],["done","С отметкой"]],()=>actView,v=>{actView=v;},renderActions);
      $("actCount").textContent=n?"Отмечено товаров: "+n.toLocaleString("ru-RU"):"Отметок пока нет"+(window.BM.can("act")?" — нажмите «Отметить» в строке товара":""); } }
  const vis=a=>!on||actView==="all"||(actView==="done")===last.has(a.k);
  renderOpen(on,last);
  const mk=(rec,def)=>on?[markCol(last,rec,def)]:[];
  const deadRec=a=>a.m==="Active"||a.m==="NEW"?"Промо/бандл, перемещение в онлайн":"Уценка, возврат поставщику";
  /* список и его итог на закрытом блоке: сколько товаров и сколько денег */
  const act=(id,cols,rows,opt,f,u)=>{ table(id,cols,rows,opt); const b=$(id+"Sum"); if(!b) return; b.textContent=""; const v=sum(rows,a=>f(a)||0); if(rows.length&&v>0) b.append(el("b",{text:fmtM(v)}),el("span",{text:u})); b.append(el("small",{text:rows.length?fmtI(rows.length)+" SKU":"нет товаров"})); $(id+"Sec").classList.toggle("none",!rows.length); };
  act("actDead",[C.name,C.brand,C.m,C.q,C.st,C.carry,{key:"act",label:"Рекомендация",l:1,get:deadRec},...mk(deadRec,"markdown")],L.filter(a=>a.status==="Без продаж"&&vis(a)),{sort:"st",limit:10,empty:"Неликвида нет"},a=>a.st,"млн");
  act("actExcess",[C.name,C.brand,C.m,C.cov,C.tgt,C.st,C.ex,C.carry,...mk("Стоп закупа, перемещение в филиалы с дефицитом","stop")],L.filter(a=>a.status==="Излишек"&&vis(a)),{sort:"excess",limit:10,empty:"Излишков нет"},a=>a.excess,"млн сверх нормы");
  act("actNeed",[C.name,C.brand,C.m,C.status,C.abc,C.sq,C.q,C.cov,C.need,...mk("Дозаказ до норматива","order")],L.filter(a=>(a.status==="Дефицит"||a.status==="Нет в наличии")&&!(a.m==="EOL_Clearance"||a.m==="OLD")&&vis(a)),{sort:"need",limit:10,empty:"Дефицитных позиций нет"},a=>a.need,"млн к дозаказу");
  act("actLoss",[C.name,C.brand,C.m,C.sq,C.rev,C.cogs,C.mar,C.marP,...mk("Проверить цену продажи и себестоимость","keep")],L.filter(a=>a.rev>0&&a.mar<0&&vis(a)),{sort:"mar",dir:1,limit:10,empty:"Продаж ниже себестоимости нет"},a=>-a.mar,"млн потерь");
  act("actPpv",[C.name,C.brand,C.q,C.ucMin,C.ucMax,C.spread,C.ppv,...mk("Проверить закупочные цены у поставщиков","keep")],L.filter(a=>a.spread>0.05&&vis(a)),{sort:"ppv",limit:10,empty:"Разброса себестоимости нет"},a=>a.ppv,"млн переплаты");
  const jw=$("actJournalWrap"); if(jw) jw.hidden=!on;
  if(on&&jw){ // jw нет — закэширована старая страница
    const admin=window.BM.can("members");
    const js=$("actJournalSum"); if(js){ js.textContent=""; js.append(el("small",{text:(S.actions||[]).length?"отметок: "+fmtI(S.actions.length):"пока пусто"})); }
    table("actJournal",[{key:"id",label:"Когда",l:1,get:x=>x.id,render:(td,v,x)=>{ td.textContent=fmtDT(x.created_at); }},{key:"sku_name",label:"Товар",l:1,cls:"name"},{key:"brand",label:"Бренд",l:1},{key:"cat",label:"Категория",l:1},
      {key:"decision",label:"Решение",l:1,get:x=>x.decision==="clear"?"Снята":DEC[x.decision],render:(td,v,x)=>{ if(x.decision==="clear") td.append(el("span",{class:"dec muted",text:"Отметка снята"})); else td.append(decChip(x)); }},
      {key:"comment",label:"Комментарий",l:1,cls:"note-cell"},...(window.BM.cloud.v>=2?[{key:"due",label:"Срок",l:1,f:v=>v?fmtD(v):"—"},{key:"owner",label:"Ответственный",l:1}]:[]),{key:"created_by",label:"Кто",l:1},
      ...(admin?[{key:"del",label:"",l:1,render:(td,v,x)=>{ const b=el("button",{type:"button",class:"linkbtn bad",text:"Удалить"});
        b.onclick=async()=>{ if(!window.confirm("Удалить запись журнала «"+(DEC[x.decision]||"Отметка снята")+"» по «"+x.sku_name+"»? Это нельзя отменить.")) return;
          try{ await window.BM.cloud.delAction(x.id); await window.BM.cloud.reloadActions(); renderActions(); }catch(e){ window.alert("Не удалось удалить: "+window.BM.cloud.errText(e)); } };
        td.append(b); }}]:[])],
      S.actions||[],{sort:"id",dir:-1,limit:300,empty:"Журнал пуст — здесь появятся все отметки с датой и автором"});
  }
}

/* ================= settings ================= */
function renderParams(){
  const P=S.params, box=$("paramsBox"); box.textContent="";
  const ta=(id,lab,val,hint)=>{const l=el("label",{for:id});l.append(lab);const t=el("textarea",{id,spellcheck:"false"});t.value=val;l.append(t);if(hint)l.append(el("span",{class:"small",text:hint}));return l;};
  const lists=el("div",{class:"par-lists"}), lc=el("div",{class:"card par-card"}); lc.append(el("h3",{text:"Статусы и бренды"}),el("p",{class:"note",text:"Каждое значение с новой строки"}),lists); box.append(lc);
  lists.append(ta("pStatus","Статусы заказа, которые считаются продажей — на всех вкладках",P.statuses.join("\n"),"Статусы, найденные в последней выгрузке: "+(S.data?S.data.lists.st.join(", "):"—")));
  lists.append(ta("pSExcl","Статусы заказа, которые не считаются продажей — на всех вкладках",P.salesExclude.join("\n"),"Статус, которого нет ни в одном из двух списков, считается продажей, а «Сегодня» просит его проверить. Строки с суммой 0 в «Продажи» и «Сегодня» не входят"));
  lists.append(ta("pBrands","Ключевые бренды (остальные — Прочие)",P.keyBrands.join("\n")));
  const n=el("div",{class:"card"}); n.append(el("h3",{text:"Нормативы покрытия, мес"}),el("p",{class:"note",text:"Выше «норма × порог» — излишек, ниже минимума — дефицит"}));
  const t=el("table",{class:"norms"}); const hr=el("tr"); ["Матрица","Норма","Минимум"].forEach(x=>hr.append(el("th",{class:x==="Матрица"?"l":"n",text:x}))); t.append(hr);
  MATRIX.forEach((m,i)=>{const r=el("tr");r.append(el("td",{class:"l",text:m}));[0,1].forEach(j=>{const td=el("td",{class:"n"});const inp=el("input",{type:"number",step:"0.05",min:"0",inputmode:"decimal",id:"pN"+i+j,"aria-label":m+" — "+(j?"минимум":"норма")});inp.value=(P.norms[m]||[1,0])[j];td.append(inp);r.append(td);});t.append(r);});
  n.append(t); box.append(n);
  const g=el("div",{class:"card"}); g.append(el("h3",{text:"Финансовые параметры"}));
  const num=(id,lab,v,step)=>{const l=el("label",{for:id});l.append(lab);const i=el("input",{type:"number",id,step,inputmode:"decimal"});i.value=v;l.append(i);return l;};
  g.append(num("pK","Порог излишка (× нормы)",P.K,"0.1"),num("pRate","Стоимость капитала, % годовых",+(P.rate*100).toFixed(2),"0.5"),
    num("pCov","Спрос, покрытие и статусы: продажи за последние N дней (0 — весь период файла)",P.covDays,"1"),num("pBulk","Опт: заказ от N штук",P.bulk,"1"),
    el("p",{class:"small muted",text:"Ставка — допущение, уточните у казначейства. Окно продаж нужно, когда загружена выгрузка за год: покрытие считается по свежему спросу, а не по среднему за 11 месяцев."}));
  box.append(g);
  /* НДС */
  const vat=P.vat, vc=el("div",{class:"card"}); vc.append(el("h3",{text:"НДС"}),el("p",{class:"note",text:"Как суммы пришли из ERP и как их показывать. Переключатель «без НДС / с НДС» в шапке меняет только ваш экран"}));
  const sel=(id,lab,v,opts,hint)=>{ const l=el("label",{for:id}); l.append(lab); const s=el("select",{id}); opts.forEach(([k,t])=>s.append(el("option",{value:k,text:t}))); s.value=v; l.append(s); if(hint) l.append(el("span",{class:"small",text:hint})); return l; };
  const GN=[["gross","с НДС"],["net","без НДС"]], GNU=[["","не указано"],...GN];
  vc.append(sel("pVview","Показывать сначала",vat.view,[["net","без НДС"],["gross","с НДС"]]),
    sel("pVsum","«Сумма» в отчёте по продажам",vat.sum,GN),sel("pVdiff","«Разница» в отчёте по продажам",vat.diff,GN,"по проверке продаж 2026 года — в той же базе, что и «Сумма»"),
    sel("pVstock","«Цена» в отчёте об остатках",vat.stock,GN,"не подтверждено: подсказка есть в разделе «Контроль»"),
    sel("pVplans","План продаж внесён",vat.plans,GNU),sel("pVcosts","Расходы филиалов внесены",vat.costs,GNU));
  const vr=el("label",{for:"pVrates"}); vr.append("Ставка НДС по датам: дата и процент"); const vt=el("textarea",{id:"pVrates",spellcheck:"false",rows:"3"}); vt.value=vat.rates.map(r=>r.from+" "+String(+(r.rate*100).toFixed(2)).replace(".",",")).join("\n"); vr.append(vt,el("span",{class:"small",text:"Например: 2023-01-01 12. Новую ставку добавьте строкой с датой, с которой она действует"})); vc.append(vr);
  box.append(vc);
  if(window.BM.names) box.append(window.BM.names.card());
  box.append(branchTable(P));
  lists.append(ta("pSBrands","«Продажи»: бренды в разбивке (остальные — Прочие)",P.salesBrands.join("\n")));
}
function readRates(){ const a=[]; $("pVrates").value.split("\n").forEach(s=>{ const m=s.trim().match(/^(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})[\s;=]+(\d+(?:[.,]\d+)?)\s*%?$/); if(!m) return;
    const d=m[1].includes(".")?m[1].split(".").reverse().join("-"):m[1], r=Number(m[2].replace(",","."))/100; if(r>=0&&r<1&&!isNaN(Date.parse(d))) a.push({from:d,rate:r}); });
  return a.length?a.sort((x,y)=>x.from<y.from?-1:1):S.params.vat.rates; }
function readParams(){
  const lines=id=>$(id).value.split("\n").map(s=>s.trim()).filter(Boolean);
  const norms={}; MATRIX.forEach((m,i)=>{norms[m]=[Math.max(0,Number($("pN"+i+"0").value)||0),Math.max(0,Number($("pN"+i+"1").value)||0)];});
  /* Object.assign: планы и комментарии раздела «Продажи» хранятся в тех же параметрах и не должны теряться */
  return Object.assign({},S.params,{statuses:lines("pStatus"),keyBrands:lines("pBrands"),norms,K:Number($("pK").value)||1.5,rate:Math.max(0,(Number($("pRate").value)||0)/100),
    covDays:Math.max(0,Math.round(Number($("pCov").value)||0)),branches:readBranches(),bulk:Math.max(2,Math.round(Number($("pBulk").value)||5)),salesBrands:lines("pSBrands"),salesExclude:lines("pSExcl"),
    vat:{view:$("pVview").value,sum:$("pVsum").value,diff:$("pVdiff").value,stock:$("pVstock").value,plans:$("pVplans").value,costs:$("pVcosts").value,rates:readRates()}});
}
/* история загрузок хранится в суммах выгрузки; показываем в выбранной базе (НДС по ставке на дату снимка) */
const histView=()=>S.history.map(x=>Object.assign({},x,{st:x.st*window.BM.vatF("stock",x.date),dead:x.dead==null?x.dead:x.dead*window.BM.vatF("stock",x.date),cogs:x.cogs==null?x.cogs:x.cogs*window.BM.vatF("sum",x.date)}));
function renderHistory(){
  const h=histView().sort((a,b)=>a.date<b.date?1:-1);
  if(!window.BM.can("company")){ table("histTable",[{key:"x",label:"",l:1}],[],{empty:"История загрузок по всей компании для вашей роли недоступна"}); }
  else table("histTable",[{key:"date",label:"Сток на",l:1,f:fmtD},{key:"label",label:"Период продаж",l:1},{key:"st",label:"Сток, млн",n:1,f:fmtM},{key:"cogs",label:"Себестоимость продаж, млн",n:1,f:fmtM},{key:"days",label:"Дней",n:1,f:fmtI},{key:"cov",label:"Покрытие, мес",n:1,f:fmt1},{key:"dead",label:"Без продаж, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP},{key:"src",label:"Источник",l:1}],h,{empty:"История появится после первой загрузки"});
  table("qcTable",[{key:0,label:"Проверка",l:1},{key:1,label:"Значение",n:1,f:v=>typeof v==="number"?fmtI(v):v},{key:2,label:"",l:1,render:(td,v)=>{ if(v) td.append(el("span",{class:"pill "+(v==="ok"?"s-ok":"s-over"),text:v==="ok"?"ОК":"Проверить"})); }}],M?M.QC.filter(q=>window.BM.can("margin")||!/себестоим/i.test(q[0])).sort((a,b)=>(b[2]&&b[2]!=="ok"?1:0)-(a[2]&&a[2]!=="ok"?1:0)):[],{empty:"Проверки появятся после загрузки данных"});
}

/* ================= filters & orchestration ================= */
function fillFilters(){
  if(!S.data) return;
  /* категории: топ-10 по выручке (по убыванию) + «Прочие» одной строкой */
  const TC=window.BM.topCats(S.data), top=TC.list.filter(c=>TC.top.has(c)), rest=TC.list.length-top.length;
  const fc=$("fCat"), cur=fc.value; fc.length=1; top.forEach(c=>fc.append(el("option",{value:c,text:c})));
  if(rest>0) fc.append(el("option",{value:window.BM.CAT_OTHER,text:"Прочие ("+rest+" "+(rest%10===1&&rest%100!==11?"категория":rest%10>=2&&rest%10<=4&&(rest%100<12||rest%100>14)?"категории":"категорий")+")"}));
  const U=S.urlF||{}; S.urlF=null; const want=U.cat||cur; fc.value=[...fc.options].some(o=>o.value===want)?want:"";
  const fb=$("fBrand"), cb=fb.value, bl=[...S.params.keyBrands,"Прочие"]; fb.length=1; bl.forEach(b=>fb.append(el("option",{value:b,text:b}))); { const w=U.brand||cb; fb.value=bl.includes(w)?w:""; } if(U.chan) $("fChan").value=U.chan;
  if(U.per) $("fPer").value=U.per; if(U.sp&&S.per[hashPage()]) S.per[hashPage()]=U.sp;
  S.filt=Object.assign({},S.filt,{cat:fc.value,brand:fb.value,chan:$("fChan").value});
  if(U.from||U.to) S.filt=Object.assign(S.filt,{from:U.from||"",to:U.to||""}); else if(U.per&&U.per!=="custom"){ M=window.BM.compute(); const r=presetRange(U.per); if(r) S.filt=Object.assign(S.filt,{from:r[0],to:r[1]}); }
}
function renderAll(){
  if(!S.data){ M=null; return; }
  M=window.BM.compute();
  const md=S.data.meta, st=$("stamp"); st.textContent="";
  if(S.demo) st.append(el("span",{class:"demo",text:"ДЕМО"}));
  if(!S.demo){ const age=d=>/^\d{4}-/.test(d||"")?Math.round((Date.parse(window.BM.H.todayISO())-Date.parse(d))/864e5):0, n=Math.max(age(md.stockDate),age(M.dataTo)); // свежесть видна на любой странице
    if(n>1) st.append(el("span",{class:"fresh "+(n>3?"bad":"warn"),text:"Данным "+n+" "+(n%10===1&&n%100!==11?"день":n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?"дня":"дней"),title:"Продажи по "+fmtD(M.dataTo)+", остатки на "+fmtD(md.stockDate)})); }
  const upd=md.uploadedAt&&!isNaN(new Date(md.uploadedAt)) ? " · обновлено "+new Date(md.uploadedAt).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}) : "";
  const win = M.fullFrom && M.dFrom!==M.fullFrom;
  st.append("Остатки на "+fmtD(md.stockDate),el("span",{class:"st-more",text:" · продажи "+fmtD(M.fullFrom)+"–"+fmtD(M.dataTo)+
    (M.custom?" · период анализа "+fmtD(M.dFrom)+"–"+fmtD(M.dTo)+" ("+M.days+" дн.)":win?" · спрос за "+M.wDays+" дн.":" ("+M.days+" дн.)")+upd}),el("button",{type:"button",class:"st-btn",text:"ещё","aria-label":"Показать даты продаж и обновления"}));
  st.querySelector(".st-btn").onclick=()=>st.classList.toggle("open"); // на телефоне длинная строка дат открывается нажатием
  syncPeriod(); filterNote(); syncBasis(); if(S.page) setHash();
  renderView(S.tab); renderHistory();
}
const NOCHAN=new Set(["revenue","offline","mgmt","purchase","moves","today","net","control","checks","company","oila","real","yoy"]), NOPER=new Set(["revenue","offline","mgmt","purchase","moves","today","control","checks","company","oila","real","yoy","stores","avail"]), NOFILT=new Set(["settings","control","checks","company","oila","real"]);
/* фильтр «Склад» (онлайн/офлайн-склад) относится к стоку; в «Продажах» свои 5 каналов, поэтому там он скрыт */
function filterNote(){
  const rev=NOCHAN.has(S.tab);
  const f=[window.BM.catLabel(S.filt.cat),S.filt.brand,rev?"":S.filt.chan==="Online"?"онлайн-склады":S.filt.chan==="Offline"?"офлайн-филиалы":"",NOPER.has(S.tab)||!M||!M.custom?"":"период "+fmtD(M.dFrom)+"–"+fmtD(M.dTo)].filter(Boolean);
  $("filterNote").textContent=f.length?"Фильтр: "+f.join(" · "):"";
}
/* ---------- фильтр «Период»: даты продаж для покрытия, неликвида, маржи и оплат ----------
   Пресеты считаются от последней даты продаж в данных (а не от сегодняшнего дня). */
/* «На сколько месяцев хватит стока»: простая таблица, четыре столбца. Цвет один и значит «обратите внимание», остальное говорят слова. */
const MX_RU={"NEW":"Новинки","Active":"Основной ассортимент","EOL_Active":"Выводим, ещё продаём","EOL_Clearance":"Распродаём остатки","OLD":"Старые модели","Без матрицы":"Статус не указан"};
function drawCovMx(L){
  const box=$("covMx"); if(!box) return; box.textContent=""; const n1=v=>fmt1(v).replace(/,0$/,"");
  const R=MATRIX.map(m=>{ const r=L.filter(a=>a.m===m), st=sum(r,a=>a.st), mc=sum(r,a=>a.mcogs), [t,lo]=S.params.norms[m]||[1,0], c=mc>0?st/mc:null;
    const [w,o]=c==null?["Нет продаж",0]:c>t*S.params.K?["Много",1]:c<(lo||0)?["Мало",2]:c>t?["Чуть больше",3]:["Норма",4]; return {m,st,c,t,w,o}; }).filter(x=>x.st>0||x.c!=null).sort((a,b)=>a.o-b.o||b.c-a.c);
  if(!R.length) return box.append(el("div",{class:"empty",text:"Нет данных для выбранных фильтров"}));
  const t=el("table",{class:"cm"}), h=el("tr"), b=el("tbody"); [["Группа товара","l"],["Хватит, мес","n"],["Нужно, мес","n"],["Вывод","l"]].forEach(([x,c])=>h.append(el("th",{class:c,scope:"col",text:x})));
  R.forEach(x=>b.append(el("tr",{},el("td",{class:"l"},MX_RU[x.m],MX_RU[x.m]===x.m||x.m==="Без матрицы"?null:el("small",{text:x.m})),el("td",{class:"n strong",text:x.c==null?"—":n1(x.c)}),el("td",{class:"n",text:"до "+n1(x.t)}),el("td",{class:"l"+(x.o<3?" cm-hot":""),text:x.w}))));
  t.append(el("thead",{},h),b); box.append(t);
}
const isoD=t=>new Date(t).toISOString().slice(0,10), dayMs=864e5, tUTC=d=>Date.parse(d+"T00:00:00Z");
function presetRange(k,start,end){
  if(!end){ end=M&&M.dataTo; start=M&&M.fullFrom; } if(!end) return null;
  const y=+end.slice(0,4), m=+end.slice(5,7);
  const r={ "7":[isoD(tUTC(end)-6*dayMs),end], "30":[isoD(tUTC(end)-29*dayMs),end], "3m":[isoD(Date.UTC(y,m-3,1)),end], mtd:[end.slice(0,8)+"01",end],
    prev:[isoD(Date.UTC(y,m-2,1)),isoD(Date.UTC(y,m-1,0))], qtd:[isoD(Date.UTC(y,Math.floor((m-1)/3)*3,1)),end],
    ytd:[y+"-01-01",end], all:[start,end] }[k];
  return r||null;
}
/* ---------- свои даты у «Каналов и брендов» и «Филиалов и продавцов» ----------
   Период шапки меняет спрос и покрытие стока, поэтому у продаж он отдельный. У каждой страницы свой. */
const PER0={revenue:"all",offline:"mtd",stores:"mtd",oila:"",real:""}, PERS=[["all","Весь период"],["7","Последние 7 дн."],["30","Последние 30 дн."],["mtd","Текущий месяц"],["prev","Прошлый месяц"],["3m","Последние 3 месяца"],["ytd","С начала года"],["custom","Свои даты"]];
S.per={revenue:{k:"all"},offline:{k:"mtd"},stores:{k:"mtd"},oila:{k:""},real:{k:""}};
/* границы — первая и последняя дата продаж без фильтров шапки: выбор бренда не должен сдвигать даты */
function salesRange(page){
  const A=window.BM.UI.modelAll(), d0=A.fullFrom, d1=A.dataTo, s=S.per[page], r=s.k==="custom"?[s.from||d0,s.to||d1]:presetRange(s.k,d0,d1);
  const cl=d=>d<d0?d0:d>d1?d1:d, a=cl(r[0]), b=cl(r[1]); return {k:s.k,from:a<b?a:b,to:a<b?b:a,d0,d1};
}
const rangeTxt=r=>r.from===r.to?fmtD(r.from):r.from.slice(0,4)===r.to.slice(0,4)?fmtD(r.from).slice(0,5)+"–"+fmtD(r.to):fmtD(r.from)+"–"+fmtD(r.to);
const rangeDays=r=>Math.round((tUTC(r.to)-tUTC(r.from))/dayMs)+1, shiftD=(d,n)=>isoD(tUTC(d)+n*dayMs);
function rangeCtl(page,r,draw){
  const w=el("div",{class:"ctl per-ctl"}), sl=el("select",{id:page+"Per"}), l=el("label",{class:"per-sel",for:page+"Per"}); PERS.forEach(([k,t])=>sl.append(el("option",{value:k,text:t}))); sl.value=r.k;
  l.append(el("span",{class:"ctl-lab",text:"Период"}),sl); w.append(l);
  const inp=[["From","с","Дата начала периода",r.from],["To","по","Дата конца периода",r.to]].map(([id,t,a,v])=>{ const i=el("input",{type:"date",id:page+id,"aria-label":a,min:r.d0,max:r.d1}); i.value=v; const b=el("label",{class:"fdate"}); b.append(t,i); w.append(b); return i; });
  const set=s=>{ S.per[page]=s; setHash(); draw(); };
  sl.onchange=()=>{ if(sl.value==="custom"){ inp[0].focus(); set({k:"custom",from:r.from,to:r.to}); } else set({k:sl.value}); };
  /* дату набирают по цифре: пока человек печатает, страница ждёт Enter или ухода из поля; выбор в календаре применяется сразу */
  let typed=0; const apply=()=>{ typed=0; const [a,b]=inp.map(i=>i.value); if((a||r.d0)===r.from&&(b||r.d1)===r.to) return; if(!a&&!b) return set({k:PER0[page]}); const x=a||r.d0, y=b||r.d1; set(x>y?{k:"custom",from:y,to:x}:{k:"custom",from:x,to:y}); };
  inp.forEach(i=>{ i.onkeydown=e=>{ if(e.key==="Enter") apply(); else if(e.key!=="Tab") typed=1; }; i.onpointerdown=()=>{ typed=0; }; i.onchange=()=>{ if(!typed) apply(); }; i.onblur=()=>{ if(typed) apply(); }; });
  return w;
}
function syncPeriod(){
  const f=$("fFrom"), t=$("fTo"), p=$("fPer"); if(!f||!M) return;
  [f,t].forEach(i=>{ i.min=M.fullFrom||""; i.max=M.dataTo||""; });
  f.value=M.dFrom||""; t.value=M.dTo||"";
  const d=p.querySelector('option[value=""]'); if(d) d.textContent=M.defFrom&&M.defFrom!==M.fullFrom?"Последние "+(Math.round((tUTC(M.dataTo)-tUTC(M.defFrom))/dayMs)+1)+" дн.":"Весь период данных";
  if(!S.filt.from&&!S.filt.to) p.value=""; else if(!p.value) p.value="custom";
}
function setPeriod(from,to){ S.filt=Object.assign({},S.filt,{from:from||"",to:to||""}); renderAll(); }
if($("fPer")){
  $("fPer").addEventListener("change",e=>{ const k=e.target.value;
    if(!k){ setPeriod("",""); return; } if(k==="custom"){ $("fFrom").focus(); return; }
    const r=presetRange(k); if(r) setPeriod(r[0],r[1]); });
  ["fFrom","fTo"].forEach(id=>$(id).addEventListener("change",()=>{
    let a=$("fFrom").value, b=$("fTo").value; if(!a&&!b){ $("fPer").value=""; setPeriod("",""); return; }
    if(a&&b&&a>b){ const x=a; a=b; b=x; }
    $("fPer").value="custom"; setPeriod(a,b); }));
}
const VIEWS={overview:renderOverview,aging:renderAging,matrix:renderMatrix,coverage:renderCoverage,branches:renderBranches,sales:renderSales,actions:renderActions,settings:()=>{}};
function renderView(v){ if((!M&&v!=="settings")||!VIEWS[v]) return; try{ VIEWS[v](); if(v==="settings"&&window.BM.guard) window.BM.guard.renderPast(); markBasis(v); }catch(e){ console.error("Ошибка отрисовки «"+v+"»:",e); } }

/* ================= навигация: 7 разделов, внутри — страницы =================
   Страница — это вид (секция v-…) или вид с подразделом: "mgmt:plan". Старые имена вкладок (overview, sales, mgmt…) работают как раньше. */
const NAV=[
  ["today","Сегодня",[["today","Главное"],["actions","Решения","margin"]]],
  ["rev","Продажи",[["revenue","Каналы и бренды"],["offline","Офлайн"],["basket","Чек и опт"],["stores","Филиалы и продавцы"],["yoy","Год к году"],["oila","Оила","oila"],["mgmt:summary","Сводка недели"],["mgmt:plan","План и прогноз"],["mgmt:pvm","Факторы выручки"]]],
  ["profit","Прибыль",[["sales","Маржа и оплаты","margin"],["real","Реальная маржа","pnl"],["mix","Каналы, бренды, цены","margin"],["net","После комиссий","pnl"],["mgmt:pnl","Прибыль филиалов","pnl"],["company","Прибыль компании","pnl"]]],
  ["goods","Сток",[["overview","Обзор стока","margin"],["avail","Наличие и новинки"],["aging","Залежавшиеся","margin"],["matrix","Матрица и бренды","margin"],["coverage","Все товары","margin"],["branches","Сток по филиалам","margin"],["mgmt:md","Симулятор уценки","margin"]]],
  ["purchase","Закуп",[["purchase","Что заказать","notbranch"],["moves","Перемещения","notbranch"]]],
  ["control","Контроль",[["control","Качество данных"],["checks","Сверки","control"]]],
  ["settings","Настройки",[["settings:load","Загрузка"],["settings:params","Параметры","notbranch"],["settings:access","Доступ","cloud"]]]
];
const lastPage={};
/* notbranch и cloud — не права, а условия показа: роль «Филиал» и работа с общей базой */
const pageCap=c=>{ const x=window.BM.cloud, on=!!(x&&x.enabled); return c==="cloud"?on:c==="notbranch"?!(on&&x.role==="branch"):window.BM.can(c); };
const pagesOf=g=>g[2].filter(p=>!p[2]||pageCap(p[2]));
const groupOf=pg=>NAV.find(g=>g[2].some(p=>p[0]===pg));
/* имя страницы из старой вкладки, адреса (#aging) или кнопки → страница, доступная роли */
function resolvePage(v){
  v=String(v||"");
  if(v==="mgmt") v="mgmt:"+(window.BM.mgmt?window.BM.mgmt.getSub():"summary");
  const byG=NAV.find(g=>g[0]===v&&!g[2].some(p=>p[0]===v)); if(byG){ const ps=pagesOf(byG); if(!ps.length) return "today"; v=lastPage[v]||ps[0][0]; }
  const g=groupOf(v); if(!g) return "today";
  const ps=pagesOf(g); return ps.some(p=>p[0]===v)?v:ps.length?ps[0][0]:"today";
}
const isPage=v=>v==="mgmt"||NAV.some(g=>g[0]===v||g[2].some(p=>p[0]===v));
function drawNav(){
  const g=groupOf(S.page||"today"), sb=$("subtabs"), ps=pagesOf(g);
  [...$("tabs").children].forEach(x=>{ x.hidden=!pagesOf(NAV.find(n=>n[0]===x.dataset.v)).length; const on=x.dataset.v===g[0]; x.setAttribute("aria-selected",String(on)); x.tabIndex=on?0:-1; });
  sb.textContent=""; sb.hidden=ps.length<2;
  if(ps.length>1) ps.forEach(([k,t])=>{ const on=k===S.page, b=el("button",{type:"button",role:"tab",class:"subtab","aria-selected":String(on),"aria-controls":"v-"+k.split(":")[0],text:t}); b.dataset.v=k; b.tabIndex=on?0:-1; b.onclick=()=>selectTab(k); sb.append(b); });
  const on=sb.querySelector('[aria-selected="true"]'); if(on) sb.scrollLeft=on.offsetLeft-sb.offsetLeft-(sb.clientWidth-on.offsetWidth)/2;
}
function selectTab(v,opts={}){
  const page=resolvePage(v), [view,part]=page.split(":"), g=groupOf(page); if(page!==S.page) Object.keys(tblState).forEach(k=>delete tblState[k]);
  S.page=page; S.tab=view; lastPage[g[0]]=page;
  if(view==="settings") $("v-settings").dataset.part=part||"load"; else if(part&&window.BM.mgmt) window.BM.mgmt.setSub(part);
  drawNav();
  const act=$("tabs").querySelector('[aria-selected="true"]'); if(act&&opts.scroll!==false) centerTab(act);
  document.querySelectorAll(".view").forEach(s=>{ const on=s.id==="v-"+view; s.classList.toggle("on",on); if(on) s.setAttribute("aria-labelledby","t-"+g[0]); });
  $("filters").hidden=NOFILT.has(view);
  const fw=$("fChanWrap"); if(fw) fw.hidden=NOCHAN.has(view);
  const pw=$("fPerWrap"); if(pw) pw.hidden=NOPER.has(view); filterNote();
  if(view==="settings") window.BM.parse.loadXLSX().catch(()=>{}); // подгружаем модуль Excel заранее, пока пользователь выбирает файлы
  if(view==="actions") S.actionsAt=0; // при каждом открытии «Решений» подтягиваем свежие отметки коллег
  renderView(view);
  try{ sessionStorage.setItem("bm-page",page); }catch(_){}
  /* адрес страницы можно отправить коллеге: …/#aging. Чужие якоря (вход, восстановление пароля) не трогаем */
  if(opts.hash!==false){ setHash(); }
}
/* страница и фильтры в адресе: ссылку на нужный срез можно отправить коллеге */
const dec=()=>{ try{ return decodeURIComponent(location.hash.slice(1)); }catch(_){ return ""; } }, hashPage=()=>dec().split("?")[0];
function hashStr(){ const f=S.filt, q=[], per=$("fPer").value; if(!$("filters").hidden){ if(f.cat) q.push("cat="+encodeURIComponent(f.cat)); if(f.brand) q.push("brand="+encodeURIComponent(f.brand)); if(f.chan) q.push("chan="+f.chan); if(per==="custom") q.push("from="+f.from,"to="+f.to); else if(per) q.push("per="+per); } { const sp=S.per[S.page]; if(sp&&sp.k!==PER0[S.page]) q.push(sp.k==="custom"?"sf="+sp.from+"&st="+sp.to:"sp="+sp.k); } return "#"+S.page+(q.length?"?"+q.join("&"):""); }
function setHash(){ const fb=$("btnFilt"); if(fb){ const o=$("fPer").selectedOptions[0], a=[S.filt.cat,S.filt.brand,S.filt.chan&&!$("fChanWrap").hidden?S.filt.chan:"",$("fPerWrap").hidden?"":o?o.textContent:""].filter(Boolean); fb.textContent="Фильтры"+(a.length?": "+a.join(", "):""); } const h=hashPage(); if(h&&!isPage(h)) return; if(S.want||S.urlF) return; try{ history.replaceState(null,"",hashStr()); }catch(_){} }
function urlFilters(){ const s=location.hash.split("?")[1]; if(!s) return null; const u=new URLSearchParams(s), o={}, D=/^\d{4}-\d{2}-\d{2}$/; ["cat","brand"].forEach(k=>{ const v=u.get(k); if(v&&v.length<=200) o[k]=v; }); if(["Online","Offline"].includes(u.get("chan"))) o.chan=u.get("chan");
  if(PERS.some(x=>x[0]===u.get("sp"))&&u.get("sp")!=="custom") o.sp={k:u.get("sp")}; else if(D.test(u.get("sf")||"")&&D.test(u.get("st")||"")) o.sp={k:"custom",from:u.get("sf"),to:u.get("st")};
  if(["7","mtd","prev","qtd","ytd","all"].includes(u.get("per"))) o.per=u.get("per"); if(D.test(u.get("from")||"")||D.test(u.get("to")||"")){ o.per="custom"; o.from=u.get("from")||""; o.to=u.get("to")||""; } return Object.keys(o).length?o:null; }
S.urlF=urlFilters();
/* с чего открыть сайт: страница из адреса, при обновлении — та же страница, иначе «Сегодня» */
function startPage(){ const h=hashPage(); if(h&&isPage(h)) return h; try{ const p=sessionStorage.getItem("bm-page"); if(p&&isPage(p)) return p; }catch(_){} return "today"; }
window.addEventListener("hashchange",()=>{ const h=hashPage(), u=urlFilters(); if(u&&S.data){ S.urlF=u; fillFilters(); renderAll(); } if(h&&isPage(h)&&resolvePage(h)!==S.page) selectTab(h); });
{ const lb=$("btnLink"); if(lb) lb.onclick=async()=>{ const u=location.origin+location.pathname+location.search+hashStr(); try{ await navigator.clipboard.writeText(u); lb.textContent="Скопирована"; }catch(_){ window.prompt("Скопируйте ссылку",u); } setTimeout(()=>lb.textContent="Скопировать ссылку",2500); };
  const fb=$("btnFilt"); if(fb) fb.onclick=()=>{ const o=$("filters").classList.toggle("open"); fb.setAttribute("aria-expanded",String(o)); }; }
$("tabs").addEventListener("click",e=>{const b=e.target.closest("button[data-v]");if(b) selectTab(b.dataset.v==="today"?"today":lastPage[b.dataset.v]||b.dataset.v);});
const arrows=(box,go)=>box.addEventListener("keydown",e=>{ // стрелки ←/→ по вкладкам
  if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft") return;
  const bs=[...box.children], i=bs.findIndex(b=>b.getAttribute("aria-selected")==="true"), j=(i+(e.key==="ArrowRight"?1:-1)+bs.length)%bs.length, v=bs[j].dataset.v;
  e.preventDefault(); go(v); const n=[...box.children].find(b=>b.dataset.v===v); if(n) n.focus();
});
arrows($("tabs"),v=>selectTab(v)); arrows($("subtabs"),v=>selectTab(v));

/* ================= с НДС / без НДС ================= */
function syncBasis(){ document.body.dataset.basis=S.basis; document.querySelectorAll("#basis button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.b===S.basis))); }
function initBasis(){ let b=null; try{ b=localStorage.getItem("bm-vat"); }catch(_){} S.basis=b==="net"||b==="gross"?b:(S.params.vat&&S.params.vat.view==="gross"?"gross":"net"); syncBasis(); }
function setBasis(b){ if(b===S.basis) return; S.basis=b; try{ localStorage.setItem("bm-vat",b); }catch(_){} if(window.BM.mgmt) window.BM.mgmt.resetMd(); syncBasis(); renderAll(); }
document.querySelectorAll("#basis button").forEach(b=>b.addEventListener("click",()=>setBasis(b.dataset.b)));
/* в подписях «млн сум» и «в сумах» дописываем базу, чтобы она была видна на каждом графике и таблице */
function markBasis(v){ const t=window.BM.basisTxt(), sec=$("v-"+v); if(!sec) return;
  sec.querySelectorAll(".note, h2 small, .chartcard .note").forEach(n=>{ if(n.children.length||n.closest(".plan-ed")) return; const x=n.textContent, y=x.replace(/млн сум( с НДС| без НДС)?/g,"млн сум "+t); if(x!==y) n.textContent=y; }); }
/* сохранить параметры: в общую базу или в этот браузер */
async function saveParams(btn){
  const CLD=window.BM.cloud, say=t=>{ if(btn&&btn.parentElement){ let n=btn.parentElement.querySelector(".save-say"); if(!n){ n=el("span",{class:"small muted save-say",role:"status"}); btn.parentElement.append(n); } n.textContent=" "+t; } };
  if(CLD&&CLD.enabled){ if(!window.BM.can("params")){ say("Сохранять могут администратор и аналитик"); return false; }
    try{ await CLD.saveParams(S.params); say("Сохранено для всех"); return true; }catch(e){ say("Не сохранилось: "+CLD.errText(e)); return false; } }
  const ok=window.BM.app&&window.BM.app.LS.set("bm-params",S.params); say(ok?"Сохранено в этом браузере":"Применено до перезагрузки страницы"); return !!ok;
}
["fCat","fBrand","fChan"].forEach(id=>$(id).addEventListener("change",()=>{S.filt=Object.assign({},S.filt,{cat:$("fCat").value,brand:$("fBrand").value,chan:$("fChan").value});renderAll();}));
/* мобильная шапка: высота «сворачиваемой» части и подсказки, что вкладки прокручиваются */
const hdr=document.querySelector("header.top"), nav=$("tabs");
function centerTab(b){ const n=nav.getBoundingClientRect(), r=b.getBoundingClientRect(); nav.scrollLeft+= (r.left+r.width/2)-(n.left+n.width/2); }
function tabsEdges(){ nav.classList.toggle("more",nav.scrollLeft+nav.clientWidth<nav.scrollWidth-4); nav.classList.toggle("less",nav.scrollLeft>4); }
function fitHeader(){ const v=narrow()?Math.max(0,Math.round(nav.getBoundingClientRect().top-hdr.getBoundingClientRect().top-6)):0; document.documentElement.style.setProperty("--hdr-collapse",v+"px"); document.documentElement.style.setProperty("--hdr-h",hdr.offsetHeight+"px"); tabsEdges(); }
nav.addEventListener("scroll",tabsEdges,{passive:true});
if(window.ResizeObserver) new ResizeObserver(fitHeader).observe(hdr); else window.addEventListener("resize",fitHeader);
fitHeader();
/* Chart.js сам подстраивает размер графиков; полный перерендер нужен только при смене темы */
const mq=window.matchMedia("(prefers-color-scheme: dark)");
if(mq.addEventListener) mq.addEventListener("change",()=>renderView(S.tab));
new MutationObserver(()=>renderView(S.tab)).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});

/* единый справочник филиалов: тип определяет канал «Онлайн / Офлайн», город и управляющий показываются в «Филиалах» */
function branchTable(P){
  const B=window.BM, w=el("details",{class:"card br-dir"}); const DR=B.brMerge(P.branches||{}), L=[...new Set([...(S.data?S.data.branches:[]),...Object.keys(DR)])].filter(Boolean).sort((a,b)=>a.localeCompare(b,"ru"));
  w.append(el("summary",{text:"Справочник филиалов: тип, город, управляющий"}),el("p",{class:"note",text:"Один список для «Продаж», «Товара» и прибыли филиалов. «Онлайн-склад» и «Склад площадки» идут в онлайн, остальные в офлайн. Superapps и Marketplace по-прежнему определяются по «Источнику продажи», B2B — по оплате перечислением."}));
  if(!L.length){ w.append(el("p",{class:"small muted",text:"Филиалы появятся после загрузки выгрузок."})); return w; }
  const bx=el("div",{class:"tablebox"}), t=el("table",{class:"plan"}), hr=el("tr"); ["Филиал","Тип","Город или регион","Управляющий"].forEach(x=>hr.append(el("th",{class:"l",text:x}))); const th=el("thead"); th.append(hr); const tb=el("tbody");
  L.forEach(b=>{ const i=B.branchInfo(b), sv=DR[b]||{}, tr=el("tr",{"data-b":b}), s=el("select",{"aria-label":"Тип: "+b}); Object.entries(B.BR_TYPES).forEach(([k,n])=>s.append(el("option",{value:k,text:n}))); s.value=i.type; s.dataset.auto=i.set?"":i.type;
    const r=el("input",{type:"text",maxlength:"60","aria-label":"Город: "+b,value:sv.region||"",placeholder:i.region||""}), m=el("input",{type:"text",maxlength:"80","aria-label":"Управляющий: "+b,value:sv.mgr||""}); [el("span",{text:b}),s,r,m].forEach(x=>{ const td=el("td",{class:"l"}); td.append(x); tr.append(td); }); tb.append(tr); });
  t.append(th,tb); bx.append(t); w.append(bx); return w;
}
function readBranches(){ const o={}; document.querySelectorAll("#paramsBox .br-dir tr[data-b]").forEach(tr=>{ const s=tr.querySelector("select"), [r,m]=tr.querySelectorAll("input"), x={}; if(s.value!==s.dataset.auto) x.type=s.value; if(r.value.trim()) x.region=r.value.trim(); if(m.value.trim()) x.mgr=m.value.trim(); if(Object.keys(x).length) o[tr.dataset.b]=x; }); return document.querySelector("#paramsBox .br-dir tr[data-b]")?o:(S.params.branches||{}); }
window.BM.UI={salesRange,presetRange,rangeCtl,rangeTxt,rangeDays,shiftD,overBars,startPage,setBasis,initBasis,saveParams,drawNav,decisions:()=>actsOn()?lastActs():new Map(),renderAll,renderParams,readParams,renderHistory,fillFilters,selectTab,table,tiles,chart,chipRow,PAL,narrow,trunc,
  /* отдельные модули (sales.js) добавляют свои вкладки */
  register:(name,fn)=>{ VIEWS[name]=fn; },
  pages:()=>NAV.flatMap(g=>pagesOf(g).map(p=>p[0])),
  model:()=>M, modelAll(){ if(!S.filt.cat&&!S.filt.brand&&!S.filt.chan) return M; const f=S.filt; S.filt=Object.assign({},f,{cat:"",brand:"",chan:""}); try{ return window.BM.compute(); } finally{ S.filt=f; } }, isPage,
  rerender:()=>renderView(S.tab)};
})();
