/* BeeMarket Stock Monitor — стартовый экран «Сегодня» по ролям и раздел «Контроль».
   «Сегодня» отвечает на три вопроса: где мы относительно плана, можно ли верить данным, что решить сейчас.
   Своих расчётов здесь нет: цифры берутся из тех же функций, что и в разделах, поэтому совпадают с ними.
   Права не меняются: блок показывается, только если роль и раньше видела эти данные. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, MG=BM.mgmt, PU=BM.purchase, {el,$,sum,fmtM,fmtI,fmtP,fmt1,fmtD,css}=BM.H;
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const solo=h=>{ h.dataset.solo="1"; return h; };
const pl=(n,a,b,c)=>{ const m=n%10, h=n%100; return m===1&&h!==11?a:m>=2&&m<=4&&(h<12||h>14)?b:c; };
const role=()=>{ const c=BM.cloud; return c&&c.enabled&&c.role?c.role:"admin"; };
const LEAD={admin:"Руководитель и данные",analyst:"Аналитик",manager:"Руководитель",catman:"Категорийный менеджер",viewer:"Обзор компании",branch:"Мой филиал"};
const go=(t,page)=>{ const b=el("button",{type:"button",class:"btn ghost td-go",text:t}); b.onclick=()=>{ UI.selectTab(page); window.scrollTo(0,0); }; return b; };
const goFees=()=>{ const b=el("button",{type:"button",class:"btn ghost td-go",text:"Ставки"}); b.onclick=()=>{ UI.selectTab("settings:params"); const f=$("feesBox"); if(f) f.scrollIntoView(); }; return b; };

/* ---------- свежесть и качество данных ---------- */
const ageOf=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||"")?Math.round((Date.parse(BM.H.todayISO())-Date.parse(d))/864e5):null;
const ageTxt=n=>n==null?"дата неизвестна":n<=0?"сегодня":n===1?"вчера":n+" "+pl(n,"день","дня","дней")+" назад";
const ageK=n=>n==null||n>3?"bad":n>1?"warn":"ok";
/* подсказка о базе «Цены» в остатках: себестоимость штуки на складе против себестоимости штуки в прямых продажах («Сумма − Разница») */
function stockBasis(){
  const D=S.data; if(!D) return null; const q=new Map(), sl=new Map(), last=D.sales.reduce((m,r)=>r[0]>m?r[0]:m,""), from=last?new Date(Date.parse(last)-89*864e5).toISOString().slice(0,10):"", ok=BM.saleFlags(D);
  D.stock.forEach(r=>{ const o=q.get(r[1])||[0,0]; o[0]+=r[2]; o[1]+=r[3]; q.set(r[1],o); });
  D.sales.forEach(r=>{ if(!ok[r[3]]||!r[11]||!(r[9]>0)||r[0]<from||/market/i.test(D.lists.src[r[5]]||"")) return; const o=sl.get(r[2])||[0,0]; o[0]+=r[8]; o[1]+=r[9]-r[10]; sl.set(r[2],o); });
  const x=[]; q.forEach((o,k)=>{ const s=sl.get(k); if(o[0]>0&&o[1]>0&&s&&s[0]>0&&s[1]>0) x.push((o[1]/o[0])/(s[1]/s[0])); });
  if(x.length<20) return {n:x.length}; x.sort((a,b)=>a-b); const m=x[x.length>>1], v=1+BM.vatRate(last), near=(a,b)=>Math.abs(a/b-1)<0.03;
  return {n:x.length,m,g:near(m,1)?"same":near(m,1/v)?"net":near(m,v)?"gross":"none"};
}
/* список проверок: [уровень, что, пояснение, кнопка] — чинить может тот, у кого есть права, остальным видно только состояние */
function checks(){
  const D=S.data, md=D.meta, B=SL.base(), L=[], can=BM.can("params"), v=S.params.vat;
  const a1=ageOf(B.d1), a2=ageOf(md.stockDate);
  L.push([ageK(a1),"Продажи по "+fmtD(B.d1),ageTxt(a1),can?()=>go("Загрузить","settings:load"):null]);
  L.push([ageK(a2),"Остатки на "+fmtD(md.stockDate),ageTxt(a2),can?()=>go("Загрузить","settings:load"):null]);
  if(B.d1&&md.stockDate&&Math.abs(Date.parse(B.d1)-Date.parse(md.stockDate))>2*864e5) L.push(["warn","Продажи и остатки за разные даты","покрытие и закуп посчитаны по несовпадающим данным",null]);
  if(!can) return L;
  if(md.badDates) L.push(["warn","Строк продаж без даты: "+fmtI(md.badDates),"в разделы по дням и неделям не попали",()=>go("Проверки","control")]);
  if(md.hasMarCol===false) L.push(["warn","В продажах нет колонки «Разница»","маржа оценена по остаткам",null]);
  const nb=BM.newBranches(); if(nb.length) L.push(["warn",nb.length===1?"Незнакомый филиал «"+nb[0].b+"»":"Незнакомых филиалов: "+nb.length,(nb.length>1?nb.slice(0,4).map(x=>x.b).join(", ")+". ":"")+"Проверьте, не старое ли это название",()=>{ const b=go("Названия","settings:params"), f=b.onclick; b.onclick=()=>{ BM.names.openCard(); f(); BM.UI.renderParams(); const x=$("brNames"); if(x) x.scrollIntoView(); }; return b; }]);
  BM.newStatuses().forEach(x=>L.push(["warn","Новый статус заказа «"+x.s+"»","строк: "+fmtI(x.n)+", сумма "+fmtM(x.v)+" млн, сейчас считается продажей",()=>go("Настройки","settings:params")]));
  if(BM.planUnknown()) L.push(["warn","План: не указано, с НДС он или без",S.basis==="net"?"поэтому с продажами не сравнивается":"сравнивается с продажами с НДС, как раньше",()=>go("Указать","mgmt:plan")]);
  const sb=stockBasis(); if(sb&&sb.m!=null){ const same=v.stock===v.diff&&sb.g==="same", other=v.stock!==v.diff&&sb.g!=="same"&&sb.g!=="none";
    if(!same&&!other) L.push(["warn","«Цена» в остатках не сходится с продажами","обычно "+sb.m.toLocaleString("ru-RU",{maximumFractionDigits:2})+" от себестоимости в продажах"+(sb.g==="net"?": похоже, остатки без НДС":sb.g==="none"?": проверьте НДС и что «Цена» — сумма за всю строку, а не за штуку":""),()=>go("Настройки","settings:params")]); }
  if(BM.can("pnl")){ const T=feeTotal(); if(T&&!T.full) L.push(["warn","Нет ставок комиссий для "+fmtP(1-T.cover)+" выручки",[...T.miss].sort((a,b)=>b[1]-a[1]).slice(0,4).map(x=>BM.fees.missName(x[0])).join(", "),goFees]); }
  return L;
}
let ftC=null;
function feeRows(){ const B=SL.base(), sig=[S.basis,JSON.stringify(S.params.fees)].join(); if(ftC&&ftC.B===B&&ftC.sig===sig) return ftC.R; const from=new Date(Date.parse(B.d1)-29*864e5).toISOString().slice(0,10); ftC={B,sig,R:BM.fees.rowsFor(from,B.d1)}; return ftC.R; }
const feeTotal=()=>BM.fees.group(feeRows(),()=>"*",()=>"")[0]||null;
const dot=k=>el("span",{class:"sev "+(k==="ok"?"good":k),"aria-hidden":"true"});
function checkList(L){ const u=el("ul",{class:"td-list"}); L.forEach(([k,t,s,b])=>{ const li=el("li"); li.append(dot(k),el("div",{class:"td-t"},el("b",{text:t}),el("span",{class:"small muted",text:s}))); if(b) li.append(b()); u.append(li); }); return u; }

