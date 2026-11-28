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
const editor=()=>!cloudOn()||document.body.classList.contains("admin");

/* ---------- цвета: категориальная палитра, проверенная на различимость (в т.ч. при дальтонизме), свои шаги для тёмной темы ---------- */
const dark=()=>{ const t=document.documentElement.getAttribute("data-theme"); return t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches); };
const SLOTS={light:["#257de0","#f47230","#00b894","#f2a600","#ee7fac","#008a17","#6a4ce2","#ec4647"],dark:["#338ced","#e76624","#00a888","#d28e05","#e24d8b","#0aac23","#9887ef","#eb6263"]};
const GRAY={light:"#a3a7ad",dark:"#5f636b"};
const pal=()=>SLOTS[dark()?"dark":"light"];
const gray=()=>GRAY[dark()?"dark":"light"];
/* каналы: синий, оранжевый, бирюзовый, фиолетовый, зелёный — порядок проверен для соседних сегментов в стеке */
const chColor=c=>{ const p=pal(); return {Offline:p[0],Online:p[1],Superapps:p[2],Marketplace:p[6],B2B:p[5]}[c]||gray(); };
/* бренды: цвет закреплён за позицией бренда в списке параметров, Others — нейтральный серый */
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
  w={k:y+"-"+String(n).padStart(2,"0"),y,n,from:iso(Math.max(j1,st)),to:iso(Math.min(Date.UTC(y,11,31),st+6*864e5))};
  wkCache.set(d,w); return w;
}
const daysIn=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const monLabel=(k,multi)=>MON[+k.slice(5,7)-1]+(multi?" "+k.slice(2,4):"");

/* ---------- нормализованные строки продаж (кэш до смены данных, параметров или фильтров) ---------- */
let C=null;
function base(){
  const D=S.data, P=S.params, F=S.filt;
  const sig=JSON.stringify([P.salesOnline,P.salesBrands,P.salesExclude,P.keyBrands,F.cat,F.brand]);
  if(C&&C.D===D&&C.sig===sig) return C;
  const onl=new Set((P.salesOnline||[]).map(lc)), excl=new Set((P.salesExclude||[]).map(lc));
  const top=[]; (P.salesBrands||[]).forEach(b=>{ b=String(b).trim(); if(b&&!top.some(x=>lc(x)===lc(b))) top.push(b); });
  const topM=new Map(top.map(b=>[lc(b),b])), kb=new Set(P.keyBrands);
  const skuOK=D.skus.map(s=>!F.cat||s[3]===F.cat);
  const stX=D.lists.st.map(s=>excl.has(lc(s))), src=D.lists.src.map(lc), pay=D.lists.pay.map(lc), onB=D.branches.map(b=>onl.has(lc(b)));
  const lBr=D.lists.br||[], lPn=D.lists.pn||[];
  const rows=[]; let d0="", d1="";
  for(const r of D.sales){
    const d=r[0]; if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if(r[12]===0||(r[12]==null&&!(r[9]>0))) continue;     // сумма ≤ 0 (у старых снимков признака нет — смотрим на сумму)
    if(stX[r[3]]||!skuOK[r[2]]) continue;                   // отмены и списания, фильтры шапки
    const q=src[r[5]]||"", m=pay[r[4]]||"";
    const ch = (q==="hambi_app"||q==="oq_app") ? "Superapps"
      : (q==="uzum_market"||q==="yandex_market") ? "Marketplace"
      : (m==="перечислением через банк"&&q==="") ? "B2B"
      : (q===""||q==="alif_market"||q==="ozon_market") ? (onB[r[1]]?"Online":"Offline") : CHX;
    const ty = m.startsWith("alif") ? "Alif" : m.startsWith("tbc") ? "TBC" : ch==="Marketplace" ? "Marketplace"
      : m==="оплата онлайн через beepul" ? "Beepul" : ch==="B2B" ? "B2B" : CASH.has(m) ? "Касса" : CHX;
    const sk=D.skus[r[2]], brand=r[13]>=0&&lBr[r[13]]!=null?lBr[r[13]]:sk[2], pn=r[14]>=0&&lPn[r[14]]!=null?lPn[r[14]]:sk[1];
    if(F.brand&&(kb.has(brand)?brand:"Others")!==F.brand) continue;     // фильтр «Бренд» в шапке — по бренду строки
    rows.push({d,w:weekOf(d).k,m:d.slice(0,7),ch,b6:topM.get(lc(brand))||"Others",br:brand||"(без бренда)",pn,v:r[9],q:r[8],mar:r[11]?r[10]:0,mrev:r[11]?r[9]:0,ty,bn:/alif|tbc/.test(m)});
    if(!d0||d<d0) d0=d; if(d>d1) d1=d;
  }
  // непрерывный ряд недель и месяцев от первой до последней даты
  const weeks=[], months=[];
  if(d0){ for(let t=Date.parse(d0+"T00:00:00Z"), e=Date.parse(d1+"T00:00:00Z"); t<=e; t+=864e5){ const d=iso(t), w=weekOf(d);
    if(!weeks.length||weeks[weeks.length-1].k!==w.k) weeks.push(Object.assign({},w,{part:w.from<d0||w.to>d1}));
    const mk=d.slice(0,7); if(months[months.length-1]!==mk) months.push(mk); } }
  C={D,sig,rows,d0,d1,top,weeks,months,multiYear:!!d0&&d0.slice(0,4)!==d1.slice(0,4)};
  return C;
}

