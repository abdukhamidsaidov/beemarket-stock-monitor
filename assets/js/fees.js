/* BeeMarket Stock Monitor — маржа после комиссий каналов и оплат (раздел «Прибыль») и таблица ставок («Настройки»).
   Ставок в коде нет: репозиторий открытый. Их вносят администратор или аналитик, хранятся они в общих параметрах (S.params.fees).
   Строка ставки: {t:"src"|"pay", k — источник заказа или способ оплаты, cats:[категории ERP] (пусто — все), brs:[бренды] (пусто — все), p — доля, u — сум за штуку,
     v — НДС в комиссии: "in" внутри, "none" не облагается, "top" начисляется сверху,
     b — что в колонке «Сумма»: "full" полная цена, "net" уже без комиссии, from — с какой даты, note}.
   «Разница» в ERP — до комиссии. Комиссия продажи:
     b = "full": Сумма × p + u × шт;
     b = "net":  цена витрины − Сумма, где цена витрины = (Сумма + u × шт) ÷ (1 − p).
   Если ставки нет, маржа после комиссий для этих продаж не показывается. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, {el,$,sum,fmtM,fmtI,fmtP,fmtD,toNum}=BM.H;
const lc=x=>String(x==null?"":x).trim().toLowerCase();
const SRC={uzum_market:"Uzum Market",yandex_market:"Yandex Market",alif_market:"Alif Market",ozon_market:"Ozon",hambi_app:"Хамби",oq_app:"OQ"};
const PAY={alif:"Alif рассрочка",tbc:"TBC рассрочка",card:"Карта",mixed:"Смешанная: наличные и карта",online:"Онлайн Beepul",corp:"Корпоративная карта",receipt:"Оплата при получении",cash:"Наличные",transfer:"Перечисление",other:"Другая оплата"};
/* за наличные и перечисление комиссии по умолчанию нет; остальным оплатам и всем источникам нужна ставка (0 — тоже ставка) */
const FREE=new Set(["cash","transfer"]);
const payKind=p=>{ p=lc(p); return p.startsWith("alif")?"alif":p.startsWith("tbc")?"tbc":/^смешан|^cash_card/.test(p)?"mixed":/^картой|^card/.test(p)?"card":/beepul|онлайн|online/.test(p)?"online":/^корпор|^corporate/.test(p)?"corp":/^налич|^cash/.test(p)?"cash":/^перечисл|^bank_transfer|^legal_entity/.test(p)?"transfer":/получени|upon_receipt/.test(p)?"receipt":"other"; };
const srcName=k=>k?(SRC[k]||k):"Прямая продажа";
const payName=k=>PAY[k]||k;
const VAT=[["in","внутри"],["none","не облагается"],["top","сверху"]], BAS=[["full","полная цена"],["net","уже без комиссии"]];
const okRule=f=>!!(f&&f.k&&f.p!=null&&f.p>=0&&f.p<1&&f.v&&(f.t==="pay"||f.b)&&/^\d{4}-\d{2}-\d{2}$/.test(f.from||""));

/* подбор ставки: сначала строка с брендом, затем с категорией, затем общая; из подходящих по дате — самая поздняя.
   Бренд берётся из строки продажи; если в отчёте он пустой — ищется отдельным словом в названии товара */
