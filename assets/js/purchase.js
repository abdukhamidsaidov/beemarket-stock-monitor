/* BeeMarket Stock Monitor — раздел «Закуп»: сколько заказать у поставщика, чтобы не потерять продажи.
   Модель (по SKU, уровень компании; разбивка по складам — в карточке товара):
     спрос в день   = продано за базу (2–4 нед.) ÷ дней базы        (новинка — с даты первой продажи)
     тренд          = темп последних 14 дн. ÷ предыдущих 14 дн., сглажен к тренду категории и к 1 по объёму, 0,6…1,6
     сезонность     = (продажи категории в ближайшие L+H дней год назад ÷ в те же дни базы год назад), по всем прошлым годам
                      в данных, сглажена к компании; так рост бизнеса между годами не искажает сезонность
     поправка       = общая × категория × бренд (вводится вручную: акции, праздники, запуск новинок)
     прогноз        = спрос в день × тренд × сезон × поправка × (срок поставки L + горизонт H), дней
     страховой запас = z(уровень сервиса) × σ дневных продаж × √(L+H) × тренд × сезон × поправка
     закупить       = max(0, прогноз + страховой − остаток на всех складах − в пути), округление до шт
   Выводимые из матрицы (EOL_Clearance, OLD) по умолчанию не закупаются. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, {el,$,sum,fmtM,fmtI,fmtP,fmt1,fmtD,toNum}=BM.H;
const DAY=864e5, tms=d=>Date.parse(d+"T00:00:00Z"), iso=t=>new Date(t).toISOString().slice(0,10);
const NOBUY=new Set(["EOL_Clearance","OLD"]);
const cloudOn=()=>!!(BM.cloud&&BM.cloud.enabled);
const LSV="bm-purchase-view";
/* настройки вида — у каждого свои (браузер); поправки и «в пути» — общие (параметры) */
const V=Object.assign({base:4,hor:4,leadD:7,ssP:15,clean:true,trend:true,season:true,show:"buy",q:"",eol:false},(()=>{ try{ return JSON.parse(localStorage.getItem(LSV)||"{}"); }catch(_){ return {}; } })());
const saveV=()=>{ try{ localStorage.setItem(LSV,JSON.stringify(Object.assign({},V,{q:""}))); }catch(_){} };
const PP=()=>{ const p=S.params.purchase=S.params.purchase&&typeof S.params.purchase==="object"?S.params.purchase:{}; p.coef=p.coef||{all:0,cat:{},brand:{}}; p.coef.cat=p.coef.cat||{}; p.coef.brand=p.coef.brand||{}; p.transit=p.transit||{}; p.lead=p.lead&&typeof p.lead==="object"?p.lead:{}; p.sku=p.sku&&typeof p.sku==="object"?p.sku:{}; return p; };
const leadOf=b=>{ const v=Number(PP().lead[b]); return v>0&&v<=120?v:V.leadD; };   // срок поставки бренда, дн.
const med=a=>{ if(!a.length) return 0; const x=a.slice().sort((p,q)=>p-q), m=x.length>>1; return x.length%2?x[m]:(x[m-1]+x[m])/2; };
const pct=v=>(v>0?"+":"")+fmt1(v)+"%";
const mult=v=>1+(Number(v)||0)/100;
const kf=v=>v==null||!isFinite(v)?"—":"×"+v.toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:2});