/* ---------- агрегаты ---------- */
const keysCh=rows=>rows.some(r=>r.ch===CHX)?[...CH,CHX]:CH;
/* по неделям: строка = неделя, колонки = значения keyFn; W2W — к предыдущей неделе полного ряда */
function byWeek(rows,keyFn,keys){
  const per=new Map(C.weeks.map(w=>{ const o={wk:w.k,n:w.n,y:w.y,from:w.from,to:w.to,part:w.part,T:0}; keys.forEach(k=>o[k]=0); return [w.k,o]; }));
  for(const r of rows){ const o=per.get(r.w); if(!o) continue; const k=keyFn(r); if(k in o) o[k]+=r.v; else o[k]=r.v; o.T+=r.v; }
  const a=[...per.values()];
  a.forEach((o,i)=>{ const p=a[i-1]; o.dW=p?o.T-p.T:null; o.dWp=p&&p.T>0?o.T/p.T-1:null; });
  return a;
}
function byMonth(rows,keyFn,keys,extraMonths){
  const ms=[...new Set([...C.months,...(extraMonths||[])])].sort();
  const per=new Map(ms.map(m=>{ const o={mk:m,T:0,mar:0,mrev:0,bn:0}; keys.forEach(k=>o[k]=0); return [m,o]; }));
  for(const r of rows){ const o=per.get(r.m); if(!o) continue; const k=keyFn(r); if(k in o) o[k]+=r.v; else o[k]=r.v; o.T+=r.v; o.mar+=r.mar; o.mrev+=r.mrev; if(r.bn) o.bn+=r.v; }
  const a=[...per.values()];
  a.forEach((o,i)=>{ const p=a[i-1]; o.dM=p?o.T-p.T:null; o.dMp=p&&p.T>0?o.T/p.T-1:null; o.marP=o.mrev>0?o.mar/o.mrev:null; });
  return a;
}
let period="all";
const inPeriod=a=>period==="all"?a:a.slice(-Number(period));
const noMP=r=>r.ch!=="Marketplace";

