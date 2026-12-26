/* BeeMarket Stock Monitor — «Контроль» → «Сверки»:
     Чеки       — наличные и карты в ERP против чеков ГНИ по ключу «модуль + номер чека»;
     Alif, TBC  — рассрочка в ERP против кабинета партнёра, по дням, количеству и сумме;
     Без чека   — продажи, где чек обязателен, но в ERP его нет;
     Отмены     — заказы, которые не считаются продажей.
   Файлы читаются в браузере и никуда не отправляются. Сохраняются только итоги: даты, количество и суммы. Имён, телефонов
   и номеров договоров в сохранённых итогах нет. Все суммы — как в выгрузках, с НДС. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, SL=BM.sales, DT=BM.data, {el,$,sum,fmtM,fmtI,fmtP,fmtD,toNum,str,normDate}=BM.H, lc=DT.lc;
const h2=(t,small)=>{ const h=el("h2",{text:t}); if(small) h.append(el("small",{text:small})); return h; };
const tbox=id=>el("div",{class:"tablebox",id}), p=t=>el("p",{class:"small muted",text:t}), msg=(k,t)=>el("div",{class:"msg "+k+" mg-alert",text:t}), DAY=864e5, dd=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/DAY;
const VIEWS=[["gni","Чеки ГНИ"],["alif","Alif"],["tbc","TBC"],["nochk","Без чека"],["cancel","Отмены"]], NAME={gni:"Чеки ГНИ",alif:"Alif",tbc:"TBC"};
let view="gni"; const F={}, RES={};                       // выбранные файлы и последние результаты — только в памяти вкладки
const scope=k=>["cash","card","mixed","corp","receipt"].includes(BM.fees.payKind(k));   // оплаты, для которых BeeMarket сам пробивает чек
const writeOff=s=>/списан/i.test(s||"");

/* ---------- чтение ---------- */
async function readErp(file){ for(const s of await DT.sheets(file)){ const h=DT.headOf(s.rows,{d:["Дата выдачи"],v:["Сумма"],pay:["Тип оплаты"],st:["Статус заказа"],br:["Название филиала"],n:["Название продукта"],_link:["Ссылка на фискальный чек"],_mod:["Номер модуля"],_no:["Номер чека"],_o:["Номер заказа / номер чека","Номер заказа"]});
    if(!h) continue; const c=h.o; if(c.link<0&&!(c.mod>=0&&c.no>=0)) throw new Error("в отчёте ERP нет ссылки на чек и номеров модуля и чека");
    return s.rows.slice(h.i+1).map(r=>{ const link=c.link>=0?str(r[c.link]):"", m=link.match(/[?&]t=([^&]+)/), q=link.match(/[?&]r=([^&]+)/), t=link.match(/[?&]c=(\d{8})/), mod=m?m[1]:c.mod>=0?str(r[c.mod]):"", no=q?q[1]:c.no>=0?str(r[c.no]).replace(/\.0$/,""):"";
      return {d:normDate(r[c.d]),v:toNum(r[c.v])||0,pay:str(r[c.pay]),st:str(r[c.st]),br:str(r[c.br]),n:str(r[c.n]),o:c.o>=0?str(r[c.o]):"",key:mod&&no?mod+"|"+no:"",cd:t?t[1].slice(0,4)+"-"+t[1].slice(4,6)+"-"+t[1].slice(6,8):""}; }).filter(x=>x.d||x.key); }
  throw new Error("не узнал отчёт ERP: нужны колонки «Дата выдачи», «Сумма», «Тип оплаты», «Статус заказа»"); }
async function readGni(file){ for(const s of await DT.sheets(file)){ const h=DT.headOf(s.rows,{mod:["ФМ рақами"],d:["Чек санаси"],no:["Чек рақами"],cash:["Жами нақд пул"],card:["Жами банк карта"],_n:["Маҳсулот номи"],_t:["Чек тури"]});
    if(!h) continue; const c=h.o, m=new Map(); s.rows.slice(h.i+1).forEach(r=>{ const mod=str(r[c.mod]), no=str(r[c.no]).replace(/\.0$/,""); if(!mod||!no) return; const ret=c.t>=0&&/қайтар|кайтар/i.test(str(r[c.t])), k=(ret?"R":"")+mod+"|"+no; if(m.has(k)){ m.get(k).lines++; return; } m.set(k,{key:mod+"|"+no,mod,no,ret,d:normDate(r[c.d]),cash:toNum(r[c.cash])||0,card:toNum(r[c.card])||0,n:c.n>=0?str(r[c.n]):"",lines:1}); });
    const a=[...m.values()]; a.forEach(x=>x.v=x.cash+x.card); return a; }
  throw new Error("не узнал выгрузку ГНИ: нужны колонки «ФМ рақами», «Чек рақами», «Чек санаси», «Жами нақд пул», «Жами банк карта»"); }
