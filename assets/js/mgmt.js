/* BeeMarket Stock Monitor — раздел «Управление»: управленческая аналитика для руководителя.
   1. Сводка недели — 5–7 строк текста для отчёта или мессенджера.
   2. План и прогноз месяца — прогноз по темпу текущих дней с поправкой на день недели, по каналам и брендам.
   3. Факторы выручки — разложение изменения выручки (или маржи) на объём, структуру и цену (price-volume-mix).
   4. Симулятор уценки — сравнение «уценить сейчас» и «ждать» с учётом стоимости капитала и обесценения.
   Продажи берутся из той же базы, что и раздел «Продажи» (без отмен, списаний и строк с суммой 0),
   сток и неликвид — из модели стока (BM.compute). */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, {el,$,sum,css,fmtM,fmtI,fmtP,fmtD,fmt1,toNum}=BM.H;
const MONF=SL.MON_FULL, Z80=1.2816;                       // квантиль нормального распределения для 80%-го интервала
const SUBS=[["summary","Сводка недели"],["plan","План и прогноз"],["pvm","Факторы выручки"],["md","Симулятор уценки"]];
let sub="summary";
try{ const v=localStorage.getItem("bm-mtab"); if(SUBS.some(([k])=>k===v)) sub=v; }catch(_){}

/* ---------- мелочи ---------- */
const DAY=864e5, tms=d=>Date.parse(d+"T00:00:00Z"), iso=t=>new Date(t).toISOString().slice(0,10);
const dow=d=>(new Date(tms(d)).getUTCDay()+6)%7;           // понедельник = 0
const mon=mk=>MONF[+mk.slice(5,7)-1], monCap=mk=>{ const s=mon(mk); return s[0].toUpperCase()+s.slice(1); };
const monGen=mk=>({январь:"января",февраль:"февраля",март:"марта",апрель:"апреля",май:"мая",июнь:"июня",июль:"июля",август:"августа",сентябрь:"сентября",октябрь:"октября",ноябрь:"ноября",декабрь:"декабря"})[mon(mk)];
const mln=v=>v==null||!isFinite(v)?"—":(v<0?"−":"")+(Math.abs(v)/1e6).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1});
const sm=v=>v==null||!isFinite(v)?"—":(v>0?"+":v<0?"−":"±")+mln(Math.abs(v));          // ±млн
const sp=v=>v==null||!isFinite(v)?"—":(v>0?"+":v<0?"−":"±")+(Math.abs(v)*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";
const spp=v=>v==null||!isFinite(v)?"—":(v>0?"+":v<0?"−":"±")+(Math.abs(v)*100).toLocaleString("ru-RU",{minimumFractionDigits:1,maximumFractionDigits:1})+" п.п.";
const filtered=()=>!!(S.filt.cat||S.filt.brand);
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id});
function chartCard(host,title,note,id,cls){ const c=el("div",{class:"card chartcard"}); c.append(el("h3",{text:title})); if(note) c.append(el("p",{class:"note",text:note}));
  const b=el("div",{class:"chartbox "+(cls||"big")}); b.append(el("canvas",{id,role:"img","aria-label":title})); c.append(b); host.append(c); return c; }
function seg(label,opts,get,set){ const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label}));
  const g=el("div",{class:"chips",role:"group","aria-label":label||"Вид"});
  opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===get()),text:t}); b.onclick=()=>{ set(k); render(); }; g.append(b); });
  w.append(g); return w; }
function pick(label,id,opts,get,set){ const w=el("label",{class:"ctl",for:id}); w.append(el("span",{class:"ctl-lab",text:label}));
  const s=el("select",{id}); opts.forEach(([k,t])=>s.append(el("option",{value:k,text:t}))); s.value=get(); if(s.value!==get()&&opts.length){ set(opts[0][0]); s.value=opts[0][0]; }
  s.onchange=()=>{ set(s.value); render(); }; w.append(s); return w; }
function alertBox(kind,text){ return el("div",{class:"msg "+kind+" mg-alert",role:"status",text}); }
/* модель стока без фильтра «Склад» (раздел «Управление» смотрит на компанию целиком в пределах фильтров категории и бренда) */
function stockModel(){ const f=S.filt; S.filt=Object.assign({},f,{chan:""}); try{ return BM.compute(); } finally{ S.filt=f; } }

/* ================= ПРОГНОЗ МЕСЯЦА =================
   Индекс дня недели: средняя выручка по каждому дню недели за последние 8 недель данных, делённая на среднее по 7 дням
   (w = 1 — обычный день; 1,2 — день на 20% сильнее). Темп месяца очищается от этого эффекта:
     темп = факт с начала месяца / Σ w(прошедших дней);  прогноз = факт + темп × Σ w(оставшихся дней).
   80%-й интервал: σ — разброс очищенной дневной выручки (факт_t / w_t) по прошедшим дням, n — их число;
     Var = W_ост² · σ²/n (неточность темпа) + σ² · Σ w_ост² (случайность будущих дней); ± 1,28·√Var. */
function dowWeights(rows,d1){
  const from=iso(tms(d1)-55*DAY), day=new Map();
  for(const r of rows){ if(r.d>=from&&r.d<=d1) day.set(r.d,(day.get(r.d)||0)+r.v); }
  const tot=[0,0,0,0,0,0,0], cnt=[0,0,0,0,0,0,0];
  for(let t=Math.max(tms(from),tms(C().d0)); t<=tms(d1); t+=DAY){ const d=iso(t), k=dow(d); tot[k]+=day.get(d)||0; cnt[k]++; }
  const avg=tot.map((x,i)=>cnt[i]?x/cnt[i]:null), ok=avg.filter(x=>x!=null&&x>0), mean=ok.length?sum(ok,x=>x)/ok.length:0;
  const enough=cnt.every(c=>c>=2)&&mean>0;
  return {w:avg.map(a=>enough&&a!=null&&a>0?a/mean:1),enough,weeks:Math.min(...cnt)};
}
function forecast(rows,mk,d1,W,val){
  val=val||(r=>r.v);
  const y=+mk.slice(0,4), m=+mk.slice(5,7), dim=SL.daysIn(y,m), last=d1.slice(0,7)===mk?+d1.slice(8,10):dim;
  const act=new Float64Array(dim+1);
  for(const r of rows){ if(r.m===mk){ const dd=+r.d.slice(8,10); if(dd<=last) act[dd]+=val(r); } }
  const wd=t=>W.w[dow(mk+"-"+String(t).padStart(2,"0"))];
  let mtd=0,Wel=0; const x=[];
  for(let t=1;t<=last;t++){ mtd+=act[t]; Wel+=wd(t); x.push(act[t]/wd(t)); }
  let Wrem=0,W2=0; for(let t=last+1;t<=dim;t++){ Wrem+=wd(t); W2+=wd(t)**2; }
  const rate=Wel>0?mtd/Wel:0, n=x.length, mean=n?sum(x,v=>v)/n:0, sd=n>1?Math.sqrt(sum(x,v=>(v-mean)**2)/(n-1)):0;
  const half=Z80*Math.sqrt(Wrem*Wrem*sd*sd/Math.max(n,1)+sd*sd*W2), fc=mtd+rate*Wrem;
  // нарастающие ряды для графика
  const cum=[], fcs=[], lo=[], hi=[]; let c=0, cw=0, cw2=0;
  for(let t=1;t<=dim;t++){
    if(t<=last){ c+=act[t]; cum.push(c); fcs.push(t===last?c:null); lo.push(t===last?c:null); hi.push(t===last?c:null); }
    else { cw+=wd(t); cw2+=wd(t)**2; const f=mtd+rate*cw, h=Z80*Math.sqrt(cw*cw*sd*sd/Math.max(n,1)+sd*sd*cw2); cum.push(null); fcs.push(f); lo.push(f-h); hi.push(f+h); }
  }
  return {mk,dim,last,mtd,fc,lo:fc-half,hi:fc+half,rate,Wrem,closed:last>=dim,n,act,cum,fcs,loS:lo,hiS:hi,wd};
}
const planOf=mk=>(S.params.salesPlans||{})[mk]||{};
function C(){ return SL.base(); }

