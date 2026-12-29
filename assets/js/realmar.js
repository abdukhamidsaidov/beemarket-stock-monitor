/* BeeMarket Stock Monitor — «Прибыль» → «Реальная маржа»: фронт-маржа ERP + сертификаты Beeline + компенсации поставщиков.
   Колонка «Разница» в ERP — фронт-маржа: в ней нет сертификатов на 2 и 5 млн, SPOT Samsung, компенсаций Honor и поправок закупа,
   поэтому часть продаж выглядит убыточной, хотя убытка нет. Источник — выгрузка продаж ERP с размеченными колонками «Серт»,
   «Компенсация …», «Корр. …», «Комиссия Uzum», «… (ожид.)» и «Коммент».
   Хранится в bm_docs внутри company (видят только администратор и аналитик): company.comp = {v:1,
     l:{b:[филиал],n:[товар],br:[бренд],c:[категория],k:[пояснение]}, cov:[["с","по"]],
     days:{"2026-12-01":[[заказ,b,n,br,c,k,сумма,фронт,серт,компенсация,корр. закупа,комиссия,ожидается]]}}; суммы с НДС, как в файле.
   Менеджеры, телефоны, IMEI и чеки не сохраняются. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, DT=BM.data, {el,$,sum,fmtM,fmtI,fmtP,fmtD,toNum,str,normDate}=BM.H;
const PER="real", KEYS=["amt","fr","ct","cp","po","uz","wt"];
const plr=(n,a,b,c)=>{ const m=n%10,h=n%100; return m===1&&h!==11?a:m>=2&&m<=4&&(h<12||h>14)?b:c; };
const p=t=>el("p",{class:"small muted",text:t}), tbox=id=>el("div",{class:"tablebox",id}), sales=n=>fmtI(n)+" "+plr(n,"продажа","продажи","продаж");
const h2=(t,small,solo)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); if(solo) h.dataset.solo="1"; return h; };
const sM=v=>{ const t=fmtM(Math.abs(v)); return (t===fmtM(0)?"":v>0?"+":"−")+t; }, mln=v=>(v<0?"−":"")+fmtM(Math.abs(v))+" млн";
const pct=v=>v==null||!isFinite(v)?"—":(v<0?"−":"")+fmtP(Math.abs(v));
const get=()=>{ const c=DT.doc("company"), d=c&&c.comp; return d&&d.v===1&&d.days&&d.cov&&d.cov.length?d:null; };

/* почему продажа осталась в минусе — по колонке «Коммент». g: ok — согласовано, wait — ждём деньги, fix — разобрать */
const WHY=[
  [/демо/i,"Демо сотруднику","fix"],
  [/жума|ожид/i,"Старый сток Asbis, ждём компенсацию","wait"],
  [/\beol\b/i,"Распродажа EOL, согласована","ok"],
  [/по средней/i,"Uzum: закуп по средней цене","fix"],
  [/не seuz/i,"Samsung не от SEUZ, SPOT не положен","fix"],
  [/сверх лимита/i,"Samsung сверх лимита SPOT","fix"],
  [/ниже закупа/i,"Цена на сайте ниже закупа","fix"],
  [/серт/i,"Сертификат закрыл не всю скидку","fix"],
  [/вне дилшита/i,"Samsung вне дилшита","fix"],
  [/ручная скидка/i,"Ручная скидка","fix"],
  [/honor/i,"Honor: компенсации не хватило","fix"],
  [/uzum/i,"Uzum: съела комиссия","fix"]];
const whyOf=(k,wt)=>wt>0?WHY[1]:WHY.find(w=>w[0].test(k))||[null,"Без пояснения","fix"];
const GN={fix:"разобрать",wait:"ждём деньги",ok:"согласовано"}, GC={fix:"s-dead",wait:"s-over",ok:"s-new"};