const RETN=["минус","да","yes","true"];
async function readPartner(file,kind){ for(const s of await DT.sheets(file)){ const alif=kind==="alif", h=alif?DT.headOf(s.rows,{id:["Id заявки","ID заявки","Номер заявки"],sf:["Счет-фактура","Счёт-фактура"],v:["Общее","Сумма","Общая сумма"],n:["Название товара","Наименование товара"],_d:["Дата","Дата оформления"],_q:["Количество","Кол-во"],_r:["Тип возврата"]}):DT.headOf(s.rows,{id:["Номер договора","Договор"],v:["Сумма закупа","Сумма закупки"],n:["Наименование товара","Название товара"],_d:["Дата оформления договора","Дата договора","Дата"],_st:["Статус"],_r:["Признак возврата"],_q:["Количество"]});
    if(!h) continue; const c=h.o, skip=new Map(), A=[]; let noD=0;
    s.rows.slice(h.i+1).forEach(r=>{ const n=str(r[c.n]), v=toNum(r[c.v]); if(!n||v==null) return; let d=c.d>=0?normDate(r[c.d]):""; if(d&&d<"2000") d=""; const sf=alif?lc(r[c.sf]):"", rv=c.r>=0?lc(r[c.r]):"", ret=alif?(sf.includes("минус")||(!sf.includes("плюс")&&!!rv)||v<0):rv==="да"||v<0;
      if(!alif&&c.st>=0){ const st=lc(r[c.st]).replace("ё","е"); if(st&&!["в обработке","оформлена"].includes(st)){ skip.set(str(r[c.st]),(skip.get(str(r[c.st]))||0)+1); return; } } if(!d) noD++;
      A.push({d,v:Math.abs(v),q:Math.max(1,Math.round(Math.abs(c.q>=0?toNum(r[c.q])||1:1))),n:n.replace(/сотовые телефоны, радиотелефоны/i,"").replace(/\s+/g," ").trim(),id:str(r[c.id]),ret}); });
    return {A,skip,noD}; }
  const need=kind==="alif"?"«Id заявки», «Счет-фактура», «Дата», «Общее», «Название товара»":"«Номер договора», «Сумма закупа», «Дата оформления договора», «Наименование товара»"; throw new Error("не узнал файл "+NAME[kind]+": нужны колонки "+need); }

/* ---------- чеки ERP и ГНИ ---------- */
function gniCheck(E,G,ret,from,to){
  const inP=d=>d&&d>=from&&d<=to, em=new Map(); E.forEach(r=>{ if(!r.key) return; const o=em.get(r.key)||{key:r.key,d:r.cd||r.d,v:0,pay:r.pay,st:r.st,br:r.br,n:r.n,o:r.o,k:0}; o.v+=r.v; o.k++; em.set(r.key,o); });
  const gm=new Map(G.filter(x=>!x.ret).map(x=>[x.key,x])), L=[], o={erpN:0,erpV:0,gniN:0,gniV:0,okN:0,okV:0,typN:0,typV:0,noG:0,noGV:0,noE:0,noEV:0,difN:0,difV:0,out:0,outV:0,retN:0,retV:0};
  em.forEach(e=>{ if(!inP(e.d)||!scope(e.pay)) return; o.erpN++; o.erpV+=e.v; const g=gm.get(e.key), pk=BM.fees.payKind(e.pay), row=(t,g)=>L.push({t,d:e.d,key:e.key,o:e.o,br:e.br,n:e.n,pay:e.pay,ev:e.v,gv:g?g.v:null});
    if(!g){ o.noG++; o.noGV+=e.v; return row("Нет в ГНИ"); } if(Math.abs(g.v-e.v)>1){ o.difN++; o.difV+=e.v-g.v; return row("Разная сумма",g); }
    if((pk==="cash"&&g.card>0)||((pk==="card"||pk==="corp")&&g.cash>0)){ o.typN++; o.typV+=e.v; row("Другой тип оплаты",g); return; } o.okN++; o.okV+=e.v; });
  gm.forEach(g=>{ if(!inP(g.d)) return; o.gniN++; o.gniV+=g.v; const e=em.get(g.key); if(!e){ o.noE++; o.noEV+=g.v; L.push({t:"Нет в ERP",d:g.d,key:g.key,o:"",br:"",n:g.n,pay:g.card>0&&g.cash>0?"наличные и карта":g.card>0?"карта":"наличные",ev:null,gv:g.v}); } else if(!scope(e.pay)){ o.out++; o.outV+=g.v; } });
  [...G.filter(x=>x.ret),...ret].forEach(g=>{ if(!inP(g.d)) return; o.retN++; o.retV+=g.v; L.push({t:"Возврат",d:g.d,key:g.key,o:(em.get(g.key)||{}).o||"",br:(em.get(g.key)||{}).br||"",n:g.n,pay:"",ev:null,gv:-g.v}); });
  const nc=E.filter(r=>!r.key&&inP(r.d)&&scope(r.pay)&&!writeOff(r.st)&&!excl(r.st)); o.ncN=nc.length; o.ncV=sum(nc,r=>r.v); nc.forEach(r=>L.push({t:"Выдан без чека",d:r.d,key:"",o:r.o,br:r.br,n:r.n,pay:r.pay,ev:r.v,gv:null}));
  return {o,L,from,to,ok:!o.noG&&!o.noE&&!o.difN};
}
const excl=s=>{ const x=lc(s); return (S.params.salesExclude||[]).some(y=>lc(y)===x); };