/* ---------- форматирование ---------- */
const sgn=(v,f)=>v==null||!isFinite(v)?"—":(v>0?"+":v<0?"−":"")+f(Math.abs(v));
function deltaCell(td,v,f){ td.textContent=sgn(v,f||fmtM); if(v!=null&&isFinite(v)&&v!==0){ td.classList.add(v>0?"up":"down"); td.prepend(v>0?"▲ ":"▼ "); } }
const pctCell=(td,v)=>deltaCell(td,v,x=>(x*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+"%");
function weekCell(td,v,r){
  td.append(el("b",{text:String(r.n)})," ",el("span",{class:"muted small",text:fmtD(r.from).slice(0,5)+"–"+fmtD(r.to).slice(0,5)}));
  if(r.part){ td.append(el("span",{class:"tag warn",text:"неполная",title:"Данные есть не за все дни недели: "+fmtD(C.d0)+"–"+fmtD(C.d1)})); }
}
const colWeek={key:"wk",label:"Неделя",l:1,render:weekCell};
const colM=(key,label)=>({key,label:label||key,n:1,f:fmtM});
const mlnTick={callback:v=>v.toLocaleString("ru-RU")};

/* ---------- графики ---------- */
function stackCfg(labels,series,opts={}){
  const panel=css("--panel");
  const ds=series.map(s=>({label:s.label,data:s.data,backgroundColor:s.color,borderColor:panel,borderWidth:opts.line?0:{top:1,right:0,bottom:0,left:0},borderRadius:2,borderSkipped:false,stack:"s"}));
  const pct=!!opts.pct;
  return {type:"bar",data:{labels,datasets:ds},options:{
    interaction:{mode:"index",intersect:false},
    plugins:{legend:{display:series.length>1,labels:{color:css("--ink"),boxWidth:12}},tooltip:{callbacks:{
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
function card(title,note,id,tall){ const c=el("div",{class:"card"}); c.append(el("h3",{text:title})); if(note) c.append(el("p",{class:"note",text:note})); const b=el("div",{class:"chartbox"+(tall?" tall":"")}); b.append(el("canvas",{id,role:"img","aria-label":title})); c.append(b); return c; }
const grid2=(...k)=>{ const g=el("div",{class:"grid two mt12"}); g.append(...k); return g; };
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id});

/* ---------- сохранение планов и комментариев (в те же общие параметры) ---------- */
async function persist(noteEl){
  const say=t=>{ if(noteEl) noteEl.textContent=t; };
  if(cloudOn()){
    if(!document.body.classList.contains("admin")){ say("Сохранять может только администратор"); return false; }
    try{ await BM.cloud.saveParams(S.params); say("Сохранено для всех · "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})); return true; }
    catch(e){ say("Не сохранилось: "+BM.cloud.errText(e)); return false; }
  }
  const ok=BM.app&&BM.app.LS.set("bm-params",S.params);
  say(ok?"Сохранено в этом браузере":"Применено до перезагрузки страницы (хранилище браузера недоступно)"); return !!ok;
}

/* ================= вид ================= */
const SUBS=[["channels","Каналы"],["brands","Бренды"],["nomp","Без МП"],["online","Онлайн + Хамби"],["months","Месяцы"],["pivot","Бренд × месяц"]];
let sub="channels";
try{ const v=localStorage.getItem("bm-rtab"); if(SUBS.some(([k])=>k===v)) sub=v; }catch(_){}
let editNotes=false, pivotMP="all", brandMode="mln", chanMode="rows";

function renderRevenue(){
  const B=base(), host=$("revBody");
  host.textContent="";
  if(!B.rows.length){ $("kpiRev").textContent=""; host.append(el("div",{class:"empty",text:"Нет продаж для выбранных фильтров. Проверьте категорию и бренд в шапке."})); return; }
  kpis();
  UI.chipRow("revTabs",SUBS,()=>sub,v=>{ sub=v; try{ localStorage.setItem("bm-rtab",v); }catch(_){} },renderRevenue);
  const weekly=sub!=="months"&&sub!=="pivot";
  $("revPeriodWrap").hidden=!weekly;
  UI.chipRow("revPeriod",[["all","Все недели"],["26","26 недель"],["13","13 недель"]],()=>period,v=>period=v,renderRevenue);
  $("revNote").textContent="Продажи "+fmtD(B.d0)+"–"+fmtD(B.d1)+" · суммы в млн сум · без отмен, списаний и строк с суммой 0";
  ({channels:vChannels,brands:vBrands,nomp:vNoMP,online:vOnline,months:vMonths,pivot:vPivot}[sub]||vChannels)(host);
}

/* ---------- KPI ---------- */
function kpis(){
  const B=C, rows=B.rows, T=sum(rows,r=>r.v);
  /* если последняя неделя ещё идёт — в плитке последняя полная неделя, текущая показана отдельно (иначе W2W «−60%» пугает) */
  const all=byWeek(rows,r=>r.ch,[]); let lw=all[all.length-1], pw=all[all.length-2], cur=null;
  if(lw.to>B.d1&&all.length>1){ cur=lw; lw=pw; pw=all[all.length-3]; }
  const curDays=cur?Math.round((Date.parse(B.d1)-Date.parse(cur.from))/864e5)+1:0;
  const mk=B.months[B.months.length-1], mT=sum(rows.filter(r=>r.m===mk),r=>r.v);
  const plan=(S.params.salesPlans||{})[mk], pT=plan&&plan.total;
  const y=+mk.slice(0,4), mm=+mk.slice(5,7), dim=daysIn(y,mm), last=B.d1.slice(0,7)===mk?+B.d1.slice(8,10):dim;
  const fc=last<dim&&B.d0<=mk+"-01" ? mT/last*dim : null;
  const mp=sum(rows.filter(r=>r.ch==="Marketplace"),r=>r.v), os=sum(rows.filter(r=>r.ch==="Online"||r.ch==="Superapps"),r=>r.v), bn=sum(rows.filter(r=>r.bn),r=>r.v);
  const arrow=v=>v==null?"":(v>=0?"▲ +":"▼ −")+(Math.abs(v)*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
  UI.tiles("kpiRev",[
    {lab:"Выручка за период",val:fmtM(T),u:"млн",sub:fmtD(B.d0)+"–"+fmtD(B.d1)+" · "+fmtI(sum(rows,r=>r.q))+" позиций"},
    {lab:"Неделя "+lw.n+" · "+fmtD(lw.from).slice(0,5)+"–"+fmtD(lw.to).slice(0,5),val:fmtM(lw.T),u:"млн",cls:"attn",
      sub:(pw?"к неделе "+pw.n+": "+arrow(lw.dWp)+" ("+sgn(lw.dW,fmtM)+" млн)":"")+(cur?" · неделя "+cur.n+" идёт: "+fmtM(cur.T)+" млн за "+curDays+" дн.":"")},
    {lab:MON_FULL[mm-1][0].toUpperCase()+MON_FULL[mm-1].slice(1)+(last<dim?" (по "+fmtD(B.d1).slice(0,5)+")":""),val:fmtM(mT),u:"млн",
      sub: pT ? "план "+fmtM(pT)+" млн · выполнено "+fmtP(mT/pT)+(fc?" · прогноз "+fmtP(fc/pT):"") : (fc?"прогноз на месяц "+fmtM(fc)+" млн · план не задан":"план не задан"),
      cls: pT&&(fc||mT)/pT<1 ? "warn" : ""},
    {lab:"Доля маркетплейсов",val:fmtP(mp/(T||1)),sub:"без МП: "+fmtM(T-mp)+" млн"},
    {lab:"Онлайн + Суперапп",val:fmtP(os/(T||1)),sub:fmtM(os)+" млн"},
    {lab:"Рассрочка Alif + TBC",val:fmtP(bn/(T||1)),sub:fmtM(bn)+" млн"}
  ]);
}

/* ---------- Каналы (листы «Отчет», «Коммерция», «Сводная 2») ---------- */
function vChannels(host){
  const keys=keysCh(C.rows), W=inPeriod(byWeek(C.rows,r=>r.ch,keys));
  host.append(grid2(card("Продажи по каналам","млн сум по неделям; в подсказке — итог недели","chRevCh"),card("Распределение по каналам","доля канала в выручке недели, %","chRevChP")));
  weekChart("chRevCh",W,keys,chColor,false); weekChart("chRevChP",W,keys,chColor,true);
  const tb=el("div",{class:"toolbar mt12"});
  const chips=el("div",{class:"chips",id:"chanMode"}); tb.append(chips);
  const notesNote=el("span",{class:"small muted"});
  if(editor()&&chanMode==="rows"){
    const b=el("button",{type:"button",class:"btn ghost",text:editNotes?"Сохранить комментарии":"Комментарии к неделям"});
    b.onclick=async()=>{ if(!editNotes){ editNotes=true; renderRevenue(); return; }
      const nn=Object.assign({},S.params.salesNotes||{}); host.querySelectorAll("input[data-wk]").forEach(i=>{ const v=i.value.trim().slice(0,200); if(v) nn[i.dataset.wk]=v; else delete nn[i.dataset.wk]; });
      S.params.salesNotes=nn; editNotes=false; renderRevenue(); await persist($("revSaveNote")); };
    tb.append(b);
    if(editNotes){ const c=el("button",{type:"button",class:"btn ghost",text:"Отмена"}); c.onclick=()=>{ editNotes=false; renderRevenue(); }; tb.append(c); }
  }
  notesNote.id="revSaveNote"; tb.append(notesNote);
  host.append(h2("Продажи по каналам по неделям","W2W — изменение к предыдущей неделе"),tb);
  UI.chipRow("chanMode",[["rows","Недели в строках"],["cols","Сводная: недели в столбцах"]],()=>chanMode,v=>chanMode=v,renderRevenue);
  const box=tbox("tRevCh"); host.append(box);
  if(chanMode==="cols"){ pivotTable(box,W,keys); return; }
  const notes=S.params.salesNotes||{};
  const cols=[colWeek,...keys.map(k=>colM(k)),{key:"T",label:"TOTAL",n:1,f:fmtM,cls:"strong"},{key:"dW",label:"W2W, млн",n:1,render:(td,v)=>deltaCell(td,v)},{key:"dWp",label:"W2W, %",n:1,render:pctCell},
    {key:"note",label:"Комментарий",l:1,cls:"note-cell",get:r=>notes[r.wk]||"",render:(td,v,r)=>{ if(editNotes){ const i=el("input",{type:"text","data-wk":r.wk,maxlength:"200","aria-label":"Комментарий к неделе "+r.n,placeholder:"событие недели"}); i.value=v; td.append(i); } else td.textContent=v||""; }}];
  UI.table("tRevCh",cols,W,{sort:"wk",dir:-1,foot:Object.assign(Object.fromEntries(keys.map(k=>[k,sum(W,w=>w[k])])),{T:sum(W,w=>w.T)})});
}
/* «Сводная 2»: каналы в строках, недели в столбцах */
function pivotTable(box,W,keys){
  box.textContent=""; const t=el("table"), hd=el("thead"), hr=el("tr");
  hr.append(el("th",{class:"l",text:"Канал \\ неделя"})); W.forEach(w=>hr.append(el("th",{class:"n",text:String(w.n),title:fmtD(w.from)+"–"+fmtD(w.to)}))); hr.append(el("th",{class:"n",text:"Итого"}));
  hd.append(hr); t.append(hd); const tb=el("tbody");
  for(const k of [...keys,"T"]){ const tr=el("tr"); tr.append(el("td",{class:"l"+(k==="T"?" strong":""),text:k==="T"?"TOTAL":k}));
    W.forEach(w=>tr.append(el("td",{class:"n",text:fmtM(w[k])}))); tr.append(el("td",{class:"n strong",text:fmtM(sum(W,w=>w[k]))})); tb.append(tr); }
  t.append(tb); box.append(t);
}

/* ---------- Бренды (листы «Бренды», «Коммерция») ---------- */
function brandKeys(){ return [...C.top,"Others"]; }
function brandTable(id,W,keys){
  const pc=brandMode==="pct";
  const cols=[colWeek,...keys.map(k=>pc?{key:k,label:k,n:1,get:r=>r.T>0?r[k]/r.T:null,f:fmtP}:colM(k)),{key:"T",label:"TOTAL",n:1,f:fmtM,cls:"strong"},{key:"dWp",label:"W2W, %",n:1,render:pctCell}];
  UI.table(id,cols,W,{sort:"wk",dir:-1,foot:pc?{T:sum(W,w=>w.T)}:Object.assign(Object.fromEntries(keys.map(k=>[k,sum(W,w=>w[k])])),{T:sum(W,w=>w.T)})});
}
function vBrands(host){
  const keys=brandKeys(), W=inPeriod(byWeek(C.rows,r=>r.b6,keys)), col=k=>brColor(k,C.top);
  host.append(grid2(card("Динамика по брендам","млн сум по неделям","chRevBr"),card("Динамика по брендам, %","доля бренда в выручке недели","chRevBrP")));
  weekChart("chRevBr",W,keys,col,false); weekChart("chRevBrP",W,keys,col,true);
  // малые графики по брендам, как в листе «Коммерция»
  const g=el("div",{class:"grid four mt12"}); const one=C.top.slice(0,3), pair=C.top.slice(3,5);
  one.forEach((b,i)=>g.append(card(b,"млн сум по неделям","chRevB"+i)));
  if(pair.length) g.append(card(pair.join(" и "),"млн сум по неделям","chRevBpair"));
  host.append(g);
  one.forEach((b,i)=>weekChart("chRevB"+i,W,[b],col,false));
  if(pair.length) weekChart("chRevBpair",W,pair,col,false);
  const tb=el("div",{class:"toolbar mt12"}); tb.append(el("div",{class:"chips",id:"brandMode"}));
  host.append(h2("Продажи по брендам по неделям","Others — все бренды кроме перечисленных в параметрах"),tb,tbox("tRevBr"));
  UI.chipRow("brandMode",[["mln","млн сум"],["pct","Доля, %"]],()=>brandMode,v=>brandMode=v,renderRevenue);
  brandTable("tRevBr",W,keys);
}

/* ---------- Без МП (листы «Отчет без МП», «Без МП», «Анализ по Брендам без МП») ---------- */
function vNoMP(host){
  const rows=C.rows.filter(noMP), keysC=keysCh(C.rows).filter(k=>k!=="Marketplace"), keysB=brandKeys(), col=k=>brColor(k,C.top);
  const Wc=inPeriod(byWeek(rows,r=>r.ch,keysC)), Wb=inPeriod(byWeek(rows,r=>r.b6,keysB));
  const Wm=inPeriod(byWeek(C.rows.filter(r=>r.ch==="Marketplace"),r=>r.b6,keysB));
  const T=sum(C.rows,r=>r.v), mp=T-sum(rows,r=>r.v);
  const p=el("p",{class:"privacy",text:"Маркетплейсы (Uzum Market, Yandex Market) — отдельный канал со своим трафиком и правилами. Здесь все продажи без них: "+fmtM(T-mp)+" млн, "+fmtP((T-mp)/(T||1))+" выручки периода."});
  host.append(p);
  host.append(grid2(card("Продажи по каналам без МП","млн сум по неделям","chRevNc"),card("Динамика по брендам без МП","млн сум по неделям","chRevNb")));
  weekChart("chRevNc",Wc,keysC,chColor,false); weekChart("chRevNb",Wb,keysB,col,false);
  host.append(h2("Каналы без МП по неделям"),tbox("tRevNc"));
  UI.table("tRevNc",[colWeek,...keysC.map(k=>colM(k)),{key:"T",label:"Total",n:1,f:fmtM,cls:"strong"},{key:"dWp",label:"W2W, %",n:1,render:pctCell}],Wc,{sort:"wk",dir:-1,foot:Object.assign(Object.fromEntries(keysC.map(k=>[k,sum(Wc,w=>w[k])])),{T:sum(Wc,w=>w.T)})});
  host.append(h2("Бренды без МП по неделям"),tbox("tRevNb"));
  brandTable("tRevNb",Wb,keysB);
  host.append(grid2(card("Заказы МП по брендам","млн сум по неделям, только Uzum и Yandex Market","chRevMb")));
  weekChart("chRevMb",Wm,keysB,col,false);
  host.append(h2("Заказы МП по брендам по неделям"),tbox("tRevMb"));
  brandTable("tRevMb",Wm,keysB);
}

/* ---------- Онлайн + Хамби (лист «Хамби +Онлайн») ---------- */
function vOnline(host){
  const rows=C.rows.filter(r=>r.ch==="Online"||r.ch==="Superapps"), keys=brandKeys(), col=k=>brColor(k,C.top);
  const W=inPeriod(byWeek(rows,r=>r.b6,keys));
  const split=new Map(byWeek(rows,r=>r.ch,["Online","Superapps"]).map(w=>[w.wk,w]));
  W.forEach(w=>{ const s=split.get(w.wk); w.on=s?s.Online:0; w.sa=s?s.Superapps:0; });
  host.append(grid2(card("Динамика по брендам в Онлайн + Хамби","млн сум по неделям: онлайн-склад и суперапп (Hambi, OQ)","chRevOn"),card("Онлайн и суперапп","млн сум по неделям","chRevOnS")));
  weekChart("chRevOn",W,keys,col,false);
  weekChart("chRevOnS",W.map(w=>Object.assign({},w,{Online:w.on,Superapps:w.sa})),["Online","Superapps"],chColor,false);
  host.append(h2("Онлайн + Хамби по брендам по неделям"),tbox("tRevOn"));
  UI.table("tRevOn",[colWeek,...keys.map(k=>colM(k)),{key:"T",label:"TOTAL",n:1,f:fmtM,cls:"strong"},{key:"on",label:"из них Online",n:1,f:fmtM},{key:"sa",label:"из них Superapps",n:1,f:fmtM},{key:"dWp",label:"W2W, %",n:1,render:pctCell}],W,
    {sort:"wk",dir:-1,foot:Object.assign(Object.fromEntries(keys.map(k=>[k,sum(W,w=>w[k])])),{T:sum(W,w=>w.T),on:sum(W,w=>w.on),sa:sum(W,w=>w.sa)})});
}

/* ---------- Месяцы (лист «Месяц») ---------- */
function planMonths(){
  const P=S.params.salesPlans||{}, ys=new Set(C.months.map(m=>m.slice(0,4)));
  return Object.keys(P).filter(m=>/^\d{4}-\d{2}$/.test(m)&&ys.has(m.slice(0,4))&&(P[m].total>0||Object.keys(P[m].brands||{}).length));
}
function vMonths(host){
  const P=S.params.salesPlans||{}, keys=keysCh(C.rows), multi=C.multiYear;
  const M=byMonth(C.rows,r=>r.ch,keys,planMonths());
  const lastM=C.d1.slice(0,7), dim=daysIn(+lastM.slice(0,4),+lastM.slice(5,7)), lastD=+C.d1.slice(8,10);
  M.forEach(o=>{ const pl=P[o.mk]; o.plan=pl&&pl.total>0?pl.total:null; o.fp=o.plan?o.T/o.plan:null;
    o.fc = (o.mk===lastM&&lastD<dim&&C.d0<=o.mk+"-01") ? o.T/lastD*dim : null; o.fcp=o.fc&&o.plan?o.fc/o.plan:null;
    if(o.mk>lastM){ o.dM=null; o.dMp=null; o.fp=null; o.T=null; o.marP=null; keys.forEach(k=>o[k]=null); } });  // будущие месяцы: есть план, факта ещё нет
  // факт по каналам + план (одна ось, одни единицы — млн сум)
  host.append(grid2(card("Факт по каналам и план","млн сум по месяцам; линия — план","chRevMo"),card("Аналитика по брендам","млн сум по месяцам","chRevMoB")));
  const labels=M.map(o=>monLabel(o.mk,multi));
  const cfg=stackCfg(labels,keys.map(k=>({label:k,color:chColor(k),data:M.map(o=>o[k]==null?null:+(o[k]/1e6).toFixed(3))})),{title:i=>MON_FULL[+M[i].mk.slice(5,7)-1]+" "+M[i].mk.slice(0,4)});
  if(M.some(o=>o.plan)) cfg.data.datasets.push({type:"line",label:"План",data:M.map(o=>o.plan?+(o.plan/1e6).toFixed(3):null),borderColor:css("--ink"),backgroundColor:css("--ink"),borderWidth:2,borderDash:[6,4],pointRadius:4,pointHoverRadius:6,spanGaps:true,stack:"plan"});
  cfg.options.plugins.tooltip.callbacks.footer=items=>{ const f=items.filter(i=>i.dataset.stack==="s"); return "Факт: "+sum(f,i=>i.raw).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн"; };
  UI.chart("chRevMo",cfg);
  const kb=brandKeys(), MB=byMonth(C.rows,r=>r.b6,kb);
  UI.chart("chRevMoB",{type:"line",data:{labels:MB.map(o=>monLabel(o.mk,multi)),datasets:C.top.map(b=>({label:b,data:MB.map(o=>+(o[b]/1e6).toFixed(3)),borderColor:brColor(b,C.top),backgroundColor:brColor(b,C.top),borderWidth:2,pointRadius:4,pointHoverRadius:6,tension:.2}))},
    options:{interaction:{mode:"index",intersect:false},plugins:{legend:{labels:{color:css("--ink"),boxWidth:12}},tooltip:{callbacks:{label:c=>" "+c.dataset.label+": "+c.raw.toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн"}}},scales:{x:{grid:{display:false}},y:{beginAtZero:true,ticks:mlnTick}}}});
  const colMon={key:"mk",label:"Месяц",l:1,f:v=>monLabel(v,multi)+(v===lastM&&lastD<dim?" (по "+lastD+"-е)":"")};
  host.append(h2("Продажи по каналам по месяцам","M2M — к прошлому месяцу; прогноз — темп текущего месяца × дней в месяце; в итоге план и Факт/План — с начала года"),tbox("tRevMo"));
  UI.table("tRevMo",[colMon,...keys.map(k=>colM(k)),{key:"T",label:"TOTAL",n:1,f:fmtM,cls:"strong"},{key:"dM",label:"M2M, млн",n:1,render:(td,v)=>deltaCell(td,v)},{key:"dMp",label:"M2M, %",n:1,render:pctCell},
    {key:"plan",label:"План, млн",n:1,f:fmtM},{key:"fp",label:"Факт/План",n:1,f:fmtP,render:(td,v)=>planCell(td,v)},{key:"fc",label:"Прогноз, млн",n:1,f:fmtM},{key:"fcp",label:"Прогноз/План",n:1,render:(td,v)=>planCell(td,v)},
    {key:"marP",label:"Маржа, %",n:1,f:fmtP}],M,
    {sort:"mk",dir:1,foot:(()=>{ const done=M.filter(o=>o.mk<=lastM), pYtd=sum(done,o=>o.plan||0), tYtd=sum(done.filter(o=>o.plan),o=>o.T||0);
      return Object.assign(Object.fromEntries(keys.map(k=>[k,sum(M,o=>o[k]||0)])),{T:sum(M,o=>o.T||0),plan:pYtd||null,fp:pYtd?tYtd/pYtd:null}); })()});
  // бренды по месяцам + выполнение плана по брендам
  host.append(h2("Бренды по месяцам"),tbox("tRevMoB"));
  UI.table("tRevMoB",[colMon,...kb.map(k=>colM(k)),{key:"T",label:"TOTAL",n:1,f:fmtM,cls:"strong"},{key:"dMp",label:"M2M, %",n:1,render:pctCell}],MB,{sort:"mk",dir:1,foot:Object.assign(Object.fromEntries(kb.map(k=>[k,sum(MB,o=>o[k])])),{T:sum(MB,o=>o.T)})});
  const bp=MB.filter(o=>P[o.mk]&&P[o.mk].brands&&Object.keys(P[o.mk].brands).length);
  if(bp.length){
    host.append(h2("Выполнение плана по брендам","факт ÷ план месяца"),tbox("tRevMoBP"));
    UI.table("tRevMoBP",[colMon,...C.top.map(b=>({key:b,label:b,n:1,get:o=>{ const pl=(P[o.mk].brands||{})[b]; return pl>0?o[b]/pl:null; },render:(td,v)=>planCell(td,v)}))],bp,{sort:"mk",dir:1});
  }
  // тип продажи (колонка «Тип продажи» таблицы)
  const tk=C.rows.some(r=>r.ty===CHX)?[...TYPES,CHX]:TYPES, MT=byMonth(C.rows,r=>r.ty,tk);
  host.append(h2("Тип продажи по месяцам","Alif и TBC — рассрочка, Касса — наличные и карты, B2B — перечисление через банк"),tbox("tRevTy"));
  UI.table("tRevTy",[colMon,...tk.map(k=>colM(k)),{key:"T",label:"Итого",n:1,f:fmtM,cls:"strong"},{key:"bn",label:"Рассрочка, доля",n:1,get:o=>o.T>0?o.bn/o.T:null,f:fmtP}],MT,{sort:"mk",dir:1,foot:Object.assign(Object.fromEntries(tk.map(k=>[k,sum(MT,o=>o[k])])),{T:sum(MT,o=>o.T)})});
  planEditor(host);
}
function planCell(td,v){ if(v==null){ td.textContent="—"; return; } td.textContent=fmtP(v); td.classList.add(v>=1?"up":"down"); td.prepend(v>=1?"✓ ":"✕ "); }

/* редактор плана: месяцы × (итого + бренды), в млн сум; можно вставить колонку из Excel */
function planEditor(host){
  if(!editor()) return;
  const years=[...new Set(C.months.map(m=>m.slice(0,4)))]; const y=years[years.length-1];
  const P=S.params.salesPlans||{}, cols=["total",...C.top];
  const wrap=el("details",{class:"card mt12 plan-ed"}); wrap.append(el("summary",{text:"План продаж на "+y+" год — редактировать"}));
  wrap.append(el("p",{class:"note",text:"В млн сум. Можно вставить колонку прямо из Excel (Ctrl+V в первую ячейку) — числа больше миллиона считаются суммами в сумах и переводятся в млн. Пустая ячейка — плана нет. "+(cloudOn()?"План увидят все пользователи.":"План сохранится в этом браузере.")}));
  const tb=el("div",{class:"tablebox"}), t=el("table",{class:"plan"}), hr=el("tr");
  hr.append(el("th",{class:"l",text:"Месяц"})); cols.forEach(c=>hr.append(el("th",{class:"n",text:c==="total"?"Итого":c}))); const hd=el("thead"); hd.append(hr); t.append(hd);
  const body=el("tbody");
  for(let m=1;m<=12;m++){ const mk=y+"-"+String(m).padStart(2,"0"), tr=el("tr"); tr.append(el("td",{class:"l",text:MON_FULL[m-1]}));
    cols.forEach((c,j)=>{ const v=c==="total"?(P[mk]||{}).total:((P[mk]||{}).brands||{})[c]; const i=el("input",{type:"text",inputmode:"decimal","data-mk":mk,"data-c":c,"data-r":String(m-1),"data-j":String(j),"aria-label":"План "+MON_FULL[m-1]+" — "+(c==="total"?"итого":c)});
      i.value=v>0?String(+(v/1e6).toFixed(3)).replace(".",","):""; const td=el("td",{class:"n"}); td.append(i); tr.append(td); });
    body.append(tr); }
  t.append(body); tb.append(t); wrap.append(tb);
  // вставка блока из Excel: строки — месяцы, столбцы — колонки сетки
  t.addEventListener("paste",e=>{ const i=e.target; if(!i.matches||!i.matches("input[data-r]")) return; const txt=(e.clipboardData||window.clipboardData).getData("text");
    if(!/[\t\n]/.test(txt.trim())) return; e.preventDefault();
    const r0=+i.dataset.r, j0=+i.dataset.j; txt.replace(/\r/g,"").replace(/\n$/,"").split("\n").forEach((line,ri)=>line.split("\t").forEach((cell,ci)=>{ const x=t.querySelector('input[data-r="'+(r0+ri)+'"][data-j="'+(j0+ci)+'"]'); if(x) x.value=cell.trim(); })); });
  const bar=el("div",{class:"toolbar mt12"}), save=el("button",{type:"button",class:"btn",text:cloudOn()?"Сохранить план для всех":"Сохранить план"}), note=el("span",{class:"small muted"});
  save.onclick=async()=>{
    const np=JSON.parse(JSON.stringify(S.params.salesPlans||{}));
    t.querySelectorAll("input[data-mk]").forEach(i=>{ const mk=i.dataset.mk, c=i.dataset.c; let v=toNum(i.value); if(v!=null&&v<1e6) v=v*1e6; // млн → сум
      const o=np[mk]||(np[mk]={}); if(c==="total"){ if(v>0) o.total=Math.round(v); else delete o.total; } else { o.brands=o.brands||{}; if(v>0) o.brands[c]=Math.round(v); else delete o.brands[c]; if(!Object.keys(o.brands).length) delete o.brands; }
      if(!Object.keys(o).length) delete np[mk]; });
    S.params.salesPlans=np; save.disabled=true; const ok=await persist(note); save.disabled=false; if(ok!==false){ const keep=note.textContent; renderRevenue(); const n=document.querySelector(".plan-ed"); if(n){ n.open=true; const s=n.querySelector(".toolbar .small"); if(s) s.textContent=keep; } } };
  bar.append(save,note); wrap.append(bar); host.append(wrap);
}

/* ---------- Бренд × месяц (листы «Анализ по Брендам» и «… без МП»): все бренды, раскрытие до моделей ---------- */
const openBrands=new Set();
function vPivot(host){
  const tb=el("div",{class:"toolbar mt12"}); tb.append(el("div",{class:"chips",id:"pivotMP"}));
  const q=el("input",{type:"search",id:"pivotQ",placeholder:"Бренд или модель","aria-label":"Поиск по бренду или модели"}); tb.append(q);
  host.append(h2("Анализ по брендам: месяцы","млн сум; нажмите на бренд, чтобы раскрыть модели"),tb,tbox("tRevPv"));
  UI.chipRow("pivotMP",[["all","С МП"],["nomp","Без МП"],["mp","Только МП"]],()=>pivotMP,v=>pivotMP=v,()=>draw());
  const draw=()=>{
    const rows=pivotMP==="nomp"?C.rows.filter(noMP):pivotMP==="mp"?C.rows.filter(r=>r.ch==="Marketplace"):C.rows;
    const ms=C.months, B=new Map(); let T=0; const mt={};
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
  if(!S.data) return; const B=base(); if(!B.rows.length) return;
  btn.disabled=true; const old=btn.textContent; btn.textContent="Готовлю файл…";
  try{
    const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(), r0=v=>v==null||!isFinite(v)?null:Math.round(v);
    const add=(name,head,rows)=>{ const ws=X.utils.aoa_to_sheet([head,...rows]); ws["!cols"]=head.map((h,i)=>({wch:i===0?12:Math.max(10,String(h).length+2)})); X.utils.book_append_sheet(wb,ws,name.slice(0,31)); };
    const wkHead=["Неделя","С","По"], wkRow=w=>[w.n,w.from,w.to];
    const keys=keysCh(B.rows), kb=brandKeys(), notes=S.params.salesNotes||{};
    const Wc=byWeek(B.rows,r=>r.ch,keys);
    add("Каналы",[...wkHead,...keys,"TOTAL","W2W","W2W %","Комментарий"],Wc.map(w=>[...wkRow(w),...keys.map(k=>r0(w[k])),r0(w.T),r0(w.dW),w.dWp==null?null:+w.dWp.toFixed(4),notes[w.wk]||""]));
    const Wb=byWeek(B.rows,r=>r.b6,kb); add("Бренды",[...wkHead,...kb,"TOTAL"],Wb.map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    const nm=B.rows.filter(noMP), kc2=keys.filter(k=>k!=="Marketplace");
    add("Без МП - каналы",[...wkHead,...kc2,"Total"],byWeek(nm,r=>r.ch,kc2).map(w=>[...wkRow(w),...kc2.map(k=>r0(w[k])),r0(w.T)]));
    add("Без МП - бренды",[...wkHead,...kb,"TOTAL"],byWeek(nm,r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    add("МП по брендам",[...wkHead,...kb,"TOTAL"],byWeek(B.rows.filter(r=>r.ch==="Marketplace"),r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    add("Онлайн + Хамби",[...wkHead,...kb,"TOTAL"],byWeek(B.rows.filter(r=>r.ch==="Online"||r.ch==="Superapps"),r=>r.b6,kb).map(w=>[...wkRow(w),...kb.map(k=>r0(w[k])),r0(w.T)]));
    const P=S.params.salesPlans||{}, M=byMonth(B.rows,r=>r.ch,keys,planMonths());
    add("Месяцы",["Месяц",...keys,"TOTAL","M2M","План","Факт/План","Маржа %"],M.map(o=>{ const pl=P[o.mk]&&P[o.mk].total, fut=o.mk>B.d1.slice(0,7); /* будущий месяц: только план */
      return fut ? [o.mk,...keys.map(()=>null),null,null,pl||null,null,null] : [o.mk,...keys.map(k=>r0(o[k])),r0(o.T),r0(o.dM),pl||null,pl?+(o.T/pl).toFixed(4):null,o.marP==null?null:+o.marP.toFixed(4)]; }));
    add("Бренды по месяцам",["Месяц",...kb,"TOTAL"],byMonth(B.rows,r=>r.b6,kb).map(o=>[o.mk,...kb.map(k=>r0(o[k])),r0(o.T)]));
    const tk=B.rows.some(r=>r.ty===CHX)?[...TYPES,CHX]:TYPES;
    add("Тип продажи",["Месяц",...tk,"Итого"],byMonth(B.rows,r=>r.ty,tk).map(o=>[o.mk,...tk.map(k=>r0(o[k])),r0(o.T)]));
    const piv=(rows,name)=>{ const ms=B.months, m=new Map(); for(const r of rows){ let b=m.get(r.br); if(!b){ b={T:0}; m.set(r.br,b); } b[r.m]=(b[r.m]||0)+r.v; b.T+=r.v; }
      add(name,["Бренд",...ms,"Итого"],[...m].sort((a,b)=>b[1].T-a[1].T).map(([k,b])=>[k,...ms.map(x=>r0(b[x]||0)),r0(b.T)])); };
    piv(B.rows,"Бренд x месяц"); piv(nm,"Бренд x месяц без МП");
    X.writeFile(wb,"beemarket-sales-"+B.d1+".xlsx");
  }catch(e){ console.error(e); window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  finally{ btn.disabled=false; btn.textContent=old; }
}
const xb=$("btnRevXlsx"); if(xb) xb.addEventListener("click",e=>exportXlsx(e.currentTarget)); // null — если закэширована старая страница

UI.register("revenue",renderRevenue);
BM.sales={base,weekOf,byWeek:(...a)=>{ base(); return byWeek(...a); },byMonth:(...a)=>{ base(); return byMonth(...a); }};
})();