const NOBR=new Set(["","(без бренда)"]);
function finder(){
  const R=(S.params.fees||[]).filter(okRule).map(f=>Object.assign({},f,{kk:lc(f.k),cs:new Set((f.cats||[]).map(lc)),bs:(f.brs||[]).map(lc)})), cache=new Map(), anyB=R.some(f=>f.bs.length);
  const words=x=>" "+lc(x).replace(/[^\p{L}\p{N}]+/gu," ").trim()+" ", isB=(f,br,pn)=>f.bs.includes(br)||(NOBR.has(br)&&f.bs.some(b=>words(pn).includes(words(b)))), rank=f=>(f.bs.length?2:0)+(f.cs.size?1:0);
  return (t,k,cat,d,br,pn)=>{ br=lc(br); const id=t+"|"+k+"|"+cat+"|"+d+(anyB?"|"+br+(NOBR.has(br)?"|"+pn:""):""); if(cache.has(id)) return cache.get(id);
    let best=null; for(const f of R){ if(f.t!==t||f.kk!==k||f.from>d||(f.cs.size&&!f.cs.has(lc(cat)))||(f.bs.length&&!isB(f,br,pn))) continue;
      if(!best||rank(f)>rank(best)||(rank(f)===rank(best)&&f.from>best.from)) best=f; }
    cache.set(id,best); return best; };
}
/* комиссия строки продаж в базе, выбранной на сайте */
function feeAmount(f,r){
  const Sg=r.v*BM.vatK(S.basis,"gross",r.d), u=(f.u||0)*r.q, g=f.b==="net"?(Sg+u)/(1-f.p)-Sg:Sg*f.p+u;
  return f.v==="none"?g:g*BM.vatK(f.v==="top"?"net":"gross",S.basis,r.d);
}
/* r → {fee, ok, miss:[что не задано]} */
function calc(find){
  const part=new Set((S.params.fees||[]).filter(okRule).map(f=>f.t+":"+lc(f.k))); // ставка есть, но не для всех категорий
  return r=>{ const o={fee:0,ok:true,miss:[]}, pk=payKind(r.pay);
    if(r.src){ const f=find("src",r.src,r.c,r.d,r.br,r.pn); if(f) o.fee+=feeAmount(f,r); else { o.ok=false; o.miss.push("src:"+r.src+(part.has("src:"+r.src)?"|"+r.c:"")); } }
    const g=find("pay",pk,r.c,r.d,r.br,r.pn); if(g) o.fee+=feeAmount(g,r); else if(!FREE.has(pk)){ o.ok=false; o.miss.push("pay:"+pk); }
    return o; };
}
const missName=m=>{ if(!m.startsWith("src:")) return payName(m.slice(4)); const [k,c]=m.slice(4).split("|"); return srcName(k)+(c?" — "+c.toLowerCase():""); };
function group(rows,keyOf,nameOf){
  const G=new Map();
  for(const r of rows){ const k=keyOf(r); let o=G.get(k); if(!o){ o={k,name:nameOf(k,r),q:0,rev:0,mar:0,fee:0,revOk:0,marOk:0,miss:new Map()}; G.set(k,o); }
    o.q+=r.q; o.rev+=r.v; o.mar+=r.mar; if(r.F.ok){ o.fee+=r.F.fee; o.revOk+=r.v; o.marOk+=r.mar; } else r.F.miss.forEach(m=>o.miss.set(m,(o.miss.get(m)||0)+r.v)); }
  const a=[...G.values()]; a.forEach(o=>{ o.cover=o.rev>0?o.revOk/o.rev:0; o.net=o.revOk>0?o.marOk-o.fee:null; o.netP=o.revOk>0?o.net/o.revOk:null; o.marP=o.rev>0?o.mar/o.rev:null; o.full=o.cover>0.9995; });
  return a.sort((x,y)=>y.rev-x.rev);
}
/* продажи с маржой ERP за период, у каждой — комиссия */
function rowsFor(from,to){ const c=calc(finder()); return SL.base().rows.filter(r=>r.mrev>0&&(!from||r.d>=from)&&(!to||r.d<=to)).map(r=>Object.assign({},r,{F:c(r)})); }

/* ---------- проверка по самой выгрузке: сколько площадка уже удержала из «Суммы» ----------
   Тот же товар в тот же месяц продавался и напрямую. «Сумма − Разница» у прямой продажи — себестоимость, у площадки она меньше ровно
   на удержание, если «Разница» посчитана от цены витрины, а «Сумма» пришла уже без комиссии. */