/* ---------- загрузка ---------- */
/* колонки компенсаций узнаём по началу названия: их может стать больше («Компенсация Apple») */
function head(rows){
  for(let i=0;i<Math.min(15,rows.length);i++){ const H=(rows[i]||[]).map(x=>str(x).replace(/\s+/g," ").trim()), f=re=>H.findIndex(h=>re.test(h)), all=re=>H.map((h,j)=>re.test(h)?j:-1).filter(j=>j>=0);
    const o={day:f(/^дата выдачи$/i),amt:f(/^сумма$/i),fr:f(/^разница$/i),n:f(/^название продукта$/i),b:f(/^название филиала$/i),br:f(/^бренд$/i),c:f(/^категория$/i),k:f(/^коммент/i),fin:f(/^маржа итог/i)};
    o.o=f(/^заказ erp$/i); if(o.o<0) o.o=f(/^номер заказа/i);
    o.wt=all(/\(ожид/i); o.ct=all(/^серт/i); o.cp=all(/^компенсац/i); o.po=all(/^корр/i); o.uz=all(/^комиссия/i); ["ct","cp","po","uz"].forEach(q=>o[q]=o[q].filter(j=>!o.wt.includes(j)));
    if(o.day>=0&&o.amt>=0&&o.fr>=0&&o.n>=0) return {i,o,adj:o.ct.length+o.cp.length+o.po.length+o.wt.length}; }
  return null;
}
function build(rows,h,prev){
  const c=h.o, D=prev?JSON.parse(JSON.stringify(prev)):{v:1,l:{b:[],n:[],br:[],c:[],k:[]},days:{},cov:[]}, l=D.l, at={}; for(const k in l) at[k]=new Map(l[k].map((x,i)=>[x,i]));
  const ix=(k,x)=>{ let i=at[k].get(x); if(i==null){ i=l[k].length; l[k].push(x); at[k].set(x,i); } return i; }, txt=(r,j)=>j>=0?str(r[j]).trim():"", num=(r,L)=>sum(L,j=>toNum(r[j])||0), R=[]; let bad=0, file=0, hasFile=c.fin>=0;
  for(const r of rows.slice(h.i+1)){ const d=normDate(r[c.day]), amt=toNum(r[c.amt]), fr=toNum(r[c.fr]); if(!d&&amt==null) continue; if(!d||amt==null||fr==null){ bad++; continue; }
    const x={d,o:toNum(r[c.o])||0,amt,fr,ct:num(r,c.ct),cp:num(r,c.cp),po:num(r,c.po),uz:-Math.abs(num(r,c.uz)),wt:num(r,c.wt)}; if(hasFile){ const v=toNum(r[c.fin]); if(v==null) hasFile=false; else file+=v; }
    R.push(x); x.row=[x.o,ix("b",txt(r,c.b)||"Не указан"),ix("n",txt(r,c.n)),ix("br",txt(r,c.br)||"Не указан"),ix("c",txt(r,c.c)||"Не указана"),ix("k",txt(r,c.k)),...KEYS.map(k=>Math.round(x[k]))]; }
  if(!R.length) throw new Error("в файле нет строк с датой выдачи, суммой и «Разницей»");
  const ds=R.map(x=>x.d).sort(), a=ds[0], b=ds[ds.length-1]; let was=0; for(const d of Object.keys(D.days)) if(d>=a&&d<=b){ was+=D.days[d].length; delete D.days[d]; }
  R.forEach(x=>(D.days[x.d]=D.days[x.d]||[]).push(x.row)); D.cov=BM.oila.addCov(D.cov,a,b);
  const fin=sum(R,x=>x.fr+x.ct+x.cp+x.po+x.uz); return {D,a,b,n:R.length,was,bad,fr:sum(R,x=>x.fr),fin,file:hasFile?file:null};
}
async function read(file){
  const X=await BM.parse.loadXLSX(), buf=await file.arrayBuffer(), names=X.read(buf,{type:"array",bookSheets:true}).SheetNames; let hit=null, plain=false;
  for(let i=0;i<names.length&&!hit;i++){ await new Promise(r=>setTimeout(r,20)); const ws=X.read(buf,{type:"array",sheets:i,cellHTML:false,cellText:false}).Sheets[names[i]]; if(!ws) continue; const rows=X.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:false}), h=head(rows); if(h){ if(h.adj) hit={rows,h}; else plain=true; } }
  if(!hit) throw new Error(plain?"это обычная выгрузка ERP без колонок «Серт» и «Компенсация». Нужен файл, где они размечены":"не нашёл лист с колонками «Дата выдачи», «Сумма», «Разница», «Серт», «Компенсация» и «Коммент»");
  const R=build(hit.rows,hit.h,get()), dates=UI.rangeTxt({from:R.a,to:R.b});
  if(R.was>0&&R.n/R.was<0.9&&!window.confirm("За "+dates+" в новом файле "+sales(R.n)+", а уже загружено "+fmtI(R.was)+". Заменить?")) return false;
  const co=JSON.parse(JSON.stringify(DT.doc("company")||{months:{},terms:{}})); co.comp=R.D; await DT.put("company",co); S.per[PER]={k:""}; window.scrollTo(0,0);
  return "Загружено: "+sales(R.n)+", "+dates+". Фронт-маржа "+mln(R.fr)+", с сертификатами и компенсациями "+mln(R.fin)+" (с НДС, как в файле)."+(R.file!=null&&Math.abs(R.file-R.fin)>1e4?" Внимание: в файле колонка «Маржа итог» даёт "+mln(R.file)+", проверьте формулы.":"")+(R.bad?" Пропущено строк без даты или суммы: "+fmtI(R.bad)+".":"");
}

