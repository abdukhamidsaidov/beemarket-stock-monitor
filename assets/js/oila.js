/* BeeMarket Stock Monitor — «Продажи» → «Оила»: смартфоны, выданные по подписке Оила.
   Источник — выгрузка заявок «subscription-orders». Продажа — только заявка со статусом «Активен», её день — «Дата продажи».
   Покупатели, телефоны, договоры, IMEI и сотрудники на сайт не попадают: файл сворачивается в штуки и суммы ещё в браузере.
   Хранится в bm_docs (kind oila): {v:2, l:{b:[филиал],r:[регион этого филиала],t:[тариф],m:[модель],o:[источник]},
     days:{"2026-12-01":[[b,t,m,o,шт,сумма с НДС]]}, cov:[["с","по"]] — за какие даты файлы загружены}. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, DT=BM.data, {el,$,sum,fmtM,fmtI,fmtP,fmtD,toNum,str,normDate}=BM.H;
const PER="oila", ACTIVE=/^актив/i;
const MONS=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
const mi=k=>+k.slice(5,7)-1, pad=n=>String(n).padStart(2,"0"), dim=k=>SL.daysIn(+k.slice(0,4),+k.slice(5,7));
const plr=(n,a,b,c)=>{ const m=n%10,h=n%100; return m===1&&h!==11?a:m>=2&&m<=4&&(h<12||h>14)?b:c; };
const p=t=>el("p",{class:"small muted",text:t}), tbox=id=>el("div",{class:"tablebox",id});
const h2=(t,small,solo)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); if(solo) h.dataset.solo="1"; return h; };
const msg=(k,...x)=>{ const m=el("div",{class:"msg "+k+" mg-alert"}); m.append(...x); return m; };
const acts=n=>fmtI(n)+" "+plr(n,"активация","активации","активаций"), brs=n=>fmtI(n)+" "+plr(n,"филиал","филиала","филиалов");
const m2=v=>v==null||!isFinite(v)?"—":(v/1e6).toLocaleString("ru-RU",{minimumFractionDigits:2,maximumFractionDigits:2}), dM=v=>(v>0?"+":v<0?"−":"")+fmtM(Math.abs(v));
const pc=v=>v==null?"—":(v>0?"+":v<0?"−":"")+Math.round(Math.abs(v)*100)+"%";

/* ---------- загрузка файла ---------- */
const NEED={sum:["Стоимость"],st:["Статус"],br:["Филиал"],day:["Дата продажи"],_t:["Тариф"],_m:["Модель"],_o:["Источник заказа"],_r:["Макрорегион"]};
const EMPTY=()=>({v:2,l:{b:[],r:[],t:[],m:[],o:[]},days:{},cov:[]});
const get=()=>{ const d=S.docs.oila&&S.docs.oila.data; return d&&d.v===2&&d.days&&d.l?d:null; };
const model=x=>str(x).split(",")[0].trim();                      // «ZTE Blade A36, Black» → «ZTE Blade A36»: цвет не нужен
function addCov(L,a,b){ const o=[]; [...L.map(x=>x.slice()),[a,b]].sort((x,y)=>x[0]<y[0]?-1:1).forEach(x=>{ const l=o[o.length-1]; if(l&&x[0]<=UI.shiftD(l[1],1)){ if(x[1]>l[1]) l[1]=x[1]; } else o.push(x); }); return o; }
const covered=(D,a,b)=>D.cov.some(c=>c[0]<=a&&c[1]>=b);
/* файл → новый документ. Даты файла заменяют прежние целиком, остальная история остаётся */
function build(rows,h,prev){
  const c=h.o, D=prev?JSON.parse(JSON.stringify(prev)):EMPTY(), l=D.l, at={}, G=new Map(), skip=new Map(); let n=0, v=0, bad=0, a="", b="";
  ["b","t","m","o"].forEach(k=>at[k]=new Map(l[k].map((x,i)=>[x,i]))); const ix=(k,x)=>{ x=x||"Не указан"; let i=at[k].get(x); if(i==null){ i=l[k].length; l[k].push(x); at[k].set(x,i); if(k==="b") l.r[i]=""; } return i; }, cell=(r,k)=>c[k]>=0?str(r[c[k]]):"";
  const now=new Set();
  for(const r of rows.slice(h.i+1)){
    const st=cell(r,"st"), d=normDate(r[c.day]); if(!st) continue; if(d){ if(!a||d<a) a=d; if(d>b) b=d; }
    if(!ACTIVE.test(st)){ skip.set(st,(skip.get(st)||0)+1); continue; }
    const x=toNum(r[c.sum]); if(!d||!(x>0)){ bad++; continue; }
    const bi=ix("b",cell(r,"br")), rg=cell(r,"r"); if(rg) l.r[bi]=rg; now.add(bi);
    const k=[d,bi,ix("t",cell(r,"t")),ix("m",model(cell(r,"m"))),ix("o",cell(r,"o"))].join("|"), g=G.get(k)||[0,0]; g[0]++; g[1]+=x; G.set(k,g); n++; v+=x;
  }
  if(!n) throw new Error("в файле нет ни одной строки со статусом «Активен», датой продажи и стоимостью");
  let was=0; for(const d of Object.keys(D.days)) if(d>=a&&d<=b){ was+=sum(D.days[d],r=>r[4]); delete D.days[d]; }
  G.forEach((g,k)=>{ const q=k.split("|"); (D.days[q[0]]=D.days[q[0]]||[]).push([...q.slice(1).map(Number),g[0],Math.round(g[1])]); }); D.cov=addCov(D.cov,a,b);
  return {D,n,v,bad,a,b,was,skip,nb:now.size};
}
async function read(file){
  const X=await BM.parse.loadXLSX(); if(/\.zip$/i.test(file.name)) throw new Error("это архив: распакуйте его и выберите файл Excel");
  const buf=await file.arrayBuffer(), names=X.read(buf,{type:"array",bookSheets:true}).SheetNames; let hit=null;
  /* листы читаются по одному: «История заявок» в этой выгрузке втрое больше самих заявок и здесь не нужна */
  for(let i=0;i<names.length&&!hit;i++){ await new Promise(r=>setTimeout(r,30)); const ws=X.read(buf,{type:"array",sheets:i,cellHTML:false,cellText:false}).Sheets[names[i]]; if(!ws) continue; const rows=X.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:false}), h=DT.headOf(rows,NEED); if(h) hit={rows,h}; }
  if(!hit) throw new Error("не нашёл колонки «Дата продажи», «Филиал», «Статус» и «Стоимость». Нужна выгрузка заявок Оила целиком, без правок");
  const R=build(hit.rows,hit.h,get()), dates=UI.rangeTxt({from:R.a,to:R.b});
  if(R.was>0&&R.n/R.was<0.9&&!window.confirm("За "+dates+" в новом файле "+acts(R.n)+", а уже загружено "+fmtI(R.was)+". Заменить?")) return false;
  await DT.put("oila",R.D); S.per[PER]={k:""}; cmp=""; br=""; window.scrollTo(0,0);
  const sk=[...R.skip].sort((x,y)=>y[1]-x[1]).map(x=>"«"+x[0]+"» "+fmtI(x[1])).join(", ");
  return "Загружено: "+acts(R.n)+" на "+fmtM(R.v)+" млн сум с НДС, "+dates+", "+brs(R.nb)+"."+(sk?" Другие статусы не считаются: "+sk+".":"")+(R.bad?" Активных без даты или стоимости: "+fmtI(R.bad)+", они пропущены.":"");
}
const loader=(host,D)=>DT.loader(host,{kind:"oila",label:D?"Загрузить новую выгрузку":"Загрузить выгрузку Оила",ghost:!!D,page:D?1:0,read});