/* ---------- решения: что сделать сейчас ---------- */
function decisions(X){
  const {B,F,pT,mk,M,rl}=X, L=[], marked=UI.decisions(), free=a=>!marked.has(a.k), company=BM.can("company");
  if(company&&pT&&!F.closed){ const need=F.Wrem>0?(pT-F.mtd)/F.Wrem:null, gap=F.fc-pT;
    if(gap<0) L.push({o:1,k:"bad",t:"До плана месяца не хватает "+MG.mln(-gap)+" млн",s:"Нужно продавать "+MG.mln(need)+" млн в средний день, сейчас "+MG.mln(F.rate)+".",b:()=>go("План","mgmt:plan")}); }
  const R=PU.model();
  if(R){ const u=R.rows.filter(r=>(r.st==="risk"||r.st==="oos")&&r.need>0).sort((a,b)=>b.lost-a.lost);
    if(u.length&&BM.can("company")) L.push({o:rl==="catman"?0:2,k:"bad",t:fmtI(u.length)+" "+pl(u.length,"товар закончится","товара закончатся","товаров закончатся")+" до поставки или уже нет в наличии",s:"Больше всего теряем на «"+u[0].n+"». Под угрозой продаж около "+fmtM(sum(u,r=>r.lost))+" млн.",b:()=>go("Закуп","purchase")}); }
  if(M&&BM.can("margin")){ const dead=M.L.filter(a=>a.status==="Без продаж"&&free(a)).sort((a,b)=>b.st-a.st);
    if(dead.length) L.push({o:3,k:"warn",t:"Без продаж "+M.wDays+" "+pl(M.wDays,"день","дня","дней")+": "+fmtI(dead.length)+" SKU на "+fmtM(sum(dead,a=>a.st))+" млн",s:"Самый дорогой: «"+dead[0].n+"», "+fmtM(dead[0].st)+" млн, не продаётся "+(dead[0].idleMin?"больше ":"")+fmtI(dead[0].idle)+" дн.",b:()=>go("Решить","actions")});
    const RL=BM.real&&BM.real.note(M.dFrom,M.dTo), loss=M.L.filter(a=>a.rev>0&&a.mar<0&&free(a)).sort((a,b)=>a.mar-b.mar);
    if(loss.length) L.push({o:4,k:"bad",t:fmtI(loss.length)+" SKU проданы ниже себестоимости",s:"Отдельных продаж в минус "+fmtI(M.T.lossQ)+" шт на "+fmtM(-M.T.lossS)+" млн за "+M.days+" дн. "+(RL?"Это по ERP; с сертификатами и компенсациями за "+RL.txt+" в убытке "+fmtI(RL.ln)+" шт на "+fmtM(-RL.ls)+" млн.":"Больше всего: «"+loss[0].n+"»."),b:()=>RL?go("Посмотреть","real"):go("Решить","actions")}); }
  if(BM.can("pnl")){ const w=BM.fees.group(feeRows(),r=>r.src,k=>BM.fees.srcName(k)).filter(o=>o.k&&o.net!=null&&o.cover>0.5&&o.rev>0.03*sum(B.rows,r=>r.m===mk?r.v:0)&&o.netP<0.03).sort((a,b)=>a.netP-b.netP)[0];
    if(w) L.push({o:2.5,k:w.net<0?"bad":"warn",t:w.name+": после комиссии остаётся "+(w.netP<0?"−":"")+fmtP(Math.abs(w.netP)),s:"До комиссии маржа "+fmtP(w.marP)+". За 30 дней осталось "+fmtM(w.net)+" млн"+(w.full?"":" по "+fmtP(w.cover)+" продаж")+".",b:()=>go("Разобрать","net")}); }
  const full=B.cal.filter(w=>!w.part&&B.rows.some(r=>w.keys.includes(r.w)));
  if(full.length){ const [w,p]=MG.weekPair(B,full[full.length-1].k); if(p){ const a=MG.weekAgg(MG.inWeek(B,w)), b=MG.weekAgg(MG.inWeek(B,p)); if(b.v>0){ const d=a.v/b.v-1;
      const br=[...new Set([...a.br.keys(),...b.br.keys()])].map(k=>[k,(a.br.get(k)||0)-(b.br.get(k)||0)]).sort((x,y)=>d<0?x[1]-y[1]:y[1]-x[1])[0];
      if(Math.abs(d)>=0.1) L.push({o:rl==="analyst"?1.5:3.5,k:d<0?"warn":"info",t:"Неделя "+w.n+": выручка "+MG.sp(d)+" к неделе "+p.n,s:"Сильнее всего изменился "+br[0]+": "+MG.sm(br[1])+" млн.",b:()=>go("Почему","mgmt:summary")}); } } }
  return L.sort((a,b)=>a.o-b.o).slice(0,5);
}