/* ---------- KPI шапки раздела (общие для всех подвкладок) ---------- */
function headTiles(){
  const B=C(), mk=B.months[B.months.length-1], W=dowWeights(B.rows,B.d1), F=forecast(B.rows,mk,B.d1,W);
  const FM=forecast(B.rows.filter(r=>r.mrev>0),mk,B.d1,W,r=>r.mar), FR=forecast(B.rows.filter(r=>r.mrev>0),mk,B.d1,W,r=>r.mrev);
  const pT=filtered()?null:planOf(mk).total, gen=monGen(mk);
  const st=pT?F.fc/pT:null;
  UI.tiles("kpiMg",[
    {lab:"Факт с 1 по "+F.last+" "+gen,val:mln(F.mtd),u:"млн",sub:F.last+" из "+F.dim+" дн. · темп "+mln(F.rate)+" млн в средний день"},
    {lab:F.closed?"Итог: "+mon(mk):"Прогноз на "+mon(mk),val:mln(F.fc),u:"млн",cls:st==null?"attn":st>=1?"ok attn":"bad attn",
      sub:F.closed?"месяц закрыт":"80%: "+mln(F.lo)+"–"+mln(F.hi)+" млн"},
    {lab:"План на "+mon(mk),val:pT?mln(pT):"—",u:pT?"млн":"",sub:pT?(F.closed?"выполнено ":"прогноз = ")+fmtP(st)+" · "+sm(F.fc-pT)+" млн":filtered()?"фильтр в шапке — план не сравнивается":"не задан — «План и прогноз»"},
    {lab:"Валовая маржа, "+(F.closed?"итог":"прогноз"),val:mln(FM.fc),u:"млн",sub:(FR.fc>0?fmtP(FM.fc/FR.fc)+" выручки":"")+" · факт "+mln(FM.mtd)+" млн"}
  ]);
  return {B,mk,W,F,pT};
}

/* ================= 1. СВОДКА НЕДЕЛИ ================= */
let wkPick="";
function weekAgg(rows){
  const o={v:0,q:0,mar:0,mrev:0,ch:new Map(),br:new Map(),sku:new Map()};
  for(const r of rows){ o.v+=r.v; o.q+=r.q; o.mar+=r.mar; o.mrev+=r.mrev; o.ch.set(r.ch,(o.ch.get(r.ch)||0)+r.v); o.br.set(r.br,(o.br.get(r.br)||0)+r.v);
    const s=o.sku.get(r.s)||{n:r.pn,mar:0,v:0}; s.mar+=r.mar; s.v+=r.v; o.sku.set(r.s,s); }
  o.marP=o.mrev>0?o.mar/o.mrev:null; o.avg=o.q>0?o.v/o.q:null; return o;
}
function movers(cur,prev,minShare){
  const keys=new Set([...cur.keys(),...prev.keys()]), tot=[...cur.values()].reduce((a,b)=>a+b,0);
  const a=[...keys].map(k=>({k,d:(cur.get(k)||0)-(prev.get(k)||0),p:prev.get(k)>0?(cur.get(k)||0)/prev.get(k)-1:null,c:cur.get(k)||0}))
    .filter(x=>x.c>=tot*(minShare||0)||Math.abs(x.d)>=tot*(minShare||0));
  const up=a.filter(x=>x.d>0).sort((x,y)=>y.d-x.d).slice(0,2), dn=a.filter(x=>x.d<0).sort((x,y)=>x.d-y.d).slice(0,2);
  const f=x=>x.k+" "+sm(x.d)+" млн"+(x.p!=null?" ("+sp(x.p)+")":" (новое)");
  return {up:up.map(f).join(", "),dn:dn.map(f).join(", ")};
}
function summaryText(B,wk,H){
  const ws=B.weeks, i=ws.findIndex(w=>w.k===wk), w=ws[i], p=ws[i-1];
  const cur=weekAgg(B.rows.filter(r=>r.w===w.k)), prev=p?weekAgg(B.rows.filter(r=>r.w===p.k)):null;
  const L=[], rng=w=>fmtD(w.from).slice(0,5)+"–"+fmtD(w.to).slice(0,5);
  const head="BeeMarket · неделя "+w.n+" ("+rng(w)+")"+(filtered()?" · фильтр: "+[S.filt.cat,S.filt.brand].filter(Boolean).join(", "):"");
  L.push("Выручка "+mln(cur.v)+" млн"+(prev?" ("+sp(prev.v>0?cur.v/prev.v-1:null)+" к нед. "+p.n+")":"")+
    ", валовая маржа "+mln(cur.mar)+" млн — "+fmtP(cur.marP)+(prev&&prev.marP!=null&&cur.marP!=null?" ("+spp(cur.marP-prev.marP)+")":"")+
    "; "+fmtI(cur.q)+" шт, средний чек "+mln(cur.avg)+" млн"+(prev&&prev.avg?" ("+sp(cur.avg/prev.avg-1)+")":"")+".");
  if(prev){
    const c=movers(cur.ch,prev.ch,0), b=movers(cur.br,prev.br,0.01);
    L.push("Каналы: рост — "+(c.up||"нет")+"; падение — "+(c.dn||"нет")+".");
    L.push("Бренды: рост — "+(b.up||"нет")+"; падение — "+(b.dn||"нет")+".");
  }
  const F=H.F, pT=H.pT;
  L.push(monCap(H.mk)+": факт "+mln(F.mtd)+" млн за "+F.last+" дн., "+(F.closed?"итог":"прогноз "+mln(F.fc)+" млн (80%: "+mln(F.lo)+"–"+mln(F.hi)+")")+
    (pT?", "+fmtP(F.fc/pT)+" плана"+(F.fc<pT?" — не хватает "+mln(pT-F.fc)+" млн":" — план выполняется"):"")+".");
  const M=stockModel();
  if(M){ const T=M.T;
    L.push("Сток "+mln(T.st)+" млн по себестоимости, покрытие "+fmt1(T.cov)+" мес; без продаж за "+M.days+" дн. — "+mln(T.dead)+" млн ("+fmtP(T.dead/(T.st||1))+"), сверх нормы — "+mln(T.excess)+" млн; стоимость владения излишком "+mln(T.carry)+" млн в месяц.");
    const risk=M.L.map(a=>({a,m:a.status==="Dead stock"?a.st:a.excess,why:a.status==="Dead stock"?"без продаж "+M.days+" дн.":"покрытие "+fmt1(a.cov)+" мес при норме "+fmt1(a.tgt)}))
      .filter(x=>x.m>0).sort((x,y)=>y.m-x.m).slice(0,3);
    if(risk.length) L.push("Топ-3 проблемы по стоку: "+risk.map((x,j)=>(j+1)+") "+x.a.n+" — "+mln(x.m)+" млн, "+x.why).join("; ").replace(/\.$/,"")+".");
    const loss=[...cur.sku.values()].filter(s=>s.mar<0);
    if(loss.length) L.push("Продажи ниже себестоимости за неделю: "+loss.length+" SKU, "+sm(sum(loss,s=>s.mar))+" млн маржи.");
  }
  return [head,...L.map((t,i)=>(i+1)+". "+t)].join("\n");
}
function vSummary(host,H){
  const B=H.B, full=B.weeks.filter(w=>!w.part&&B.rows.some(r=>r.w===w.k));
  if(!full.length){ host.append(el("div",{class:"empty",text:"Нет ни одной полной недели продаж."})); return; }
  if(!full.some(w=>w.k===wkPick)) wkPick=full[full.length-1].k;
  $("mgCtl").append(pick("Неделя","mgWeek",full.slice().reverse().map(w=>[w.k,"Неделя "+w.n+" · "+fmtD(w.from).slice(0,5)+"–"+fmtD(w.to).slice(0,5)]),()=>wkPick,v=>wkPick=v));
  const txt=summaryText(B,wkPick,H);
  const card=el("div",{class:"card summary-card"});
  card.append(el("h3",{text:"Сводка для руководителя"}),el("p",{class:"note",text:"Последняя полная неделя к предыдущей; сток — на дату последней загрузки. Текст можно скопировать в отчёт или мессенджер."}));
  const pre=el("div",{class:"summary-text",id:"mgSummary",tabindex:"0"}); pre.textContent=txt; card.append(pre);
  const bar=el("div",{class:"toolbar"}), cp=el("button",{type:"button",class:"btn",text:"Скопировать"}), ms=el("span",{class:"small muted",role:"status"});
  cp.onclick=async()=>{ try{ await navigator.clipboard.writeText(txt); ms.textContent="Скопировано ✓"; }catch(_){ const r=document.createRange(); r.selectNodeContents(pre); const s=getSelection(); s.removeAllRanges(); s.addRange(r); ms.textContent="Выделено — нажмите Ctrl+C"; } };
  bar.append(cp,ms); card.append(bar); host.append(card);
  // таблица: неделя к неделе
  const ws=B.weeks, i=ws.findIndex(w=>w.k===wkPick), wk=ws[i], pw=ws[i-1];
  const a=weekAgg(B.rows.filter(r=>r.w===wk.k)), b=pw?weekAgg(B.rows.filter(r=>r.w===pw.k)):null;
  const rows=[["Выручка, млн",a.v,b&&b.v,mln,1],["Продано, шт",a.q,b&&b.q,fmtI,1],["Средний чек, млн",a.avg,b&&b.avg,mln,1],["Валовая маржа, млн",a.mar,b&&b.mar,mln,1],["Валовая маржа, %",a.marP,b&&b.marP,fmtP,0]]
    .map(([k,c,p,f,rel])=>({k,c,p,f,d:p==null||c==null?null:rel?(p?c/p-1:null):c-p,rel}));
  host.append(h2("Неделя "+wk.n+(pw?" к неделе "+pw.n:"")),tbox("mgWkT"));
  UI.table("mgWkT",[{key:"k",label:"Показатель",l:1},{key:"c",label:"Нед. "+wk.n,n:1,render:(td,v,r)=>{ td.textContent=r.f(v); }},
    {key:"p",label:pw?"Нед. "+pw.n:"—",n:1,render:(td,v,r)=>{ td.textContent=v==null?"—":r.f(v); }},
    {key:"d",label:"Изменение",n:1,render:(td,v,r)=>{ if(v==null){ td.textContent="—"; return; } td.textContent=r.rel?sp(v):spp(v); td.classList.add(v>0?"up":v<0?"down":""); }}],rows,{});
}

