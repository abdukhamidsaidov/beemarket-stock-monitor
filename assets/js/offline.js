/* BeeMarket Stock Monitor — «Продажи» → «Офлайн»: магазины, «Головной» и опт отдельно.
   Офлайн — тот же канал, что в «Каналах и брендах» (sales.js): точки, кроме онлайн-складов, без Хамби, маркетплейсов и B2B.
   Части не пересекаются:
     «Головной» — точка с таким названием или с типом «Офис» в справочнике филиалов;
     опт        — заказ магазина от S.params.bulk штук (как в «Чеке и опте»);
     магазины   — всё остальное. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, MG=BM.mgmt, PR=BM.product, {el,$,sum,fmtM,fmtI,fmtP,fmtD}=BM.H;
const DAY=864e5, tms=d=>Date.parse(d+"T00:00:00Z"), iso=t=>new Date(t).toISOString().slice(0,10), money=()=>BM.can("margin");
const SILENT=14, SILENT_MAX=45;                                   // дней без продаж: от и до
const IN=["январе","феврале","марте","апреле","мае","июне","июле","августе","сентябре","октябре","ноябре","декабре"];
const GEN=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
const mi=k=>+k.slice(5,7)-1, cap=s=>s[0].toUpperCase()+s.slice(1), mln=v=>fmtM(v)+" млн", dM=v=>v==null?"—":(v>0?"+":v<0?"−":"")+fmtM(Math.abs(v));
const plr=(n,a,b,c)=>{ const m=n%10,h=n%100; return m===1&&h!==11?a:m>=2&&m<=4&&(h<12||h>14)?b:c; };
const h2=(t,small,solo)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); if(solo) h.dataset.solo="1"; return h; };
const tbox=id=>el("div",{class:"tablebox",id}), p=t=>el("p",{class:"small muted",text:t});
const dcell=(td,v)=>{ td.textContent=dM(v); if(v&&fmtM(Math.abs(v))!==fmtM(0)) td.classList.add(v>0?"up":"down"); };
const low=(td,v)=>{ td.textContent=fmtP(v); if(v<0) td.classList.add("down"); };
function seg(label,opts,get,set){ const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label})); const g=el("div",{class:"chips",role:"group","aria-label":label||"Вид"});
  opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t}); b.onclick=()=>{ set(k); UI.rerender(); }; g.append(b); }); w.append(g); return w; }

/* что показано ниже состава: часть офлайна или одна точка ("p:название") */
let what="shop", why="pt", step="m", flt="all";
const PART={shop:"Магазины",hq:"«Головной»",bulk:"Опт в магазинах",all:"Весь офлайн"};
const isHQ=b=>/^головной/i.test(String(b).trim())||BM.branchInfo(b).type==="office";

/* ---------- данные ---------- */
function load(){
  const rg=UI.salesRange("offline"), U=PR.rows(true,rg.d0,rg.d1).R, B=SL.base(), bulk=S.params.bulk, oq=new Map(), days=new Set();
  U.forEach(r=>{ if(r.o) oq.set(r.o,(oq.get(r.o)||0)+r.q); days.add(r.d); });
  const nm=S.data.branches, hq=nm.map(isHQ), R=B.rows.filter(r=>r.ch==="Offline");
  const part=r=>hq[r.bi]?"hq":r.o&&oq.get(r.o)>=bulk?"bulk":"shop";
  return {rg,R,U:U.filter(r=>r.ch==="Offline"),part,nm,days:[...days].sort(),bulk,weeks:B.weeks};
}
/* с чем сравниваем. Целый или текущий месяц — с теми же днями прошлого месяца; если за него продаж в данных нет, берём
   ближайший более ранний месяц (до трёх назад) и говорим об этом. Другие даты — с таким же числом дней перед ними */