/* ---------- рассрочка: ERP из снимка против кабинета ---------- */
function erpInst(kind,from,to){ const D=S.data, ok=BM.saleFlags(D), A=[]; D.sales.forEach(r=>{ if(!ok[r[3]]||r[0]<from||r[0]>to||!lc(D.lists.pay[r[4]]).startsWith(kind)||!(r[9]>0)) return; for(let i=0;i<r[8];i++) A.push({d:r[0],v:r[9]/r[8],n:(r[14]>=0&&D.lists.pn?D.lists.pn[r[14]]:D.skus[r[2]][1]),br:D.branches[r[1]],o:r[15]?String(r[15]):""}); }); return A; }
const words=n=>new Set(lc(n).replace(/[^a-zа-я0-9]+/gi," ").split(" ").filter(w=>w.length>1)), sim=(a,b)=>{ const x=words(a), y=words(b); let k=0; x.forEach(w=>{ if(y.has(w)) k++; }); return k/(Math.max(x.size,y.size)||1); };
function partnerCheck(kind,X,from,to){
  const T=[]; X.A.forEach(r=>{ if(r.d>=from&&r.d<=to) for(let i=0;i<r.q;i++) T.push(Object.assign({},r,{v:r.v/r.q})); }); const R=T.filter(r=>r.ret), P=T.filter(r=>!r.ret), E=erpInst(kind,from,to), L=[];
  // возврат закрывает продажу с той же суммой в том же файле
  const back=[]; R.forEach(r=>{ let i=P.findIndex(x=>x.id===r.id&&Math.abs(x.v-r.v)<1); if(i<0) i=P.findIndex(x=>Math.abs(x.v-r.v)<1&&sim(x.n,r.n)>0.6); if(i>=0) P.splice(i,1); else back.push(r); });
  const pn=P.length, pv=sum(P,r=>r.v), en=E.length, ev=sum(E,r=>r.v), days=new Map(), g=d=>{ if(!days.has(d)) days.set(d,{d,en:0,ev:0,pn:0,pv:0}); return days.get(d); }; E.forEach(r=>{ const o=g(r.d); o.en++; o.ev+=r.v; }); P.forEach(r=>{ const o=g(r.d); o.pn++; o.pv+=r.v; });
  // пары: одинаковая сумма, сначала та же дата и похожее название, затем до 5 дней разницы
  const left=P.slice(), rest=[]; let ok=0, moved=0; const take=(e,lim)=>{ let b=-1, s=-1; left.forEach((x,i)=>{ const k=dd(x.d,e.d); if(k>lim||Math.abs(x.v-e.v)>=1) return; const q=sim(x.n,e.n)-k*0.05; if(q>s){ s=q; b=i; } }); return b; };
  E.forEach(e=>{ const i=take(e,0); if(i>=0){ left.splice(i,1); ok++; } else rest.push(e); }); rest.forEach(e=>{ const i=take(e,5); if(i>=0){ const x=left.splice(i,1)[0]; moved++; L.push({t:"Другая дата",d:e.d,d2:x.d,n:e.n,br:e.br,o:e.o,ev:e.v,pv:x.v}); return; } e.bad=1; });
  const un=rest.filter(e=>e.bad); un.forEach(e=>{ let b=-1, s=0.7; left.forEach((x,i)=>{ if(dd(x.d,e.d)>1) return; const q=sim(x.n,e.n); if(q>=s){ s=q; b=i; } }); if(b>=0){ const x=left.splice(b,1)[0]; L.push({t:"Разная сумма",d:e.d,d2:x.d,n:e.n,br:e.br,o:e.o,ev:e.v,pv:x.v}); } else L.push({t:"Нет в кабинете",d:e.d,n:e.n,br:e.br,o:e.o,ev:e.v,pv:null}); });
  left.forEach(x=>L.push({t:"Нет в ERP",d:x.d,d2:x.d,n:x.n,br:"",o:x.id,ev:null,pv:x.v}));
  return {o:{erpN:en,erpV:ev,extN:pn,extV:pv,okN:ok,moved,retN:R.length,retV:sum(R,r=>r.v)},days:[...days.values()].sort((a,b)=>a.d<b.d?1:-1),L,from,to,skip:X.skip,ok:en===pn&&Math.abs(ev-pv)<1&&!L.some(x=>x.t!=="Другая дата")};
}