/* ---------- строки и период ---------- */
/* один тариф под двумя названиями: 16.12.2026 «Oila 3» переименовали в «Oila 3 +», «Shaxsiy» — в «Shaxsiy +». В данных остаются названия из файла, складываются они при показе */
const SAME=[[/^oila\s*3\s*\+?\s*smartfon$/i,"Oila 3 / 3+ Smartfon"],[/^shaxsiy\s*\+?\s*smartfon$/i,"Shaxsiy / Shaxsiy+ Smartfon"]], tariff=t=>{ const x=SAME.find(s=>s[0].test(t)); return x?x[1]:t; };
function flat(D){ const o=[]; for(const d in D.days){ const k=BM.vatK("gross",S.basis,d); D.days[d].forEach(r=>o.push({d,b:BM.brName(D.l.b[r[0]]),rg:D.l.r[r[0]]||"Не указан",t:tariff(D.l.t[r[1]]),m:D.l.m[r[2]],o:D.l.o[r[3]],q:r[4],v:r[5]*k})); } return o; }
const mShift=(k,n)=>{ const d=new Date(Date.UTC(+k.slice(0,4),mi(k)+n,1)); return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1); };
/* с чем можно сравнить период: те же дни прошлого месяца (только внутри одного месяца), столько же дней перед ним, те же даты год назад */
function options(D,rg){
  const m=rg.from.slice(0,7), one=m===rg.to.slice(0,7), full=one&&rg.from.slice(8)==="01"&&+rg.to.slice(8)===dim(m), n=UI.rangeDays(rg), o=[];
  if(one){ const k=mShift(m,-1), e=dim(k), a=Math.min(+rg.from.slice(8),e), b=full?e:Math.min(+rg.to.slice(8),e); o.push({k:"month",t:full?"с прошлым месяцем":"с теми же днями прошлого месяца",from:k+"-"+pad(a),to:k+"-"+pad(b)}); }
  o.push({k:"prev",t:n===1?"с предыдущим днём":"с предыдущими "+n+" "+plr(n,"днём","днями","днями"),from:UI.shiftD(rg.from,-n),to:UI.shiftD(rg.from,-1)});
  const y=d=>{ const k=(+d.slice(0,4)-1)+d.slice(4,7); return k+"-"+pad(Math.min(+d.slice(8),dim(k))); }; o.push({k:"year",t:"с теми же датами год назад",from:y(rg.from),to:y(rg.to)});
  o.forEach(x=>x.ok=covered(D,x.from,x.to)); return o;
}
const isMonth=rg=>rg.from.slice(8)==="01"&&rg.from.slice(0,7)===rg.to.slice(0,7);
function period(D){
  const d0=D.cov[0][0], d1=D.cov[D.cov.length-1][1], s=S.per[PER], res=k=>{ const r=UI.presetRange(k,d0,d1); return {k,from:r[0]<d0?d0:r[0]>d1?d1:r[0],to:r[1]>d1?d1:r[1]<d0?d0:r[1],d0,d1}; };
  if(s.k==="custom"){ const cl=x=>x<d0?d0:x>d1?d1:x, a=cl(s.from||d0), b=cl(s.to||d1); return {k:"custom",from:a<b?a:b,to:a<b?b:a,d0,d1}; }
  if(s.k) return res(s.k);
  /* период по умолчанию — текущий месяц; если прошлый ещё не загружен, последние 7 дней: их есть с чем сравнить */
  const m=res("mtd"); if(options(D,m).some(x=>x.ok)) return m; const w=res("7"); return covered(D,UI.shiftD(w.from,-7),UI.shiftD(w.from,-1))?Object.assign(w,{auto:m}):m;
}

