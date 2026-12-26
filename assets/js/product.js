/* BeeMarket Stock Monitor — продуктовая аналитика по номеру заказа:
   чек и допродажа, опт и розница, концентрация, филиалы и продавцы, год к году, маржа по каналам, наличие и старт новинок.
   Чек = уникальный номер заказа ERP. Опт = заказ, в котором всего S.params.bulk штук и больше.
   Допродажа = доля заказов со смартфоном, в которых есть и товар другой категории. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, MG=BM.mgmt, {el,$,sum,fmtM,fmtI,fmtP,fmt1,fmtD,toNum}=BM.H;
const DAY=864e5, tms=d=>Date.parse(d+"T00:00:00Z"), iso=t=>new Date(t).toISOString().slice(0,10);
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id}), p=t=>el("p",{class:"small muted",text:t}), money=()=>BM.can("margin");
const msg=(k,t)=>el("div",{class:"msg "+k+" mg-alert",text:t}), cap=s=>s[0].toUpperCase()+s.slice(1);
const PHONE=c=>c==="Смартфоны", f2=v=>v==null||!isFinite(v)?"—":v.toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:2});
const sp=MG.sp, dcell=(td,v)=>{ td.textContent=sp(v); if(v) td.classList.add(v>0?"up":"down"); };
function seg(label,opts,get,set){ const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label})); const g=el("div",{class:"chips",role:"group","aria-label":label||"Вид"});
  opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t}); b.onclick=()=>{ set(k); UI.rerender(); }; g.append(b); }); w.append(g); return w; }
function tiles(host,id,L){ host.append(el("div",{class:"grid kpis",id})); UI.tiles(id,L.filter(Boolean)); }
function card(host,title,note,id){ const c=el("div",{class:"card chartcard mt12"}); c.append(el("h3",{text:title})); if(note) c.append(el("p",{class:"note",text:note})); const b=el("div",{class:"chartbox"}); b.append(el("canvas",{id,role:"img","aria-label":title})); c.append(b); host.append(c); }
const start=id=>{ const h=$(id); h.textContent=""; return h; };
const none=(host,t)=>host.append(el("div",{class:"empty",text:t||"Нет продаж для выбранных фильтров."}));

/* строки продаж за период шапки; all=true — без фильтров категории и бренда (иначе заказ распадётся на части) */
function rows(all,from,to){
  const M=UI.model(), f=S.filt; let B;
  if(all&&(f.cat||f.brand)){ S.filt=Object.assign({},f,{cat:"",brand:""}); try{ B=SL.base(); } finally{ S.filt=f; } SL.base(); } else B=SL.base();
  const a=from||(M&&M.dFrom)||B.d0, b=to||(M&&M.dTo)||B.d1; let R=B.rows.filter(r=>r.d>=a&&r.d<=b); if(f.chan) R=R.filter(r=>BM.isOnline(S.data.branches[r.bi])===(f.chan==="Online")); return {R,from:a,to:b,B};
}
const perTxt=x=>fmtD(x.from)+"–"+fmtD(x.to)+" · суммы "+BM.basisTxt();
/* заказы: по одному объекту на номер */
function orders(R){
  const m=new Map(); for(const r of R){ if(!r.o) continue; let o=m.get(r.o); if(!o){ o={o:r.o,d:r.d,bi:r.bi,ch:r.ch,pay:r.pay,sl:r.sl,q:0,v:0,mar:0,mrev:0,ph:false,oth:false,cats:new Set(),names:[],w:r.w,n:0}; m.set(r.o,o); }
    o.q+=r.q; o.v+=r.v; o.mar+=r.mar; o.mrev+=r.mrev; o.n++; if(PHONE(r.c)) o.ph=true; else { o.oth=true; o.cats.add(r.c); } if(o.names.length<3&&!o.names.includes(r.pn)) o.names.push(r.pn); }
  return [...m.values()];
}
const stat=O=>{ const q=sum(O,o=>o.q), v=sum(O,o=>o.v), ph=O.filter(o=>o.ph), mr=sum(O,o=>o.mrev); return {n:O.length,q,v,chk:O.length?v/O.length:null,ipc:O.length?q/O.length:null,ph:ph.length,at:ph.length?ph.filter(o=>o.oth).length/ph.length:null,atN:ph.filter(o=>o.oth).length,mar:sum(O,o=>o.mar),marP:mr>0?sum(O,o=>o.mar)/mr:null}; };
const group=(O,key)=>{ const m=new Map(); O.forEach(o=>{ const k=key(o); if(k==null) return; if(!m.has(k)) m.set(k,[]); m.get(k).push(o); }); return [...m].map(([k,L])=>Object.assign({k},stat(L))); };
const noOrd=host=>host.append(msg("info","В этом снимке нет номеров заказов, поэтому чек и допродажу посчитать нельзя. Загрузите «Отчёт по продажам» заново: номер заказа в нём есть, раньше сайт его отбрасывал."));
/* сколько выручки периода без номера заказа (история из старых загрузок) */
function ordNote(host,R){ const v=sum(R,r=>r.v), x=sum(R.filter(r=>!r.o),r=>r.v); if(x>v*0.005) host.append(msg("warn","У "+fmtP(x/v)+" выручки периода нет номера заказа: эти дни загружены в старой версии сайта. В чек и допродажу они не входят. Загрузите отчёт за эти даты ещё раз.")); }