/* ---------- сохранённые итоги и светофоры ---------- */
const log=()=>(DT.doc("checks")||{}).log||[];
async function remember(kind,R){ const o=R.o, rec={k:kind,at:new Date().toISOString(),by:(BM.cloud&&BM.cloud.email)||"",from:R.from,to:R.to,ok:R.ok,erpN:o.erpN,erpV:Math.round(o.erpV),extN:kind==="gni"?o.gniN-o.out:o.extN,extV:Math.round(kind==="gni"?o.gniV-o.outV:o.extV),bad:kind==="gni"?o.noG+o.noE+o.difN:R.L.filter(x=>x.t!=="Другая дата").length};
  await DT.put("checks",{log:[rec,...log().filter(x=>!(x.k===kind&&x.from===rec.from&&x.to===rec.to))].slice(0,90)}); }
function lights(host){ const B=SL.base(), L=log(); host.append(el("div",{class:"grid kpis",id:"kpiCk"}));
  const t=["alif","tbc","gni"].map(k=>{ const x=L.filter(y=>y.k===k).sort((a,b)=>a.to<b.to?1:-1)[0]; if(!x) return {lab:NAME[k],val:"—",sub:"сверки ещё не было",drill:()=>go(k)}; const lag=Math.round((Date.parse(B.d1)-Date.parse(x.to))/DAY); return {lab:NAME[k],val:x.ok?"Сходится":fmtI(x.bad),u:x.ok?"":"расх.",cls:x.ok?(lag>3?"warn attn":"ok attn"):"bad attn",sub:fmtD(x.from).slice(0,5)+"–"+fmtD(x.to)+(x.ok?"":", разница "+fmtM(x.erpV-x.extV)+" млн")+(lag>3?" · после этого "+lag+" дн. не сверяли":""),drill:()=>go(k)}; });
  const n=noCheck(30); t.push(n?{lab:"Выдано без чека, 30 дн.",val:fmtI(n.length),u:"строк",cls:n.length?"warn attn":"ok",sub:fmtM(sum(n,r=>r.v))+" млн",drill:()=>go("nochk")}:{lab:"Выдано без чека",val:"—",sub:"в снимке нет признака чека"}); UI.tiles("kpiCk",t); }
const go=k=>{ view=k; UI.selectTab("checks"); };
/* продажи без фискального чека по снимку: оплаты, где чек пробивает BeeMarket */
function noCheck(days){ const D=S.data; if(!D.meta.hasFis) return null; const ok=BM.saleFlags(D); let last=""; D.sales.forEach(r=>{ if(r[0]>last) last=r[0]; }); const from=new Date(Date.parse(last)-(days-1)*DAY).toISOString().slice(0,10);
  return D.sales.filter(r=>r[17]===0&&r[0]>=from&&ok[r[3]]&&r[9]>0&&!writeOff(D.lists.st[r[3]])&&scope(D.lists.pay[r[4]])).map(r=>({d:r[0],br:D.branches[r[1]],n:r[14]>=0&&D.lists.pn?D.lists.pn[r[14]]:D.skus[r[2]][1],pay:D.lists.pay[r[4]],st:D.lists.st[r[3]],o:r[15]?String(r[15]):"",sl:r[16]>=0?(D.lists.sel||[])[r[16]]:"",q:r[8],v:r[9]})); }