/* ---------- состояние страницы ---------- */
let met="v", cmp="", why="b", flt="all", br="", reg="", drawn="";
const DIM={b:["Филиалы",r=>r.b],rg:["Регионы",r=>r.rg],t:["Тарифы",r=>r.t],m:["Модели",r=>r.m],o:["Откуда заявка",r=>r.o]};
const V=x=>met==="v"?fmtM(x):fmtI(x), unit=()=>met==="v"?"млн":"шт", dV=x=>{ const t=V(Math.abs(x)); return (t===V(0)?"":x>0?"+":"−")+t; };
function by(A,Z,f){ const m=new Map(), g=k=>{ let o=m.get(k); if(!o) m.set(k,o={k,q:0,v:0,q0:0,v0:0}); return o; }; A.forEach(r=>{ const o=g(f(r)); o.q+=r.q; o.v+=r.v; o.rg=r.rg; }); Z.forEach(r=>{ const o=g(f(r)); o.q0+=r.q; o.v0+=r.v; o.rg=o.rg||r.rg; });
  const L=[...m.values()]; L.forEach(o=>{ o.x=o[met]; o.x0=o[met+"0"]; o.d=o.x-o.x0; o.g=o.x0>0?o.x/o.x0-1:null; }); return L; }
const redraw=()=>UI.rerender();
function seg(label,opts,val,set){ const w=el("div",{class:"ctl"}); if(label) w.append(el("span",{class:"ctl-lab",text:label})); const g=el("div",{class:"chips",role:"group","aria-label":label||"Вид"}); opts.forEach(([k,t])=>{ const b=el("button",{type:"button",class:"chip","aria-pressed":String(k===val),text:t}); b.onclick=()=>{ set(k); redraw(); }; g.append(b); }); w.append(g); return w; }
function select(label,opts,val,set){ const l=el("label",{class:"per-sel"}), s=el("select",{"aria-label":label}); opts.forEach(([k,t,off])=>{ const o=el("option",{value:k,text:t}); if(off) o.disabled=true; s.append(o); }); s.value=val; s.onchange=()=>{ set(s.value); redraw(); }; l.append(el("span",{class:"ctl-lab",text:label}),s); return l; }
const open=k=>{ br=k; flt="all"; if(why==="b"||why==="rg") why="t"; redraw(); window.scrollTo(0,0); };
const link=(host,k)=>{ const b=el("button",{type:"button",class:"skulink",text:k}); b.onclick=()=>open(k); host.append(b); };