function compareTo(X){
  const {rg}=X, D=X.days, mk=rg.from.slice(0,7), dim=SL.daysIn(+mk.slice(0,4),+mk.slice(5,7)), last=+rg.to.slice(8,10), full=last===dim;
  const one=new Set(X.U.map(r=>r.bi)).size===1; // роль «Филиал»: одна точка продаёт не каждый день, пропуски дней — не пропуск данных
  const has=(a,b)=>{ if(one) return rg.d0<=a&&D.some(d=>d>=a&&d<=b); const n=UI.rangeDays({from:a,to:b}); return D.filter(d=>d>=a&&d<=b).length>=0.8*n; }, y=k=>k.slice(0,4)===rg.to.slice(0,4)?"":" "+k.slice(0,4);
  const isM=rg.from===mk+"-01"&&rg.to.slice(0,7)===mk&&(full||rg.to===rg.d1);
  if(isM){
    const now=full?cap(SL.MON_FULL[mi(mk)])+" "+mk.slice(0,4):(last>1?"1–":"")+last+" "+GEN[mi(mk)]+" "+mk.slice(0,4), skip=[];
    for(let i=1;i<=3;i++){ const k=iso(Date.UTC(+mk.slice(0,4),mi(mk)-i,1)).slice(0,7), kd=SL.daysIn(+k.slice(0,4),+k.slice(5,7)), l=full?kd:Math.min(last,kd), to=k+"-"+String(l).padStart(2,"0");
      if(has(k+"-01",to)) return {now,from:k+"-01",to,skip,was:full?"в "+IN[mi(k)]+y(k):"за "+(l>1?"1–":"")+l+" "+GEN[mi(k)]+y(k),name:full?GEN[mi(k)]+y(k):(l>1?"1–":"")+l+" "+GEN[mi(k)]+y(k)}; skip.push(k); }
    return {now,none:"За три предыдущих месяца продаж в данных нет, поэтому сравнить не с чем."};
  }
  const n=UI.rangeDays(rg), a=UI.shiftD(rg.from,-n), b=UI.shiftD(rg.from,-1), now=UI.rangeTxt(rg);
  return has(a,b)?{now,from:a,to:b,skip:[],was:"за "+UI.rangeTxt({from:a,to:b}),name:UI.rangeTxt({from:a,to:b})}:{now,none:"За "+UI.rangeTxt({from:a,to:b})+" продаж в данных нет или они неполные, поэтому сравнения нет."};
}
const cr=r=>r.ty==="Alif"||r.ty==="TBC";
function agg(R){ const o={v:0,q:0,mar:0,mrev:0,cr:0,ov:0}, s=new Set(); for(const r of R){ o.v+=r.v; o.q+=r.q; o.mar+=r.mar; o.mrev+=r.mrev; if(cr(r)) o.cr+=r.v; if(r.o){ s.add(r.o); o.ov+=r.v; } }
  o.n=s.size; o.chk=o.n?o.ov/o.n:null; o.marP=o.mrev>0?o.mar/o.mrev:null; o.crP=o.v>0?o.cr/o.v:null; return o; }
function by(A,Z,key){ const m=new Map(), put=(R,f)=>R.forEach(r=>{ const k=key(r); if(k==null) return; let o=m.get(k); if(!o) m.set(k,o={k,a:[],z:[]}); o[f].push(r); }); put(A,"a"); put(Z,"z");
  return [...m.values()].map(o=>{ const x=agg(o.a), z=agg(o.z); return Object.assign({k:o.k,rows:o.a},x,{v0:z.v,q0:z.q,n0:z.n,d:x.v-z.v,price:x.q?x.v/x.q:null}); }); }
const payName=r=>r.ty==="Alif"?"Рассрочка Alif":r.ty==="TBC"?"Рассрочка TBC":S.data.lists.pay.find(x=>x.toLowerCase()===r.pay)||"Не указана", sku=r=>S.data.skus[r.s][1];
const term=r=>{ const m=/(\d+)\s*мес/i.exec(r.pay||""); return cr(r)&&m?+m[1]:null; };