/* ---------- отрисовка ---------- */
function picker(host,defs,run){
  const g=el("div",{class:"grid two ck-files"}); defs.forEach(([k,t,hint,opt])=>{ const b=el("div",{class:"drop"}), id="ck-"+k, i=el("input",{type:"file",id,accept:".xlsx,.xls,.csv",class:"sr-only"}), n=el("span",{class:"fname",text:F[k]?"✓ "+F[k].name:""}); const set=f=>{ if(!f) return; F[k]=f; n.textContent="✓ "+f.name; upd(); }; i.onchange=()=>{ set(i.files[0]); i.value=""; };
    b.addEventListener("dragover",e=>{ e.preventDefault(); b.classList.add("over"); }); b.addEventListener("dragleave",()=>b.classList.remove("over")); b.addEventListener("drop",e=>{ e.preventDefault(); b.classList.remove("over"); set(e.dataTransfer.files[0]); });
    b.append(el("b",{text:t+(opt?" (необязательно)":"")}),el("span",{class:"small muted",text:hint}),i,el("label",{for:id,class:"btn ghost pick",text:"Выбрать файл"}),n); g.append(b); }); host.append(g);
  const bar=el("div",{class:"toolbar mt12"}), a=el("input",{type:"date","aria-label":"Сверять с"}), z=el("input",{type:"date","aria-label":"по"}), go=el("button",{type:"button",class:"btn",text:"Сверить"}), n=el("span",{class:"small muted",role:"status",text:"Даты можно не заполнять: возьмётся период файла"}); a.value=F.from||""; z.value=F.to||"";
  const upd=()=>{ go.disabled=!defs.every(d=>d[3]||F[d[0]]); }; upd(); bar.append(el("span",{class:"small muted",text:"Период с"}),a,el("span",{class:"small muted",text:"по"}),z,go,n); host.append(bar); const er=el("div"); host.append(er);
  go.onclick=async()=>{ F.from=a.value; F.to=z.value; go.disabled=true; n.textContent="Читаю файлы…"; er.textContent=""; try{ const R=await run(a.value,z.value); RES[view]=R; try{ await remember(view,R); R.saved=true; }catch(e){ R.saved=DT.errT(e); } render(); }catch(e){ n.textContent=""; er.append(msg("err","Сверить не получилось: "+(e.message||e))); go.disabled=false; } };
}
function span(A,B,from,to){ const d=A.map(x=>x.d).filter(Boolean).sort(); let a=from||d[0], b=to||d[d.length-1]; if(B){ const e=B.map(x=>x.d).filter(Boolean).sort(); if(!from&&e[0]>a) a=e[0]; if(!to&&e[e.length-1]<b) b=e[e.length-1]; } if(!a||!b||a>b) throw new Error("даты в файлах не пересекаются"); return [a,b]; }
function diffTable(host,id,L,cols,file){ if(!L.length) return; const ORD=["Нет в ГНИ","Нет в ERP","Нет в кабинете","Разная сумма","Выдан без чека","Возврат","Другой тип оплаты","Другая дата"], rk=t=>{ const i=ORD.indexOf(t); return i<0?9:i; }; L=L.slice().sort((a,b)=>rk(a.t)-rk(b.t)||String(a.d||"").localeCompare(String(b.d||""))); const types=[...new Set(L.map(x=>x.t))]; let t="all"; const bar=el("div",{class:"toolbar"}), ch=el("div",{class:"chips"}); bar.append(ch); if(BM.can("export")){ const b=el("button",{type:"button",class:"btn ghost",text:"Скачать расхождения в Excel"}); b.onclick=async()=>{ b.disabled=true; try{ const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(), ws=X.utils.aoa_to_sheet([cols.map(c=>c.label),...L.map(r=>cols.map(c=>{ const v=c.get?c.get(r):r[c.key]; return v==null?null:v; }))]); ws["!cols"]=cols.map(c=>({wch:c.key==="n"?48:16})); X.utils.book_append_sheet(wb,ws,"Расхождения"); X.writeFile(wb,file); }finally{ b.disabled=false; } }; bar.append(b); }
  const hr=h2("Расхождения"); hr.dataset.solo="1"; host.append(hr,bar,tbox(id)); const draw=()=>UI.table(id,cols,t==="all"?L:L.filter(x=>x.t===t),{limit:100}); UI.chipRow(ch,[["all","Все ("+L.length+")"],...types.map(x=>[x,x+" ("+L.filter(y=>y.t===x).length+")"])],()=>t,v=>t=v,draw); draw(); }