/* ---------- вывод словами ---------- */
function lead(host,X){
  const {A,rg,c,L,a,z}=X, w=el("section",{class:"card oi-lead","aria-label":"Главное"}), big=el("p",{class:"of-h"}), g=c&&z.v>0?a.v/z.v-1:null;
  big.append((br?"«"+br+"» продал ":"Оила продала ")+"на ",el("b",{text:fmtM(a.v)+" млн"}),", это "+acts(a.q));
  if(g!=null){ big.append(Math.abs(g)<0.005?". Столько же, сколько за ":". На ",...(Math.abs(g)<0.005?[]:[el("b",{class:g<0?"down":"up",text:Math.round(Math.abs(g)*100)+"% "+(g<0?"меньше":"больше")}),", чем за "]),X.cTxt); }
  big.append("."); w.append(big);
  const ul=el("ul",{class:"of-why"}), li=(t,s)=>{ const i=el("li"); i.append(el("b",{text:t+" "}),s); ul.append(i); };
  /* сумма = количество × цена: цена Оила меняется, и без разложения её снижение выглядит как слабая работа филиалов */
  if(c&&a.q&&z.q){ const pr=a.v/a.q, p0=z.v/z.q; if(Math.abs(pr/p0-1)>=0.015) li("Количество и цена:","активаций "+fmtI(a.q)+" вместо "+fmtI(z.q)+", это "+dM((a.q-z.q)*p0)+" млн. Средняя цена "+m2(pr)+" млн вместо "+m2(p0)+", это ещё "+dM((pr-p0)*a.q)+" млн."); }
  if(c&&!br&&z.v>0){
    const dn=L.filter(o=>o.d<0), up=L.filter(o=>o.d>0), fell=sum(dn,o=>-o.d), T=dn.slice().sort((x,y)=>x.d-y.d).slice(0,3), t3=fell>0?sum(T,o=>-o.d)/fell:0, live=L.length;
    const all=dn.length+up.length?dn.length/live:0;
    li(!dn.length&&!up.length?"Все филиалы на прежнем уровне.":!dn.length?"Выросли "+fmtI(up.length)+" из "+fmtI(live)+", не просел никто.":"Просели "+fmtI(dn.length)+" из "+fmtI(live)+", выросли "+(up.length?fmtI(up.length):"0")+".",all>=0.7?"Падение общее: оно идёт почти по всей сети, а не из-за одного-двух филиалов.":dn.length>3&&t3>=0.6?"Почти всё падение дали трое: "+T.map(o=>o.k).join(", ")+".":up.length/live>=0.7?"Рост общий: он идёт почти по всей сети.":"");
    const off=L.filter(o=>!o.q).sort((x,y)=>y.x0-x.x0); if(off.length) li("Без продаж за период:",off.slice(0,5).map(o=>o.k).join(", ")+(off.length>5?" и ещё "+(off.length-5):"")+". Раньше эти филиалы продавали.");
  }
  if(ul.children.length) w.append(ul);
  host.append(w);
}

/* ---------- кто упал и кто вырос ---------- */
function movers(host,X){
  const dims=br?["t","m","o"]:["b","rg","t","m","o"]; if(!dims.includes(why)) why=dims[0]; const M=by(X.A,X.Z,DIM[why][1]).filter(o=>V(Math.abs(o.d))!==V(0)).sort((x,y)=>x.d-y.d), dn=M.filter(o=>o.d<0), up=M.filter(o=>o.d>0).reverse(), D5=dn.slice(0,5), U5=up.slice(0,5), mx=Math.max(1,...[...D5,...U5].map(o=>Math.max(o.x,o.x0)));
  host.append(h2("Кто упал и кто вырос",(br?"«"+br+"»: ":"")+UI.rangeTxt(X.rg)+" против "+X.cTxt+", "+(met==="v"?"млн сум "+BM.basisTxt():"активаций, шт"),1),seg("",dims.map(k=>[k,DIM[k][0]]),why,v=>why=v));
  const two=el("div",{class:"oi-two"}), WHO={b:"филиалов",rg:"регионов",t:"тарифов",m:"моделей",o:"источников"}[why];
  const card=(cls,t,I,all,empty)=>{
    const w=el("section",{class:"card oi-mv "+cls}), hd=el("div",{class:"oi-mh"}), tot=sum(all,o=>o.d); hd.append(el("h3",{text:t}),el("span",{class:"oi-tot",text:all.length?dV(tot)+" "+unit():""})); w.append(hd);
    if(!I.length){ w.classList.add("no"); w.append(p(empty)); two.append(w); return; }
    const ol=el("ol",{class:"oi-list"}); I.forEach((o,i)=>{
      const li=el("li"), nm=el("div",{class:"oi-nm"}), bars=el("div",{class:"oi-bars","aria-hidden":"true"}), ch=el("div",{class:"oi-ch"});
      nm.append(el("span",{class:"oi-no",text:String(i+1)})); if(why==="b") link(nm,o.k); else nm.append(el("span",{text:o.k})); if(why==="b"&&o.rg&&o.rg!=="Не указан") nm.append(el("small",{text:o.rg}));
      [["was",o.x0],["now",o.x]].forEach(([k,x])=>{ const b=el("i",{class:k}); b.style.setProperty("--w",(100*x/mx).toFixed(1)+"%"); bars.append(b); });
      ch.append(el("b",{text:dV(o.d)}),el("span",{class:"oi-pc",text:o.g==null?"новый":!o.x?"нет продаж":pc(o.g)}));
      li.append(nm,ch,bars,el("div",{class:"oi-wn",text:"было "+V(o.x0)+", стало "+V(o.x)})); ol.append(li); });
    w.append(ol); if(all.length>I.length&&Math.abs(tot)>0) w.append(el("p",{class:"oi-ft",text:"Эти "+I.length+" из "+all.length+" "+WHO+" дали "+fmtP(sum(I,o=>o.d)/tot)+(cls==="dn"?" всего падения":" всего роста")})); two.append(w); };
  card("dn","Упали сильнее всего",D5,dn,"Падений нет."); card("up","Выросли сильнее всего",U5,up,"Роста нет."); host.append(two);
}