/* ================= 2. ПЛАН И ПРОГНОЗ ================= */
function segTable(id,keys,keyOf,H,planKey){
  const B=H.B, mk=H.mk, pm=B.months[B.months.length-2], pl=filtered()?{}:(planOf(mk)[planKey]||{});
  const rows=keys.map(k=>{ const R=B.rows.filter(r=>keyOf(r)===k), F=forecast(R,mk,B.d1,H.W), prev=pm?sum(R.filter(r=>r.m===pm),r=>r.v):null, p=pl[k]||null;
    return {k,mtd:F.mtd,fc:F.fc,lo:F.lo,hi:F.hi,prev,g:prev>0?F.fc/prev-1:null,p,ex:p?F.fc/p:null,gap:p?F.fc-p:null,need:p&&!F.closed&&F.Wrem>0?(p-F.mtd)/F.Wrem:null,rate:F.rate}; })
    .filter(r=>r.mtd>0||r.prev>0||r.p);
  const hasPlan=rows.some(r=>r.p);
  const cols=[{key:"k",label:"",l:1},{key:"mtd",label:"Факт, млн",n:1,f:mln},{key:"fc",label:H.F.closed?"Итог, млн":"Прогноз, млн",n:1,f:mln,cls:"strong"},
    ...(H.F.closed?[]:[{key:"lo",label:"Диапазон 80%",n:1,get:r=>r.lo,render:(td,v,r)=>{ td.textContent=mln(r.lo)+"–"+mln(r.hi); td.classList.add("muted"); }}]),
    {key:"prev",label:pm?monCap(pm)+", млн":"Прошлый месяц",n:1,f:mln},{key:"g",label:"К прошлому месяцу",n:1,render:(td,v)=>{ td.textContent=sp(v); if(v) td.classList.add(v>0?"up":"down"); }},
    ...(hasPlan?[{key:"p",label:"План, млн",n:1,f:mln},{key:"ex",label:"Прогноз / план",n:1,render:(td,v)=>{ if(v==null){ td.textContent="—"; return; } td.textContent=(v>=1?"✓ ":"✕ ")+fmtP(v); td.classList.add(v>=1?"up":"down"); }},
      {key:"gap",label:"Отклонение, млн",n:1,render:(td,v)=>{ td.textContent=sm(v); if(v) td.classList.add(v>0?"up":"down"); }},
      ...(H.F.closed?[]:[{key:"need",label:"Нужно в день / темп",n:1,get:r=>r.need,render:(td,v,r)=>{ td.textContent=v==null?"—":mln(Math.max(0,v))+" / "+mln(r.rate); if(v!=null) td.classList.add(r.rate>=v?"up":"down"); }}])]:[])];
  const T={mtd:sum(rows,r=>r.mtd),fc:sum(rows,r=>r.fc),prev:sum(rows,r=>r.prev||0),p:hasPlan?sum(rows,r=>r.p||0):null};
  UI.table(id,cols,rows,{sort:"fc",foot:{mtd:T.mtd,fc:T.fc,prev:T.prev,p:T.p}});
}
function vPlan(host,H){
  const {B,mk,F,pT,W}=H, gen=monGen(mk);
  if(!F.closed&&F.last<5) host.append(alertBox("info","С начала месяца пока "+F.last+" дн. данных — прогноз неустойчив, ориентируйтесь на диапазон."));
  if(filtered()) host.append(alertBox("info","Включён фильтр в шапке ("+[S.filt.cat,S.filt.brand].filter(Boolean).join(", ")+") — прогноз по отфильтрованным продажам, план компании не сравнивается."));
  else if(pT&&!F.closed){
    const gap=F.fc-pT, need=(pT-F.mtd)/F.Wrem;
    if(gap>=0) host.append(alertBox(F.lo<pT?"warn":"ok","Идём к выполнению плана: прогноз "+mln(F.fc)+" млн — "+fmtP(F.fc/pT)+" плана ("+sm(gap)+" млн)."+(F.lo<pT?" Но при слабом сценарии (нижняя граница "+mln(F.lo)+" млн) план не выполняется — запас небольшой.":"")));
    else host.append(alertBox(F.hi<pT?"err":"warn","К концу "+gen+" не дотягиваем до плана на "+mln(-gap)+" млн (прогноз "+fmtP(F.fc/pT)+"). Чтобы выполнить план, нужно продавать в средний день "+mln(need)+" млн вместо текущих "+mln(F.rate)+" ("+sp(need/F.rate-1)+")."+(F.hi<pT?" Даже оптимистичный сценарий ("+mln(F.hi)+" млн) ниже плана.":"")));
  } else if(pT&&F.closed) host.append(alertBox(F.mtd>=pT?"ok":"err",monCap(mk)+" закрыт: "+mln(F.mtd)+" млн — "+fmtP(F.mtd/pT)+" плана ("+sm(F.mtd-pT)+" млн)."));
  else if(!pT) host.append(alertBox("info","План на "+mon(mk)+" не задан — задайте его в таблице ниже (итого, бренды и каналы), и прогноз сравнится с планом."));
  // график: нарастающий итог месяца
  const days=Array.from({length:F.dim},(_,i)=>String(i+1)), p=UI.PAL(), pm=B.months[B.months.length-2];
  const pace=pT&&!filtered()?(()=>{ let tot=0; for(let t=1;t<=F.dim;t++) tot+=F.wd(t); let c=0; return days.map((_,i)=>{ c+=F.wd(i+1); return pT*c/tot/1e6; }); })():null;
  let prevCum=null; if(!pace&&pm){ const PF=forecast(B.rows,pm,B.d1,W); prevCum=PF.cum.map(v=>v==null?null:v/1e6); }
  const toM=a=>a.map(v=>v==null?null:+(v/1e6).toFixed(2));
  const ds=[
    {label:"Факт нарастающим",data:toM(F.cum),borderColor:p.ink,backgroundColor:p.ink,borderWidth:2.5,pointRadius:0,tension:.15,order:1},
    ...(F.closed?[]:[{label:"Прогноз",data:toM(F.fcs),borderColor:p.accent,backgroundColor:p.accent,borderDash:[6,4],borderWidth:2.5,pointRadius:0,tension:.15,order:2},
      {label:"80%: нижняя граница",data:toM(F.loS),borderColor:"transparent",backgroundColor:"transparent",pointRadius:0,order:4},
      {label:"Диапазон 80%",data:toM(F.hiS),borderColor:"transparent",backgroundColor:css("--accent-soft"),fill:"-1",pointRadius:0,order:5}]),
    ...(pace?[{label:"План (с учётом дней недели)",data:pace.map(v=>+v.toFixed(2)),borderColor:p.ok,backgroundColor:p.ok,borderDash:[2,3],borderWidth:2,pointRadius:0,order:3}]:[]),
    ...(prevCum?[{label:monCap(pm)+" нарастающим",data:prevCum.slice(0,F.dim),borderColor:p.muted,backgroundColor:p.muted,borderWidth:1.5,pointRadius:0,order:6}]:[])];
  chartCard(host,monCap(mk)+": факт, прогноз"+(pace?" и план":""),"млн сум нарастающим итогом по дням; пунктир — прогноз по темпу с поправкой на день недели, заливка — 80%-й диапазон","chMgPlan");
  UI.chart("chMgPlan",{type:"line",data:{labels:days,datasets:ds},options:{interaction:{mode:"index",intersect:false},
    plugins:{legend:{labels:{color:p.ink,boxWidth:12,filter:i=>i.text!=="80%: нижняя граница"}},tooltip:{filter:i=>i.dataset.label!=="80%: нижняя граница"&&i.raw!=null,callbacks:{title:it=>it[0].label+" "+gen,label:c=>" "+c.dataset.label+": "+(c.dataset.label==="Диапазон 80%"?mln(F.loS[c.dataIndex])+"–"+mln(F.hiS[c.dataIndex]):(+c.raw).toLocaleString("ru-RU",{maximumFractionDigits:1}))+" млн"}}},
    scales:{x:{grid:{display:false},ticks:{maxRotation:0,autoSkip:true}},y:{beginAtZero:true,ticks:{callback:v=>v.toLocaleString("ru-RU")}}}}});
  const keysCh=[...SL.CH,...(B.rows.some(r=>r.ch===SL.CHX)?[SL.CHX]:[])];
  host.append(h2("По каналам",F.closed?"итог месяца":"факт, прогноз и план на "+mon(mk)),tbox("mgPlanCh"));
  segTable("mgPlanCh",keysCh,r=>r.ch,H,"channels");
  host.append(h2("По брендам","бренды из параметров «Продажи», остальные — Others"),tbox("mgPlanBr"));
  segTable("mgPlanBr",[...B.top,"Others"],r=>r.b6,H,"brands");
  const wt=W.w.map((x,i)=>["Пн","Вт","Ср","Чт","Пт","Сб","Вс"][i]+" "+x.toLocaleString("ru-RU",{maximumFractionDigits:2})).join(" · ");
  const det=el("details",{class:"method"}); det.append(el("summary",{text:"Как считается прогноз"}));
  [ "Индекс дня недели — средняя выручка в этот день недели за последние 8 недель данных, делённая на среднюю по всем дням: "+wt+(W.enough?"":" (данных меньше двух недель — индексы не применяются)")+".",
    "Темп = факт с начала месяца ÷ сумма индексов прошедших дней — выручка «среднего» дня без эффекта выходных и будней.",
    "Прогноз = факт + темп × сумма индексов оставшихся дней. Каналы и бренды считаются так же, поэтому их прогнозы в сумме равны общему.",
    "Диапазон 80%: учитывает и неточность самого темпа (чем меньше прошло дней, тем шире), и случайность будущих дней. В 8 месяцах из 10 итог окажется внутри.",
    "«Нужно в день» = (план − факт) ÷ сумма индексов оставшихся дней — сколько продавать в средний день, чтобы выйти на план.",
    "Не учитываются праздники, акции и сезонные события, которых не было в последних 8 неделях — их влияние оценивайте сами."
  ].forEach(t=>det.append(el("p",{class:"small",text:t})));
  host.append(det);
  if(!filtered()) SL.planEditor(host);
}