const S0=v=>v==null?"—":fmtI(v), tcol={key:"t",label:"Что не так",l:1,render:(td,v)=>td.append(el("span",{class:"pill "+(v==="Другая дата"||v==="Другой тип оплаты"||v==="Возврат"?"s-low":"s-dead"),text:v}))};
function vGni(host){
  host.append(p("Сверяются наличные, карты и оплата при получении. Рассрочка, Beepul и перечисление сюда не входят: чек по ним пробивает партнёр."));
  picker(host,[["erp","Отчёт по продажам из ERP","тот же файл, что для загрузки продаж, со ссылками на чеки"],["gni","Чеки из ГНИ","выгрузка «Чеклар рўйхати» из кабинета налоговой"],["ret","Возвраты из ГНИ","если выгружаете их отдельно",1]],async(a,b)=>{ const [E,G,Rr]=[await readErp(F.erp),await readGni(F.gni),F.ret?await readGni(F.ret):[]]; const [x,y]=span(G,E,a,b); return gniCheck(E,G,Rr.map(r=>Object.assign(r,{ret:true})),x,y); });
  const R=RES.gni; if(!R) return; const o=R.o; result(host,R);
  host.append(tbox("ckG")); UI.table("ckG",[{key:"k",label:"Итог сверки",l:1},{key:"n",label:"Чеков",n:1,f:S0},{key:"v",label:"Сумма, сум",n:1,f:S0}],[["Чеки в ERP: наличные, карты, при получении",o.erpN,o.erpV],["Чеки в ГНИ за те же дни",o.gniN,o.gniV],["Сошлись полностью",o.okN,o.okV],["Сошлись по сумме, но тип оплаты другой",o.typN,o.typV],["Есть в ERP, нет в ГНИ",o.noG,o.noGV],["Есть в ГНИ, нет в ERP",o.noE,o.noEV],["Разная сумма (разница ERP − ГНИ)",o.difN,o.difV],["Чеки ГНИ по другим оплатам: Beepul, перечисление",o.out,o.outV],["Возвраты в ГНИ",o.retN,-o.retV],["Выданы без чека, строк",o.ncN,o.ncV]].map(([k,n,v],i)=>({k,n,v,i})),{});
  diffTable(host,"ckGd",R.L,[tcol,{key:"d",label:"Дата",l:1,f:fmtD},{key:"key",label:"Модуль и номер чека",l:1,get:r=>r.key.replace("|"," № ")},{key:"o",label:"Заказ",l:1},{key:"br",label:"Филиал",l:1},{key:"n",label:"Товар",l:1,cls:"name"},{key:"pay",label:"Оплата",l:1,f:v=>v?BM.fees.payName(BM.fees.payKind(v)):"—"},{key:"ev",label:"Сумма ERP",n:1,f:S0},{key:"gv",label:"Сумма ГНИ",n:1,f:S0}],"beemarket-sverka-chekov-"+R.from+"_"+R.to+".xlsx");
}
function result(host,R){ host.append(msg(R.ok?"ok":"warn",fmtD(R.from)+"–"+fmtD(R.to)+": "+(R.ok?"всё сошлось.":"есть расхождения, список ниже.")+(R.saved===true?" Итог сохранён в журнале, без имён и номеров договоров.":R.saved?" Итог в журнал не записан: "+R.saved+".":""))); }
function vPartner(host,kind){
  host.append(p("Продажи с оплатой «"+NAME[kind]+"» из снимка сайта против файла из кабинета партнёра. Сначала загрузите свежий отчёт ERP в «Настройках»."));
  picker(host,[[kind,"Файл из кабинета "+NAME[kind],kind==="alif"?"merchants_service - ….xlsx":"Отчет по продажам TFS_….xlsx; если пришёл zip, распакуйте его"]],async(a,b)=>{ const X=await readPartner(F[kind],kind); if(X.noD){ const m=F[kind].name.match(/(20\d\d)-(\d\d)-(\d\d)/), g=a&&a===b?a:m?new Date(Date.parse(m[0])-DAY).toISOString().slice(0,10):""; if(!g) throw new Error("в файле не указана дата продаж. Поставьте одну и ту же дату в «с» и «по»"); X.A.forEach(r=>{ if(!r.d){ r.d=g; } }); X.guess=g; }
    if(!X.A.length) throw new Error("в файле нет строк продаж"); const [x,y]=span(X.A,null,a,b), R=partnerCheck(kind,X,x,y); R.guess=X.guess; if(!erpInst(kind,x,y).length&&SL.base().d1<x) throw new Error("в снимке сайта продажи только по "+fmtD(SL.base().d1)+". Загрузите свежий отчёт ERP"); return R; });
  const R=RES[kind]; if(!R) return; const o=R.o; result(host,R); if(R.guess) host.append(msg("info","В файле нет даты продаж, поэтому взята "+fmtD(R.guess)+"."));
  if(R.skip&&R.skip.size) host.append(p("Не вошли договоры со статусами: "+[...R.skip].map(([k,n])=>k+" — "+n).join(", ")+"."));
  host.append(el("div",{class:"grid kpis",id:"kpiPt"})); UI.tiles("kpiPt",[{lab:"В ERP",val:fmtM(o.erpV),u:"млн",sub:fmtI(o.erpN)+" шт"},{lab:"В кабинете",val:fmtM(o.extV),u:"млн",sub:fmtI(o.extN)+" шт"+(o.retN?" · возвратов "+o.retN+" на "+fmtM(o.retV)+" млн":"")},{lab:"Разница",val:fmtI(o.erpV-o.extV),u:"сум",cls:Math.abs(o.erpV-o.extV)<1?"ok":"bad",sub:(o.erpN-o.extN>0?"+":"")+(o.erpN-o.extN)+" шт"},{lab:"Нашли пару",val:fmtI(o.okN+o.moved),u:"шт",sub:o.moved?"из них с другой датой "+o.moved:"все в тот же день"}]);
  host.append(h2("По дням"),tbox("ckP")); UI.table("ckP",[{key:"d",label:"Дата",l:1,f:fmtD},{key:"en",label:"ERP, шт",n:1,f:fmtI},{key:"pn",label:"Кабинет, шт",n:1,f:fmtI},{key:"ev",label:"ERP, сум",n:1,f:fmtI},{key:"pv",label:"Кабинет, сум",n:1,f:fmtI},{key:"x",label:"Разница, сум",n:1,get:r=>r.ev-r.pv,render:(td,v)=>{ td.textContent=fmtI(v); if(Math.abs(v)>=1) td.classList.add("down"); }}],R.days,{sort:"d",dir:-1,limit:40,foot:{en:o.erpN,pn:o.extN,ev:o.erpV,pv:o.extV,x:fmtI(o.erpV-o.extV)}});
  diffTable(host,"ckPd",R.L,[tcol,{key:"d",label:"Дата ERP",l:1,get:r=>r.t==="Нет в ERP"?"":r.d,f:v=>v?fmtD(v):"—"},{key:"d2",label:"Дата в кабинете",l:1,f:v=>v?fmtD(v):"—"},{key:"o",label:"Заказ или договор",l:1},{key:"br",label:"Филиал",l:1},{key:"n",label:"Товар",l:1,cls:"name"},{key:"ev",label:"Сумма ERP",n:1,f:S0},{key:"pv",label:"Сумма в кабинете",n:1,f:S0}],"beemarket-sverka-"+kind+"-"+R.from+"_"+R.to+".xlsx");
}
function vNo(host){ const A=noCheck(30); if(!A) return host.append(msg("info","В этом снимке нет признака чека. Загрузите «Отчёт по продажам» заново: сайт отметит продажи без ссылки на чек. Сама ссылка и номер чека не сохраняются."));
  host.append(p("Последние 30 дней продаж. Наличные, карты и оплата при получении, где в ERP нет фискального чека. Суммы с НДС, как в выгрузке.")); const by=new Map(); A.forEach(r=>{ const o=by.get(r.br)||{k:r.br,n:0,v:0}; o.n++; o.v+=r.v; by.set(r.br,o); }); const sel=A.some(r=>r.sl);
  if(A.length){ host.append(h2("По филиалам"),tbox("ckNb")); UI.table("ckNb",[{key:"k",label:"Филиал",l:1},{key:"n",label:"Строк",n:1,f:fmtI},{key:"v",label:"Сумма, сум",n:1,f:fmtI}],[...by.values()],{sort:"v",limit:20,foot:{n:A.length,v:sum(A,r=>r.v)}}); }
  const hl=h2("Список"); hl.dataset.solo="1"; host.append(hl,tbox("ckN")); UI.table("ckN",[{key:"d",label:"Дата",l:1,f:fmtD},{key:"o",label:"Заказ",l:1},{key:"br",label:"Филиал",l:1},...(sel?[{key:"sl",label:"Продавец",l:1}]:[]),{key:"n",label:"Товар",l:1,cls:"name"},{key:"pay",label:"Оплата",l:1,f:v=>v?BM.fees.payName(BM.fees.payKind(v)):"—"},{key:"st",label:"Статус",l:1},{key:"v",label:"Сумма, сум",n:1,f:fmtI}],A,{sort:"d",dir:-1,limit:100,empty:"У всех продаж есть чек",foot:{v:sum(A,r=>r.v)}}); }