/* ---------- по дням ---------- */
function dyn(host,X){
  const {rg,c,A,Z}=X, n=UI.rangeDays(rg), step=n<=45?1:n<=200?7:0, W=["вс","пн","вт","ср","чт","пт","сб"], pal=UI.PAL(), tot=R=>{ const m=new Map(); R.forEach(r=>m.set(r.d,(m.get(r.d)||0)+r[met])); return m; }, a=tot(A), z=tot(Z), lab=[], tip=[], y=[], y0=[]; if(n<2) return;
  const s=x=>met==="v"?+(x/1e6).toFixed(1):x;
  if(step){ for(let i=0;i<n;i+=step){ let v=0, v0=0, has=false; const d=UI.shiftD(rg.from,i), e=UI.shiftD(rg.from,Math.min(n,i+step)-1); for(let j=i;j<Math.min(n,i+step);j++){ v+=a.get(UI.shiftD(rg.from,j))||0; if(c){ const q=UI.shiftD(c.from,j); if(q<=c.to){ has=true; v0+=z.get(q)||0; } } }
      const wd=x=>W[new Date(x+"T00:00:00Z").getUTCDay()]; lab.push(step===1?(n<=14?[fmtD(d).slice(0,5),wd(d)]:fmtD(d).slice(0,5)):fmtD(d).slice(0,5)+"–"+fmtD(e).slice(0,5)); tip.push([UI.rangeTxt({from:d,to:e})+(step===1?", "+wd(d):""),has?UI.rangeTxt({from:UI.shiftD(c.from,i),to:UI.shiftD(c.from,Math.min(n,i+step)-1)})+(step===1?", "+wd(UI.shiftD(c.from,i)):""):""]); y.push(s(v)); y0.push(has?s(v0):null); } }
  else { const m=new Map(); a.forEach((v,d)=>m.set(d.slice(0,7),(m.get(d.slice(0,7))||0)+v)); [...m].sort((q,w)=>q[0]<w[0]?-1:1).forEach(([k,v])=>{ lab.push(SL.MON[mi(k)]+" "+k.slice(2,4)); tip.push([k,""]); y.push(s(v)); }); }
  const cd=el("div",{class:"card chartcard"}), bx=el("div",{class:"chartbox"}), ln=step&&c; bx.append(el("canvas",{id:"chOi",role:"img","aria-label":"Продажи Оила "+(step===1?"по дням":step?"по неделям":"по месяцам")})); cd.append(bx);
  host.append(h2(step===1?"По дням":step?"По неделям":"По месяцам",(met==="v"?"млн сум "+BM.basisTxt():"активаций, шт")+(ln?" · линия — "+X.cTxt+", день к дню":""),1),cd);
  UI.chart("chOi",{type:"bar",data:{labels:lab,datasets:[{label:UI.rangeTxt(rg),data:y,backgroundColor:pal.c2,borderRadius:4,maxBarThickness:56,pointStyle:"rectRounded",order:2},...(ln?[{type:"line",label:UI.rangeTxt(c),data:y0,borderColor:pal.muted,backgroundColor:pal.muted,borderDash:[5,4],borderWidth:2,pointRadius:0,pointStyle:"line",pointHitRadius:12,tension:0,order:1}]:[])]},
    options:{interaction:{mode:"index",intersect:false},plugins:{legend:{display:!!ln,labels:{color:pal.ink,usePointStyle:true,pointStyleWidth:22}},tooltip:{callbacks:{title:()=>"",label:q=>" "+(tip[q.dataIndex][q.dataset.type==="line"?1:0]||q.label)+": "+(q.parsed.y==null?"—":q.parsed.y.toLocaleString("ru-RU"))+" "+unit()}}},scales:{x:{grid:{display:false}},y:{beginAtZero:true}}}});
}

/* ---------- BeeMarket и Оила вместе: продажи из ERP без фильтров шапки ---------- */
function erp(){ const f=S.filt; S.filt=Object.assign({},f,{cat:"",brand:"",chan:""}); try{ return SL.base(); } finally{ S.filt=f; SL.base(); } }
function months(host,R,D){
  const ms=[...new Set(R.map(r=>r.d.slice(0,7)))].sort(); if(ms.length<2) return; const B=erp(), own=B.rows.filter(r=>!br||BM.brKey(BM.brName(S.data.branches[r.bi]))===BM.brKey(br)), pal=UI.PAL(), L=[...new Set([...ms,...own.map(r=>r.m).filter(m=>m>=ms[0])])].sort().slice(-13), bm=new Map(), om=new Map(); own.forEach(r=>bm.set(r.m,(bm.get(r.m)||0)+r.v)); R.filter(r=>!br||r.b===br).forEach(r=>om.set(r.d.slice(0,7),(om.get(r.d.slice(0,7))||0)+r.v));
  const part=L.filter(m=>!covered(D,m+"-01",m+"-"+pad(dim(m)))).map(m=>SL.MON_FULL[mi(m)]), cd=el("div",{class:"card chartcard"}), bx=el("div",{class:"chartbox"}); bx.append(el("canvas",{id:"chOiM",role:"img","aria-label":"BeeMarket и Оила по месяцам"})); cd.append(bx);
  host.append(h2("BeeMarket и Оила по месяцам","млн сум "+BM.basisTxt()+(part.length?" · Оила загружена не полностью: "+part.join(", "):""),1),cd);
  UI.chart("chOiM",{type:"bar",data:{labels:L.map(m=>SL.MON[mi(m)]+" "+m.slice(2,4)),datasets:[{label:"BeeMarket",data:L.map(m=>+((bm.get(m)||0)/1e6).toFixed(1)),backgroundColor:pal.c1,stack:"s",borderRadius:3,maxBarThickness:64},{label:"Оила",data:L.map(m=>+((om.get(m)||0)/1e6).toFixed(1)),backgroundColor:pal.c2,stack:"s",borderRadius:3,maxBarThickness:64}]},options:{interaction:{mode:"index",intersect:false},scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,beginAtZero:true}}}});
}