/* ---------- данные ---------- */
function flat(D,a,b){ const o=[], l=D.l; for(const d in D.days){ if(d<a||d>b) continue; const kd=BM.vatF("diff",d), ks=BM.vatF("sum",d); D.days[d].forEach(r=>{ const x={d,o:r[0],b:BM.brName(l.b[r[1]]),n:l.n[r[2]],br:l.br[r[3]],c:l.c[r[4]],k:l.k[r[5]]}; KEYS.forEach((k,i)=>x[k]=r[6+i]*(k==="amt"?ks:kd)); x.add=x.ct+x.cp+x.po+x.uz; x.fin=x.fr+x.add; const w=whyOf(x.k,x.wt); x.why=w[1]; x.g=w[2]; o.push(x); }); } return o; }
const EPS=500;                                                  // меньше 500 сум — округление, не убыток
const isLoss=v=>v<-EPS, agg=R=>{ const o={n:R.length}; [...KEYS,"add","fin"].forEach(k=>o[k]=sum(R,r=>r[k])); const F=R.filter(r=>isLoss(r.fr)), L=R.filter(r=>isLoss(r.fin)); o.ln0=F.length; o.ls0=sum(F,r=>r.fr); o.ln=L.length; o.ls=sum(L,r=>r.fin); o.L=L; return o; };
/* для карточек других страниц: что стало с убытком, если за эти даты файл загружен */
function note(from,to){ const D=BM.can("pnl")&&get(); if(!D||S.filt.cat||S.filt.brand||S.filt.chan) return null; const a=D.cov[0][0]>from?D.cov[0][0]:from, z=D.cov[D.cov.length-1][1], b=z<to?z:to; if(a>b||!BM.oila.covered(D,a,b)) return null; const A=agg(flat(D,a,b)); return A.n?Object.assign(A,{txt:UI.rangeTxt({from:a,to:b}),full:a===from&&b===to}):null; }