/* ================= расчёт ================= */
function model(){
  const D=S.data, P=S.params, F=S.filt; if(!D) return null;
  const stOK=new Set(P.statuses), kb=new Set(P.keyBrands);
  const sold=D.sales.filter(r=>stOK.has(D.lists.st[r[3]])&&/^\d{4}-\d{2}-\d{2}$/.test(r[0]));
  if(!sold.length) return null;
  let d1=""; for(const r of sold) if(r[0]>d1) d1=r[0];
  let d0=d1; for(const r of sold) if(r[0]<d0) d0=r[0];
  const L=Math.round(V.leadD), H=Math.round(V.hor*7), LH=L+H, B=Math.round(V.base*7);   // L — срок поставки по умолчанию (у бренда может быть свой)
  const t1=tms(d1), bFrom=iso(t1-(B-1)*DAY), h14=iso(t1-13*DAY), p14=iso(t1-27*DAY), wFrom=bFrom<p14?bFrom:p14;
  const okSku=D.skus.map(s=>BM.catOK(s[3],F.cat)&&(!F.brand||(kb.has(s[2])?s[2]:"Others")===F.brand));
  const nS=D.skus.length, nB=D.branches.length;
  const first=new Array(nS).fill(null);
  const qB=new Float64Array(nS), vB=new Float64Array(nS), q14=new Float64Array(nS), qP14=new Float64Array(nS), q90=new Float64Array(nS), v90=new Float64Array(nS);
  const daily=new Map();                         // sku → Map(дата → шт) за последние max(база, 28) дн. — для очистки от всплесков
  const br=new Map();                            // sku → Float64Array(шт за базу по складам)
  const catLY={}, d90=iso(t1-89*DAY);
  // сезонность: окна «база» и «вперёд» год (и два) назад, 364 дня — совпадают дни недели
  // год берём, только если в обоих окнах год назад продажи были хотя бы в 70% дней (нет дыр в истории)
  const sDays=new Set(sold.map(r=>r[0]));
  const covered=(a,b)=>{ let n=0,t=0; for(let x=tms(a);x<=tms(b);x+=DAY){ t++; if(sDays.has(iso(x))) n++; } return t>0&&n/t>=0.7; };
  const years=[1,2,3].map(k=>({k,bF:iso(tms(bFrom)-364*k*DAY),bT:iso(t1-364*k*DAY),nF:iso(t1+DAY-364*k*DAY),nT:iso(t1+LH*DAY-364*k*DAY)})).filter(y=>y.bF>=d0&&covered(y.bF,y.bT)&&covered(y.nF,y.nT));
  const seasCat=new Map(), seasAll={b:0,n:0};
  for(const r of sold){
    const s=r[2], d=r[0], q=r[8];
    if(first[s]==null||d<first[s]) first[s]=d;
    // сезонность — по всей компании (фильтр шапки не нужен: индекс категории)
    for(const y of years){
      const c=D.skus[s][3]||"—";
      if(d>=y.bF&&d<=y.bT){ const o=seasCat.get(c)||{b:0,n:0}; o.b+=q; seasCat.set(c,o); seasAll.b+=q; }
      else if(d>=y.nF&&d<=y.nT){ const o=seasCat.get(c)||{b:0,n:0}; o.n+=q; seasCat.set(c,o); seasAll.n+=q; }
    }
    if(!okSku[s]) continue;
    if(d>=d90){ q90[s]+=q; v90[s]+=r[9]; }
    if(d>=wFrom){ let m=daily.get(s); if(!m){ m=new Map(); daily.set(s,m); } m.set(d,(m.get(d)||0)+q); }
    if(d>=bFrom){ vB[s]+=r[9];
      let b=br.get(s); if(!b){ b=new Float64Array(nB); br.set(s,b); } b[r[1]]+=q; }
  }
  /* очистка от разовых всплесков (оптовый заказ, акция одного дня): продажи дня выше 3 × медианы дней с продажами
     срезаются до этого порога (минимум 2 шт). Медиана устойчива к выбросам, поэтому один крупный день её не сдвигает */
  const qRaw=new Float64Array(nS), cut=new Float64Array(nS);
  daily.forEach((m,sk)=>{
    const vals=[...m.values()].filter(v=>v>0), cap=V.clean&&vals.length>=3?Math.max(2,3*med(vals)):Infinity;
    m.forEach((v,d)=>{ const c=Math.min(v,cap);
      if(d>=bFrom){ qB[sk]+=c; qRaw[sk]+=v; cut[sk]+=v-c; }
      if(d>=h14) q14[sk]+=c; else if(d>=p14) qP14[sk]+=c; });
  });
  const hasSeason=years.length>0&&seasAll.b>=30;
  const sAll=hasSeason&&seasAll.b>0?Math.min(2.5,Math.max(0.4,(seasAll.n/LH)/(seasAll.b/B))):1;
  const seasonOf=c=>{ if(!V.season||!hasSeason) return 1; const o=seasCat.get(c); if(!o||o.b<=0) return sAll;
    const raw=Math.min(2.5,Math.max(0.4,(o.n/LH)/(o.b/B))), w=o.b/(o.b+50); return sAll+(raw-sAll)*w; };
  // остатки по SKU и складам
  const stQ=new Float64Array(nS), stC=new Float64Array(nS), stB=new Map();
  for(const r of D.stock){ stQ[r[1]]+=r[2]; stC[r[1]]+=r[3]; let b=stB.get(r[1]); if(!b){ b=new Float64Array(nB); stB.set(r[1],b); } b[r[0]]+=r[2]; }
  // тренд категории
  const catT=new Map();
  D.skus.forEach((s,i)=>{ if(!okSku[i]) return; const o=catT.get(s[3])||{a:0,b:0}; o.a+=q14[i]; o.b+=qP14[i]; catT.set(s[3],o); });
  const trendCat=c=>{ const o=catT.get(c); if(!o||o.a+o.b<10||o.b<=0) return 1; const n=o.a+o.b; return 1+(Math.min(1.6,Math.max(0.6,o.a/o.b))-1)*n/(n+30); };
  const PPv=PP(), C=PPv.coef, rate=(P.rate||0)/12;
  const rows=[];
  for(let i=0;i<nS;i++){
    if(!okSku[i]) continue;
    const sk=D.skus[i], q=stQ[i];
    if(!(qB[i]>0)&&!(q>0)&&!(q90[i]>0)) continue;
    // дней базы: новинка, впервые проданная внутри базы, — с первой продажи, но не меньше 14 дн.:
    // первые дни после запуска самые сильные, и короткий период завышает спрос
    let days=B; if(first[i]&&first[i]>bFrom) days=Math.min(B,Math.max(14,Math.round((t1-tms(first[i]))/DAY)+1));
    const dr=qB[i]/days;
    const Li=leadOf(sk[2]), LHi=Li+H;
    const tc=trendCat(sk[3]); let tr=1;
    if(V.trend){ const n=q14[i]+qP14[i]; const raw=qP14[i]>0?Math.min(1.6,Math.max(0.6,q14[i]/qP14[i])):tc; tr=tc+(raw-tc)*n/(n+20); if(first[i]&&first[i]>p14) tr=1; }
    const se=seasonOf(sk[3]);
    const ks=Number(PPv.sku[sk[0]]), kSku=ks>0&&ks<20?ks:1;                // ваш коэффициент по товару (×)
    const man=mult(C.all)*mult(C.cat[sk[3]])*mult(C.brand[sk[2]])*kSku;
    const f=tr*se*man, dDay=dr*f;
    const fc=dDay*LHi, ss=fc*V.ssP/100;                                     // страховой запас — % от прогноза на период
    const tr0=PPv.transit[sk[0]]; const transit=tr0&&tr0.q>0?tr0.q:0;
    const avail=Math.max(0,q)+transit;
    const eol=NOBUY.has(sk[4]);
    let need=Math.max(0,Math.round(fc+ss-avail));
    const uc=q>0&&stC[i]>0?stC[i]/q:null, price=q90[i]>0?v90[i]/q90[i]:(qB[i]>0?vB[i]/qB[i]:null);
    const ucF=uc!=null?uc:(price!=null?price*0.93:null);
    const cover=dDay>0?Math.max(0,q)/dDay:null, coverT=dDay>0?avail/dDay:null;
    // упущенные продажи до прихода новой поставки: остаток (без «в пути») кончится раньше L дней
    const gapDays=dDay>0?Math.max(0,Li-(cover||0)):0, lost=gapDays*dDay*(price||0);
    let why, st;
    if(eol&&!V.eol){ st="skip"; why=sk[4]==="OLD"?"OLD — не закупаем":"выводится — не закупаем"; if(need>0) why+=" (по спросу нужно "+need+" шт)"; need=0; }
    else if(!(qB[i]>0)){ st=q>0?"none":"nodata"; why=q>0?"нет продаж за базу":"нет продаж и остатка"; need=0; }
    else if(need>0&&q<=0){ st="oos"; why="нет на складе — теряем продажи"; }
    else if(need>0&&gapDays>0){ st="risk"; why="кончится до прихода поставки (~"+fmt1(cover)+" дн.)"; }
    else if(need>0){ st="buy"; why="пополнить на "+LHi+" дн."; }
    else { st="ok"; why=coverT!=null?"хватит на "+fmtI(coverT)+" дн.":"запас есть"; }
    if(qB[i]>0&&qB[i]<3&&need>0) why+=" · редкий спрос";
    if(first[i]&&first[i]>bFrom&&qB[i]>0) why+=" · новинка, спрос с "+fmtD(first[i]).slice(0,5);
    if(cut[i]>0) why+=" · убран всплеск "+fmtI(cut[i])+" шт";
    rows.push({i,k:sk[0],n:sk[1],b:sk[2],c:sk[3],m:sk[4],qB:qB[i],qRaw:qRaw[i],cut:cut[i],Li,LHi,kSku,days,dr,tr,se,man,f,dDay,fc,ss,q,transit,tr0,avail,need,uc:ucF,price,
      cost:need*(ucF||0),rev:need*(price||0),cover,coverT,lost,st,why,abc:null,first:first[i],brQ:br.get(i),brS:stB.get(i)});
  }
  // ABC по выручке базы (среди показанных)
  let tot=sum(rows,r=>vB[r.i]), cum=0; rows.slice().sort((a,b)=>vB[b.i]-vB[a.i]).forEach(r=>{ if(!(vB[r.i]>0)){ r.abc="—"; return; } cum+=vB[r.i]; const s=cum/tot; r.abc=s<=P.abcA+1e-9?"A":s<=P.abcB+1e-9?"B":"C"; });
  return {rows,d0,d1,bFrom,B,L,H,LH,hasSeason,years,sAll,carry:rate};
}