/* ================= Чек и опт ================= */
let bkView="check";
function basket(){
  const host=start("bkBody"), X=rows(true), O=orders(X.R); if(!X.R.length) return none(host); if(!O.length) return noOrd(host);
  const bulk=S.params.bulk, ret=O.filter(o=>o.q<bulk), opt=O.filter(o=>o.q>=bulk), T=stat(O), r=stat(ret), w=stat(opt), q=sum(X.R,x=>x.q);
  host.append(seg("",[["check","Чек и допродажа"],["opt","Опт и розница"],["conc","Концентрация"]],()=>bkView,v=>bkView=v),p(perTxt(X)+(S.filt.cat||S.filt.brand?" · фильтры категории и бренда здесь не действуют: заказ считается целиком":""))); ordNote(host,X.R);
  if(bkView==="check"){
    tiles(host,"kpiBk",[{lab:"Чеков",val:fmtI(T.n),sub:fmtI(T.q)+" шт"},{lab:"Средний чек",val:MG.mln(T.chk),u:"млн",cls:"attn",sub:"в рознице "+MG.mln(r.chk)+" млн"},{lab:"Товаров в чеке",val:f2(T.ipc),sub:"в рознице "+f2(r.ipc)},
      {lab:"Средняя цена товара",val:MG.mln(T.v/T.q),u:"млн",sub:"выручка ÷ штуки"},{lab:"Телефоны с допродажей",val:fmtP(T.at),cls:T.at!=null&&T.at<0.1?"warn attn":"attn",sub:fmtI(T.atN)+" из "+fmtI(T.ph)+" заказов со смартфоном"}]);
    if(T.ph){ const extra=0.1*T.ph-T.atN; if(extra>0){ const acc=X.R.filter(x=>!PHONE(x.c)), ap=acc.length?sum(acc,x=>x.v)/sum(acc,x=>x.q):0; host.append(msg("info","Если к каждому десятому смартфону добавлять ещё один товар, получится плюс "+fmtI(extra)+" продаж за период"+(ap?", около "+MG.mln(extra*ap)+" млн по нынешней средней цене прочих товаров":"")+". Это ориентир, а не прогноз. Если аксессуар пробивают отдельным заказом, настоящая доля выше.")); } }
    const wk=new Map(SL.base().weeks.map(x=>[x.k,x])), W=group(O,o=>o.w).sort((a,b)=>a.k<b.k?-1:1), pal=UI.PAL();
    if(W.length>1){ card(host,"Чеки и средний чек по неделям","столбцы — число чеков; линия — средний чек, млн сум","chBk");
      UI.chart("chBk",{type:"bar",data:{labels:W.map(x=>"нед. "+(wk.get(x.k)||{n:x.k}).n),datasets:[{label:"Чеков",data:W.map(x=>x.n),backgroundColor:pal.c1,borderRadius:3,yAxisID:"y",order:2,maxBarThickness:46},{type:"line",label:"Средний чек, млн",data:W.map(x=>+(x.chk/1e6).toFixed(2)),borderColor:pal.c2,backgroundColor:pal.c2,yAxisID:"y1",tension:.2,pointRadius:3,order:1,topLabel:true}]},options:{interaction:{mode:"index",intersect:false},scales:Object.assign({x:{grid:{display:false}}},UI.overBars(W.map(x=>x.n),W.map(x=>x.chk/1e6)))}}); }
    const cols=k=>[{key:"k",label:k,l:1},{key:"n",label:"Чеков",n:1,f:fmtI},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"chk",label:"Средний чек, млн",n:1,f:MG.mln},{key:"ipc",label:"Товаров в чеке",n:1,f:f2},{key:"ph",label:"Заказов со смартфоном",n:1,f:fmtI},{key:"at",label:"С допродажей",n:1,f:fmtP}];
    const foot={n:T.n,v:T.v,chk:MG.mln(T.chk),ipc:f2(T.ipc),ph:T.ph,at:fmtP(T.at)};
    host.append(h2("По каналам"),tbox("bkCh")); UI.table("bkCh",cols("Канал"),group(O,o=>o.ch),{sort:"v",foot});
    host.append(h2("По филиалам"),tbox("bkBr")); UI.table("bkBr",cols("Филиал"),group(O,o=>S.data.branches[o.bi]),{sort:"v",foot,limit:30});
    const cat=new Map(); O.filter(o=>o.ph&&o.oth).forEach(o=>o.cats.forEach(c=>cat.set(c,(cat.get(c)||0)+1)));
    host.append(h2("Что берут вместе со смартфоном"),tbox("bkCat")); UI.table("bkCat",[{key:"k",label:"Категория",l:1},{key:"n",label:"Заказов",n:1,f:fmtI},{key:"s",label:"Доля заказов со смартфоном",n:1,get:x=>x.n/T.ph,f:fmtP}],[...cat].map(([k,n])=>({k,n})),{sort:"n",limit:20,empty:"За период смартфоны продавались без других товаров в том же заказе"});
  } else if(bkView==="opt"){
    const top=O.slice().sort((a,b)=>b.v-a.v).slice(0,10), tv=sum(top,o=>o.v);
    tiles(host,"kpiBk",[{lab:"Розница",val:fmtM(r.v),u:"млн",sub:fmtI(r.n)+" чеков, средний "+MG.mln(r.chk)+" млн",cls:"attn"},{lab:"Опт: от "+bulk+" шт в заказе",val:fmtM(w.v),u:"млн",sub:fmtI(w.n)+" заказов · "+fmtP(w.v/(T.v||1))+" выручки"},
      {lab:"10 крупнейших заказов",val:fmtP(tv/(T.v||1)),sub:fmtM(tv)+" млн выручки"},money()&&{lab:"Маржа: розница и опт",val:fmtP(r.marP),sub:"опт "+fmtP(w.marP)+", до комиссий"}]);
    host.append(p("Опт показан отдельно, чтобы не планировать розницу и закуп по разовым сделкам. Порог в штуках меняется в «Настройках»."));
    host.append(h2("По каналам"),tbox("bkO")); const g=new Map(); O.forEach(o=>{ const x=g.get(o.ch)||{k:o.ch,r:0,w:0,rn:0,wn:0}; if(o.q>=bulk){ x.w+=o.v; x.wn++; } else { x.r+=o.v; x.rn++; } g.set(o.ch,x); });
    UI.table("bkO",[{key:"k",label:"Канал",l:1},{key:"r",label:"Розница, млн",n:1,f:fmtM},{key:"rn",label:"Чеков",n:1,f:fmtI},{key:"w",label:"Опт, млн",n:1,f:fmtM},{key:"wn",label:"Заказов",n:1,f:fmtI},{key:"s",label:"Доля опта",n:1,get:x=>x.w/((x.r+x.w)||1),f:fmtP}],[...g.values()],{sort:"w",foot:{r:r.v,rn:r.n,w:w.v,wn:w.n,s:fmtP(w.v/(T.v||1))}});
    host.append(h2("Самые крупные заказы"),tbox("bkTop"));
    UI.table("bkTop",[{key:"d",label:"Дата",l:1,f:fmtD},{key:"o",label:"Заказ",l:1,get:o=>String(o.o)},{key:"br",label:"Филиал",l:1,get:o=>S.data.branches[o.bi]},{key:"nm",label:"Что купили",l:1,cls:"name",get:o=>o.names.join("; ")+(o.names.length<3?"":" и другие")},{key:"q",label:"Шт",n:1,f:fmtI},{key:"v",label:"Сумма, млн",n:1,f:fmtM},...(money()?[{key:"marP",label:"Маржа, %",n:1,get:o=>o.mrev>0?o.mar/o.mrev:null,render:(td,v)=>{ td.textContent=fmtP(v); if(v<0) td.classList.add("down"); }}]:[]),{key:"pay",label:"Оплата",l:1,get:o=>S.data.lists.pay.find(x=>x.toLowerCase()===o.pay)||o.pay}],opt.length?opt:top,{sort:"v",more:["pay"]});
  } else {
    const V=sum(X.R,r=>r.v), G=(key,lab)=>{ const m=new Map(); X.R.forEach(r=>{ const k=key(r), o=m.get(k)||{k,v:0,q:0,mar:0,mrev:0}; o.v+=r.v; o.q+=r.q; o.mar+=r.mar; o.mrev+=r.mrev; m.set(k,o); }); const L=[...m.values()].sort((a,b)=>b.v-a.v); let c=0; L.forEach(o=>{ c+=o.v; o.s=o.v/V; o.c=c/V; o.marP=o.mrev>0?o.mar/o.mrev:null; }); return {L,lab}; };
    const br=G(r=>r.br,"Бренд"), sk=G(r=>S.data.skus[r.s][1],"Товар"), fl=G(r=>S.data.branches[r.bi],"Филиал"), py=G(r=>r.ty,"Тип продажи");
    const n50=sk.L.findIndex(o=>o.c>=0.5)+1;
    tiles(host,"kpiBk",[{lab:"Крупнейший бренд",val:fmtP(br.L[0].s),sub:br.L[0].k,cls:br.L[0].s>0.4?"warn attn":""},{lab:"Крупнейший товар",val:fmtP(sk.L[0].s),sub:sk.L[0].k,cls:sk.L[0].s>0.1?"warn attn":""},{lab:"Две крупнейшие точки",val:fmtP(fl.L.slice(0,2).reduce((a,o)=>a+o.s,0)),sub:fl.L.slice(0,2).map(o=>o.k).join(", ")},{lab:"Половину выручки дают",val:fmtI(n50),u:"SKU",sub:"из "+fmtI(sk.L.length)+" проданных"}]);
    host.append(p("Чем выше доля одного бренда, товара или точки, тем сильнее месяц зависит от одного поставщика или одной модели."));
    [[br,"cnBr"],[sk,"cnSk"],[fl,"cnFl"],[py,"cnPy"]].forEach(([g,id])=>{ host.append(h2(g.lab==="Товар"?"Товары":g.lab==="Бренд"?"Бренды":g.lab==="Филиал"?"Филиалы":"Тип продажи"),tbox(id)); UI.table(id,[{key:"k",label:g.lab,l:1,cls:g.lab==="Товар"?"name":""},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"q",label:"Шт",n:1,f:fmtI},{key:"s",label:"Доля",n:1,f:fmtP},{key:"c",label:"Нарастающая доля",n:1,f:fmtP},...(money()?[{key:"marP",label:"Маржа, %",n:1,render:(td,v)=>{ td.textContent=fmtP(v); if(v<0) td.classList.add("down"); }}]:[])],g.L,{sort:"v",limit:10}); });
  }
}