/* точки, которые продавали и замолчали. Дни считаются по датам, за которые в данных есть продажи: пропущенный месяц выгрузки — не молчание */
function silent(X){
  const D=X.days.filter(d=>d<=X.rg.to), pos=new Map(D.map((d,i)=>[d,i])), end=D.length-1, m=new Map();
  X.R.forEach(r=>{ if(r.d>X.rg.to||X.part(r)==="hq") return; const o=m.get(r.bi)||{bi:r.bi,k:X.nm[r.bi],last:"",R:[]}; if(r.d>o.last) o.last=r.d; o.R.push(r); m.set(r.bi,o); });
  const L=[...m.values()].map(o=>{ const i=pos.get(o.last), from=D[Math.max(0,i-89)], w=o.R.filter(r=>r.d>=from), n=Math.max(30,i-pos.get(from)+1); return {k:o.k,last:o.last,days:end-i,mon:sum(w,r=>r.v)/n*30,n:agg(w).n}; });
  return {L:L.filter(o=>o.days>=SILENT&&o.days<=SILENT_MAX&&o.n>=3),old:L.filter(o=>o.days>SILENT_MAX).length};
}

/* ---------- вывод словами ---------- */
const chg=(a,b)=>{ if(!(b>0)) return ""; const g=a/b-1; if(Math.abs(g)<0.01) return "почти столько же, сколько "; if(a/b>=2){ const x=Math.round(a/b*10)/10, t=x>=10?Math.round(x):x; return "в "+t.toLocaleString("ru-RU")+" "+(Number.isInteger(t)?plr(t,"раз","раза","раз"):"раза")+" больше, чем "; } return "на "+Math.round(Math.abs(g)*100)+"% "+(g>0?"больше":"меньше")+", чем "; };
function lead(host,X,c,A,Z,all,one){
  const a=agg(A), z=agg(Z), w=el("section",{class:"card of-lead","aria-label":"Главное"}), name=one||PART[what], big=el("p",{class:"of-h"});
  big.append((one?"«"+one+"» за период: ":what==="shop"?"Магазины продали на ":what==="hq"?"«Головной» продал на ":what==="bulk"?"Магазины продали оптом на ":"Весь офлайн продал на "),el("b",{text:mln(a.v)}));
  if(!c.none){ const t=chg(a.v,z.v); big.append(t?", "+t+c.was:z.v>0?"":", "+c.was+" продаж не было"); }
  w.append(big);
  const ul=el("ul",{class:"of-why"}), li=(t,...x)=>{ const i=el("li"); i.append(el("b",{text:t+" "}),...x); ul.append(i); };
  if(c.none) w.append(p(c.none));
  else {
    if(what==="shop"&&!one){ const T=["shop","hq","bulk"].map(k=>[k,all.a[k].v-all.z[k].v]), t=sum(T,x=>x[1]), ta=sum(T,x=>all.a[x[0]].v), tz=sum(T,x=>all.z[x[0]].v), top=T.filter(x=>x[0]!=="shop").sort((x,y)=>Math.abs(y[1])-Math.abs(x[1]))[0];
      if(tz>0) li("Весь офлайн:",mln(ta)+", "+chg(ta,tz)+c.was+"."+(t*T[0][1]<0&&top[1]*t>0?" "+(t>0?"Рост":"Падение")+(top[0]==="hq"?" дал «Головной»: ":" дал опт: ")+dM(top[1])+" млн. У магазинов картина обратная.":"")); }
    const okN=a.ov>=a.v*.995&&z.ov>=z.v*.995&&a.n&&z.n;
    if(okN){ const f1=(a.n-z.n)*z.chk, f2=(a.chk-z.chk)*a.n;
      li("Покупок:",a.n===z.n?fmtI(a.n)+", столько же.":fmtI(a.n)+" вместо "+fmtI(z.n)+". Для выручки это "+dM(f1)+" млн."); li("Средний чек:",MG.mln(a.chk)+" млн вместо "+MG.mln(z.chk)+". Для выручки это "+dM(f2)+" млн."); }
    if(z.cr>0||a.cr>0) li("Рассрочка Alif и TBC:",mln(a.cr)+" вместо "+fmtM(z.cr)+". Остальные оплаты: "+mln(a.v-a.cr)+" вместо "+fmtM(z.v-z.cr)+".");
    if(!one&&what!=="hq"){ const n=R=>new Set(R.map(r=>r.bi)).size; li("Точек с продажами:",n(A)===n(Z)?fmtI(n(A))+", столько же.":fmtI(n(A))+" вместо "+fmtI(n(Z))+"."); }
    w.append(ul);
  }
  host.append(w);
}