/* ---------- страница ---------- */
let reason="";
const redraw=()=>UI.rerender();
function period(D){ const d0=D.cov[0][0], d1=D.cov[D.cov.length-1][1], s=S.per[PER], k=s.k||"mtd", cl=x=>x<d0?d0:x>d1?d1:x, r=k==="custom"?[s.from||d0,s.to||d1]:UI.presetRange(k,d0,d1), a=cl(r[0]), b=cl(r[1]); return {k,from:a<b?a:b,to:a<b?b:a,d0,d1}; }
function page(){
  const host=$("rlBody"); host.textContent=""; if(DT.oldBase()) return DT.needSql(host); const D=get(), ld=g=>DT.loader(host,{kind:"comp",label:g?"Загрузить новый файл":"Загрузить продажи с компенсациями",ghost:g,page:g?1:0,read});
  if(!D){ host.append(el("div",{class:"empty",text:"Здесь фронт-маржа из ERP сложится с сертификатами на 2 и 5 млн и компенсациями поставщиков. Загрузите продажи ERP, где размечены колонки «Серт», «Компенсация», «Корр. PO», «Комиссия Uzum» и «Коммент»."})); return ld(false); }
  const rg=period(D), R=flat(D,rg.from,rg.to), A=agg(R), ctl=el("div",{class:"toolbar of-ctl oi-ctl"}); ctl.append(UI.rangeCtl(PER,rg,redraw)); host.append(ctl);
  host.append(p(UI.rangeTxt(rg)+" · суммы "+BM.basisTxt()+" · по размеченному файлу продаж · "+DT.who("company")));
  if(!BM.oila.covered(D,rg.from,rg.to)) host.append(el("div",{class:"msg warn mg-alert",text:"Внутри периода есть даты без размеченного файла. Загружено: "+D.cov.map(x=>UI.rangeTxt({from:x[0],to:x[1]})).join(", ")+"."}));
  if(!R.length){ host.append(el("div",{class:"empty",text:"За выбранные даты в файле продаж нет."})); return ld(true); }
  const wait=A.wt, L2=R.filter(r=>isLoss(r.fin+r.wt)), G=g=>A.L.filter(r=>r.g===g), FX=G("fix"), unc=R.filter(r=>r.ct>0&&/нет примечания/i.test(r.k));
  /* вывод словами */
  const w=el("section",{class:"card oi-lead","aria-label":"Главное"}), big=el("p",{class:"of-h"}), ul=el("ul",{class:"of-why"}), li=(t,s)=>{ const i=el("li"); i.append(el("b",{text:t+" "}),s); ul.append(i); };
  big.append("По ERP в минус ушло "+sales(A.ln0)+" на "+mln(-A.ls0)+". С сертификатами и компенсациями в убытке "+(A.ln?"остаётся ":"не остаётся ничего"),...(A.ln?[el("b",{class:"down",text:fmtI(A.ln)+" на "+mln(-A.ls)})]:[]),"."); w.append(big);
  if(A.ln){ li("Разобрать стоит "+sales(FX.length)+" на "+mln(-sum(FX,r=>r.fin))+".",(()=>{ const q=group(FX,r=>r.why).sort((x,y)=>x.fin-y.fin).slice(0,3); return q.length?"Больше всего: "+q.map(o=>o.k+" ("+sM(o.fin)+")").join("; ")+".":""; })());
    const ok=G("ok"); if(ok.length) li("Согласовано:",sales(ok.length)+" на "+mln(-sum(ok,r=>r.fin))+" (распродажа EOL).");
    if(wait>0) li("Ждём подтверждения:",mln(wait)+". Если придут, в убытке останется "+fmtI(L2.length)+" на "+mln(-sum(L2,r=>r.fin+r.wt))+"."); }
  if(ul.children.length) w.append(ul); host.append(w);
  host.append(el("div",{class:"grid kpis mt12",id:"kpiRl"}));
  UI.tiles("kpiRl",[{lab:"Фронт-маржа, как в ERP",val:(A.fr<0?"−":"")+fmtM(Math.abs(A.fr)),u:"млн",sub:pct(A.fr/A.amt)+" от выручки "+fmtM(A.amt)+" млн"},
    {lab:"Сертификаты и компенсации",val:"+"+fmtM(A.ct+A.cp),u:"млн",sub:"сертификаты "+fmtM(A.ct)+", поставщики "+fmtM(A.cp)},
    {lab:"Реальная маржа",val:(A.fin<0?"−":"")+fmtM(Math.abs(A.fin)),u:"млн",sub:pct(A.fin/A.amt)+" от выручки"+(wait>0?" · с ожидаемыми "+pct((A.fin+wait)/A.amt):""),cls:A.fin>0?"ok":"bad"},
    {lab:"Реально продано в убыток",val:fmtI(A.ln),u:"шт",sub:"потери "+fmtM(-A.ls)+" млн, по ERP было "+fmtI(A.ln0)+" на "+fmtM(-A.ls0),cls:A.ln?"bad":"ok"}]);
  steps(host,R,A);
  losses(host,A);
  /* бренды, филиалы, товары: до и после */
  const cols=l=>[{key:"k",label:l,l:1,cls:l==="Товар"?"name":"strong"},{key:"amt",label:"Выручка, млн",n:1,f:fmtM},{key:"fr",label:"Фронт-маржа, млн",n:1,render:neg},{key:"frP",label:"Фронт, %",n:1,render:negP},{key:"plus",label:"Сертификаты и компенсации, млн",n:1,f:v=>v?fmtM(v):"—"},{key:"fin",label:"Реальная маржа, млн",n:1,render:neg},{key:"finP",label:"Реальная, %",n:1,render:negP},{key:"ln0",label:"В минусе по ERP, шт",n:1,f:v=>v?fmtI(v):"—"},{key:"ln",label:"Реально в минусе, шт",n:1,f:v=>v?fmtI(v):"—"},{key:"ls",label:"Убыток, млн",n:1,render:neg},{key:"oth",label:"Корр. закупа и Uzum, млн",n:1,f:v=>v?sM(v):"—"}];
  const foot={amt:A.amt,fr:mlnT(A.fr),frP:pct(A.fr/A.amt),plus:A.ct+A.cp,fin:mlnT(A.fin),finP:pct(A.fin/A.amt),ln0:A.ln0,ln:A.ln,ls:mlnT(A.ls),oth:sM(A.po+A.uz)};
  [["br","Бренды","Бренд",r=>r.br],["n","Товары","Товар",r=>r.n],["b","Филиалы","Филиал",r=>r.b],["c","Категории","Категория",r=>r.c]].forEach(([id,t,l,f])=>{ host.append(h2(t),tbox("rl_"+id)); UI.table("rl_"+id,cols(l),group(R,f),{sort:"amt",page:15,more:["oth","ls"],foot}); });
  /* деньги к получению */
  const src=[["Beeline, сертификаты 2 и 5 млн",sum(R,r=>r.ct),R.filter(r=>r.ct>0),unc.length?"без примечания в заказе: "+fmtM(sum(unc,r=>r.ct))+" млн, подтвердите":"по примечаниям в заказах"],...group(R.filter(r=>r.cp),r=>r.br).sort((x,y)=>y.cp-x.cp).map(o=>[o.k+(/samsung/i.test(o.k)?", SPOT":", компенсация"),o.cp,o.R,"по условиям поставщика"]),...(wait>0?[["Asbis и другие, не подтверждено",wait,R.filter(r=>r.wt>0),"в реальную маржу не входит"]]:[])];
  host.append(h2("Кто сколько должен вернуть","сертификаты, SPOT и Honor уже учтены в марже, но деньги ещё надо получить",1),tbox("rlDue")); UI.table("rlDue",[{key:"k",label:"От кого",l:1,cls:"strong"},{key:"v",label:"Сумма, млн",n:1,f:fmtM},{key:"n",label:"Строк",n:1,f:fmtI},{key:"t",label:"Основание",l:1}],src.filter(x=>x[1]).map(x=>({k:x[0],v:x[1],n:x[2].length,t:x[3]})),{limit:0});
  if(BM.can("export")){ const b=el("button",{type:"button",class:"btn ghost",text:"Скачать в Excel"}); b.onclick=()=>excel(b,R,A,rg); ctl.append(b); }
  ld(true); { const m=[...host.children].filter(x=>x.classList.contains("msg")&&x.classList.contains("ok")).pop(); if(m){ delete m.dataset.page; ctl.after(m); } }
  const d=el("details",{class:"method"}); d.append(el("summary",{text:"Как считается реальная маржа"})); [
    "Реальная маржа = «Разница» из ERP + сертификаты Beeline + компенсации поставщиков (SPOT Samsung, Honor) + поправка закупа − комиссия Uzum. Всё по каждой проданной штуке, из колонок файла.",
    "Реально в убытке — продажи, где эта сумма меньше нуля. Прибыльные продажи того же товара убыточные не закрывают.",
    "Ожидаемые компенсации (колонки с пометкой «ожид.») в реальную маржу не входят и показаны отдельно.",
    "Причина берётся из колонки «Коммент». «Согласовано» — распродажа EOL, «ждём деньги» — старый сток Asbis, остальное — «разобрать».",
    "На остальных страницах маржа — фронт, из ERP. «Прибыль компании» прибавляет бонусы поставщиков, которые вы внесли в её шаблон, этот файл туда не добавляется, поэтому двойного счёта нет.",
    "Новый файл заменяет те даты, которые в нём есть. Менеджеры, телефоны, IMEI и чеки на сайте не сохраняются."].forEach(t=>d.append(el("p",{text:t}))); host.append(d);
}
const mlnT=v=>(v<0&&fmtM(Math.abs(v))!==fmtM(0)?"−":"")+fmtM(Math.abs(v));
function neg(td,v){ td.textContent=v==null?"—":mlnT(v); if(v<0&&fmtM(Math.abs(v))!==fmtM(0)) td.classList.add("down"); }
function negP(td,v){ td.textContent=pct(v); if(v<-0.0005) td.classList.add("down"); }
function group(R,f){ const m=new Map(); R.forEach(r=>{ const k=f(r); if(!m.has(k)) m.set(k,[]); m.get(k).push(r); }); return [...m].map(([k,x])=>{ const o=Object.assign({k,R:x},agg(x)); o.frP=o.amt>0?o.fr/o.amt:null; o.finP=o.amt>0?o.fin/o.amt:null; o.plus=o.ct+o.cp; o.oth=o.po+o.uz; return o; }); }
/* лестница: от фронт-маржи к реальной */
function steps(host,R,A){
  const pal=UI.PAL(), cp=group(R.filter(r=>r.cp),r=>r.br).sort((x,y)=>y.cp-x.cp), st=[["Фронт-маржа ERP",A.fr,"t"],["Поправка закупа",A.po],["Комиссия Uzum",A.uz],["Сертификаты Beeline",A.ct],...cp.map(o=>[/samsung/i.test(o.k)?"Samsung SPOT":o.k,o.cp]),["Реальная маржа",A.fin,"t"],...(A.wt>0?[["Ещё ждём",A.wt,"w"],["Если всё придёт",A.fin+A.wt,"w2"]]:[])].filter(x=>x[2]||Math.abs(x[1])>=5e4); let c=0;
  const data=st.map(x=>{ if(x[2]==="t"||x[2]==="w2"){ c=x[1]; return [0,c/1e6]; } const a=c; c+=x[1]; return [a/1e6,c/1e6]; }), col=st.map(x=>x[2]==="t"?pal.c1:x[2]==="w2"||x[2]==="w"?pal.c1s:x[1]<0?pal.b:pal.g), nar=UI.narrow(), cd=el("div",{class:"card chartcard"}), bx=el("div",{class:"chartbox"}); bx.append(el("canvas",{id:"chRl",role:"img","aria-label":"От фронт-маржи к реальной"})); cd.append(bx);
  host.append(h2("От фронт-маржи к реальной","млн сум "+BM.basisTxt()+(A.wt>0?" · светлым — то, что ещё не подтверждено":""),1),cd);
  UI.chart("chRl",{type:"bar",vl:{text:i=>st[i][2]==="t"||st[i][2]==="w2"?mlnT(st[i][1]):sM(st[i][1])},data:{labels:st.map(x=>x[0].split(" ")),datasets:[{data,backgroundColor:col,borderRadius:4,maxBarThickness:84}]},options:{plugins:{legend:{display:false},tooltip:{callbacks:{title:i=>st[i[0].dataIndex][0],label:i=>" "+(st[i.dataIndex][2]?mlnT(st[i.dataIndex][1]):sM(st[i.dataIndex][1]))+" млн"}}},scales:{x:{grid:{display:false},ticks:{autoSkip:false,maxRotation:nar?90:0,font:{size:nar?10:12}}},y:{beginAtZero:true,grace:nar?"40%":"14%"}}}});
}
/* что осталось в убытке: причины и сами продажи */
function losses(host,A){
  if(!A.ln) return; const W=group(A.L,r=>r.why).map(o=>Object.assign(o,{g:o.R[0].g,one:o.fin/o.n})); if(reason&&!W.some(o=>o.k===reason)) reason="";
  host.append(h2("Почему остался убыток","нажмите на причину, чтобы увидеть её продажи",1),tbox("rlWhy"));
  UI.table("rlWhy",[{key:"k",label:"Причина",l:1,cls:"strong",render:(td,v)=>{ const b=el("button",{type:"button",class:"skulink",text:v}); b.onclick=()=>{ reason=v; redraw(); const t=$("rlList"); if(t) window.scrollTo(0,t.getBoundingClientRect().top+window.scrollY-150); }; td.append(b); }},{key:"ls",label:"Убыток, млн",n:1,render:neg},{key:"n",label:"Продаж",n:1,f:fmtI},{key:"one",label:"На штуку, тыс.",n:1,get:o=>o.one,render:(td,v)=>{ td.textContent=(v<0?"−":"")+fmtI(Math.abs(v)/1e3); }},{key:"s",label:"Доля убытка",n:1,get:o=>o.ls/A.ls,f:fmtP},{key:"g",label:"Что делать",l:1,render:(td,v)=>td.append(el("span",{class:"pill "+GC[v],text:GN[v]}))}],W,{sort:"ls",dir:1,limit:0,foot:{n:A.ln,ls:mlnT(A.ls),s:"100%"}});
  const Q=A.L.filter(r=>!reason||r.why===reason), sl=el("select",{"aria-label":"Причина"}); [["","Все причины"],...W.sort((x,y)=>x.ls-y.ls).map(o=>[o.k,o.k+" ("+o.n+")"])].forEach(([v,t])=>sl.append(el("option",{value:v,text:t}))); sl.value=reason; sl.onchange=()=>{ reason=sl.value; redraw(); }; const lb=el("label",{class:"per-sel"}); lb.append(el("span",{class:"ctl-lab",text:"Причина"}),sl); const bar=el("div",{class:"toolbar oi-ctl"}); bar.append(lb);
  host.append(h2("Продажи, которые остались в минусе","",1),bar,tbox("rlList"));
  UI.table("rlList",[{key:"n",label:"Товар",l:1,cls:"name"},{key:"fin",label:"Реальный убыток, тыс.",n:1,render:th},{key:"fr",label:"Разница в ERP, тыс.",n:1,render:th},{key:"plus",label:"Сертификат и компенсация, тыс.",n:1,get:r=>r.ct+r.cp,f:v=>v?fmtI(v/1e3):"—"},{key:"amt",label:"Цена, тыс.",n:1,f:v=>fmtI(v/1e3)},{key:"b",label:"Филиал",l:1},{key:"d",label:"Дата",l:1,f:fmtD},{key:"o",label:"Заказ",l:1,f:v=>v?String(v):"—"},{key:"why",label:"Причина",l:1}],Q,{sort:"fin",dir:1,page:15,bar:false,more:["why"]});
}
const th=(td,v)=>{ td.textContent=(v<0?"−":"")+fmtI(Math.abs(v)/1e3); if(v<0) td.classList.add("down"); };
async function excel(btn,R,A,rg){
  if(!BM.can("export")) return; btn.disabled=true; const old=btn.textContent; btn.textContent="Готовлю файл…";
  try{ const XL=await BM.parse.loadXLSX(), wb=XL.utils.book_new(), r0=Math.round, q4=v=>v==null?null:+v.toFixed(4), add=(n,rows)=>{ const ws=XL.utils.aoa_to_sheet(rows); ws["!cols"]=rows[0].map((h,i)=>({wch:i?Math.max(12,String(h).length+2):36})); XL.utils.book_append_sheet(wb,ws,n); };
    const sh=(n,l,f)=>add(n,[[l,"Продаж","Выручка, сум","Фронт-маржа, сум","Фронт, доля","Сертификаты, сум","Компенсации, сум","Корр. закупа, сум","Комиссия Uzum, сум","Реальная маржа, сум","Реальная, доля","Ожидается, сум","В минусе по ERP, шт","Реально в минусе, шт","Реальный убыток, сум"],...group(R,f).sort((x,y)=>y.amt-x.amt).map(o=>[o.k,o.n,r0(o.amt),r0(o.fr),q4(o.frP),r0(o.ct),r0(o.cp),r0(o.po),r0(o.uz),r0(o.fin),q4(o.finP),r0(o.wt),o.ln0,o.ln,r0(o.ls)])]);
    sh("Бренды","Бренд",r=>r.br); sh("Товары","Товар",r=>r.n); sh("Филиалы","Филиал",r=>r.b); sh("Категории","Категория",r=>r.c);
    add("Причины убытка",[["Причина","Что делать","Продаж","Убыток, сум"],...group(A.L,r=>r.why).sort((x,y)=>x.ls-y.ls).map(o=>[o.k,GN[o.R[0].g],o.n,r0(o.ls)])]);
    add("Продажи в минусе",[["Товар","Дата","Заказ","Филиал","Цена, сум","Разница ERP, сум","Сертификат, сум","Компенсация, сум","Реальный убыток, сум","Ожидается, сум","Причина","Комментарий"],...A.L.slice().sort((x,y)=>x.fin-y.fin).map(r=>[r.n,r.d,r.o||"",r.b,r0(r.amt),r0(r.fr),r0(r.ct),r0(r.cp),r0(r.fin),r0(r.wt),r.why,r.k])]);
    add("О файле",[["Параметр","Значение"],["Период",rg.from+" – "+rg.to],["Суммы",BM.basisTxt()+", в сумах"]]); XL.writeFile(wb,"beemarket-real-margin-"+rg.from+"_"+rg.to+BM.fileBasis()+".xlsx");
  }catch(e){ console.error(e); window.alert("Не удалось сформировать Excel: "+(e&&e.message||e)); }
  btn.disabled=false; btn.textContent=old;
}
UI.register("real",page);
BM.real={get,build,head,note,read};
})();