/* ================= 3. ФАКТОРЫ ВЫРУЧКИ (price-volume-mix) =================
   Выручка R = Σ Pᵢ·Qᵢ по сегментам i (бренд, канал, категория или модель). Изменение базового периода 0 → отчётного 1:
     объём      = (Q₁ − Q₀) · P̄₀                   P̄₀ = R₀/Q₀ — средняя цена базы, Q — штуки всего
     структура  = Σ (s₁ᵢ − s₀ᵢ) · Q₁ · P₀ᵢ          s — доля сегмента в штуках
     цена       = Σ (P₁ᵢ − P₀ᵢ) · Q₁ᵢ               P — средняя цена сегмента
   Сумма трёх эффектов равна R₁ − R₀ точно. Новый сегмент (Q₀ = 0) входит в структуру (P₀ := P₁), выбывший — тоже.
   Для валовой маржи то же с маржой на единицу вместо цены. Эффект по сегменту: объём·s₀ᵢ + структура + цена = ΔRᵢ. */
let pvMetric="rev", pvDim="br", pvBase="", pvRep="", pvLfl=true;
const DIMS=[["br","Бренды"],["ch","Каналы"],["c","Категории"],["s","Модели"]];
function pvm(r0,r1,key,label,metric){
  const val=metric==="mar"?(r=>r.mar):(r=>r.v), use=metric==="mar"?(r=>r.mrev>0):(()=>true);
  const G=new Map(), g=(k,r)=>{ let o=G.get(k); if(!o){ o={k,name:label(r),Q0:0,Q1:0,V0:0,V1:0}; G.set(k,o); } return o; };
  for(const r of r0) if(use(r)){ const o=g(key(r),r); o.Q0+=r.q; o.V0+=val(r); }
  for(const r of r1) if(use(r)){ const o=g(key(r),r); o.Q1+=r.q; o.V1+=val(r); }
  const A=[...G.values()], Q0=sum(A,a=>a.Q0), Q1=sum(A,a=>a.Q1), V0=sum(A,a=>a.V0), V1=sum(A,a=>a.V1), P0b=Q0>0?V0/Q0:0;
  for(const a of A){ a.s0=Q0>0?a.Q0/Q0:0; a.s1=Q1>0?a.Q1/Q1:0; a.P1=a.Q1>0?a.V1/a.Q1:null; a.P0=a.Q0>0?a.V0/a.Q0:(a.P1||0); if(a.P1==null) a.P1=a.P0;
    a.vol=(Q1-Q0)*a.s0*a.P0; a.mix=(a.s1-a.s0)*Q1*a.P0; a.price=(a.P1-a.P0)*a.Q1; a.d=a.V1-a.V0; a.isNew=a.Q0===0&&a.Q1>0; a.gone=a.Q1===0&&a.Q0>0; }
  const vol=(Q1-Q0)*P0b, mix=sum(A,a=>a.mix), price=sum(A,a=>a.price);
  return {A,Q0,Q1,V0,V1,P0b,P1b:Q1>0?V1/Q1:0,vol,mix,price,check:V1-V0-(vol+mix+price)};
}
function vPVM(host,H){
  const B=H.B, ms=B.months, ctl=$("mgCtl");
  if(ms.length<2){ host.append(el("div",{class:"empty",text:"Нужны продажи хотя бы за два месяца. Загрузите отчёт по продажам с начала года — история накопится."})); return; }
  if(!ms.includes(pvRep)) pvRep=ms[ms.length-1];
  if(!ms.includes(pvBase)||pvBase>=pvRep) pvBase=ms[ms.indexOf(pvRep)-1]||ms[0];
  const repLast=B.d1.slice(0,7)===pvRep?+B.d1.slice(8,10):SL.daysIn(+pvRep.slice(0,4),+pvRep.slice(5,7));
  const repPartial=repLast<SL.daysIn(+pvRep.slice(0,4),+pvRep.slice(5,7));
  const baseFirst=B.d0.slice(0,7)===pvBase?+B.d0.slice(8,10):1;
  ctl.append(seg("Показатель",[["rev","Выручка"],["mar","Валовая маржа"]],()=>pvMetric,v=>pvMetric=v),
    seg("Разрез",DIMS,()=>pvDim,v=>pvDim=v),
    pick("База","mgPvBase",ms.filter(m=>m<pvRep).map(m=>[m,monCap(m)+" "+m.slice(0,4)]),()=>pvBase,v=>pvBase=v),
    pick("Отчёт","mgPvRep",ms.slice(1).map(m=>[m,monCap(m)+" "+m.slice(0,4)]),()=>pvRep,v=>{ pvRep=v; if(pvBase>=v) pvBase=ms[ms.indexOf(v)-1]; }));
  const lflOn=repPartial&&pvLfl;
  if(repPartial) ctl.append(seg("Сравнение",[["lfl","Те же дни: 1–"+repLast],["full","Целые месяцы"]],()=>pvLfl?"lfl":"full",v=>pvLfl=v==="lfl"));
  const inM=(r,mk,lim)=>r.m===mk&&(!lim||+r.d.slice(8,10)<=lim);
  const r0=B.rows.filter(r=>inM(r,pvBase,lflOn?repLast:0)), r1=B.rows.filter(r=>inM(r,pvRep,0));
  const notes=[];
  if(baseFirst>1) notes.push("в базе есть данные только с "+baseFirst+" "+monGen(pvBase)+" — база неполная");
  if(repPartial&&!lflOn) notes.push(monCap(pvRep)+" неполный ("+repLast+" дн.) — сравнение с целым месяцем занижает отчёт; включите «Те же дни»");
  notes.forEach(t=>host.append(alertBox("warn","Внимание: "+t+".")));
  const keyF={br:r=>r.br,ch:r=>r.ch,c:r=>r.c,s:r=>r.s}[pvDim], labF={br:r=>r.br,ch:r=>r.ch,c:r=>r.c,s:r=>S.data.skus[r.s][1]}[pvDim];
  const R=pvm(r0,r1,keyF,labF,pvMetric), mar=pvMetric==="mar", what=mar?"Валовая маржа":"Выручка", pLab=mar?"Маржа на единицу":"Цена";
  if(!R.Q0||!R.Q1){ host.append(el("div",{class:"empty",text:"В одном из периодов нет продаж."})); return; }
  const per=m=>monCap(m)+(lflOn?" 1–"+repLast:"");
  // вывод словами
  const dR=R.V1-R.V0, top=(f,n)=>R.A.filter(a=>Math.abs(f(a))>Math.abs(dR)*0.02||Math.abs(f(a))>1e6).sort((a,b)=>Math.abs(f(b))-Math.abs(f(a))).slice(0,n||3).map(a=>a.name+" "+sm(f(a))).join(", ");
  const dimGen={br:"брендов",ch:"каналов",c:"категорий",s:"моделей"}[pvDim], dimIns={br:"брендами",ch:"каналами",c:"категориями",s:"моделями"}[pvDim];
  const lines=[
    what+" "+(dR>=0?"выросла":"снизилась")+" на "+mln(Math.abs(dR))+" млн ("+sp(R.V0>0?dR/R.V0:null)+"): "+per(pvBase)+" "+mln(R.V0)+" → "+per(pvRep)+" "+mln(R.V1)+" млн.",
    "• Объём "+sm(R.vol)+" млн — продано "+fmtI(R.Q1)+" шт против "+fmtI(R.Q0)+" ("+sp(R.Q1/R.Q0-1)+") по средней "+(mar?"марже на единицу":"цене")+" базы "+mln(R.P0b)+" млн.",
    "• Структура "+sm(R.mix)+" млн — сдвиг продаж между "+dimIns+(R.mix>=0?" в сторону более дорогих":" в сторону более дешёвых")+(mar?" по марже":"")+". Главные вклады: "+(top(a=>a.mix)||"—")+".",
    "• "+pLab+" "+sm(R.price)+" млн — "+(mar?"маржа на единицу":"средняя цена")+" внутри "+dimGen+(R.price>=0?" выросла":" снизилась")+". Главные вклады: "+(top(a=>a.price)||"—")+"."
  ];
  const card=el("div",{class:"card pvm-card"}); card.append(el("h3",{text:"Почему изменилась "+what.toLowerCase()}));
  lines.forEach((t,i)=>card.append(el("p",{class:i?"small":"strong",text:t}))); host.append(card);
  // водопад
  const steps=[["База: "+per(pvBase),0,R.V0,"t"],["Объём",R.V0,R.V0+R.vol,"d"],["Структура",R.V0+R.vol,R.V0+R.vol+R.mix,"d"],[pLab,R.V0+R.vol+R.mix,R.V1,"d"],["Отчёт: "+per(pvRep),0,R.V1,"t"]];
  const lvls=steps.flatMap(s=>s[3]==="t"?[s[2]]:[s[1],s[2]]), mn=Math.min(...lvls), mx=Math.max(...lvls), span=Math.max(mx-mn,Math.abs(mx)*0.02);
  const raw=Math.max(0,mn-span*0.6), mag=raw>0?Math.pow(10,Math.floor(Math.log10(raw))):1, yMin=raw>0?Math.floor(raw/mag*2)/2*mag:0, pal=UI.PAL();
  chartCard(host,"Мост: "+what.toLowerCase()+" "+per(pvBase)+" → "+per(pvRep),"млн сум · зелёное — увеличило, красное — уменьшило"+(yMin>0?" · шкала начинается с "+mln(yMin)+" млн, чтобы были видны эффекты":""),"chMgPvm");
  UI.chart("chMgPvm",{type:"bar",data:{labels:steps.map(s=>s[0]),datasets:[{label:what,data:steps.map(s=>[Math.max(s[1],s[3]==="t"?yMin:-Infinity)/1e6,s[2]/1e6]),
    backgroundColor:steps.map(s=>s[3]==="t"?pal.muted:(s[2]>=s[1]?pal.ok:pal.bad)),borderRadius:4,maxBarThickness:90}]},
    options:{plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>{ const s=steps[c.dataIndex]; return s[3]==="t"?" "+mln(s[2])+" млн":" "+sm(s[2]-s[1])+" млн"; }}}},
      scales:{x:{grid:{display:false}},y:{min:yMin/1e6,ticks:{callback:v=>v.toLocaleString("ru-RU")}}}}});
  // таблица по сегментам
  host.append(h2("Вклад по "+{br:"брендам",ch:"каналам",c:"категориям",s:"моделям"}[pvDim],"эффекты в млн сум; сумма по строке = изменение"+(pvDim==="s"?" · показаны 50 моделей с наибольшим изменением":"")),tbox("mgPvT"));
  const pf=v=>v==null?"—":mln(v);
  UI.table("mgPvT",[{key:"name",label:{br:"Бренд",ch:"Канал",c:"Категория",s:"Модель"}[pvDim],l:1,cls:pvDim==="s"?"name":"",render:(td,v,a)=>{ td.textContent=v; if(a.isNew) td.append(el("span",{class:"tag",text:"новый"})); if(a.gone) td.append(el("span",{class:"tag warn",text:"нет продаж"})); }},
    {key:"V0",label:"База, млн",n:1,f:mln},{key:"V1",label:"Отчёт, млн",n:1,f:mln},{key:"d",label:"Изменение",n:1,get:a=>Math.abs(a.d),render:(td,v,a)=>{ td.textContent=sm(a.d); if(a.d) td.classList.add(a.d>0?"up":"down"); }},
    {key:"Q0",label:"Шт база",n:1,f:fmtI},{key:"Q1",label:"Шт отчёт",n:1,f:fmtI},
    {key:"P0",label:(mar?"Маржа/ед.":"Ср. цена")+" база, млн",n:1,get:a=>a.Q0>0?a.P0:null,f:pf},{key:"P1",label:(mar?"Маржа/ед.":"Ср. цена")+" отчёт, млн",n:1,get:a=>a.Q1>0?a.P1:null,f:pf},
    ...["vol","mix","price"].map((k,i)=>({key:k,label:["Объём","Структура",pLab][i],n:1,render:(td,v)=>{ td.textContent=sm(v); if(Math.abs(v)>=5e4) td.classList.add(v>0?"up":"down"); }}))],
    R.A.filter(a=>a.V0||a.V1),{sort:"d",limit:pvDim==="s"?50:0,
      foot:{V0:R.V0,V1:R.V1,d:sm(R.V1-R.V0),Q0:R.Q0,Q1:R.Q1,P0:R.P0b,P1:R.P1b,vol:sm(R.vol),mix:sm(R.mix),price:sm(R.price)}});
  const det=el("details",{class:"method"}); det.append(el("summary",{text:"Методика: разложение на объём, структуру и цену"}));
  [ "Объём = (Q₁ − Q₀) × P̄₀ — сколько дало бы изменение числа проданных штук при старых ценах и старой структуре. P̄₀ — средняя "+(mar?"маржа на единицу":"цена")+" базового периода.",
    "Структура = Σ (s₁ − s₀) × Q₁ × P₀ — эффект перераспределения продаж между "+dimIns+" при старых ценах (s — доля сегмента в штуках).",
    pLab+" = Σ (P₁ − P₀) × Q₁ — эффект изменения "+(mar?"маржи на единицу":"средней цены")+" внутри каждого сегмента при новых объёмах.",
    "Сумма трёх эффектов равна изменению точно (проверка: расхождение "+mln(R.check)+" млн). Чем мельче разрез, тем больше эффекта уходит из «цены» в «структуру»: в разрезе брендов «цена» включает смену моделей внутри бренда, в разрезе моделей — это чистое изменение цен.",
    "Новые сегменты (не было продаж в базе) и выбывшие целиком попадают в структуру. Штуки — число позиций в отчёте ERP: одна строка = одна единица товара.",
    mar?"Маржа — колонка «Разница» из ERP (выручка минус себестоимость), строки без неё не учитываются.":"Выручка — без отмен, списаний и строк с суммой 0, как в разделе «Продажи»."
  ].forEach(t=>det.append(el("p",{class:"small",text:t})));
  host.append(det);
}