/* ---------- страница ---------- */
function offline(){
  const host=$("ofBody"); host.textContent=""; const X=load(), {rg,part,nm}=X, c=compareTo(X), none=t=>host.append(el("div",{class:"empty",text:t}));
  if(!X.U.length) return none("Продаж в офлайн-точках в данных нет.");
  /* список «Показать»: части, потом точки по алфавиту */
  const pts=[...new Set(X.U.map(r=>nm[r.bi]))].sort((a,b)=>a.localeCompare(b,"ru")), kinds=new Set(X.U.map(part)); let one=what.startsWith("p:")?what.slice(2):"";
  if(one&&!pts.includes(one)||!one&&what!=="all"&&!kinds.has(what)){ what=kinds.has("shop")?"shop":"all"; one=""; } if(pts.length===1){ one=pts[0]; what="p:"+one; }
  const inR=(r,a,b)=>r.d>=a&&r.d<=b, sel=r=>one?nm[r.bi]===one:what==="all"||part(r)===what, cur=X.R.filter(r=>inR(r,rg.from,rg.to)), prv=c.none?[]:X.R.filter(r=>inR(r,c.from,c.to)), A=cur.filter(sel), Z=prv.filter(sel), had=!c.none;
  const ctl=el("div",{class:"toolbar of-ctl"}), s=el("select",{id:"ofWhat"}), lb=el("label",{class:"per-sel",for:"ofWhat"}), g1=el("optgroup",{label:"Части офлайна"}), g2=el("optgroup",{label:"Одна точка"});
  ["shop","hq","bulk","all"].forEach(k=>{ if(k==="all"||kinds.has(k)) g1.append(el("option",{value:k,text:PART[k]})); }); pts.forEach(k=>g2.append(el("option",{value:"p:"+k,text:k}))); s.append(g1,g2); s.value=what; s.onchange=()=>{ what=s.value; flt="all"; UI.rerender(); };
  lb.append(el("span",{class:"ctl-lab",text:"Показать"}),s); if(pts.length>1) ctl.append(lb); if(one&&pts.length>1){ const k=el("button",{type:"button",class:"linkbtn",text:"← Все магазины"}); k.onclick=()=>{ what="shop"; UI.rerender(); }; ctl.append(k); } ctl.append(UI.rangeCtl("offline",rg,UI.rerender)); host.append(ctl);
  const flN=[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", ");
  host.append(p(c.now+(had?" против "+c.name:"")+" · суммы "+BM.basisTxt()+(flN?" · только "+flN:"")+(had&&c.skip.length?" · за "+c.skip.slice().reverse().map(k=>SL.MON_FULL[mi(k)]).join(" и ")+" продаж в данных нет, поэтому сравниваем с более ранним месяцем":"")));
  if(!cur.length&&!prv.length) return none("За выбранные даты продаж в офлайне нет. Выберите другой период.");
  const all={a:{},z:{}}; ["shop","hq","bulk"].forEach(k=>{ all.a[k]=agg(cur.filter(r=>part(r)===k)); all.z[k]=agg(prv.filter(r=>part(r)===k)); });
  if(sum(cur,r=>r.o?0:r.v)>sum(cur,r=>r.v)*.005) host.append(p("У части продаж нет номера заказа: чеки по ним не посчитаны, а опт не отделён от магазинов. Загрузите отчёт за эти даты ещё раз."));
  lead(host,X,c,A,Z,all,one);
  const M=money()?[{key:"marP",label:"Маржа, %",n:1,render:low}]:[], D0=had?[{key:"v0",label:"Было, млн",n:1,f:fmtM},{key:"d",label:"Изменение, млн",n:1,render:dcell}]:[], D=D0.slice().reverse(), chk=[{key:"n",label:"Чеков",n:1,f:v=>v?fmtI(v):"—"},{key:"chk",label:"Средний чек, млн",n:1,f:MG.mln}];
  const footOf=(R0,R1,x)=>{ const a=agg(R0), z=agg(R1); return Object.assign({v:a.v,v0:z.v,d:dM(a.v-z.v),q:a.q,n:a.n,chk:a.n?MG.mln(a.chk):"",crP:fmtP(a.crP)},money()?{marP:fmtP(a.marP)}:{},x); };
  const pick=(td,v,go)=>{ const b=el("button",{type:"button",class:"skulink",text:v}); b.onclick=()=>{ what=go; flt="all"; UI.rerender(); window.scrollTo(0,0); }; td.append(b); };
  /* из чего складывается офлайн */
  if(!one&&kinds.size>1){
    host.append(h2("Из чего складывается офлайн","нажмите на строку, чтобы посмотреть её подробно",1),tbox("ofParts"));
    UI.table("ofParts",[{key:"k",label:"Часть",l:1,cls:"strong",render:(td,v)=>pick(td,PART[v],v)},{key:"v",label:"Выручка, млн",n:1,f:fmtM},...D0,...chk,{key:"crP",label:"В рассрочку",n:1,f:fmtP},...M],["shop","hq","bulk"].filter(k=>all.a[k].v||all.z[k].v).map(k=>Object.assign({k},all.a[k],{v0:all.z[k].v,d:all.a[k].v-all.z[k].v})),{limit:0,bar:false,rank:false,foot:footOf(cur,prv)});
  }
  const nameNow=one?"«"+one+"»":PART[what];
  /* что изменило результат: сверху вниз по величине вклада */
  if(had&&A.length+Z.length){
    const V=[...(one?[]:[["pt","Точки"]]),["br","Бренды"],["sk","Товары"],["py","Оплата"]]; if(!V.some(x=>x[0]===why)||one&&why==="pt") why=V[0][0]; if(what==="hq"&&why==="pt") why="br"; const VV=what==="hq"?V.slice(1):V;
    const K={pt:r=>nm[r.bi],br:r=>r.br,sk:sku,py:payName}[why], L=by(A,Z,K).sort((a,b)=>a.d-b.d), dn=L.filter(o=>o.d<-5e4).slice(0,5), up=L.filter(o=>o.d>5e4).slice(-5).reverse();
    host.append(h2("Из-за чего изменилась выручка",nameNow+": разница с тем, что было "+c.was+", млн сум",1),seg("",VV,()=>why,v=>why=v));
    const two=el("div",{class:"of-two"}), col=(t,I,e)=>{ const w=el("div",{class:"card"}); w.append(el("h3",{text:t})); if(!I.length) w.append(p(e)); else { const u=el("ul",{class:"of-list"}); I.forEach(o=>{ const i=el("li"), n=el("span",{class:"of-n"}); if(why==="pt") pick(n,o.k,"p:"+o.k); else n.append(o.k); n.append(el("small",{text:o.v0>0?(o.v>0?"было "+fmtM(o.v0)+", стало "+fmtM(o.v):"было "+fmtM(o.v0)+", сейчас продаж нет"):"раньше не было, стало "+fmtM(o.v)})); i.append(n,el("b",{class:o.d<0?"down":"up",text:dM(o.d)})); u.append(i); }); w.append(u); } two.append(w); };
    col("Уменьшили выручку",dn,"Никто заметно не упал."); col("Увеличили выручку",up,"Никто заметно не вырос."); host.append(two);
  }
  /* выручка по месяцам или неделям */
  const allSel=X.R.filter(sel), inD=new Set(X.days), mset=new Set(X.days.map(d=>d.slice(0,7))), sumBy=k=>{ const m=new Map(); allSel.forEach(r=>{ const x=k(r); m.set(x,(m.get(x)||0)+r.v); }); return m; }, multi=X.days.length&&X.days[0].slice(0,4)!==X.days[X.days.length-1].slice(0,4);
  let lab=[], val=[], note="";
  if(step==="m"){ const S1=sumBy(r=>r.m), ms=[...mset].sort().slice(-13); lab=ms.map(k=>{ const l=rg.d1.slice(0,7)===k?+rg.d1.slice(8,10):0; return SL.MON[mi(k)]+(multi?" "+k.slice(2,4):"")+(l&&l<SL.daysIn(+k.slice(0,4),+k.slice(5,7))?" (1–"+l+")":""); }); val=ms.map(k=>S1.get(k)||0);
    const f=ms[0], gaps=[]; for(let t=new Date(tms(f+"-01"));iso(t).slice(0,7)<ms[ms.length-1];t.setUTCMonth(t.getUTCMonth()+1)){ const k=iso(t).slice(0,7); if(!mset.has(k)) gaps.push(SL.MON_FULL[mi(k)]); } if(gaps.length) note=". Нет данных: "+gaps.join(", "); }
  else { const S1=sumBy(r=>r.w), ws=X.weeks.filter(w=>{ for(let t=tms(w.from);t<=tms(w.to);t+=DAY) if(inD.has(iso(t))) return true; return false; }).slice(-14); lab=ws.map(w=>fmtD(w.from).slice(0,5)+"–"+fmtD(w.to).slice(0,5)); val=ws.map(w=>S1.get(w.k)||0); if(ws.length&&ws[ws.length-1].part) note=". Последняя неделя ещё не закончилась"; }
  if(val.length>1){ host.append(h2("Как менялась выручка",nameNow+", млн сум"+note,1),seg("",[["m","По месяцам"],["w","По неделям"]],()=>step,v=>step=v)); const cd=el("div",{class:"card chartcard"}), bx=el("div",{class:"chartbox"}); bx.append(el("canvas",{id:"chOf",role:"img","aria-label":"Выручка: "+nameNow})); cd.append(bx); host.append(cd);
    UI.chart("chOf",{type:"bar",data:{labels:lab,datasets:[{label:"Выручка, млн",data:val.map(v=>+(v/1e6).toFixed(1)),backgroundColor:UI.PAL().c1,borderRadius:4,maxBarThickness:64}]},options:{plugins:{legend:{display:false}},scales:{x:{grid:{display:false}},y:{beginAtZero:true}}}}); }
  /* точки */
  if(!one&&what!=="hq"){
    const L=by(A,Z,r=>r.bi).map(o=>{ const t=new Map(); o.rows.forEach(r=>t.set(r.br,(t.get(r.br)||0)+r.v)); const b=[...t].sort((x,y)=>y[1]-x[1])[0]; return Object.assign(o,{bi:o.k,k:nm[o.k],top:b?b[0]:null,g:o.v0>0?o.v/o.v0-1:null,city:BM.branchInfo(nm[o.k]).region}); });
    const F={all:["Все",()=>true],up:["Выросли",o=>o.d>0&&o.v>0],dn:["Упали",o=>o.d<0&&o.v>0],no:["Без продаж за период",o=>!(o.v>0)]}, Q=L.filter(F[had?flt:"all"][1]);
    host.append(h2("Точки","нажмите на название, чтобы увидеть её бренды, товары и оплаты",1)); if(had) host.append(seg("",Object.entries(F).map(([k,[t,f]])=>[k,t+": "+L.filter(f).length]),()=>flt,v=>flt=v));
    host.append(tbox("ofPt")); const ids=new Set(Q.map(o=>o.bi));
    UI.table("ofPt",[{key:"k",label:"Точка",l:1,cls:"strong",render:(td,v)=>pick(td,v,"p:"+v)},{key:"v",label:"Выручка, млн",n:1,f:fmtM},...D,...chk,{key:"crP",label:"В рассрочку",n:1,f:fmtP},...M,...(had?[{key:"g",label:"Изменение, %",n:1,render:(td,v)=>{ td.textContent=v==null?"—":MG.sp(v); }}]:[]),{key:"top",label:"Главный бренд",l:1},...(L.some(o=>o.city)?[{key:"city",label:"Город",l:1}]:[])],Q,{sort:had&&flt==="dn"?"d":had&&flt==="no"?"v0":"v",dir:flt==="dn"?1:-1,page:15,more:["g","top","city"],foot:footOf(A.filter(r=>ids.has(r.bi)),Z.filter(r=>ids.has(r.bi))),empty:"Таких точек нет"});
  }
  /* что покупают и как платят */
  if(A.length){
    const V=sum(A,r=>r.v), gd=l=>[{key:"k",label:l,l:1,cls:l==="Товар"?"name":"strong"},{key:"v",label:"Выручка, млн",n:1,f:fmtM},...D,{key:"s",label:"Доля",n:1,get:o=>o.v/V,f:fmtP},{key:"q",label:"Продано, шт",n:1,f:fmtI},{key:"price",label:"Средняя цена, млн",n:1,f:MG.mln},...M];
    const T=(t,id,cols,L,o)=>{ if(!L.length) return; host.append(h2(t),tbox(id)); UI.table(id,cols,L,Object.assign({sort:"v",foot:footOf(A,Z,{s:null})},o)); };
    T("Бренды","ofBr",gd("Бренд"),by(A,Z,r=>r.br),{}); T("Товары","ofSk",gd("Товар"),by(A,Z,sku).filter(o=>o.v>0),{foot:footOf(A,[],{v0:null,d:null}),more:["s"]}); T("Категории","ofCat",gd("Категория"),by(A,Z,r=>r.c),{});
    T("Оплата","ofPay",[{key:"k",label:"Способ оплаты",l:1,cls:"strong"},{key:"v",label:"Выручка, млн",n:1,f:fmtM},...D,{key:"s",label:"Доля",n:1,get:o=>o.v/V,f:fmtP},...chk,...M],by(A,Z,payName),{});
    const tm=by(A,Z,term), Tr=A.filter(r=>term(r)!=null), cv=sum(Tr,r=>r.v); if(cv>0) T("Сроки рассрочки","ofTerm",[{key:"k",label:"Срок",l:1,cls:"strong",render:(td,v)=>{ td.textContent=v+" мес."; }},{key:"v",label:"Выручка, млн",n:1,f:fmtM},{key:"s",label:"Доля рассрочки",n:1,get:o=>o.v/cv,f:fmtP},...D,...chk],tm,{foot:footOf(Tr,Z.filter(r=>term(r)!=null))});
  }
  /* замолчавшие точки */
  if(pts.length>1&&!one&&(what==="shop"||what==="all")){ const q=silent(X);
    host.append(h2("Давно не продавали","не меньше "+SILENT+" дней без продаж на "+fmtD(X.days.filter(d=>d<=rg.to).pop()||rg.to),1),tbox("ofSil"));
    UI.table("ofSil",[{key:"k",label:"Точка",l:1,cls:"strong",render:(td,v)=>pick(td,v,"p:"+v)},{key:"mon",label:"Раньше в среднем за 30 дней, млн",n:1,f:fmtM},{key:"last",label:"Последняя продажа",l:1,f:fmtD},{key:"days",label:"Дней без продаж",n:1,f:fmtI}],q.L,{sort:"mon",rank:false,empty:"Все точки, которые продавали недавно, продолжают продавать"});
    host.append(p("Дни считаются только по датам, за которые в данных есть продажи."+(q.old?" Ещё "+fmtI(q.old)+" "+plr(q.old,"точка не продаёт","точки не продают","точек не продают")+" больше "+SILENT_MAX+" таких дней: скорее всего, они закрыты или переименованы, в списке их нет.":"")));
  }
  if(BM.can("export")){ const b=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); b.onclick=()=>exportX(b,X,c,A,Z,all,one,had); ctl.append(b); }
  const d=el("details",{class:"method"}); d.append(el("summary",{text:"Как считается офлайн"})); [
    "Офлайн — продажи в точках, кроме онлайн-складов. Хамби, маркетплейсы и B2B сюда не входят, как и в «Каналах и брендах».",
    "«Головной» показан отдельно: его крупные продажи скрывают то, что происходит в магазинах. Чтобы отделить так же другую точку, поставьте ей тип «Офис» в «Настройки» → «Параметры» → «Справочник филиалов».",
    "Опт — заказ от "+X.bulk+" штук, порог меняется в «Параметрах». Опт самого «Головного» остаётся в строке «Головной». Если выбрана одна точка, показаны все её продажи вместе с оптом.",
    "Вклад покупок: на сколько изменилась бы выручка, если бы изменилось только число чеков. Вклад среднего чека — остальная часть разницы.",
    ...(money()?["Маржа — колонка «Разница» из ERP, до комиссий рассрочки."]:[])].forEach(t=>d.append(el("p",{text:t}))); host.append(d);
}
async function exportX(btn,X,c,A,Z,all,one,had){
  if(!BM.can("export")) return; btn.disabled=true; const old=btn.textContent; btn.textContent="Готовлю файл…";
  try{
    const XL=await BM.parse.loadXLSX(), wb=XL.utils.book_new(), r0=v=>v==null||!isFinite(v)?null:Math.round(v), pc=v=>v==null||!isFinite(v)?null:+v.toFixed(4), mg=money();
    const add=(n,rows)=>{ const ws=XL.utils.aoa_to_sheet(rows); ws["!cols"]=rows[0].map((h,i)=>({wch:i?Math.max(12,String(h).length+2):34})); XL.utils.book_append_sheet(wb,ws,n); };
    const H=l=>[l,"Выручка, сум",...(had?["Было, сум","Изменение, сум"]:[]),"Шт","Чеков","Средний чек, сум","В рассрочку, доля",...(mg?["Маржа, сум","Маржа, доля"]:[])], row=(k,o)=>[k,r0(o.v),...(had?[r0(o.v0),r0(o.v-o.v0)]:[]),o.q,o.n,r0(o.chk),pc(o.crP),...(mg?[r0(o.mar),pc(o.marP)]:[])], sh=(n,l,L,f)=>add(n,[H(l),...L.sort((a,b)=>b.v-a.v).map(o=>row(f?f(o.k):o.k,o))]);
    if(!one) add("Состав",[H("Часть"),...["shop","hq","bulk"].map(k=>row(PART[k],Object.assign({},all.a[k],{v0:all.z[k].v})))]);
    if(!one) sh("Точки","Точка",by(A,Z,r=>r.bi),k=>X.nm[k]);
    sh("Бренды","Бренд",by(A,Z,r=>r.br)); sh("Товары","Товар",by(A,Z,sku)); sh("Категории","Категория",by(A,Z,r=>r.c)); sh("Оплата","Способ оплаты",by(A,Z,payName)); const t=by(A,Z,term); if(t.length) sh("Сроки рассрочки","Срок",t,k=>k+" мес.");
    if(!one) add("Давно не продавали",[["Точка","Раньше за 30 дней, сум","Последняя продажа","Дней без продаж"],...silent(X).L.sort((a,b)=>b.mon-a.mon).map(o=>[o.k,r0(o.mon),o.last,o.days])]);
    add("О файле",[["Параметр","Значение"],["Показано",one||PART[what]],["Период",X.rg.from+" – "+X.rg.to],["Сравнение",had?c.from+" – "+c.to:"нет данных"],["Суммы",BM.basisTxt()+", в сумах"],["Фильтр",[BM.catLabel(S.filt.cat),S.filt.brand].filter(Boolean).join(", ")||"нет"],["Опт","заказ от "+X.bulk+" шт"]]);
    XL.writeFile(wb,"beemarket-offline-"+X.rg.from+"_"+X.rg.to+BM.fileBasis()+".xlsx");
  }catch(e){ console.error(e); window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  btn.disabled=false; btn.textContent=old;
}
UI.register("offline",offline);
BM.offline={load,compareTo,agg,silent};
})();