function vCancel(host){ const D=S.data, ok=BM.saleFlags(D), M=UI.modelAll(), A=D.sales.filter(r=>!ok[r[3]]&&r[0]>=M.dFrom&&r[0]<=M.dTo), G=D.sales.filter(r=>ok[r[3]]&&r[0]>=M.dFrom&&r[0]<=M.dTo), n=sum(A,r=>r[8]), v=sum(A,r=>r[9]), gn=sum(G,r=>r[8]);
  host.append(p(fmtD(M.dFrom)+"–"+fmtD(M.dTo)+". Заказы со статусами, которые не считаются продажей: отмены, возвраты и списания. Суммы как в выгрузке.")); if(!A.length) return host.append(el("div",{class:"empty",text:"За период отмен и списаний нет."}));
  host.append(el("div",{class:"grid kpis",id:"kpiCn"})); UI.tiles("kpiCn",[{lab:"Отмены и списания",val:fmtI(n),u:"шт",sub:fmtM(v)+" млн"},{lab:"Доля от всех заказанных штук",val:fmtP(n/(n+gn)),cls:n/(n+gn)>0.05?"warn attn":""}]);
  [["cnS","По статусам","Статус",r=>D.lists.st[r[3]]],["cnB","По филиалам","Филиал",r=>D.branches[r[1]]],["cnP","По товарам","Товар",r=>D.skus[r[2]][1]]].forEach(([id,t,l,key])=>{ const m=new Map(), a=new Map(); G.forEach(r=>a.set(key(r),(a.get(key(r))||0)+r[8])); A.forEach(r=>{ const k=key(r), o=m.get(k)||{k,n:0,v:0}; o.n+=r[8]; o.v+=r[9]; m.set(k,o); }); m.forEach(o=>{ o.s=id==="cnS"?null:o.n/(o.n+(a.get(o.k)||0)); }); host.append(h2(t),tbox(id)); UI.table(id,[{key:"k",label:l,l:1,cls:id==="cnP"?"name":""},{key:"n",label:"Шт",n:1,f:fmtI},{key:"v",label:"Сумма, млн",n:1,f:fmtM},...(id==="cnS"?[]:[{key:"s",label:"Доля от заказанных",n:1,f:fmtP}])],[...m.values()],{sort:"n",limit:15}); }); }