/* ================= Филиалы и продавцы ================= */
let stView="br", slBulk=false;
function stores(){
  const host=start("stBody"), F0=MG.monthForecast(); if(!F0) return none(host);
  /* период страницы: целый месяц (или текущий по последнюю дату) сравнивается с планом и теми же днями прошлого месяца,
     другие даты — с таким же отрезком перед ними, план к ним не приводится */
  const B=F0.B, rg=UI.salesRange("stores"); if(rg.k==="mtd"){ rg.from=F0.mk+"-01"; rg.to=B.d1; }
  const mk=rg.from.slice(0,7), cur=mk===F0.mk&&rg.to===B.d1, mEnd=mk+"-"+String(SL.daysIn(+mk.slice(0,4),+mk.slice(5,7))).padStart(2,"0"), isM=rg.from===mk+"-01"&&(cur||rg.to===mEnd), F=cur&&isM?F0.F:{closed:true,last:+rg.to.slice(8,10)}, last=F.last, days=UI.rangeDays(rg), X=rows(true,rg.from,rg.to), SEL=BM.can("sellers")&&(S.data.lists.sel||[]).some(Boolean); if(stView==="sel"&&!SEL) stView="br";
  host.append(seg("",[["br","Филиалы"],...(SEL?[["sel","Продавцы"]]:[])],()=>stView,v=>stView=v),UI.rangeCtl("stores",rg,UI.rerender),p((isM?cap(MG.mon(mk))+", 1–"+last:UI.rangeTxt(rg)+", "+days+" дн.")+" · суммы "+BM.basisTxt()+(S.filt.cat||S.filt.brand?" · фильтры категории и бренда здесь не действуют":"")));
  if(!X.R.length) return none(host,"За выбранные даты продаж нет. Выберите другой период.");
  if(!cur||!isM) ordNote(host,X.R);
  if(stView==="sel") return sellers(host,X,cur&&isM);
  const all=(()=>{ const f=S.filt; if(!f.cat&&!f.brand) return B; S.filt=Object.assign({},f,{cat:"",brand:""}); try{ return SL.base(); } finally{ S.filt=f; SL.base(); } })();
  const pm=UI.shiftD(mk+"-01",-1).slice(0,7), pr={from:UI.shiftD(rg.from,-days),to:UI.shiftD(rg.from,-1)}, had=isM?all.d0<=pm+"-01":rg.d0<=pr.from, pl=(isM&&(BM.plans()[mk]||{}).branches)||{}, O=orders(X.R), av=availability(20), sellersN=new Map();
  if(SEL) X.R.forEach(r=>{ if(r.sl>=0){ if(!sellersN.has(r.bi)) sellersN.set(r.bi,new Set()); sellersN.get(r.bi).add(r.sl); } });
  const m=new Map(), g=i=>{ if(!m.has(i)) m.set(i,{bi:i,k:S.data.branches[i],v:0,q:0,mar:0,mrev:0,pv:0}); return m.get(i); };
  X.R.forEach(r=>{ const o=g(r.bi); o.v+=r.v; o.q+=r.q; o.mar+=r.mar; o.mrev+=r.mrev; });
  if(had) all.rows.forEach(r=>{ if(isM?r.m===pm&&+r.d.slice(8,10)<=last:r.d>=pr.from&&r.d<=pr.to) g(r.bi).pv+=r.v; });
  Object.keys(pl).forEach(n=>{ const i=S.data.branches.findIndex(b=>b.toLowerCase()===n.toLowerCase()); if(i>=0&&pl[n]>0) g(i).plan=pl[n]; });
  const L=[...m.values()].filter(o=>!S.filt.chan||BM.isOnline(o.k)===(S.filt.chan==="Online")), so=new Map(group(O,o=>o.bi).map(x=>[x.k,x]));
  L.forEach(o=>{ const s=so.get(o.bi)||{}, inf=BM.branchInfo(o.k), a=av.by.get(o.bi); o.type=inf.typeName; o.region=inf.region; o.mgr=inf.mgr; o.g=o.pv>0?o.v/o.pv-1:null; o.n=s.n||0; o.chk=s.chk; o.at=s.at; o.fc=F.closed?o.v:MG.forecast(all.rows.filter(r=>r.bi===o.bi),mk,B.d1,F0.W).fc; o.ex=o.plan?o.fc/o.plan:null; o.av=a?a.have/a.n:null; const sn=sellersN.get(o.bi); o.ps=sn&&sn.size?o.v/sn.size:null; o.marP=o.mrev>0?o.mar/o.mrev:null; });
  const T={v:sum(L,o=>o.v),pv:sum(L,o=>o.pv),plan:sum(L,o=>o.plan||0),fc:sum(L,o=>o.fc)}, st=stat(O), hasPlan=T.plan>0, act=L.filter(o=>o.v>0);
  const single=S.scope&&S.scope.branches;
  tiles(host,"kpiSt",[{lab:single?"Выручка":"Точек с продажами",val:single?fmtM(T.v):fmtI(act.length),u:single?"млн":"",sub:single?(T.pv>0?sp(T.v/T.pv-1)+(isM?" к тем же дням прошлого месяца":" к предыдущим "+days+" дн."):""):"из "+fmtI(S.data.branches.length)+" в снимке",cls:"attn"},
    !isM?{lab:"К предыдущим "+days+" дн.",val:had&&T.pv>0?sp(T.v/T.pv-1):"—",sub:had?UI.rangeTxt(pr)+": "+fmtM(T.pv)+" млн":"за "+UI.rangeTxt(pr)+" данных нет или они неполные"}:hasPlan?{lab:"План филиалов",val:fmtP(T.fc/T.plan),sub:(F.closed?"итог ":"прогноз ")+fmtM(T.fc)+" из "+fmtM(T.plan)+" млн"+(single?"":" · в плане "+L.filter(o=>o.plan).length+" точек"),cls:T.fc>=T.plan?"ok":"bad"}:{lab:"План филиалов",val:"—",sub:BM.can("params")?"внесите его в таблице ниже":"не задан"},
    {lab:"Средний чек",val:st.n?MG.mln(st.chk):"—",u:st.n?"млн":"",sub:st.n?fmtI(st.n)+" чеков":"нет номеров заказов"},{lab:"Наличие топ-20",val:fmtP(av.share),sub:"сколько самых продаваемых товаров есть в точках",cls:av.share<0.6?"warn":""}]);
  const cols=[{key:"k",label:"Филиал",l:1,cls:"strong"},{key:"type",label:"Тип",l:1},{key:"region",label:"Город",l:1},...(L.some(o=>o.mgr)?[{key:"mgr",label:"Управляющий",l:1}]:[]),{key:"v",label:"Выручка, млн",n:1,f:fmtM},...(isM||had?[{key:"g",label:isM?"К прошлому месяцу":"К предыдущим "+days+" дн.",n:1,render:dcell}]:[]),
    ...(hasPlan?[{key:"plan",label:"План, млн",n:1,f:v=>v?fmtM(v):"—"},{key:"ex",label:(F.closed?"Итог":"Прогноз")+" / план",n:1,render:(td,v)=>{ td.textContent=v==null?"—":fmtP(v); if(v!=null) td.classList.add(v>=1?"up":"down"); }}]:[]),
    {key:"n",label:"Чеков",n:1,f:v=>v?fmtI(v):"—"},{key:"chk",label:"Средний чек, млн",n:1,f:MG.mln},{key:"at",label:"Телефоны с допродажей",n:1,f:fmtP},{key:"av",label:"Наличие топ-20",n:1,render:(td,v)=>{ td.textContent=fmtP(v); if(v!=null&&v<0.5) td.classList.add("down"); }},
    ...(SEL?[{key:"ps",label:"Выручка на продавца, млн",n:1,f:fmtM}]:[]),...(money()?[{key:"marP",label:"Маржа, %",n:1,f:fmtP},...(SEL?[{key:"mps",label:"Маржа на продавца, млн",n:1,get:o=>o.ps?o.mar/sellersN.get(o.bi).size:null,f:fmtM}]:[])]:[])];
  host.append(tbox("stT")); UI.table("stT",cols,L.filter(o=>o.v||o.plan||o.pv),{sort:"v",page:15,more:["type","region","mgr","at","ps","mps"],foot:{v:T.v,plan:T.plan||null,ex:T.plan?fmtP(T.fc/T.plan):null,n:st.n,chk:MG.mln(st.chk)}});
  if(BM.can("params")) branchPlan(host);
}
function sellers(host,X,cur){
  const bulk=S.params.bulk, R=X.R.filter(r=>r.sl>=0), O=orders(R).filter(o=>slBulk||o.q<bulk), nm=S.data.lists.sel, g=new Map();
  if(!O.length) return none(host,"В продажах за период не указан менеджер или нет номеров заказов.");
  O.forEach(o=>{ if(!g.has(o.sl)) g.set(o.sl,[]); g.get(o.sl).push(o); });
  const L=[...g].map(([k,a])=>{ const c=new Map(); a.forEach(o=>c.set(o.bi,(c.get(o.bi)||0)+o.v)); const b=[...c].sort((x,y)=>y[1]-x[1])[0][0]; return Object.assign({name:nm[k],br:S.data.branches[b]},stat(a)); }), T=stat(O), med=L.map(x=>x.v).sort((a,b)=>a-b)[L.length>>1];
  tiles(host,"kpiSl",[{lab:"Продавцов с продажами",val:fmtI(L.length),cls:"attn"},{lab:"Выручка на продавца",val:fmtM(T.v/L.length),u:"млн",sub:"у половины меньше "+fmtM(med)+" млн"},{lab:"Чеков на продавца",val:fmt1(T.n/L.length),sub:cur?"с начала месяца":"за выбранный период"},{lab:"Телефоны с допродажей",val:fmtP(T.at),sub:fmtI(T.atN)+" из "+fmtI(T.ph)}]);
  host.append(seg("Продажи",[["r","только розница"],["a","вместе с оптом от "+bulk+" шт"]],()=>slBulk?"a":"r",v=>slBulk=v==="a"),tbox("slT"));
  UI.table("slT",[{key:"name",label:"Продавец",l:1,cls:"strong"},{key:"br",label:"Филиал",l:1},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"n",label:"Чеков",n:1,f:fmtI},{key:"chk",label:"Средний чек, млн",n:1,f:MG.mln},{key:"ipc",label:"Товаров в чеке",n:1,f:f2},{key:"ph",label:"Заказов со смартфоном",n:1,f:fmtI},{key:"at",label:"С допродажей",n:1,f:fmtP},...(money()?[{key:"mar",label:"Маржа, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP}]:[])],L,{sort:"v",page:15,more:["ipc","ph"],foot:Object.assign({v:T.v,n:T.n,chk:MG.mln(T.chk),ipc:f2(T.ipc),ph:T.ph,at:fmtP(T.at)},money()?{mar:T.mar,marP:fmtP(T.marP)}:{})});
  host.append(p("Продавец — поле «Менеджер» в отчёте ERP. Сравнивайте продавцов внутри одного филиала: поток людей в точках разный."));
}
/* план по филиалам: строки — точки, столбцы — месяцы, млн сум */
function branchPlan(host){
  const B=SL.base(), y=B.d1.slice(0,4), P=Object.fromEntries(Object.entries(S.params.salesPlans||{}).map(([m,p])=>[m,p&&p.branches?Object.assign({},p,{branches:BM.brMerge(p.branches)}):p])), un=!(S.params.vat||{}).plans, names=S.data.branches.slice().sort((a,b)=>a.localeCompare(b,"ru")), w=el("details",{class:"card mt12 plan-ed"});
  Object.keys(P).forEach(m=>Object.keys((P[m]||{}).branches||{}).forEach(b=>{ if(!names.some(n=>n.toLowerCase()===b.toLowerCase())) names.push(b); }));
  w.append(el("summary",{text:"План по филиалам на "+y+" год — редактировать"}),el("p",{class:"note",text:"В млн сум, "+(un?"в той же базе, что и общий план":((S.params.vat||{}).plans==="net"?"без НДС":"с НДС"))+". Можно вставить блок из Excel в первую ячейку. Управляющий с ролью «Филиал» увидит только свой план. Новый общий план вводится в «Плане и прогнозе»."}));
  const bx=el("div",{class:"tablebox"}), t=el("table",{class:"plan"}), hr=el("tr"); hr.append(el("th",{class:"l",text:"Филиал"})); for(let m=0;m<12;m++) hr.append(el("th",{class:"n",text:SL.MON[m]})); const th=el("thead"); th.append(hr); t.append(th); const tb=el("tbody");
  names.forEach((b,ri)=>{ const tr=el("tr"); tr.append(el("td",{class:"l",text:b})); for(let m=1;m<=12;m++){ const mk=y+"-"+String(m).padStart(2,"0"), o=(P[mk]||{}).branches||{}, key=Object.keys(o).find(k=>k.toLowerCase()===b.toLowerCase()), v=key?o[key]:0; const i=el("input",{type:"text",inputmode:"decimal","data-mk":mk,"data-b":b,"data-r":String(ri),"data-j":String(m-1),"aria-label":"План "+b+", "+SL.MON_FULL[m-1]}); i.value=v>0?String(+(v/1e6).toFixed(3)).replace(".",","):""; const td=el("td",{class:"n"}); td.append(i); tr.append(td); } tb.append(tr); });
  t.append(tb); bx.append(t); w.append(bx);
  t.addEventListener("paste",e=>{ const i=e.target; if(!i.matches||!i.matches("input[data-r]")) return; const x=(e.clipboardData||window.clipboardData).getData("text"); if(!/[\t\n]/.test(x.trim())) return; e.preventDefault(); x.replace(/\r/g,"").replace(/\n$/,"").split("\n").forEach((l,a)=>l.split("\t").forEach((c,b)=>{ const z=t.querySelector('input[data-r="'+(+i.dataset.r+a)+'"][data-j="'+(+i.dataset.j+b)+'"]'); if(z) z.value=c.trim(); })); });
  const bar=el("div",{class:"toolbar mt12"}), s=el("button",{type:"button",class:"btn",text:"Сохранить план филиалов"}), n=el("span",{class:"small muted"});
  s.onclick=async()=>{ const np=JSON.parse(JSON.stringify(S.params.salesPlans||{})); for(let m=1;m<=12;m++){ const mk=y+"-"+String(m).padStart(2,"0"); if(np[mk]) delete np[mk].branches; }
    t.querySelectorAll("input[data-mk]").forEach(i=>{ let v=toNum(i.value); if(!(v>0)) return; if(v<1e6) v*=1e6; const o=np[i.dataset.mk]||(np[i.dataset.mk]={}); (o.branches=o.branches||{})[i.dataset.b]=Math.round(v); }); Object.keys(np).forEach(k=>{ if(!Object.keys(np[k]).length) delete np[k]; });
    S.params.salesPlans=np; s.disabled=true; await UI.saveParams(s); s.disabled=false; UI.rerender(); };
  bar.append(s,n); w.append(bar); host.append(w);
}

/* ================= Год к году ================= */
function yoy(){
  const host=start("yyBody"), B=SL.base(); if(!B.rows.length) return none(host);
  /* сравниваются только даты, за которые продажи есть в обоих годах: месяц без одной из выгрузок в итог не входит */
  const back=d=>(+d.slice(0,4)-1)+d.slice(4), y=B.d1.slice(0,4), ok=BM.saleFlags(S.data), ed=new Map(); S.data.sales.forEach(r=>{ if(!ok[r[3]]||!/^\d{4}-\d{2}-\d{2}$/.test(r[0])) return; const m=r[0].slice(0,7), d=+r[0].slice(8), o=ed.get(m); if(!o) ed.set(m,[d,d]); else { if(d<o[0]) o[0]=d; if(d>o[1]) o[1]=d; } });
  const mine=[...ed.keys()].filter(m=>m.slice(0,4)===y).sort(), months=mine.filter(m=>ed.has(back(m))), miss=mine.filter(m=>!ed.has(back(m)));
  if(!months.length){ host.append(msg("info","Сравнить с прошлым годом пока не с чем: продажи в снимке начинаются с "+fmtD(B.d0)+"."),p("Выгрузите из ERP «Отчёт по продажам» за "+(+y-1)+" год и загрузите его в «Настройках». Новые данные добавятся к текущим, остатки не изменятся. После этого здесь появятся месяцы, каналы и бренды к прошлому году, а «Закуп» начнёт учитывать сезонность.")); return; }
  const V=(R)=>({v:sum(R,r=>r.v),q:sum(R,r=>r.q),mar:sum(R,r=>r.mar)}), A=[], Z=[], L=months.map(m=>{ const z=back(m), dim=SL.daysIn(+y,+m.slice(5,7)), x=ed.get(m), w=ed.get(z), l=Math.max(x[0],w[0]), h=Math.min(x[1],w[1]), lo=l>4?l:1, hi=h<dim-3||m===B.d1.slice(0,7)?h:31, inD=r=>{ const d=+r.d.slice(8,10); return d>=lo&&d<=hi; }, a=B.rows.filter(r=>r.m===m&&inD(r)), b=B.rows.filter(r=>r.m===z&&inD(r)); A.push(...a); Z.push(...b); return {m,a:V(a),b:V(b),part:lo>1||hi<dim,lo,lim:Math.min(hi,dim)}; }), a=V(A), b=V(Z), mn=m=>SL.MON_FULL[+m.slice(5,7)-1], runs=M=>{ const o=[]; M.forEach(m=>{ const k=+m.slice(5,7), l=o[o.length-1]; if(l&&k===+l[1].slice(5,7)+1) l[1]=m; else o.push([m,m]); }); return o.map(([a,b])=>a===b?mn(a):+b.slice(5,7)-+a.slice(5,7)===1?mn(a)+", "+mn(b):mn(a)+"–"+mn(b)).join(", "); };
  if(!Z.length||!A.length) return none(host);
  host.append(p("Одинаковые даты "+y+" и "+(+y-1)+" года, "+(L.length===1?"месяц: ":"месяцы: ")+runs(months)+" · суммы "+BM.basisTxt()+" · ставка НДС своя на каждую дату"));
  if(miss.length) host.append(msg("info","За эти месяцы "+(+y-1)+" года продаж в снимке нет, поэтому они не сравниваются: "+runs(miss)+"."));
  tiles(host,"kpiYy",[{lab:"Выручка к прошлому году",val:sp(a.v/b.v-1),sub:fmtM(a.v)+" против "+fmtM(b.v)+" млн",cls:a.v>=b.v?"ok attn":"bad attn"},{lab:"Продано штук",val:sp(a.q/b.q-1),sub:fmtI(a.q)+" против "+fmtI(b.q)},{lab:"Средняя цена товара",val:sp((a.v/a.q)/(b.v/b.q)-1),sub:MG.mln(a.v/a.q)+" против "+MG.mln(b.v/b.q)+" млн"},money()&&{lab:"Валовая маржа",val:sp(a.mar/b.mar-1),sub:fmtM(a.mar)+" против "+fmtM(b.mar)+" млн"}]);
  const pal=UI.PAL(); card(host,"Выручка по месяцам","млн сум","chYy"); UI.chart("chYy",{type:"bar",data:{labels:L.map(x=>SL.MON[+x.m.slice(5,7)-1]),datasets:[{label:String(+y-1),data:L.map(x=>+(x.b.v/1e6).toFixed(1)),backgroundColor:pal.c1s,borderRadius:3},{label:y,data:L.map(x=>+(x.a.v/1e6).toFixed(1)),backgroundColor:pal.c1,borderRadius:3}]},options:{interaction:{mode:"index",intersect:false},scales:{x:{grid:{display:false}},y:{beginAtZero:true}}}});
  host.append(h2("По месяцам"),tbox("yyM")); UI.table("yyM",[{key:"m",label:"Месяц",l:1,render:(td,v,x)=>{ td.textContent=cap(SL.MON_FULL[+v.slice(5,7)-1])+(x.part?" ("+x.lo+"–"+x.lim+")":""); }},{key:"a",label:y+", млн",n:1,get:x=>x.a.v,f:fmtM},{key:"b",label:(+y-1)+", млн",n:1,get:x=>x.b.v,f:fmtM},{key:"d",label:"Изменение",n:1,get:x=>x.b.v>0?x.a.v/x.b.v-1:null,render:dcell},{key:"q",label:"Шт "+y,n:1,get:x=>x.a.q,f:fmtI},{key:"q0",label:"Шт "+(+y-1),n:1,get:x=>x.b.q,f:fmtI}],L,{sort:"m",dir:1,limit:0,foot:{a:a.v,b:b.v,d:sp(a.v/b.v-1),q:a.q,q0:b.q}});
  [["yyC","По каналам","Канал",r=>r.ch],["yyB","По брендам","Бренд",r=>r.b6],["yyF","По филиалам","Филиал",r=>S.data.branches[r.bi]]].forEach(([id,t,lab,key])=>{ const m=new Map(); [[A,"a"],[Z,"b"]].forEach(([R,f])=>R.forEach(r=>{ const k=key(r), o=m.get(k)||{k,a:0,b:0}; o[f]+=r.v; m.set(k,o); })); host.append(h2(t),tbox(id)); UI.table(id,[{key:"k",label:lab,l:1},{key:"a",label:y+", млн",n:1,f:fmtM},{key:"b",label:(+y-1)+", млн",n:1,f:fmtM},{key:"d",label:"Изменение",n:1,get:o=>o.b>0?o.a/o.b-1:null,render:(td,v,o)=>{ if(v==null){ td.textContent=o.a>0?"новый":"—"; return; } dcell(td,v); }}],[...m.values()],{sort:"a",limit:25}); });
}

/* ================= Маржа по каналам, брендам и ценам; выручка по методике MM ================= */
const BANDS=[[0,2e6,"до 2 млн"],[2e6,4e6,"2–4 млн"],[4e6,8e6,"4–8 млн"],[8e6,Infinity,"от 8 млн"]];
/* собственный товар (fix, dynamic) — весь оборот, комиссионный — только «Разница» */
function mmRevenue(R){ const own=sum(R.filter(r=>!r.cm),r=>r.v), com=R.filter(r=>r.cm); return {own,com:sum(com,r=>r.mar),gmv:sum(com,r=>r.v),v:own+sum(com,r=>r.mar)}; }
function marginMix(){
  const host=start("mxBody"), X=rows(false); if(!X.R.length) return none(host);
  const G=key=>{ const m=new Map(); X.R.forEach(r=>{ const k=key(r); if(k==null) return; const o=m.get(k)||{k,v:0,q:0,mar:0,mrev:0}; o.v+=r.v; o.q+=r.q; o.mar+=r.mar; o.mrev+=r.mrev; m.set(k,o); }); const L=[...m.values()], V=sum(L,o=>o.v), Q=sum(L,o=>o.mar); L.forEach(o=>{ o.s=o.v/V; o.ms=Q?o.mar/Q:null; o.marP=o.mrev>0?o.mar/o.mrev:null; o.pu=o.q?o.mar/o.q:null; }); return L; };
  const T={v:sum(X.R,r=>r.v),q:sum(X.R,r=>r.q),mar:sum(X.R,r=>r.mar),mrev:sum(X.R,r=>r.mrev)}, mm=mmRevenue(X.R), ch=G(r=>r.ch), best=ch.filter(o=>o.s>0.03&&o.marP!=null).sort((a,b)=>b.marP-a.marP);
  host.append(p(perTxt(X)+" · маржа до комиссий площадок и рассрочки"+(S.filt.cat||S.filt.brand?" · фильтр: "+[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", "):"")));
  tiles(host,"kpiMx",[{lab:"Валовая маржа",val:fmtP(T.mrev>0?T.mar/T.mrev:null),sub:fmtM(T.mar)+" млн с "+fmtM(T.v)+" млн выручки",cls:"attn"},best[0]&&{lab:"Самый доходный канал",val:fmtP(best[0].marP),sub:best[0].k+", "+fmtM(best[0].mar)+" млн маржи"},best.length>1&&{lab:"Самый низкий",val:fmtP(best[best.length-1].marP),sub:best[best.length-1].k+", "+fmtM(best[best.length-1].mar)+" млн маржи"},
    {lab:"Выручка по методике MM",val:fmtM(mm.v),u:"млн",sub:"собственный товар "+fmtM(mm.own)+" + комиссия "+fmtM(mm.com)+" · не подтверждено"}]);
  const cols=l=>[{key:"k",label:l,l:1},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"s",label:"Доля выручки",n:1,f:fmtP},{key:"mar",label:"Маржа, млн",n:1,f:fmtM,render:(td,v)=>{ td.textContent=fmtM(v); if(v<0) td.classList.add("down"); }},{key:"ms",label:"Доля маржи",n:1,f:fmtP},{key:"marP",label:"Маржа, %",n:1,render:(td,v)=>{ td.textContent=fmtP(v); if(v<0) td.classList.add("down"); }},{key:"pu",label:"Маржа с 1 шт, тыс.",n:1,f:v=>v==null?"—":fmtI(v/1e3)}], foot={v:T.v,mar:T.mar,marP:fmtP(T.mrev>0?T.mar/T.mrev:null)};
  host.append(h2("По каналам"),tbox("mxCh")); UI.table("mxCh",cols("Канал"),ch,{sort:"v",foot});
  host.append(h2("По брендам"),tbox("mxBr")); UI.table("mxBr",cols("Бренд"),G(r=>r.br),{sort:"v",foot,limit:15});
  const vk=d=>BM.vatK(S.basis,"gross",d), ph=X.R.filter(r=>PHONE(r.c)&&r.q>0), tp=sum(ph,r=>r.v), bd=BANDS.map(([a,b,t])=>{ const R=ph.filter(r=>{ const u=r.v/r.q*vk(r.d); return u>=a&&u<b; }), mr=sum(R,r=>r.mrev); return {k:t,v:sum(R,r=>r.v),q:sum(R,r=>r.q),mar:sum(R,r=>r.mar),marP:mr>0?sum(R,r=>r.mar)/mr:null,s:tp?sum(R,r=>r.v)/tp:null}; });
  bd.forEach((o,i)=>{ o.i=i; o.ms=null; o.pu=o.q?o.mar/o.q:null; });
  if(tp){ host.append(h2("Смартфоны по цене","цена за штуку с НДС, как на ценнике"),tbox("mxBd")); UI.table("mxBd",[{key:"i",label:"Цена",l:1,render:(td,v,o)=>{ td.textContent=o.k; }},{key:"q",label:"Шт",n:1,f:fmtI},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"s",label:"Доля смартфонов",n:1,f:fmtP},{key:"mar",label:"Маржа, млн",n:1,f:fmtM},{key:"marP",label:"Маржа, %",n:1,f:fmtP},{key:"pu",label:"Маржа с 1 шт, тыс.",n:1,f:v=>v==null?"—":fmtI(v/1e3)}],bd,{sort:"i",dir:1,foot:{q:sum(ph,r=>r.q),v:tp,mar:sum(ph,r=>r.mar)}}); }
  host.append(h2("По категориям"),tbox("mxCat")); UI.table("mxCat",cols("Категория"),G(r=>r.c),{sort:"v",foot,limit:15});
  const d=el("details",{class:"method"}); d.append(el("summary",{text:"Как считается выручка по методике MM"})); ["Собственный товар (типы поставщика fix и dynamic) входит всем оборотом, комиссионный — только колонкой «Разница», то есть вознаграждением BeeMarket. Оборот комиссионного товара за период: "+fmtM(mm.gmv)+" млн.","Формула взята из памятки по отчётам и пока не подтверждена бухгалтерией. Сверьте один закрытый месяц с отчётом MM без НДС. Если расхождение больше 0,5%, сначала проверьте типы поставщика."].forEach(t=>d.append(el("p",{class:"small",text:t}))); host.append(d);
}

/* ================= Наличие и старт новинок ================= */
/* список самых продаваемых: первые n товаров по выручке за окно покрытия, или все A-товары (n = 0) */
function availability(n){
  const M=UI.modelAll(), D=S.data, by=new Map(), act=new Set(), from=M.wFrom||"";
  const top=M.L.filter(a=>a.wrev>0&&a.m!=="EOL_Clearance"&&a.m!=="OLD").sort((a,b)=>b.wrev-a.wrev), T=n?top.slice(0,n):(()=>{ const V=sum(top,a=>a.wrev); let c=0; return top.filter(a=>{ const ok=c<V*S.params.abcA; c+=a.wrev; return ok; }); })();
  D.sales.forEach(r=>{ if(r[0]>=from) act.add(r[1]); }); D.stock.forEach(r=>{ if(r[2]>0) act.add(r[0]); });
  const brs=[...act].filter(i=>{ const t=BM.branchInfo(D.branches[i]).type; return t!=="mp"&&t!=="office"; }), ix=new Map(T.map((a,i)=>[a.i,i])), st=new Map(); D.stock.forEach(r=>{ if(r[2]>0&&ix.has(r[1])) st.set(r[0]+"|"+r[1],(st.get(r[0]+"|"+r[1])||0)+r[2]); });
  const sq=new Map(), ok=BM.saleFlags(D); D.sales.forEach(r=>{ if(ok[r[3]]&&r[0]>=from&&ix.has(r[2])) sq.set(r[1]+"|"+r[2],(sq.get(r[1]+"|"+r[2])||0)+r[8]); });
  let have=0; brs.forEach(b=>{ const miss=[]; let h=0; T.forEach(a=>{ if(st.get(b+"|"+a.i)>0) h++; else miss.push(a); }); have+=h; by.set(b,{b,k:D.branches[b],n:T.length,have:h,miss}); });
  return {T,by,brs,st,sq,share:T.length&&brs.length?have/(T.length*brs.length):null};
}
let avN=20;
function avail(){
  const host=start("avBody"), M=UI.model(); if(!M) return none(host); const A=availability(avN), D=S.data, one=A.brs.length===1;
  if(!A.T.length) return none(host,"За последние "+M.wDays+" дн. продаж нет, список популярных товаров не составить.");
  host.append(seg("Список",[[20,"топ-20 по выручке"],[0,"все A-товары"]],()=>avN,v=>avN=v),p("Остатки на "+fmtD(D.meta.stockDate)+" · продажи за "+M.wDays+" дн. до "+fmtD(M.dataTo)+" · склады маркетплейсов и офис не считаются"));
  const zero=A.T.filter(a=>!A.brs.some(b=>A.st.get(b+"|"+a.i)>0));
  tiles(host,"kpiAv",[{lab:"Наличие в точках",val:fmtP(A.share),cls:A.share<0.6?"warn attn":"attn",sub:one?"из "+A.T.length+" товаров":fmtI(A.T.length)+" товаров × "+A.brs.length+" точек"},{lab:"Нет нигде",val:fmtI(zero.length),u:"SKU",cls:zero.length?"bad":"",sub:zero.length?"первым: "+zero[0].n:"все есть хотя бы в одной точке"},!one&&{lab:"Точек, где нет половины списка",val:fmtI([...A.by.values()].filter(x=>x.have/x.n<0.5).length),sub:"их стоит дозагрузить первыми"}]);
  if(!one){ host.append(h2("По точкам"),tbox("avBr")); UI.table("avBr",[{key:"k",label:"Точка",l:1,cls:"strong"},{key:"have",label:"Есть, SKU",n:1,f:fmtI},{key:"s",label:"Наличие",n:1,get:x=>x.have/x.n,render:(td,v)=>{ td.textContent=fmtP(v); if(v<0.5) td.classList.add("down"); }},{key:"miss",label:"Чего не хватает из первых",l:1,cls:"name",get:x=>x.miss.slice(0,3).map(a=>a.n).join("; ")+(x.miss.length>3?" и ещё "+(x.miss.length-3):"")}],[...A.by.values()],{sort:"s",dir:1,bar:"s"}); }
  host.append(h2("По товарам"),tbox("avSk")); UI.table("avSk",[{key:"n",label:"Товар",l:1,cls:"name"},{key:"kb",label:"Бренд",l:1},{key:"wq",label:"Продано, шт",n:1,f:fmtI},{key:"q",label:"Остаток, шт",n:1,f:fmtI},...(one?[]:[{key:"pts",label:"Есть в точках",n:1,get:a=>A.brs.filter(b=>A.st.get(b+"|"+a.i)>0).length,render:(td,v)=>{ td.textContent=v+" из "+A.brs.length; if(!v) td.classList.add("down"); }}]),{key:"cov",label:"Хватит, дн.",n:1,get:a=>a.doh,f:v=>v==null?"—":fmtI(v)}],A.T,{sort:"wq",limit:40});
  launch(host);
}
/* новинки: первая продажа не раньше чем 60 дней назад, а история продаж началась хотя бы за 30 дней до неё */
function launch(host){
  const B=SL.base(), D=S.data, M=UI.model(), f=new Map(), from=iso(tms(B.d1)-59*DAY); B.rows.forEach(r=>{ const x=f.get(r.s); if(!x||r.d<x) f.set(r.s,r.d); });
  host.append(h2("Старт новинок","товары, которые начали продаваться за последние 60 дней"));
  if(tms(B.d0)>tms(from)-30*DAY) return host.append(p("Чтобы отличить новинки от обычных товаров, нужна история продаж хотя бы за 90 дней."));
  const q=new Map(); D.stock.forEach(r=>q.set(r[1],(q.get(r[1])||0)+r[2])); const L=[];
  f.forEach((d,s)=>{ if(d<from) return; const e=iso(tms(d)+29*DAY), R=B.rows.filter(r=>r.s===s), s30=sum(R.filter(r=>r.d<=e),r=>r.q), st=Math.max(0,q.get(s)||0), days=Math.round((tms(B.d1)-tms(d))/DAY)+1, tot=sum(R,r=>r.q); if(tot<2&&!st) return; const pr=s30/(s30+st);
    L.push({n:D.skus[s][1],br:D.skus[s][2],d,days,s30,st,pr,v:sum(R,r=>r.v),w:days<14?["рано судить",""]:st===0?["закончился: дозаказать","down"]:pr>=0.6?["продаётся быстро: проверить дозаказ","up"]:days>=30&&pr<0.2?["стартовал слабо: не дозаказывать","down"]:["идёт ровно",""]}); });
  host.append(tbox("avNew")); UI.table("avNew",[{key:"n",label:"Товар",l:1,cls:"name"},{key:"br",label:"Бренд",l:1},{key:"d",label:"Первая продажа",l:1,f:fmtD},{key:"days",label:"Дней в продаже",n:1,f:fmtI},{key:"s30",label:"Продано за первые 30 дн.",n:1,f:fmtI},{key:"st",label:"Остаток, шт",n:1,f:fmtI},{key:"pr",label:"Распродано",n:1,f:fmtP},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"w",label:"Вывод",l:1,get:x=>x.w[0],render:(td,v,x)=>{ td.textContent=v; if(x.w[1]) td.classList.add(x.w[1]); }}],L,{sort:"v",more:["br","days"],empty:"За последние 60 дней новых товаров нет"});
  host.append(p("Распродано = продано за первые 30 дней ÷ (продано + остаток). Границы 60% и 20% — рабочий ориентир, уточните их под свои сроки поставки."));
}
["basket","stores","yoy","mix","avail"].forEach((k,i)=>UI.register(k,[basket,()=>{ stores(); const h=start("trBody"); if(BM.data&&stView==="br") BM.data.traffic(h); },yoy,()=>{ marginMix(); if(BM.data) BM.data.prices($("mxBody")); },avail][i]));
BM.product={orders,stat,rows,mmRevenue,availability,BANDS};
})();