/* ---------- страница ---------- */
function page(){
  const host=$("oiBody"); host.textContent=""; if(DT.oldBase()) return DT.needSql(host); const D=get();
  if(!D||!D.cov.length){ host.append(el("div",{class:"empty",text:BM.can("upload")?"Данных Оила пока нет. Загрузите выгрузку заявок (subscription-orders) как есть: сайт сам возьмёт только строки со статусом «Активен». Имена, телефоны и IMEI из файла никуда не отправляются.":"Данные Оила ещё не загружены."})); return loader(host,null); }
  const R=flat(D), rg=period(D), O=options(D,rg), good=O.filter(x=>x.ok), inR=(r,x)=>r.d>=x.from&&r.d<=x.to;
  const c=good.find(x=>x.k===cmp)||(isMonth(rg)?good[0]:good.find(x=>x.k==="prev")||good[0])||null, names=[...new Set(R.map(r=>r.b))].sort((a,b)=>a.localeCompare(b,"ru")); if(br&&!names.includes(br)) br="";
  const net=R.filter(r=>inR(r,rg)), net0=c?R.filter(r=>inR(r,c)):[], A=br?net.filter(r=>r.b===br):net, Z=br?net0.filter(r=>r.b===br):net0, T=x=>({v:sum(x,r=>r.v),q:sum(x,r=>r.q)}), a=T(A), z=T(Z), days=UI.rangeDays(rg), cTxt=c?UI.rangeTxt(c):"", L=by(net,net0,DIM.b[1]);
  const X={A,Z,rg,c,cTxt,L,a,z};
  /* панель */
  const ctl=el("div",{class:"toolbar of-ctl oi-ctl"}); if(names.length>1) ctl.append(select("Показать",[["","Все филиалы"],...names.map(n=>[n,n])],br,v=>{ br=v; flt="all"; if(br&&(why==="b"||why==="rg")) why="t"; if(!br) why="b"; }));
  ctl.append(UI.rangeCtl(PER,rg,redraw),select("Сравнить",[...(c?[]:[["","не с чем"]]),...O.map(x=>[x.k,x.t+(x.ok?"":" — нет данных"),!x.ok])],c?c.k:"",v=>cmp=v),seg("",[["v","Млн сум"],["q","Штуки"]],met,v=>met=v)); host.append(ctl);
  if(br){ const k=el("button",{type:"button",class:"linkbtn",text:"← Все филиалы"}); k.onclick=()=>{ br=""; why="b"; redraw(); }; host.append(k); }
  host.append(p(UI.rangeTxt(rg)+(c?" против "+cTxt:"")+" · суммы "+BM.basisTxt()+" · только статус «Активен» · "+DT.who("oila")));
  if(rg.auto){ const m=options(D,rg.auto)[0]; host.append(msg("info","За "+UI.rangeTxt(m)+" выгрузки Оила ещё нет, поэтому открыты последние 7 дней против предыдущих семи. Загрузите выгрузку за "+SL.MON_FULL[mi(m.from)]+", и страница начнёт сравнивать месяц с месяцем.")); }
  else if(!c){ const m=O[0], b=el("button",{type:"button",class:"linkbtn",text:"Показать последние 7 дней против предыдущих"}); b.onclick=()=>{ S.per[PER]={k:"7"}; cmp=""; redraw(); }; host.append(msg("info","За "+UI.rangeTxt(m)+" выгрузки Оила нет, сравнить не с чем. ",...(covered(D,UI.shiftD(rg.d1,-13),rg.d1)?[b]:[]))); }
  if(!covered(D,rg.from,rg.to)) host.append(msg("warn","Внутри периода есть даты, за которые выгрузка Оила не загружена. Загружено: "+D.cov.map(x=>UI.rangeTxt({from:x[0],to:x[1]})).join(", ")+"."));
  if(!A.length&&!Z.length){ host.append(el("div",{class:"empty",text:(br?"«"+br+"»: за":"За")+" выбранные даты продаж Оила нет."})); return loader(host,D); }
  lead(host,X);
  /* карточки */
  const B=erp(), okB=B.d0<=rg.from&&B.d1>=rg.to, key=br&&BM.brKey(br), bv=okB?sum(B.rows,r=>r.d>=rg.from&&r.d<=rg.to&&(!br||BM.brKey(BM.brName(S.data.branches[r.bi]))===key)?r.v:0):0, inErp=!br||S.data.branches.some(b=>BM.brKey(BM.brName(b))===key), n0=c?UI.rangeDays(c):0, ch=(x,y)=>c&&y>0?{ch:[pc(x/y-1)+", было "+(x===a.v?fmtM(y)+" млн":fmtI(y)),x<y?"down":x>y?"up":""]}:{}, pd=a.q/days, pd0=c?z.q/n0:0, sold=L.filter(o=>o.q>0), one=v=>v.toLocaleString("ru-RU",{maximumFractionDigits:v<20?1:0});
  host.append(el("div",{class:"grid kpis mt12",id:"kpiOi"})); const rank=br?[...sold].sort((x,y)=>y.x-x.x).findIndex(o=>o.k===br)+1:0;
  UI.tiles("kpiOi",[Object.assign({lab:"Продажи Оила",val:fmtM(a.v),u:"млн",sub:"средняя цена "+m2(a.q?a.v/a.q:null)+" млн"},ch(a.v,z.v)),Object.assign({lab:"Активации",val:fmtI(a.q),u:"шт"},ch(a.q,z.q)),
    {lab:"В среднем за день",val:one(pd),u:"шт",...(c&&pd0>0?{ch:[pc(pd/pd0-1)+", было "+one(pd0),pd<pd0?"down":pd>pd0?"up":""]}:{}),sub:days+" "+plr(days,"день","дня","дней")+" в периоде"},
    br?{lab:"Место среди филиалов",val:rank?fmtI(rank):"—",sub:rank?"из "+fmtI(sold.length)+" с продажами":"продаж за период нет"}:{lab:"Филиалов с продажами",val:fmtI(sold.length),sub:c?"было "+fmtI(L.filter(o=>o.q0>0).length):""},
    {lab:br?"Доля Оила в продажах филиала":"Доля Оила в общих продажах",val:okB&&inErp&&bv+a.v>0?fmtP(a.v/(a.v+bv)):"—",sub:!inErp?"в продажах ERP филиала с таким названием нет":okB?"BeeMarket без Оила: "+fmtM(bv)+" млн":"за эти даты нет полных продаж BeeMarket"}]);
  if(c) movers(host,X);
  dyn(host,X);
  /* филиалы */
  const dcell=(td,v)=>{ td.textContent=dV(v); if(V(Math.abs(v))!==V(0)) td.classList.add(v>0?"up":"down"); }, gcell=(td,v,r)=>{ td.textContent=v==null?(r.x>0?"новый":"—"):pc(v); if(v) td.classList.add(v>0?"up":"down"); }, U=met==="v"?", млн":", шт", tq=met==="v"?[{key:"q",label:"Активаций",n:1,f:fmtI}]:[{key:"v",label:"Сумма, млн",n:1,f:fmtM}];
  const cols=(l,tot,render)=>[{key:"k",label:l,l:1,cls:"strong",render},{key:"x",label:(met==="v"?"Продажи":"Активаций")+U,n:1,f:V},...(c?[{key:"g",label:"Изменение, %",n:1,render:gcell},{key:"d",label:"Изменение"+U,n:1,render:dcell},{key:"x0",label:"Было"+U,n:1,f:V}]:[]),...tq,{key:"s",label:"Доля",n:1,get:o=>tot?o.x/tot:null,f:fmtP}];
  const foot=(P)=>{ const f=o=>sum(P,x=>x[o]), x=f("x"), x0=f("x0"); return Object.assign({x,[met==="v"?"q":"v"]:f(met==="v"?"q":"v")},c?{x0,d:dV(x-x0),g:x0>0?pc(x/x0-1):""}:{}); };
  if(!br){
    const top=new Map(); net.forEach(r=>{ const m=top.get(r.b)||new Map(); m.set(r.t,(m.get(r.t)||0)+r.q); top.set(r.b,m); }); L.forEach(o=>{ const m=top.get(o.k); o.top=m?[...m].sort((x,y)=>y[1]-x[1])[0][0]:"—"; o.pd=o.q/days; });
    const rgs=[...new Set(L.map(o=>o.rg))].filter(Boolean).sort((x,y)=>x.localeCompare(y,"ru")); if(!rgs.includes(reg)) reg=""; const LR=L.filter(o=>!reg||o.rg===reg), F={all:["Все",()=>true],dn:["Упали",o=>o.d<0],up:["Выросли",o=>o.d>0],no:["Без продаж",o=>!o.q]}, Q=LR.filter(F[c?flt:"all"][1]), tt=sum(net,r=>r[met]);
    host.append(h2("Все филиалы","нажмите на название, чтобы увидеть тарифы, модели и дни этого филиала",1)); const bar=el("div",{class:"toolbar oi-ctl"}); if(c) bar.append(seg("",Object.entries(F).filter(([k,x])=>k==="all"||k===flt||LR.some(x[1])).map(([k,x])=>[k,x[0]+": "+LR.filter(x[1]).length]),flt,v=>flt=v)); if(rgs.length>1) bar.append(select("Регион",[["","Все регионы"],...rgs.map(x=>[x,x])],reg,v=>reg=v)); host.append(bar,tbox("oiB"));
    UI.table("oiB",[...cols("Филиал",tt,(td,v)=>link(td,v)),{key:"pd",label:"В день, шт",n:1,f:one},{key:"rg",label:"Регион",l:1},{key:"top",label:"Главный тариф",l:1}],Q,{sort:c&&flt==="dn"?"d":c&&flt==="no"?"x0":"x",dir:flt==="dn"?1:-1,page:15,more:["pd","rg","top"],bar:"x",foot:Object.assign(foot(Q),{s:fmtP(tt?sum(Q,o=>o.x)/tt:null)}),empty:"Таких филиалов нет"});
  }
  /* из чего складываются продажи */
  const tot=sum(A,r=>r[met]); [["t","По тарифам","Тариф","oiT"],["m","По моделям","Модель","oiM"],...(br?[]:[["rg","По регионам","Регион","oiR"]]),["o","Откуда заявка","Источник","oiO"]].forEach(([k,t,l,id])=>{ const P=by(A,Z,DIM[k][1]); host.append(h2(t),tbox(id)); UI.table(id,cols(l,tot),P,{sort:"x",bar:"x",limit:20,foot:foot(P)}); });
  months(host,R,D);
  if(BM.can("export")){ const b=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); b.onclick=()=>excel(b,X); ctl.append(b); }
  loader(host,D); { const m=[...host.children].filter(x=>x.classList.contains("msg")&&x.classList.contains("ok")).pop(); if(m){ delete m.dataset.page; ctl.after(m); } } // итог загрузки — сверху, а не под кнопкой
  const d=el("details",{class:"method"}); d.append(el("summary",{text:"Как считается Оила"})); [
    "Продажа — заявка со статусом «Активен», день продажи — колонка «Дата продажи». Заявки «Новый», «Оповещен», «Перезвон» и «Отменен» не считаются, даже если в них уже стоит цена.",
    "Стоимость в файле с НДС. С переключателем «без НДС» она делится на 1,12, результат совпадает с колонкой «Цена без НДС».",
    "Новый файл целиком заменяет те даты, которые в нём есть, остальные остаются. Если активную заявку позже отменили, загрузите месяц ещё раз, и цифры поправятся.",
    "Целый или текущий месяц сравнивается с теми же днями прошлого месяца, другой период — с таким же числом дней перед ним. Поменять можно в списке «Сравнить».",
    "16.12.2026 два тарифа переименовали: «Oila 3» в «Oila 3 +», «Shaxsiy» в «Shaxsiy +». Старое и новое название показаны одной строкой.",
    "Модели показаны без цвета. Филиалы под старым названием складываются с нынешними по списку из «Настроек».",
    "На сайте хранятся только штуки и суммы по дням, филиалам, тарифам, моделям и источникам. Покупатели, телефоны, договоры, IMEI и сотрудники из файла не сохраняются."].forEach(t=>d.append(el("p",{text:t}))); host.append(d);
}
async function excel(btn,X){
  if(!BM.can("export")) return; btn.disabled=true; const old=btn.textContent; btn.textContent="Готовлю файл…";
  try{
    const XL=await BM.parse.loadXLSX(), wb=XL.utils.book_new(), r0=Math.round, had=!!X.c, add=(n,rows)=>{ const ws=XL.utils.aoa_to_sheet(rows); ws["!cols"]=rows[0].map((h,i)=>({wch:i?Math.max(12,String(h).length+2):30})); XL.utils.book_append_sheet(wb,ws,n); };
    const sh=(n,l,f,rg)=>add(n,[[l,...(rg?["Регион"]:[]),"Активаций","Сумма, сум",...(had?["Было, активаций","Было, сум","Изменение, шт","Изменение, сум","Изменение, доля"]:[])],...by(X.A,X.Z,f).sort((x,y)=>y.v-x.v).map(o=>[o.k,...(rg?[o.rg]:[]),o.q,r0(o.v),...(had?[o.q0,r0(o.v0),o.q-o.q0,r0(o.v-o.v0),o.v0>0?+(o.v/o.v0-1).toFixed(4):null]:[])])]);
    if(!br){ sh("Филиалы","Филиал",DIM.b[1],1); sh("Регионы","Регион",DIM.rg[1]); } sh("Тарифы","Тариф",DIM.t[1]); sh("Модели","Модель",DIM.m[1]); sh("Источники","Источник",DIM.o[1]);
    const dd=new Map(); X.A.forEach(r=>{ const o=dd.get(r.d)||[0,0]; o[0]+=r.q; o[1]+=r.v; dd.set(r.d,o); }); add("По дням",[["Дата","Активаций","Сумма, сум"],...[...dd].sort((x,y)=>x[0]<y[0]?-1:1).map(([d,o])=>[d,o[0],r0(o[1])])]);
    add("О файле",[["Параметр","Значение"],["Показано",br||"Все филиалы"],["Период",X.rg.from+" – "+X.rg.to],["Сравнение",had?X.c.from+" – "+X.c.to:"нет данных"],["Суммы",BM.basisTxt()+", в сумах"],["Статус","только «Активен»"]]);
    XL.writeFile(wb,"beemarket-oila-"+X.rg.from+"_"+X.rg.to+BM.fileBasis()+".xlsx");
  }catch(e){ console.error(e); window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  btn.disabled=false; btn.textContent=old;
}
UI.register("oila",page);
BM.oila={build,get,read,NEED,addCov,covered};
})();