const med=a=>{ const x=a.slice().sort((p,q)=>p-q), m=x.length>>1; return x.length%2?x[m]:(x[m-1]+x[m])/2; };
function withheld(rows,src){
  const D=new Map(), all=SL.base().rows;
  for(const r of all){ if(!(r.mrev>0)||!(r.q>0)||(r.src&&r.src!=="hambi_app"&&r.src!=="oq_app")) continue; const k=r.s+"|"+r.m; (D.get(k)||D.set(k,[]).get(k)).push((r.v-r.mar)/r.q); }
  const o={q:0,shelf:0,fee:0,model:0,qAll:0};
  for(const r of rows){ if(r.src!==src||!(r.q>0)) continue; o.qAll+=r.q; const c=D.get(r.s+"|"+r.m); if(!c) continue;
    const f=med(c)-(r.v-r.mar)/r.q, sh=r.v/r.q+f; if(!(f>=-1)||f/sh>0.45) continue;
    o.q+=r.q; o.fee+=Math.max(0,f)*r.q; o.shelf+=sh*r.q; }
  o.p=o.shelf>0?o.fee/o.shelf:null; return o;
}

/* ================= страница «После комиссий» ================= */
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id});
const box=(kind,text)=>el("div",{class:"msg "+kind+" mg-alert",role:"status",text});
const marC=(td,v)=>{ td.textContent=fmtM(v); if(v<0) td.classList.add("down"); };
const cols=lab=>[{key:"name",label:lab,l:1},{key:"q",label:"Шт",n:1,f:fmtI},{key:"rev",label:"Выручка, млн",n:1,f:fmtM},{key:"mar",label:"Маржа до комиссий, млн",n:1,render:marC},{key:"marP",label:"до комиссий, %",n:1,f:fmtP},
  {key:"cover",label:"Ставки известны",n:1,render:(td,v)=>{ td.textContent=v>0.9995?"все":v>0?fmtP(v)+" выручки":"нет"; if(v<=0.9995) td.classList.add("muted"); }},
  {key:"fee",label:"Комиссии, млн",n:1,render:(td,v,r)=>{ td.textContent=r.net==null?"—":fmtM(v); }},
  {key:"net",label:"Маржа после комиссий, млн",n:1,cls:"strong",render:(td,v,r)=>{ if(v==null){ td.textContent="нет ставки"; td.classList.add("muted"); return; } marC(td,v); if(!r.full) td.append(el("small",{class:"muted",text:" по известным"})); }},
  {key:"netP",label:"после, %",n:1,render:(td,v)=>{ td.textContent=v==null?"—":(v<0?"−":"")+fmtP(Math.abs(v)); if(v<0) td.classList.add("down"); }},
  {key:"miss",label:"Не хватает ставок",l:1,cls:"note-cell",get:r=>[...r.miss].sort((a,b)=>b[1]-a[1]).map(x=>missName(x[0])).join(", ")}];