/* ================= отрисовка ================= */
const ST={oos:["Нет в наличии","s-Dead"],risk:["Риск OOS","s-Излишек"],buy:["Закупить","s-Дефицит"],ok:["Хватает","s-Норма"],skip:["Не закупаем","s-OLD"],none:["Нет спроса","s-OLD"],nodata:["—","s-OLD"]};
function seg(label,opts,get,set){ const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label}));
  const g=el("div",{class:"chips",role:"group","aria-label":label}); opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t}); b.onclick=()=>{ set(k); saveV(); render(); }; g.append(b); }); w.append(g); return w; }
function persist(note){
  if(cloudOn()) return BM.cloud.saveParams(S.params).then(()=>{ note.textContent="Сохранено для всех · "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}); },e=>{ note.textContent="Не сохранилось: "+BM.cloud.errText(e); });
  const ok=BM.app&&BM.app.LS.set("bm-params",S.params); note.textContent=ok?"Сохранено в этом браузере":"Применено до перезагрузки"; return Promise.resolve();
}
let R=null, pDlg=null;
/* переключатели «учитывать»: нажатая кнопка — фактор включён */
function toggles(){ const w=el("div",{class:"ctl"}); w.append(el("span",{class:"ctl-lab",text:"Учитывать"})); const g=el("div",{class:"chips",role:"group","aria-label":"Учитывать"});
  [["clean","без разовых всплесков"],["trend","тренд"],["season","сезонность"],["eol","выводимые из матрицы"]].forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(!!V[k]),text:(V[k]?"✓ ":"")+t}); b.onclick=()=>{ V[k]=!V[k]; saveV(); render(); }; g.append(b); });
  w.append(g); return w; }