function journal(host){ const L=log(); if(!L.length) return; const hj=h2("Журнал сверок"); hj.dataset.solo="1"; host.append(hj,tbox("ckJ")); UI.table("ckJ",[{key:"to",label:"Период",l:1,render:(td,v,r)=>{ td.textContent=fmtD(r.from)+"–"+fmtD(r.to); }},{key:"k",label:"Сверка",l:1,f:k=>NAME[k]||k},{key:"ok",label:"Итог",l:1,get:r=>r.ok?1:0,render:(td,v)=>td.append(el("span",{class:"pill "+(v?"s-ok":"s-dead"),text:v?"сходится":"есть расхождения"}))},{key:"bad",label:"Расхождений",n:1,f:fmtI},{key:"erpV",label:"ERP, сум",n:1,f:fmtI},{key:"extV",label:"Партнёр или ГНИ, сум",n:1,f:fmtI},{key:"x",label:"Разница, сум",n:1,get:r=>r.erpV-r.extV,f:fmtI},{key:"at",label:"Когда",l:1,f:v=>new Date(v).toLocaleDateString("ru-RU")},{key:"by",label:"Кто",l:1}],L,{sort:"to",dir:-1,limit:20}); }
function render(){
  const host=$("ckBody"); if(!host) return; host.textContent=""; if(!BM.can("control")) return; const edit=BM.can("upload");
  lights(host); if(DT.oldBase()) host.append(msg("info","Сверки работают, но их итоги пока не сохраняются для всех: администратору нужно один раз выполнить новый setup.sql."));
  if(!edit){ if(view!=="nochk"&&view!=="cancel") view="nochk"; } const c=el("div",{class:"chips mt12",role:"group","aria-label":"Сверка"}); host.append(c); UI.chipRow(c,VIEWS.filter(v=>edit||v[0]==="nochk"||v[0]==="cancel"),()=>view,v=>view=v,render);
  ({gni:vGni,alif:h=>vPartner(h,"alif"),tbc:h=>vPartner(h,"tbc"),nochk:vNo,cancel:vCancel})[view](host); journal(host);
}
UI.register("checks",render);
BM.checks={readErp,readGni,readPartner,gniCheck,partnerCheck,noCheck,lights,log,render};
})();