/* ================= 4. СИМУЛЯТОР УЦЕНКИ =================
   Решение «уценить сейчас» против «ждать и продавать по текущей цене» на одинаковом объёме q.
     Уценка:   выручка_A = q·p·(1 − d);  продаём за T_A мес.;  владение_A = k·q·c·i·T_A/2
     Ожидание: выручка_B = q·p·(1 − g)^(T_B/2);  продаём за T_B мес.;  владение_B = k·q·c·i·T_B/2
   c — себестоимость единицы, i — месячная стоимость владения (капитал + хранение), g — обесценение цены в месяц,
   k — доля собственного стока (комиссионный товар капитал не замораживает). Продажи — равномерные, поэтому средний
   остаток за период = половина начального (T/2), а средняя цена ожидания — на середине срока.
   Экономический результат = выручка − себестоимость − владение. Предельная скидка, при которой варианты равны:
     d* = 1 − (1 − g)^(T_B/2) + k·c·i·(T_B − T_A) / (2·p). */
const md={sku:null,p:null,d:15,TA:1,TB:null,g:2,stor:0,rate:null};
function mdItems(M){
  const D=S.data, comm=new Set(D.lists.pt.map((p,i)=>/^Комисс|^commission/i.test(p)?i:-1).filter(i=>i>=0)), cs=new Float64Array(D.skus.length);
  for(const r of D.stock) if(comm.has(r[4])) cs[r[1]]+=r[3];
  const B=C(), price=new Map(), d90=iso(tms(B.d1||M.dTo)-89*DAY);
  for(const r of B.rows){ const o=price.get(r.s)||{v:0,q:0,v9:0,q9:0}; o.v+=r.v; o.q+=r.q; if(r.d>=d90){ o.v9+=r.v; o.q9+=r.q; } price.set(r.s,o); }
  return M.L.filter(a=>a.q>0&&a.st>0).map(a=>{ const pr=price.get(a.i), uc=a.st/a.q;
    const p=pr&&pr.q9>0?pr.v9/pr.q9:pr&&pr.q>0?pr.v/pr.q:null, u=a.sq*30/M.days;
    return Object.assign({},a,{uc,p,pEst:p==null,u,cov0:u>0?a.q/u:null,own:Math.max(0,1-cs[a.i]/a.st),risk:a.status==="Dead stock"?a.st:a.excess}); });
}
function mdCalc(a,o){
  const p=o.p, c=a.uc, q=a.q, d=o.d/100, TA=o.TA, TB=o.TB, g=o.g/100, i=(o.rate+o.stor)/100/12, k=a.own;
  const RA=q*p*(1-d), RB=q*p*Math.pow(1-g,TB/2), HA=k*q*c*i*TA/2, HB=k*q*c*i*TB/2;
  const GA=RA-q*c, GB=RB-q*c, EA=GA-HA, EB=GB-HB;
  const dStar=1-Math.pow(1-g,TB/2)+k*c*i*(TB-TA)/(2*p);
  return {RA,RB,HA,HB,GA,GB,EA,EB,adv:EA-EB,dStar,lossNow:q*p*d,wait:HB-HA+(q*p-RB),i};
}
function defaults(a){ return {p:a.p||a.uc*1.05,TB:a.cov0!=null?Math.min(36,Math.max(md.TA+0.5,+a.cov0.toFixed(1))):12}; }
function vMD(host){
  const M=stockModel(); if(!M){ host.append(el("div",{class:"empty",text:"Нет данных стока."})); return; }
  if(md.rate==null) md.rate=+(S.params.rate*100).toFixed(1);
  const items=mdItems(M), cand=items.filter(a=>a.risk>0).sort((x,y)=>y.risk-x.risk);
  if(!items.length){ host.append(el("div",{class:"empty",text:"Нет товаров на складе для выбранных фильтров."})); return; }
  if(!items.some(a=>a.k===md.sku)){ const a=(cand[0]||items[0]); md.sku=a.k; Object.assign(md,defaults(a)); }
  const a=items.find(x=>x.k===md.sku);
  // выбор товара
  const top=el("div",{class:"card md-card"});
  top.append(el("h3",{text:"Товар"}));
  const row=el("div",{class:"md-pick"}), inp=el("input",{type:"search",list:"mdList",id:"mdSku",placeholder:"Найдите товар по названию или ESS ID","aria-label":"Товар для расчёта уценки"});
  const dl=el("datalist",{id:"mdList"}); items.slice().sort((x,y)=>y.st-x.st).forEach(x=>dl.append(el("option",{value:x.n+" · "+(x.k.startsWith("N:")?"без ESS":x.k)})));
  inp.onchange=()=>{ const v=inp.value, x=items.find(y=>v===y.n+" · "+(y.k.startsWith("N:")?"без ESS":y.k))||items.find(y=>y.n===v||y.k===v); if(x){ md.sku=x.k; Object.assign(md,defaults(x)); render(); } };
  row.append(inp,dl); top.append(row);
  const info=el("p",{class:"md-info"});
  info.append(el("b",{text:a.n}),el("span",{class:"muted",text:" · "+[a.kb,a.c,a.m,a.status].join(" · ")}));
  top.append(info);
  top.append(el("p",{class:"small muted",text:"На складе "+fmtI(a.q)+" шт · себестоимость "+mln(a.uc)+" млн/шт · сток "+mln(a.st)+" млн · продажи "+(a.u>0?fmt1(a.u)+" шт в месяц (покрытие "+fmt1(a.cov0)+" мес)":"за "+M.days+" дн. не было")+
    (a.own<1?" · комиссионный товар "+fmtP(1-a.own)+" стока — капитал компании в нём не заморожен, уценка — по согласованию с поставщиком":"")}));
  host.append(top);
  // параметры
  const par=el("div",{class:"card md-card"}); par.append(el("h3",{text:"Допущения"}));
  const grid=el("div",{class:"md-grid"});
  const field=(lab,key,step,hint,min,max)=>{ const l=el("label",{class:"md-f"}); l.append(el("span",{text:lab})); const i=el("input",{type:"number",step:String(step),min:String(min),max:String(max),inputmode:"decimal"});
    i.value=key==="p"?String(Math.round(md.p)):String(md[key]); i.oninput=()=>{ const v=toNum(i.value); if(v!=null&&v>=min&&v<=max){ md[key]=v; drawRes(); } }; l.append(i); if(hint) l.append(el("small",{text:hint})); grid.append(l); return i; };
  field("Цена продажи сейчас, сум","p",1000,a.pEst?"продаж не было — цена оценочная (себестоимость +5%), впишите реальную":"средняя цена продажи за последние 90 дней",1,1e12);
  // скидка — ползунок + число
  const ld=el("label",{class:"md-f md-disc"}); ld.append(el("span",{text:"Скидка, %"}));
  const rng=el("input",{type:"range",min:"0",max:"60",step:"1","aria-label":"Скидка, %"}), num=el("input",{type:"number",min:"0",max:"90",step:"1",inputmode:"decimal","aria-label":"Скидка, % числом"});
  rng.value=num.value=String(md.d); rng.oninput=()=>{ md.d=+rng.value; num.value=rng.value; drawRes(); }; num.oninput=()=>{ const v=toNum(num.value); if(v!=null&&v>=0&&v<=90){ md.d=v; rng.value=String(Math.min(60,v)); drawRes(); } };
  const dw=el("div",{class:"md-range"}); dw.append(rng,num); ld.append(dw); grid.append(ld);
  field("Продадим после уценки за, мес","TA",0.5,"ваша оценка: насколько быстро уйдёт товар со скидкой",0.25,36);
  field("Без уценки продадим за, мес","TB",0.5,a.cov0!=null?"по текущему темпу продаж — "+fmt1(a.cov0)+" мес":"продаж нет — по умолчанию 12 мес, уточните",0.25,60);
  field("Обесценение без уценки, % в месяц","g",0.5,"на сколько в среднем дешевеет модель за месяц на рынке",0,20);
  field("Стоимость капитала, % годовых","rate",0.5,"из параметров расчёта; уточните у казначейства",0,100);
  field("Хранение и страховка, % годовых","stor",0.5,"дополнительно к капиталу; 0 — не учитывать",0,50);
  par.append(grid); host.append(par);
  // результат
  const res=el("div",{id:"mdRes"}); host.append(res);
  chartCard(host,"Результат при разных скидках","млн сум, результат = выручка − себестоимость − стоимость владения; линии пересекаются на предельной скидке","chMgMd","");
  function drawRes(){
    const o=Object.assign({},md), R=mdCalc(a,o), pal=UI.PAL(), better=R.adv>=0; res.textContent="";
    const verdict=el("div",{class:"msg "+(better?"ok":"err")+" mg-alert"});
    verdict.textContent=better?"Уценка на "+fmt1(o.d)+"% выгоднее ожидания на "+mln(R.adv)+" млн: деньги вернутся через ~"+fmt1(o.TA)+" мес вместо "+fmt1(o.TB)+", а потери от скидки меньше, чем стоимость ожидания."
      :"При скидке "+fmt1(o.d)+"% выгоднее подождать: уценка хуже на "+mln(-R.adv)+" млн. Скидка экономически оправдана до ~"+fmt1(Math.max(0,R.dStar*100))+"%.";
    res.append(verdict);
    const g=el("div",{class:"grid kpis md-kpis"});
    const t=(lab,val,sub,cls)=>{ const d=el("div",{class:"kpi "+(cls||"")}); d.append(el("span",{class:"lab",text:lab})); const v=el("span",{class:"val"}); v.append(val); v.append(el("small",{text:"млн"})); d.append(v); if(sub) d.append(el("span",{class:"sub",text:sub})); g.append(d); };
    t("Вернётся денег при уценке",mln(R.RA),"за ~"+fmt1(o.TA)+" мес · без уценки "+mln(R.RB)+" млн за "+fmt1(o.TB)+" мес");
    t("Валовая маржа",mln(R.GA),"при уценке · без уценки "+mln(R.GB)+" млн",R.GA<0?"bad":"");
    t("Стоимость ожидания",mln(R.wait),"владение "+mln(R.HB-R.HA)+" + обесценение "+mln(a.q*o.p-R.RB)+" млн");
    t("Предельная скидка",(Math.max(0,R.dStar)*100).toLocaleString("ru-RU",{maximumFractionDigits:1})+"%","до этой скидки уценить выгоднее, чем ждать",better?"ok attn":"attn");
    // замена «млн» у последней плитки на «%»
    g.lastChild.querySelector(".val small").remove();
    res.append(g);
    const tb=el("div",{class:"tablebox mt12"}), tbl=el("table"), hd=el("thead"), hr=el("tr");
    ["","Уценка сейчас","Ждать без уценки","Разница"].forEach((h,i)=>hr.append(el("th",{class:i?"n":"l",text:h}))); hd.append(hr); tbl.append(hd);
    const body=el("tbody"), line=(k,A,Bv,cls)=>{ const tr=el("tr"); tr.append(el("td",{class:"l"+(cls?" "+cls:""),text:k}),el("td",{class:"n",text:mln(A)}),el("td",{class:"n",text:mln(Bv)}));
      const dd=el("td",{class:"n"+(cls?" "+cls:"")}); dd.textContent=sm(A-Bv); if(Math.abs(A-Bv)>=5e4) dd.classList.add(A-Bv>0?"up":"down"); tr.append(dd); body.append(tr); };
    line("Выручка",R.RA,R.RB); line("Себестоимость",-a.q*a.uc,-a.q*a.uc); line("Валовая маржа",R.GA,R.GB); line("Стоимость владения",-R.HA,-R.HB); line("Экономический результат",R.EA,R.EB,"strong");
    tbl.append(body); tb.append(tbl); res.append(tb);
    // график: результат уценки по скидкам и линия ожидания
    const xs=Array.from({length:61},(_,i)=>i), ys=xs.map(x=>+(mdCalc(a,Object.assign({},o,{d:x})).EA/1e6).toFixed(3)), yb=+(R.EB/1e6).toFixed(3);
    UI.chart("chMgMd",{type:"line",data:{labels:xs.map(x=>x+"%"),datasets:[
      {label:"Уценить сейчас",data:ys,borderColor:pal.accent,backgroundColor:pal.accent,borderWidth:2.5,pointRadius:xs.map(x=>x===Math.round(o.d)?5:0),tension:0},
      {label:"Ждать без уценки",data:xs.map(()=>yb),borderColor:pal.muted,backgroundColor:pal.muted,borderDash:[6,4],borderWidth:2,pointRadius:0}]},
      options:{interaction:{mode:"index",intersect:false},plugins:{legend:{labels:{color:pal.ink,boxWidth:12}},tooltip:{callbacks:{title:it=>"Скидка "+it[0].label,label:c=>" "+c.dataset.label+": "+(+c.raw).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн"}}},
        scales:{x:{title:{display:true,text:"скидка"},grid:{display:false},ticks:{maxTicksLimit:13,maxRotation:0}},y:{ticks:{callback:v=>v.toLocaleString("ru-RU")}}}}});
  }
  drawRes();
  // кандидаты
  host.append(h2("Кандидаты на уценку","неликвид и излишки, по деньгам под риском; предельная скидка — при допущениях выше (обесценение, ставка), срок без уценки — по темпу продаж или 12 мес"),tbox("mgMdT"));
  UI.table("mgMdT",[{key:"n",label:"Товар",l:1,cls:"name"},{key:"status",label:"Статус",l:1,render:(td,v)=>td.append(el("span",{class:"pill "+BM.H.statusClass(v),text:v}))},
    {key:"risk",label:"Под риском, млн",n:1,f:mln},{key:"q",label:"Шт",n:1,f:fmtI},{key:"cov0",label:"Продастся без уценки, мес",n:1,get:x=>x.cov0,f:v=>v==null?"нет продаж":fmt1(v)},
    {key:"hold",label:"Владение в месяц, млн",n:1,get:x=>x.own*x.st*(md.rate+md.stor)/100/12,f:v=>(v/1e6).toLocaleString("ru-RU",{maximumFractionDigits:2})},
    {key:"ds",label:"Предельная скидка",n:1,get:x=>{ const dd=defaults(x); return mdCalc(x,Object.assign({},md,{p:dd.p,TB:dd.TB})).dStar; },f:v=>fmtP(Math.max(0,v))},
    {key:"go",label:"",l:1,render:(td,v,x)=>{ const b=el("button",{type:"button",class:"linkbtn",text:"Рассчитать"}); b.onclick=()=>{ md.sku=x.k; Object.assign(md,defaults(x)); render(); document.getElementById("mgBody").scrollIntoView({behavior:"smooth"}); }; td.append(b); }}],
    cand,{sort:"risk",limit:25,empty:"Неликвида и излишков нет"});
  const det=el("details",{class:"method"}); det.append(el("summary",{text:"Методика расчёта уценки"}));
  [ "Сравниваются два сценария продажи всего остатка: уценить сейчас и продать за T_A месяцев или продавать по текущей цене T_B месяцев.",
    "Стоимость владения = себестоимость остатка × (ставка капитала + хранение) / 12 × T / 2. Продажи считаются равномерными, поэтому в среднем на складе лежит половина остатка.",
    "Обесценение: без уценки модель дешевеет на рынке на g% в месяц; средняя цена продажи — на середине срока, p × (1 − g)^(T_B/2).",
    "Экономический результат = выручка − себестоимость − стоимость владения. Себестоимость одинакова в обоих сценариях и на решение не влияет — важны выручка и время.",
    "Предельная скидка d* = 1 − (1 − g)^(T_B/2) + доля собственного стока × c × i × (T_B − T_A) / (2p): при скидке меньше d* уценка выгоднее.",
    "Не учтены: НДС, бонусы и ретро-скидки поставщика, возможность возврата поставщику (часто выгоднее уценки), каннибализация продаж других моделей. Срок продажи после уценки — экспертная оценка."
  ].forEach(t=>det.append(el("p",{class:"small",text:t})));
  host.append(det);
}

/* ================= оркестровка ================= */
function render(){
  const host=$("mgBody"), ctl=$("mgCtl"); if(!host) return;
  host.textContent=""; ctl.textContent="";
  const B=C();
  if(!B.rows.length){ $("kpiMg").textContent=""; host.append(el("div",{class:"empty",text:"Нет продаж для выбранных фильтров. Проверьте категорию и бренд в шапке."})); return; }
  UI.chipRow("mgTabs",SUBS,()=>sub,v=>{ sub=v; try{ localStorage.setItem("bm-mtab",v); }catch(_){} },render);
  const H=headTiles();
  $("mgNote").textContent="Продажи "+fmtD(B.d0)+"–"+fmtD(B.d1)+" · без отмен, списаний и строк с суммой 0"+(filtered()?" · фильтр: "+[S.filt.cat,S.filt.brand].filter(Boolean).join(", "):"");
  try{ ({summary:vSummary,plan:vPlan,pvm:vPVM,md:vMD}[sub]||vSummary)(host,H); }
  catch(e){ console.error("Ошибка раздела «Управление»:",e); host.append(alertBox("err","Не удалось построить раздел: "+(e&&e.message||e))); }
}
UI.register("mgmt",render);
BM.mgmt={forecast,dowWeights,pvm,mdCalc,summaryText:()=>{ const H=headTiles(); return summaryText(H.B,wkPick||H.B.weeks.filter(w=>!w.part).slice(-1)[0].k,H); }};
})();