let last=null;
function render(){
  const host=$("netBody"); if(!host) return; host.textContent="";
  if(!BM.can("pnl")){ host.append(box("info","Маржа после комиссий доступна администратору и аналитикам.")); return; }
  const M=BM.compute(), R=rowsFor(M.dFrom,M.dTo); last={M,R};
  if(!R.length){ host.append(el("div",{class:"empty",text:"Нет продаж с колонкой «Разница» за выбранный период."})); return; }
  const T=group(R,()=>"*",()=>"Итого")[0], miss=[...T.miss].sort((a,b)=>b[1]-a[1]);
  const k=el("div",{class:"grid kpis",id:"kpiNet"}); if(T.full) k.dataset.eq="1"; host.append(el("p",{class:"small muted",text:"Продажи "+fmtD(M.dFrom)+"–"+fmtD(M.dTo)+" · суммы "+BM.basisTxt()+" · без отмен, списаний и строк с суммой 0"}),k);
  const hasR=(S.params.fees||[]).some(okRule);
  UI.tiles("kpiNet",[
    {lab:"Маржа до комиссий",val:fmtM(T.mar),u:"млн",sub:fmtP(T.marP)+" выручки · колонка «Разница»"},
    {lab:"Комиссии по известным ставкам",val:hasR?fmtM(T.fee):"—",u:hasR?"млн":"",sub:"площадки, логистика, оплата"},
    {lab:T.full?"Маржа после комиссий":"После комиссий, по известным",val:T.net==null?"—":fmtM(T.net),u:T.net==null?"":"млн",cls:T.net==null?"":T.net<0?"bad attn":"attn",sub:T.net==null?"ставки не заданы":fmtP(T.netP)+" выручки"+(T.full?"":" · это "+fmtP(T.cover)+" всех продаж")},
    {lab:"Продажи без ставок",val:fmtM(T.rev-T.revOk),u:"млн",cls:T.full?"ok":"warn",sub:miss.length?miss.slice(0,3).map(x=>missName(x[0])).join(", ")+(miss.length>3?" и ещё "+(miss.length-3):""):"все ставки заданы"}
  ]);
  if(!T.full){ const b=box("warn","Итог по компании пока неполный: нет ставок для "+miss.map(x=>missName(x[0])+" ("+fmtM(x[1])+" млн)").join(", ")+". Если комиссии нет, поставьте 0. ");
    const x=el("button",{type:"button",class:"btn ghost",text:"Открыть ставки"}); x.onclick=()=>{ UI.selectTab("settings:params"); const f=$("feesBox"); if(f) f.scrollIntoView({behavior:"smooth"}); }; b.append(x); host.append(b); }
  // сверка с выгрузкой
  [...new Set(R.map(r=>r.src).filter(s=>s&&s!=="hambi_app"&&s!=="oq_app"))].forEach(s=>{ const w=withheld(R,s); if(w.q<10||!(w.p>0.01)) return;
    const f=(S.params.fees||[]).filter(okRule).filter(x=>x.t==="src"&&lc(x.k)===s&&x.from<=M.dTo), full=f.some(x=>x.b==="full");
    host.append(box(full?"warn":"info",srcName(s)+": в выгрузке ERP «Сумма» уже меньше цены на витрине в среднем на "+fmtP(w.p)+" (проверено на "+fmtI(w.q)+" из "+fmtI(w.qAll)+" шт, которые в том же месяце продавались и напрямую). «Разница» при этом до комиссии."+(full?" В ставках выбрано «полная цена»: поменяйте на «уже без комиссии», иначе комиссия посчитана неверно.":""))); });
  const chT=group(R,r=>r.ch,k=>k), srT=group(R,r=>r.src,k=>srcName(k)), pyT=group(R,r=>payKind(r.pay),k=>payName(k));
  const MORE=["q","marP","cover",...(T.full?["miss"]:[])], foot=a=>({q:sum(a,x=>x.q),rev:sum(a,x=>x.rev),mar:fmtM(sum(a,x=>x.mar)),fee:fmtM(sum(a,x=>x.fee)),net:T.net==null?"":fmtM(T.net)+(T.full?"":" по известным")});
  const bar=el("div",{class:"tblhead"}); bar.append(h2("По каналам")); if(BM.can("export")){ const xb=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); xb.onclick=()=>exportXlsx(xb); bar.append(xb); }
  host.append(bar,tbox("netCh")); UI.table("netCh",cols("Канал"),chT,{sort:"rev",more:MORE,foot:foot(chT)});
  host.append(h2("По источнику заказа"),tbox("netSrc")); UI.table("netSrc",cols("Источник"),srT,{sort:"rev",more:MORE,foot:foot(srT)});
  host.append(h2("По способу оплаты"),tbox("netPay")); UI.table("netPay",cols("Оплата"),pyT,{sort:"rev",more:MORE,foot:foot(pyT)});
  const mp=R.filter(r=>r.ch==="Marketplace"), ct=group(mp,r=>r.src+"|"+r.c,(k,r)=>srcName(r.src)+" · "+r.c);
  if(ct.length){ host.append(h2("Маркетплейсы по категориям"),tbox("netCat")); UI.table("netCat",cols("Площадка и категория"),ct,{sort:"rev",more:MORE}); }
  const sk=skuLoss(R); const hm=h2("Товары, которые после комиссии продаются в минус","Только продажи, где известны все ставки; до 50 позиций"); hm.dataset.solo="1"; host.append(hm,tbox("netSku"));
  UI.table("netSku",[{key:"name",label:"Товар и источник",l:1,cls:"name"},...cols("").slice(1,5),{key:"fee",label:"Комиссии, млн",n:1,f:fmtM},{key:"net",label:"После комиссий, млн",n:1,cls:"strong",render:marC},{key:"netP",label:"после, %",n:1,render:(td,v)=>{ td.textContent="−"+fmtP(Math.abs(v)); td.classList.add("down"); }}],sk,{sort:"net",dir:1,limit:50,empty:T.revOk>0?"Таких товаров нет":"Появится, когда будут заданы ставки"});
  const det=el("details",{class:"method"}); det.append(el("summary",{text:"Как считается маржа после комиссий"}));
  ["Маржа до комиссий — колонка «Разница» из ERP. Из неё вычитаются комиссия источника заказа и комиссия способа оплаты по таблице ставок из «Настроек», каждая по дате продажи.",
   "«Сумма» = полная цена: комиссия = Сумма с НДС × ставка + сумма за штуку. «Сумма» уже без комиссии: сначала восстанавливается цена витрины = (Сумма + сумма за штуку) ÷ (1 − ставка), комиссия — разница между витриной и «Суммой».",
   "НДС: ставка применяется к цене с НДС. «Внутри» — из комиссии при показе без НДС вычитается НДС. «Не облагается» — комиссия одинакова в обоих режимах. «Сверху» — НДС добавляется к ставке.",
   "За наличные и перечисление комиссии нет, если не добавить для них ставку. Всем остальным оплатам и источникам ставка нужна: 0 — это тоже ставка.",
   "Не учтены: возвраты, реклама на площадках, штрафы, бонусы поставщиков, зарплата и аренда."].forEach(t=>det.append(el("p",{class:"small",text:t})));
  host.append(det);
}
const skuLoss=R=>group(R.filter(r=>r.F.ok&&r.F.fee>0),r=>r.s+"|"+r.src,(k,r)=>r.pn+" · "+srcName(r.src)).filter(o=>o.net<0).sort((a,b)=>a.net-b.net);
async function exportXlsx(btn){
  const old=btn.textContent; btn.disabled=true; btn.textContent="Готовлю файл…";
  try{ const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(), {M,R}=last, r0=v=>v==null?null:Math.round(v), p4=v=>v==null?null:+v.toFixed(4), b=BM.basisTxt();
    const add=(n,a)=>{ const h=["Разрез","Шт","Выручка, сум "+b,"Маржа до комиссий, сум "+b,"до комиссий, %","Доля выручки с известными ставками","Комиссии по известным, сум "+b,"Маржа после комиссий по известным, сум "+b,"после, %","Не хватает ставок"];
      const ws=X.utils.aoa_to_sheet([h,...a.map(o=>[o.name,o.q,r0(o.rev),r0(o.mar),p4(o.marP),p4(o.cover),o.net==null?null:r0(o.fee),r0(o.net),p4(o.netP),[...o.miss.keys()].map(missName).join(", ")])]); ws["!cols"]=h.map((x,i)=>({wch:i?18:46})); X.utils.book_append_sheet(wb,ws,n); };
    add("Каналы",group(R,r=>r.ch,k=>k)); add("Источники",group(R,r=>r.src,k=>srcName(k))); add("Оплаты",group(R,r=>payKind(r.pay),k=>payName(k)));
    add("Площадки по категориям",group(R.filter(r=>r.ch==="Marketplace"),r=>r.src+"|"+r.c,(k,r)=>srcName(r.src)+" · "+r.c)); add("Товары в минус",skuLoss(R));
    X.utils.book_append_sheet(wb,feeSheet(X),"Ставки"); X.writeFile(wb,"beemarket-posle-komissiy-"+M.dTo+BM.fileBasis()+".xlsx");
  }catch(e){ window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  finally{ btn.disabled=false; btn.textContent=old; }
}

/* ================= таблица ставок ================= */
const HEAD=["Что","Категории","Бренды","Комиссия, %","Сум за штуку","НДС в комиссии","«Сумма» в ERP","Действует с","Примечание"];
const nameOfRule=f=>f.t==="src"?srcName(f.k):payName(f.k);
function keyOfName(n){ const x=lc(n); for(const k in SRC) if(lc(SRC[k])===x||k===x) return ["src",k]; for(const k in PAY) if(lc(PAY[k])===x||k===x) return ["pay",k]; return null; }
const codeOf=(L,t)=>{ const x=lc(t), o=L.find(a=>lc(a[1])===x||a[0]===x); return o?o[0]:""; }, textOf=(L,c)=>{ const o=L.find(a=>a[0]===c); return o?o[1]:""; };
const pctS=p=>p==null?"":String(+(p*100).toFixed(4)).replace(".",",");
function feeSheet(X){ const ws=X.utils.aoa_to_sheet([HEAD,...(S.params.fees||[]).map(f=>[nameOfRule(f),(f.cats||[]).join("; "),(f.brs||[]).join("; "),f.p==null?null:+(f.p*100).toFixed(4),f.u||0,textOf(VAT,f.v),f.t==="src"?textOf(BAS,f.b):"",f.from||"",f.note||""])]); ws["!cols"]=[26,60,18,13,14,17,18,13,60].map(w=>({wch:w})); return ws; }
function parseFees(aoa){
  const hi=aoa.findIndex(r=>r&&r.some(c=>lc(c)==="что")); if(hi<0) throw new Error("не найдена колонка «Что»");
  const H=aoa[hi].map(lc), at=h=>H.indexOf(lc(h)), out=[], bad=[];
  if(at("Комиссия, %")<0) throw new Error("не найдена колонка «Комиссия, %»");
  aoa.slice(hi+1).forEach((r,i)=>{ if(!r||r[at("Что")]==null||String(r[at("Что")]).trim()==="") return; const g=h=>at(h)<0?null:r[at(h)], k=keyOfName(g("Что")); if(!k){ bad.push(String(g("Что"))); return; }
    const p=toNum(g("Комиссия, %")); let d=g("Действует с"); if(typeof d==="number") d=new Date(Date.UTC(1899,11,30)+d*864e5).toISOString().slice(0,10); d=String(d||"").trim(); const m=d.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); if(m) d=m[3]+"-"+m[2]+"-"+m[1];
    out.push({t:k[0],k:k[1],cats:String(g("Категории")||"").split(";").map(s=>s.trim()).filter(s=>s&&lc(s)!=="все"),brs:String(g("Бренды")||"").split(";").map(s=>s.trim()).filter(s=>s&&lc(s)!=="все"),p:p==null?null:p/100,u:toNum(g("Сум за штуку"))||0,v:codeOf(VAT,g("НДС в комиссии")),b:k[0]==="src"?codeOf(BAS,g("«Сумма» в ERP")):"full",from:d.slice(0,10),note:String(g("Примечание")||"").slice(0,200)}); });
  return {out,bad};
}
let draft=null, draftSig="", feeMsg=null;
function editor(){
  const host=$("feesBox"); if(!host) return; host.textContent=""; if(!BM.can("pnl")) return;
  const edit=BM.can("params"); if(draft&&JSON.stringify(draft)===draftSig) draft=null; // правок не было — берём свежие ставки
  if(!draft){ draft=JSON.parse(JSON.stringify(S.params.fees||[])); draftSig=JSON.stringify(draft); }
  host.append(h2("Комиссии каналов и оплат"),el("p",{class:"small muted",text:"Нужны для страницы «Прибыль» → «После комиссий». Видят администратор и аналитик. Категории и бренды — названия из ERP через точку с запятой; пусто — все. Строка с брендом важнее строки без бренда: так задаётся, например, отдельная ставка для Apple. Если условия меняются, добавьте новую строку с датой, старую не правьте."}));
  if(feeMsg){ host.append(box(feeMsg[0],feeMsg[1])); feeMsg=null; }
  const known=new Set(S.data?S.data.skus.map(s=>lc(s[3])):[]), knownB=new Set(S.data?[...S.data.skus.map(s=>lc(s[2])),...((S.data.lists||{}).br||[]).map(lc)]:[]);
  if(draft.length){
    const tb=el("div",{class:"tablebox fee-tab"}), t=el("table"), hd=el("thead"), hr=el("tr"); [...HEAD,""].forEach((h,i)=>hr.append(el("th",{class:i===3||i===4?"n":"l",text:h}))); hd.append(hr); t.append(hd); const body=el("tbody");
    draft.forEach((f,i)=>{ const tr=el("tr"), td=x=>{ const d=el("td",{class:"l"}); d.append(x); tr.append(d); return d; };
      const mk=(tag,o)=>{ const e=el(tag,o||{}); e.disabled=!edit; return e; }, lab=t=>t+" — строка "+(i+1);
      const s=mk("select",{"aria-label":lab("Что")}); [["src",SRC,"Источник заказа"],["pay",PAY,"Способ оплаты"]].forEach(([tt,L,n])=>{ const g=el("optgroup",{label:n}); Object.keys(L).forEach(k=>g.append(el("option",{value:tt+":"+k,text:L[k]}))); if(f.t===tt&&!L[f.k]) g.append(el("option",{value:tt+":"+f.k,text:f.k})); s.append(g); });
      s.value=f.t+":"+f.k; s.onchange=()=>{ const v=s.value; f.t=v.slice(0,3); f.k=v.slice(4); if(f.t==="pay") f.b="full"; editor(); }; td(s);
      const c=mk("textarea",{rows:"2","aria-label":lab("Категории"),placeholder:"все"}); c.value=(f.cats||[]).join("; "); c.onchange=()=>{ f.cats=c.value.split(";").map(x=>x.trim()).filter(x=>x&&lc(x)!=="все"); editor(); }; const cd=td(c);
      const un=(f.cats||[]).filter(x=>known.size&&!known.has(lc(x))); if(un.length) cd.append(el("div",{class:"small muted",text:"нет в данных: "+un.join("; ")}));
      const bi=mk("input",{type:"text","aria-label":lab("Бренды"),placeholder:"все"}); bi.value=(f.brs||[]).join("; "); bi.onchange=()=>{ f.brs=bi.value.split(";").map(x=>x.trim()).filter(x=>x&&lc(x)!=="все"); editor(); }; const bd=td(bi);
      const ub=(f.brs||[]).filter(x=>knownB.size&&!knownB.has(lc(x))); if(ub.length) bd.append(el("div",{class:"small muted",text:"нет в данных: "+ub.join("; ")}));
      const num=(val,set,l)=>{ const n=mk("input",{type:"text",inputmode:"decimal",class:"pu-in","aria-label":lab(l)}); n.value=val; n.onchange=()=>set(toNum(n.value)); td(n); };
      num(pctS(f.p),v=>{ f.p=v!=null&&v>=0&&v<100?v/100:null; editor(); },"Комиссия, %"); num(f.u?String(f.u):"",v=>{ f.u=v>0?v:0; },"Сум за штуку");
      const pick=(L,val,set,l,off)=>{ const x=mk("select",{"aria-label":lab(l)}); [["","выберите"],...L].forEach(([a,b])=>x.append(el("option",{value:a,text:b}))); x.value=val||""; x.onchange=()=>{ set(x.value); editor(); }; if(off) x.hidden=true; td(x); };
      pick(VAT,f.v,v=>f.v=v,"НДС в комиссии"); pick(BAS,f.b,v=>f.b=v,"«Сумма» в ERP",f.t==="pay");
      const d=mk("input",{type:"date","aria-label":lab("Действует с")}); d.value=f.from||""; d.onchange=()=>{ f.from=d.value; editor(); }; td(d);
      const n=mk("input",{type:"text",maxlength:"200","aria-label":lab("Примечание")}); n.value=f.note||""; n.onchange=()=>{ f.note=n.value.trim(); }; const nd=td(n);
      if(!okRule(f)) nd.append(el("span",{class:"tag warn",text:"заполните строку, пока не считается"})); else if(/провер/i.test(f.note||"")) nd.append(el("span",{class:"tag warn",text:"проверить"}));
      const x=mk("button",{type:"button",class:"linkbtn bad",text:"Удалить"}); x.onclick=()=>{ draft.splice(i,1); editor(); }; td(x); body.append(tr); });
    t.append(body); tb.append(t); host.append(tb);
  } else host.append(el("div",{class:"empty",text:"Ставок пока нет. Загрузите файл со ставками или добавьте строку."}));
  // чего не хватает в продажах последних 30 дней
  if(S.data){ const B=SL.base(), d0=B.d1?new Date(Date.parse(B.d1+"T00:00:00Z")-29*864e5).toISOString().slice(0,10):"", T=group(rowsFor(d0,B.d1),()=>"*",()=>"")[0];
    if(T&&T.miss.size) host.append(el("p",{class:"small",text:"Без ставок за последние 30 дней продаж: "+[...T.miss].sort((a,b)=>b[1]-a[1]).map(x=>missName(x[0])+" — "+fmtM(x[1])+" млн").join(", ")+". Источник может быть в списке, если ставка задана не для всех его категорий."})); }
  if(!edit) return;
  const bar=el("div",{class:"toolbar mt12"}), add=el("button",{type:"button",class:"btn ghost",text:"Добавить строку"}), save=el("button",{type:"button",class:"btn",text:BM.cloud&&BM.cloud.enabled?"Сохранить ставки для всех":"Сохранить ставки"});
  add.onclick=()=>{ draft.push({t:"pay",k:"card",cats:[],brs:[],p:null,u:0,v:"",b:"full",from:SL.base&&S.data?SL.base().d1.slice(0,8)+"01":"",note:""}); editor(); };
  save.onclick=async()=>{ S.params.fees=JSON.parse(JSON.stringify(draft)); save.disabled=true; const ok=await UI.saveParams(save); save.disabled=false; if(ok){ const n=draft.filter(f=>!okRule(f)).length; feeMsg=["ok","Ставки сохранены: "+(draft.length-n)+(n?". Не заполнены и не считаются: "+n:"")+"."]; draft=null; editor(); } };
  const fi=el("input",{type:"file",id:"feeFile",accept:".xlsx,.xls,.csv",class:"sr-only"}), fl=el("label",{class:"btn ghost",for:"feeFile",text:"Загрузить ставки (Excel)"}), dl=el("button",{type:"button",class:"btn ghost",text:"Скачать ставки (Excel)"});
  fi.onchange=async()=>{ const f=fi.files[0]; fi.value=""; if(!f) return; try{ const X=await BM.parse.loadXLSX(), wb=X.read(await f.arrayBuffer(),{type:"array"}), P=parseFees(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null}));
      if(!P.out.length) throw new Error("в файле нет строк со ставками"); draft=P.out; feeMsg=["info","Ставки прочитаны из файла, строк: "+P.out.length+". Проверьте их и нажмите «Сохранить»."+(P.bad.length?" Не узнал и пропустил: "+P.bad.join(", ")+".":"")]; }catch(e){ feeMsg=["err","Не удалось прочитать ставки: "+(e&&e.message||e)]; } editor(); };
  dl.onclick=async()=>{ const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(); X.utils.book_append_sheet(wb,feeSheet(X),"Ставки"); X.writeFile(wb,"beemarket-stavki.xlsx"); };
  bar.append(save,add,fi,fl,dl); host.append(bar);
}
UI.register("net",render);
UI.register("settings",editor);
BM.fees={rowsFor,group,finder,calc,withheld,payKind,srcName,payName,missName,okRule,parseFees,editor,setDraft:d=>{ draft=d; }};
})();