function render(){
  const host=$("puBody"), ctl=$("puCtl"); if(!host) return; host.textContent=""; ctl.textContent="";
  R=model();
  if(!R){ $("kpiPu").textContent=""; host.append(el("div",{class:"empty",text:"Нет продаж для расчёта закупа. Загрузите выгрузку продаж и остатков."})); return; }
  const rows=R.rows, buy=rows.filter(r=>r.need>0), risk=rows.filter(r=>(r.st==="risk"||r.st==="oos")&&r.need>0), trn=rows.filter(r=>r.transit>0);
  UI.tiles("kpiPu",[
    {lab:"Закупить",val:fmtI(buy.length),u:"SKU",sub:fmtI(sum(buy,r=>r.need))+" шт · поставка по брендам + запас "+V.hor+" нед. + страховой "+V.ssP+"%",cls:"attn"},
    {lab:"Сумма закупа по себестоимости",val:fmtM(sum(buy,r=>r.cost)),u:"млн",sub:"ожидаемая выручка "+fmtM(sum(buy,r=>r.rev))+" млн"},
    {lab:"Срочно: кончится до прихода",val:fmtI(risk.length),u:"SKU",sub:"под угрозой продаж ~"+fmtM(sum(rows,r=>r.lost))+" млн до прихода поставки",cls:risk.length?"bad":""},
    {lab:"Уже в пути",val:fmtI(sum(trn,r=>r.transit)),u:"шт",sub:trn.length+" SKU · вычтено из закупа"}
  ]);
  const P=PP(), canEdit=BM.can("params");
  ctl.append(
    seg("Продажи за",[[2,"2 нед."],[3,"3 нед."],[4,"4 нед."]],()=>V.base,v=>V.base=v),
    seg("Запас на",[[2,"2 нед."],[4,"4 нед."],[6,"6 нед."],[8,"8 нед."]],()=>V.hor,v=>V.hor=v),
    seg("Поставка по умолчанию",[[2,"2 дн."],[3,"3 дн."],[5,"5 дн."],[7,"7 дн."],[14,"14 дн."]],()=>V.leadD,v=>V.leadD=v),
    seg("Страховой запас",[[0,"0%"],[10,"10%"],[15,"15%"],[20,"20%"],[30,"30%"]],()=>V.ssP,v=>V.ssP=v),
    toggles());
  $("puNote").textContent="Продажи "+fmtD(R.bFrom)+"–"+fmtD(R.d1)+" ("+R.B+" дн.) · остатки на "+fmtD(S.data.meta.stockDate)+" · на все склады компании"+
    (S.filt.cat||S.filt.brand?" · фильтр: "+[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", "):"")+
    (V.season?(R.hasSeason?" · сезонность по "+R.years.length+(R.years.length===1?" прошлому году":" прошлым годам")+", компания "+kf(R.sAll):" · сезонность: нет продаж за те же недели прошлого года — загрузите историю продаж"):"");
  if(V.season&&!R.hasSeason) host.append(el("div",{class:"msg info mg-alert",text:"Сезонность пока не учитывается: в данных нет продаж за эти же недели прошлого года. Загрузите в «Данные и настройки» отчёт по продажам с 2024 или 2025 года — история сохранится, и сайт сам посчитает сезонные коэффициенты по категориям."}));
  const old=trn.filter(r=>r.tr0&&r.tr0.at&&S.data.meta.stockDate&&r.tr0.at.slice(0,10)<S.data.meta.stockDate);
  if(old.length) host.append(el("div",{class:"msg warn mg-alert",text:"«В пути» у "+old.length+" SKU введено до даты текущих остатков — если товар уже пришёл, он посчитан дважды (в остатке и в пути). Проверьте и обнулите пришедшее."}));
  // панель: фильтр строк, поиск, Excel
  const bar=el("div",{class:"toolbar mt12"}), q=el("input",{type:"search",placeholder:"Товар, ESS ID, бренд","aria-label":"Поиск в закупе"}); q.value=V.q;
  const chips=el("div",{class:"chips",role:"group","aria-label":"Показать"});
  const SH=[["buy","К закупу ("+buy.length+")"],["risk","Срочные ("+risk.length+")"],["transit","В пути ("+trn.length+")"],["all","Все ("+rows.length+")"]];
  SH.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===V.show),text:t}); b.onclick=()=>{ V.show=k; saveV(); render(); }; chips.append(b); });
  bar.append(chips,q);
  if(BM.can("export")){ const xb=el("button",{type:"button",class:"btn ghost",text:"Скачать заказ (Excel)"}); xb.onclick=()=>exportXlsx(xb); bar.append(xb); }
  const tnote=el("span",{class:"small muted",id:"puSaveNote"}); bar.append(tnote);
  host.append(bar,el("div",{class:"tablebox pu-table",id:"puTable"}));
  const cols=[
    {key:"n",label:"Товар",l:1,cls:"name",render:(td,v,r)=>{ const b=el("button",{type:"button",class:"skulink",text:v,title:"Расчёт и разбивка по складам"}); b.onclick=()=>openSku(r); td.append(b); }},
    {key:"b",label:"Бренд",l:1},{key:"c",label:"Категория",l:1},{key:"abc",label:"ABC",l:1},
    {key:"st",label:"Статус",l:1,get:r=>({oos:0,risk:1,buy:2,ok:3,skip:4,none:5,nodata:6})[r.st],render:(td,v,r)=>{ td.append(el("span",{class:"pill "+ST[r.st][1],text:ST[r.st][0]})); }},
    {key:"need",label:"Закупить, шт",n:1,cls:"strong",render:(td,v)=>{ td.textContent=v?fmtI(v):"—"; if(v) td.classList.add("pu-buy"); }},
    {key:"cost",label:"Сумма, млн",n:1,f:v=>v?fmtM(v):"—"},
    {key:"q",label:"Остаток, шт",n:1,f:fmtI},
    {key:"transit",label:"В пути, шт",n:1,render:(td,v,r)=>{ if(!canEdit){ td.textContent=v?fmtI(v):""; return; }
      const i=el("input",{type:"text",inputmode:"numeric",class:"pu-in","aria-label":"В пути, шт — "+r.n,value:v?String(v):""}); i.dataset.k=r.k; i.title=r.tr0&&r.tr0.at?"введено "+fmtD(r.tr0.at.slice(0,10))+(r.tr0.by?" · "+r.tr0.by:""):"заказано, но ещё не пришло";
      i.onchange=()=>setTransit(r.k,i.value,tnote); td.append(i); }},
    {key:"cover",label:"Хватит сейчас, дн.",n:1,render:(td,v,r)=>{ td.textContent=v==null?"—":v>999?"999+":fmtI(v); if(v!=null&&v<r.Li) td.classList.add("down"); }},
    {key:"Li",label:"Поставка, дн.",n:1,f:fmtI},
    {key:"kSku",label:"Ваш коэфф. ×",n:1,render:(td,v,r)=>{ if(!canEdit){ td.textContent=v!==1?kf(v):""; return; }
      const i=el("input",{type:"text",inputmode:"decimal",class:"pu-in","aria-label":"Ваш коэффициент — "+r.n,placeholder:"1",value:v!==1?String(v).replace(".",","):""}); i.title="1,2 — ждём продаж на 20% больше; 0,8 — на 20% меньше";
      i.onchange=()=>setSkuK(r.k,i.value,tnote); td.append(i); }},
    {key:"qB",label:"Продано за "+V.base+" нед., шт",n:1,render:(td,v,r)=>{ td.textContent=fmtI(v); if(r.cut>0){ td.append(el("small",{class:"muted",text:" (−"+fmtI(r.cut)+")"})); td.title="убран разовый всплеск: было "+fmtI(r.qRaw)+" шт"; } }},
    {key:"dDay",label:"Прогноз в день, шт",n:1,f:v=>v.toLocaleString("ru-RU",{maximumFractionDigits:v<1?2:1}),title:"спрос в день × тренд × сезон × поправка"},
    {key:"f",label:"Итог. коэфф.",n:1,f:kf},
    {key:"fc",label:"Нужно на период, шт",n:1,f:v=>fmtI(Math.round(v))},
    {key:"ss",label:"Страховой, шт",n:1,f:v=>fmtI(Math.round(v))},
    {key:"why",label:"Почему",l:1,cls:"note-cell"}
  ];
  const draw=()=>{
    const t=q.value.trim().toLowerCase(); V.q=q.value;
    let rs=V.show==="buy"?buy:V.show==="risk"?risk:V.show==="transit"?trn:rows;
    if(t) rs=rs.filter(r=>(r.n+" "+r.k+" "+r.b+" "+r.c).toLowerCase().includes(t));
    UI.table("puTable",cols,rs,{sort:V.show==="all"?"st":"cost",dir:V.show==="all"?1:-1,empty:V.show==="buy"?"Закупать ничего не нужно — остатков хватает":"Нет товаров",
      foot:{qB:sum(rs,r=>r.qB),fc:sum(rs,r=>r.fc),ss:sum(rs,r=>r.ss),q:sum(rs,r=>r.q),need:fmtI(sum(rs,r=>r.need)),cost:sum(rs,r=>r.cost)}});
  };
  q.oninput=draw; draw();
  host.append(leadEditor(canEdit),coefEditor(canEdit));
  const det=el("details",{class:"method"}); det.append(el("summary",{text:"Как считается закуп"}));
  [ "Спрос в день = продано штук за выбранные 2–4 недели ÷ число дней. Новинка, которая начала продаваться внутри этого окна, считается с даты первой продажи, но не меньше чем за 14 дней — первые дни после запуска самые сильные. Учитываются только выкупленные заказы.",
    "Разовые всплески убираются: если в какой-то день продали больше 3 медиан обычного дня с продажами (например, оптовый заказ или акция одного дня), этот день срезается до 3 медиан. Медиана устойчива к выбросам, поэтому один крупный день прогноз не раздувает. Сколько убрано — видно в скобках в колонке «Продано».",
    "Тренд — темп последних 14 дней к предыдущим 14 дням. Чтобы случайный всплеск одной модели не раздувал заказ, тренд товара сглажен к тренду его категории, а у товаров с малыми продажами — к 1. Пределы ×0,6…×1,6.",
    "Сезонность — во сколько раз продажи категории в ближайшие "+R.LH+" дн. были выше или ниже, чем в недели базы, в прошлом году (и позапрошлом, если есть данные); окна сдвинуты на 364 дня, чтобы совпали дни недели. Сравниваются недели внутри одного года, поэтому рост бизнеса год к году на коэффициент не влияет. Маленькие категории сглажены к общему коэффициенту компании.",
    "Поправка — ваши ожидания, которых нет в истории: акция, запуск новинки, праздник, рост трафика. По товару — коэффициент в колонке «Ваш коэфф.» (1,2 = +20%), по компании, категории и бренду — в процентах ниже. Всё перемножается.",
    "Нужно на период = прогноз в день × (срок поставки бренда + запас). Сроки поставки задаются по брендам ниже; у остальных — «поставка по умолчанию». Страховой запас = выбранный процент от прогноза на период (по умолчанию 15%) — подушка на случай, если продажи пойдут быстрее прогноза.",
    "Закупить = нужно на период + страховой − остаток на всех складах − в пути. Выводимые из матрицы (EOL_Clearance, OLD) не закупаются — их можно включить кнопкой «выводимые».",
    "«Хватит сейчас» — на сколько дней хватит текущего остатка при прогнозном спросе. Если меньше срока поставки — товар кончится раньше, чем придёт новый заказ: это «Риск OOS», а сумма «под угрозой» — выручка, которую не получим за дни без товара.",
    "Ограничения: в ERP нет истории остатков по дням, поэтому если товар часть базы стоял в нуле, спрос занижен — у таких товаров «Нет в наличии» смотрите внимательно. Комиссионный товар входит в остаток. Кратность упаковки и минимальная партия поставщика не учитываются."
  ].forEach(t=>det.append(el("p",{class:"small",text:t})));
  host.append(det);
}
function setTransit(k,val,note){
  const P=PP(), v=toNum(val);
  if(v>0) P.transit[k]={q:Math.round(v),at:new Date().toISOString(),by:(BM.cloud&&BM.cloud.email)||""}; else delete P.transit[k];
  persist(note).then(()=>{ const y=window.scrollY; render(); window.scrollTo(0,y); });
}
function setSkuK(k,val,note,quiet){
  const P=PP(), v=toNum(val);
  if(v>0&&v<20&&Math.abs(v-1)>1e-9) P.sku[k]=Math.round(v*100)/100; else delete P.sku[k];
  return persist(note).then(()=>{ const y=window.scrollY; render(); window.scrollTo(0,y); });
}
/* сроки поставки по брендам, дн. (общие для всех) */
function leadEditor(canEdit){
  const P=PP(), wrap=el("details",{class:"card mt12 pu-coef pu-lead"});
  const n=Object.keys(P.lead).length;
  wrap.append(el("summary",{text:"Сроки поставки по брендам"+(n?" (задано: "+n+")":"")+" — остальным "+V.leadD+" дн."}));
  wrap.append(el("p",{class:"note",text:"Сколько дней от заказа поставщику до прихода на склад. Пусто — берётся «поставка по умолчанию» сверху. "+(canEdit?(cloudOn()?"Увидят все пользователи.":"Сохраняются в этом браузере."):"Менять могут администратор и аналитик.")}));
  // бренды по выручке за базу — сверху самые важные
  const rev=new Map(); (R?R.rows:[]).forEach(r=>rev.set(r.b,(rev.get(r.b)||0)+(r.price||0)*r.qB));
  const brands=[...rev].filter(x=>x[0]).sort((a,b)=>b[1]-a[1]).map(x=>x[0]).slice(0,40);
  Object.keys(P.lead).forEach(b=>{ if(!brands.includes(b)) brands.push(b); });
  const gg=el("div",{class:"pu-cgrid"});
  brands.forEach(x=>{ const l=el("label",{class:"md-f"}); l.append(el("span",{text:x})); const i=el("input",{type:"text",inputmode:"numeric",value:P.lead[x]?String(P.lead[x]):"",placeholder:String(V.leadD)}); i.disabled=!canEdit;
    i.onchange=()=>{ const v=toNum(i.value); if(v>0&&v<=120) P.lead[x]=Math.round(v); else delete P.lead[x]; }; l.append(i); gg.append(l); });
  wrap.append(gg);
  if(canEdit){ const bar=el("div",{class:"toolbar mt12"}), b=el("button",{type:"button",class:"btn",text:"Сохранить сроки и пересчитать"}), nt=el("span",{class:"small muted"});
    b.onclick=async()=>{ b.disabled=true; await persist(nt); b.disabled=false; const keep=nt.textContent; render(); const w=document.querySelector(".pu-lead"); if(w){ w.open=true; const s=w.querySelector(".toolbar .small"); if(s) s.textContent=keep; } };
    bar.append(b,nt); wrap.append(bar); }
  return wrap;
}
/* поправки к прогнозу: общая, по категориям и брендам, в % */
function coefEditor(canEdit){
  const P=PP(), C=P.coef, D=S.data, wrap=el("details",{class:"card mt12 pu-coef"});
  const n=Object.keys(C.cat).length+Object.keys(C.brand).length+(C.all?1:0);
  wrap.append(el("summary",{text:"Поправки к прогнозу — акции, праздники, запуск новинок"+(n?" (задано: "+n+")":"")}));
  wrap.append(el("p",{class:"note",text:"В процентах к прогнозу: +30 — ждём продаж на 30% больше (акция, праздник), −20 — меньше. Поправки перемножаются: общая × категория × бренд. "+(canEdit?(cloudOn()?"Увидят все пользователи.":"Сохраняются в этом браузере."):"Менять могут администратор и аналитик.")}));
  const g=el("div",{class:"pu-cgrid"});
  const inp=(lab,val,onset)=>{ const l=el("label",{class:"md-f"}); l.append(el("span",{text:lab})); const i=el("input",{type:"text",inputmode:"decimal",value:val?String(val):"",placeholder:"0"}); i.disabled=!canEdit; i.onchange=()=>{ const v=toNum(i.value); onset(v&&v>-100&&v<1000?v:0); }; l.append(i); g.append(l); };
  inp("Вся компания, %",C.all,v=>C.all=v);
  const cats=BM.topCats(D).list.slice(0,15), brands=[...S.params.keyBrands];
  const box=(title,list,obj)=>{ const f=el("fieldset",{class:"pu-cset"}); f.append(el("legend",{text:title})); const gg=el("div",{class:"pu-cgrid"});
    list.forEach(x=>{ const l=el("label",{class:"md-f"}); l.append(el("span",{text:x})); const i=el("input",{type:"text",inputmode:"decimal",value:obj[x]?String(obj[x]):"",placeholder:"0"}); i.disabled=!canEdit;
      i.onchange=()=>{ const v=toNum(i.value); if(v&&v>-100&&v<1000) obj[x]=v; else delete obj[x]; }; l.append(i); gg.append(l); }); f.append(gg); return f; };
  wrap.append(g,box("Категории (топ-15 по выручке)",cats,C.cat),box("Бренды",brands,C.brand));
  if(canEdit){ const bar=el("div",{class:"toolbar mt12"}), b=el("button",{type:"button",class:"btn",text:"Применить и сохранить"}), nt=el("span",{class:"small muted"});
    b.onclick=async()=>{ b.disabled=true; await persist(nt); b.disabled=false; const keep=nt.textContent; render(); const w=document.querySelector(".pu-coef"); if(w){ w.open=true; const s=w.querySelector(".toolbar .small"); if(s) s.textContent=keep; } };
    bar.append(b,nt); wrap.append(bar); }
  return wrap;
}
/* карточка товара: расчёт по шагам + разбивка по складам */
function openSku(r){
  if(!pDlg){ pDlg=el("dialog",{class:"dlg",id:"puDlg","aria-label":"Расчёт закупа"}); pDlg.addEventListener("click",e=>{ if(e.target===pDlg) pDlg.close(); }); document.body.append(pDlg); }
  const D=S.data, dlg=pDlg; dlg.textContent=""; const f=el("div",{class:"dlg-box drill-box"});
  const h=el("div",{class:"drill-head"}); h.append(el("h3",{text:r.n})); const x=el("button",{type:"button",class:"dlg-x","aria-label":"Закрыть",text:"×"}); x.onclick=()=>dlg.close(); h.append(x); f.append(h);
  f.append(el("p",{class:"small muted",text:[r.b,r.c,r.m,r.k.startsWith("N:")?"":"ESS "+r.k,"ABC "+r.abc].filter(Boolean).join(" · ")}));
  const steps=[["Продано за базу",fmtI(r.qB)+" шт за "+r.days+" дн."+(r.days<R.B?" (новинка: с первой продажи, минимум 14 дн.)":"")+(r.cut>0?" · убран всплеск "+fmtI(r.cut)+" шт из "+fmtI(r.qRaw):"")],["Спрос в день",r.dr.toLocaleString("ru-RU",{maximumFractionDigits:2})+" шт"],
    ["Тренд",kf(r.tr)],["Сезонность",kf(r.se)],["Поправка (товар "+kf(r.kSku)+" × компания, категория, бренд)",kf(r.man)],["Прогноз в день",r.dDay.toLocaleString("ru-RU",{maximumFractionDigits:2})+" шт"],
    ["Нужно на "+r.LHi+" дн. (поставка "+r.Li+" + запас "+R.H+")",fmtI(Math.round(r.fc))+" шт"],["Страховой запас ("+V.ssP+"% прогноза)",fmtI(Math.round(r.ss))+" шт"],
    ["Остаток на складах","− "+fmtI(r.q)+" шт"],["В пути","− "+fmtI(r.transit)+" шт"],["Закупить",fmtI(r.need)+" шт"+(r.need&&r.uc?" · "+fmtM(r.cost)+" млн по себестоимости "+fmtI(r.uc)+" сум/шт":"")]];
  const t=el("table",{class:"pu-steps"}), tb=el("tbody"); steps.forEach(([a,b],i)=>{ const tr=el("tr",{class:i===steps.length-1?"strong":""}); tr.append(el("td",{class:"l",text:a}),el("td",{class:"n",text:b})); tb.append(tr); }); t.append(tb); f.append(t);
  f.append(el("p",{class:"small",text:"Статус: "+ST[r.st][0]+" — "+r.why}));
  if(BM.can("params")){ // коэффициент по товару прямо в карточке: пересчёт сразу
    const bar=el("div",{class:"toolbar"}), lab=el("label",{class:"md-f pu-kin"}); lab.append(el("span",{text:"Ваш коэффициент для этого товара (1 — без поправки, 1,3 — +30%, 0,7 — −30%)"}));
    const i=el("input",{type:"text",inputmode:"decimal",value:String(r.kSku).replace(".",",")}); lab.append(i);
    const b=el("button",{type:"button",class:"btn",text:"Пересчитать"}), nt=el("span",{class:"small muted"});
    b.onclick=async()=>{ b.disabled=true; await setSkuK(r.k,i.value,nt,true); b.disabled=false; const nr=R&&R.rows.find(x=>x.k===r.k); if(nr) openSku(nr); };
    i.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); b.click(); } };
    bar.append(lab,b,nt); f.append(bar); }
  // разбивка по складам: потребность склада = его прогноз на период + доля страхового − его остаток
  const totQ=r.qB||0, list=[];
  D.branches.forEach((name,bi)=>{ const qb=r.brQ?r.brQ[bi]:0, sb=r.brS?r.brS[bi]:0; if(!qb&&!sb) return;
    const sh=totQ>0?qb/totQ:0, needB=Math.round(r.fc*sh+r.ss*sh-Math.max(0,sb)), cov=r.dDay*sh>0?sb/(r.dDay*sh):null;
    list.push({name,qb,sh,sb,cov,needB}); });
  f.append(el("h3",{class:"mt12",text:"По складам и филиалам"}),el("p",{class:"small muted",text:"Потребность склада = его доля продаж × (нужно на период + страховой) − его остаток. Минус — лишний товар, который можно переместить туда, где его не хватает, вместо закупа."}));
  const box=el("div",{class:"tablebox drill-table",id:"puBr"}); f.append(box); dlg.append(f);
  UI.table("puBr",[{key:"name",label:"Склад / филиал",l:1},{key:"qb",label:"Продано за базу, шт",n:1,f:fmtI},{key:"sh",label:"Доля продаж",n:1,f:fmtP},{key:"sb",label:"Остаток, шт",n:1,f:fmtI},
    {key:"cov",label:"Хватит, дн.",n:1,f:v=>v>999?"999+":fmtI(v)},{key:"needB",label:"Нужно (+) / лишнее (−), шт",n:1,render:(td,v)=>{ td.textContent=v>0?"+"+fmtI(v):v<0?"−"+fmtI(-v):"0"; if(v>0) td.classList.add("down"); else if(v<0) td.classList.add("up"); }}],
    list,{sort:"needB",dir:-1,empty:"Продаж и остатков по складам нет"});
  if(!dlg.open) dlg.showModal();
}
async function exportXlsx(btn){
  const old=btn.textContent; btn.disabled=true; btn.textContent="Готовлю файл…";
  try{
    const X=await BM.parse.loadXLSX(), rs=R.rows.filter(r=>r.need>0).sort((a,b)=>b.cost-a.cost);
    const head=["ESS ID","Товар","Бренд","Категория","Матрица","ABC","Продано за "+V.base+" нед., шт (без всплесков)","Убран всплеск, шт","Прогноз в день, шт","Тренд","Сезонность","Поправка","Поставка, дн.","Нужно на период, шт","Страховой, шт","Остаток, шт","В пути, шт","Закупить, шт","Себестоимость за шт, сум","Сумма закупа, сум","Статус","Почему"];
    const aoa=[head,...rs.map(r=>[r.k.startsWith("N:")?"":r.k,r.n,r.b,r.c,r.m,r.abc,r.qB,r.cut||0,+r.dDay.toFixed(3),+r.tr.toFixed(3),+r.se.toFixed(3),+r.man.toFixed(3),r.Li,Math.round(r.fc),Math.round(r.ss),r.q,r.transit,r.need,r.uc?Math.round(r.uc):null,Math.round(r.cost),ST[r.st][0],r.why])];
    const ws=X.utils.aoa_to_sheet(aoa); ws["!cols"]=head.map((h,i)=>({wch:i===1?48:Math.max(9,String(h).length+2)}));
    const info=X.utils.aoa_to_sheet([["Параметры расчёта"],["Продажи",fmtD(R.bFrom)+"–"+fmtD(R.d1)],["Остатки на",fmtD(S.data.meta.stockDate)],["Срок поставки по умолчанию, дн.",V.leadD],["Запас, нед.",V.hor],["Страховой запас, % прогноза",V.ssP],["Убирать разовые всплески",V.clean?"да":"нет"],["Тренд",V.trend?"да":"нет"],["Сезонность",V.season&&R.hasSeason?"да":"нет"],["Фильтр",[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", ")||"все товары"]]);
    const wb=X.utils.book_new(); X.utils.book_append_sheet(wb,ws,"Заказ"); X.utils.book_append_sheet(wb,info,"Параметры"); X.writeFile(wb,"beemarket-zakup-"+R.d1+".xlsx");
  }catch(e){ window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  finally{ btn.disabled=false; btn.textContent=old; }
}
UI.register("purchase",render);
BM.purchase={model,V};
})();