/* ================= «Сегодня» ================= */
function render(){
  const host=$("tdBody"); if(!host) return; host.textContent="";
  const B=SL.base(), rl=role(), company=BM.can("company");
  const f=[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", ");
  host.append(el("div",{class:"td-head"},el("h2",{text:"Сегодня"}),el("span",{class:"muted",text:LEAD[rl]+" · суммы "+BM.basisTxt()+(f?" · фильтр: "+f:"")})));
  if(!B.rows.length){ host.append(el("div",{class:"empty",text:"Нет продаж для выбранных фильтров. Проверьте категорию и бренд в шапке."})); return; }
  const mk=B.months[B.months.length-1], {W,F}=MG.monthForecast(B), M=MG.stockModel(), money=BM.can("margin");
  const pT=company&&!f?MG.planOf(mk).total||null:null, gen=MG.monGen(mk), R=rl==="catman"?PU.model():null;
  const FM=MG.forecast(B.rows.filter(r=>r.mrev>0),mk,B.d1,W,r=>r.mar), FR=MG.forecast(B.rows.filter(r=>r.mrev>0),mk,B.d1,W,r=>r.mrev);
  // к тем же дням прошлого месяца — только если в данных они есть целиком
  const pm=B.months[B.months.length-2], lastD=F.last, had=pm&&B.d0<=pm+"-01", prev=had?sum(B.rows.filter(r=>r.m===pm&&+r.d.slice(8,10)<=lastD),r=>r.v):null;
  const noPlan=!company||f?"":MG.planAsk()?(BM.can("params")?"укажите, план с НДС или без":"не указано, план с НДС или без"):"план не задан";
  const planTile= pT?{lab:"План на "+MG.mon(mk),val:fmtP(F.fc/pT),cls:F.fc>=pT?"ok attn":"bad attn",sub:(F.closed?"итог ":"прогноз ")+MG.mln(F.fc)+" из "+MG.mln(pT)+" млн"+(F.closed||F.mae==null?"":" · обычная ошибка "+fmtP(F.mae))}
    :F.closed?{lab:"В среднем за день",val:MG.mln(F.mtd/F.last),u:"млн",cls:"attn",sub:"месяц закрыт"+(noPlan?" · "+noPlan:"")}
    :{lab:"Прогноз на "+MG.mon(mk),val:MG.mln(F.fc),u:"млн",cls:"attn",sub:[noPlan,F.mae==null?"":MG.errTxt(F)].filter(Boolean).join(" · ")};
  const t1={lab:"Выручка с 1 по "+F.last+" "+gen,val:MG.mln(F.mtd),u:"млн",sub:prev>0?MG.sp(F.mtd/prev-1)+" к тем же дням: "+MG.mon(pm):F.last+" из "+F.dim+" дн."};
  const t3=!money?null:{lab:"Валовая маржа",val:FR.mtd>0?fmtP(FM.mtd/FR.mtd):"—",sub:MG.mln(FM.mtd)+" млн с начала месяца, до комиссий",cls:FM.mtd<0?"bad":""};
  const dead=M?M.T.dead:0, t4=M&&money?{lab:"Сток без продаж "+M.wDays+" дн.",val:fmtM(dead),u:"млн",sub:fmtP(dead/(M.T.st||1))+" стока · всего "+fmtM(M.T.st)+" млн",cls:dead>0?"warn":""}:null;
  const buy=R?R.rows.filter(r=>r.need>0):null, tB=buy?{lab:"К закупу",val:fmtI(buy.length),u:"SKU",cls:"attn",sub:fmtI(sum(buy,r=>r.need))+" шт"+(money?" на "+fmtM(sum(buy,r=>r.cost))+" млн":"")}:null;
  host.append(el("div",{class:"grid kpis",id:"kpiTd"}));
  UI.tiles("kpiTd",(rl==="catman"?[tB,t4,t1,t3]:[t1,planTile,t3,t4]).filter(Boolean));
  if(pT){ // где мы и где должны быть к этому дню
    let tot=0, pas=0; for(let t=1;t<=F.dim;t++){ tot+=F.wd(t); if(t<=F.last) pas+=F.wd(t); } const a=F.mtd/pT, e=pas/tot;
    const c=el("div",{class:"card mt12 td-plan"}), bar=el("div",{class:"td-bar",role:"img","aria-label":"Выполнено "+fmtP(a)+" плана, к этому дню нужно "+fmtP(e)}), i=el("i"), m=el("b");
    i.style.width=Math.min(100,a*100).toFixed(1)+"%"; i.className=a>=e?"ok":"bad"; m.style.left=Math.min(100,e*100).toFixed(1)+"%"; m.append(el("span",{class:e<.15?"l":e>.85?"r":"",text:"нужно "+fmtP(e)})); bar.append(i,m);
    c.append(el("h3",{text:"Выполнено "+fmtP(a)+" плана на "+MG.mon(mk)}),bar,el("p",{class:"small muted",text:"К "+F.last+" "+gen+" нужно выполнить "+fmtP(e)+", чтобы успеть за месяц. "+(Math.abs(a-e)<0.0005?"Идём ровно по плану.":(a>e?"Опережаем":"Отстаём")+" на "+fmtP(Math.abs(a-e)).replace("%","")+" п.п.")})); host.append(c); }
  const two=el("div",{class:"td-two"});
  const D=decisions({B,F,pT,mk,M,rl}), left=el("section"), right=el("section"); left.append(h2("Что решить сейчас"));
  if(D.length){ const u=el("ul",{class:"td-list td-dec"}); D.forEach(x=>{ const li=el("li"); li.append(dot(x.k),el("div",{class:"td-t"},el("b",{text:x.t}),el("span",{class:"small muted",text:x.s})),x.b()); u.append(li); }); left.append(u); }
  else left.append(el("div",{class:"empty",text:"Срочных решений нет."}));
  const L=checks(), worst=L.some(x=>x[0]==="bad")?"bad":L.some(x=>x[0]==="warn")?"warn":"ok";
  right.append(h2("Можно ли верить данным",worst==="ok"?"да, замечаний нет":worst==="warn"?"есть замечания":"данные устарели или неполные"),checkList(L));
  if(rl==="analyst"){ two.append(right,left); } else two.append(left,right);
  host.append(two);
  // последние 30 дней
  const days=[], by=new Map(); B.rows.forEach(r=>by.set(r.d,(by.get(r.d)||0)+r.v)); const end=Date.parse(B.d1); for(let i=29;i>=0;i--){ const d=new Date(end-i*864e5).toISOString().slice(0,10); if(d>=B.d0) days.push(d); }
  const c=el("div",{class:"card mt12"}); c.append(el("h3",{text:"Выручка по дням"}),el("p",{class:"note",text:"млн сум, последние "+days.length+" "+pl(days.length,"день","дня","дней")+" продаж"+(()=>{ const V=days.map(d=>[d,(by.get(d)||0)/1e6]), t=V.reduce((a,x)=>x[1]>a[1]?x:a,V[0]||["",0]), f=v=>v.toLocaleString("ru-RU",{maximumFractionDigits:v>=10?0:1}); return t[1]>0?". В среднем "+f(V.reduce((a,x)=>a+x[1],0)/V.length)+" млн в день, больше всего "+fmtD(t[0]).slice(0,5)+": "+f(t[1])+" млн":""; })()})); const b=el("div",{class:"chartbox td-chart"}); b.append(el("canvas",{id:"chTd",role:"img","aria-label":"Выручка по дням"})); c.append(b); host.append(c);
  const p=UI.PAL(); UI.chart("chTd",{type:"bar",data:{labels:days.map(d=>fmtD(d).slice(0,5)),datasets:[{label:"Выручка, млн",data:days.map(d=>+((by.get(d)||0)/1e6).toFixed(2)),backgroundColor:days.map(d=>[0,6].includes(new Date(d).getUTCDay())?p.c1s:p.c1),borderRadius:3}]},
    options:{plugins:{legend:{display:false},tooltip:{callbacks:{label:x=>" "+(+x.raw).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн "+BM.basisTxt()}}},scales:{x:{grid:{display:false},ticks:{maxRotation:0,autoSkip:true}},y:{beginAtZero:true,ticks:{callback:v=>v.toLocaleString("ru-RU")}}}}});
  c.append(el("p",{class:"small muted",text:"Светлые столбцы — суббота и воскресенье."}));
}

/* ================= «Контроль» ================= */
function control(){
  const host=$("ctlBody"); if(!host) return; host.textContent="";
  host.append(solo(h2("Состояние данных")),checkList(checks()));
  const sb=stockBasis(), v=S.params.vat;
  if(BM.can("params")){ const t={gross:"с НДС",net:"без НДС"};
    host.append(solo(h2("НДС в суммах ERP"))); const u=el("ul",{class:"td-list"}), li=(k,a,b)=>{ const x=el("li"); x.append(dot(k),el("div",{class:"td-t"},el("b",{text:a}),el("span",{class:"small muted",text:b}))); u.append(x); };
    li("info","«Сумма» — "+t[v.sum]+", «Разница» — "+t[v.diff]+", «Цена» остатков — "+t[v.stock],"так сейчас указано в «Настройках». Ставка на "+fmtD(SL.base().d1)+": "+fmtP(BM.vatRate(SL.base().d1)));
    if(!sb||sb.m==null) li("warn","«Цену» остатков проверить не на чем","нужно хотя бы 20 товаров, которые есть и на складе, и в продажах за 90 дней, сейчас "+(sb?sb.n:0));
    else li(sb.g==="none"?"warn":"info","Себестоимость штуки в остатках — "+sb.m.toLocaleString("ru-RU",{maximumFractionDigits:2})+" от себестоимости в продажах","проверено на "+fmtI(sb.n)+" товарах. Около 1 — одна база с «Разницей», около "+(1/(1+BM.vatRate(SL.base().d1))).toLocaleString("ru-RU",{maximumFractionDigits:2})+" — остатки без НДС, другое число — возможно, «Цена» указана за штуку. Это подсказка, а не доказательство");
    host.append(u); }
  host.append(el("p",{class:"small muted mt12",text:"Сверки с кабинетами Alif и TBC и с чеками ГНИ сюда не входят: для них нужны отдельные выгрузки."}));
}
UI.register("today",render); UI.register("control",control);
BM.today={checks,decisions,stockBasis,ageK};
})();
