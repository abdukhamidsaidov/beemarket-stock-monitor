/* BeeMarket Stock Monitor — защита загрузки: сравнение «было / стало» перед публикацией, откат к прошлому снимку, полная копия.
   Неполный файл из ERP молча заменяет все свои даты, поэтому сначала показываем, что изменится, а при сильном падении
   или пропавших днях публиковать можно только после отдельного подтверждения. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, {el,$,sum,fmtM,fmtI,fmtP,fmtD}=BM.H;
const DAY=864e5, isD=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||""), iso=t=>new Date(t).toISOString().slice(0,10), CL=()=>!!(BM.cloud&&BM.cloud.enabled);
const LIM=0.10, LIM_ST=0.30;                                 // падение продаж за те же даты и штук на складе, после которого нужна проверка
const MON=["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"], mName=m=>MON[+m.slice(5,7)-1]+" "+m.slice(0,4);

/* короткий итог снимка в суммах выгрузки */
function sumOf(D){
  const ok=BM.saleFlags(D), o={d0:"",d1:"",q:0,rev:0,st:0,stq:0};
  for(const r of D.sales){ if(!ok[r[3]]||!isD(r[0])) continue; o.q+=r[8]; o.rev+=r[9]; if(!o.d0||r[0]<o.d0) o.d0=r[0]; if(r[0]>o.d1) o.d1=r[0]; }
  D.stock.forEach(r=>{ o.stq+=r[2]; o.st+=r[3]; }); o.rev=Math.round(o.rev); o.st=Math.round(o.st); return o;
}
function byDay(D,from,to){ const ok=BM.saleFlags(D), m=new Map(); for(const r of D.sales){ if(!ok[r[3]]||!isD(r[0])||r[0]<from||r[0]>to) continue; const o=m.get(r[0])||[0,0]; o[0]+=r[8]; o[1]+=r[9]; m.set(r[0],o); } return m; }
const rng=a=>{ const out=[]; a.sort().forEach(d=>{ const l=out[out.length-1]; if(l&&Date.parse(d)-Date.parse(l[1])===DAY) l[1]=d; else out.push([d,d]); }); return out.map(([x,y])=>x===y?fmtD(x):fmtD(x).slice(0,5)+"–"+fmtD(y)); };
const few=(a,n)=>a.length<=n?a.join(", "):a.slice(0,n).join(", ")+" и ещё "+(a.length-n);

/* → {rows:[показатель, было, стало, доля изменения, уровень], notes:[[уровень, текст]], bad} */
function compare(prev,data){
  const newStock=data.stock!==prev.stock; prev=BM.brView(prev); data=BM.brView(data); // склад под старым и новым названием — один и тот же
  const P=sumOf(prev), N=sumOf(data), md=data.meta, rows=[], notes=[], [n0,n1]=md.salesNew||[N.d0,N.d1];
  const rel=(a,b)=>a>0?b/a-1:null, add=(t,a,b,f,k)=>rows.push([t,f(a),f(b),rel(a,b),k||"ok"]);
  const end=n1<P.d1?n1:P.d1, fx=v=>fmtM(v)+" млн";
  if(n0&&n0<=end&&P.d0<=end){ // даты, которые новый файл заменяет
    const from=n0>P.d0?n0:P.d0, a=byDay(prev,from,end), b=byDay(data,from,end), A=[...a.values()], B=[...b.values()], q0=sum(A,x=>x[0]), q1=sum(B,x=>x[0]), v0=sum(A,x=>x[1]), v1=sum(B,x=>x[1]), per=fmtD(from).slice(0,5)+"–"+fmtD(end);
    const kq=q0>0&&q1/q0-1<-LIM?"bad":"ok", kv=v0>0&&v1/v0-1<-LIM?"bad":"ok";
    add("Продажи за "+per+", шт",q0,q1,fmtI,kq); add("Продажи за "+per+", сумма",v0,v1,fx,kv);
    if(kv==="bad"||kq==="bad") notes.push(["bad","За те же даты продаж стало заметно меньше. Обычно это значит, что файл неполный: он заменит прежние данные за эти дни."]);
    const ms=new Map(); a.forEach((x,d)=>{ const o=ms.get(d.slice(0,7))||[0,0]; o[0]+=x[1]; ms.set(d.slice(0,7),o); }); b.forEach((x,d)=>{ const o=ms.get(d.slice(0,7))||[0,0]; o[1]+=x[1]; ms.set(d.slice(0,7),o); });
    if(ms.size>1) [...ms].sort().forEach(([m,o])=>{ const r=rel(o[0],o[1]); if(r!=null&&Math.abs(r)>=0.01) rows.push(["   "+mName(m),fx(o[0]),fx(o[1]),r,r<-LIM?"bad":"ok"]); if(r!=null&&r<-LIM&&kv!=="bad") notes.push(["bad","Продажи за "+mName(m)+" уменьшились больше чем на 10%."]); });
    const lost=[...a.keys()].filter(d=>a.get(d)[0]>0&&!b.has(d)); if(lost.length) notes.push(["bad","В новом файле нет продаж за дни, которые раньше были: "+few(rng(lost),4)+"."]);
  }
  if(n0&&P.d1&&Date.parse(n0)-Date.parse(P.d1)>DAY){ const g=iso(Date.parse(P.d1)+DAY), h=iso(Date.parse(n0)-DAY); notes.push(["bad","Между прошлой и новой выгрузкой пропущены дни: "+(g===h?fmtD(g):fmtD(g)+"–"+fmtD(h))+". Выгрузите отчёт с "+fmtD(g)+"."]); }
  add("Продажи во всём снимке, сумма",P.rev,N.rev,fx,N.rev<P.rev*(1-LIM)?"bad":"ok");
  rows.push(["Период продаж",fmtD(P.d0)+"–"+fmtD(P.d1),fmtD(N.d0)+"–"+fmtD(N.d1),null,"ok"]);
  if(N.d1<P.d1) notes.push(["warn","Последний день продаж в файле раньше, чем был: "+fmtD(n1)+" вместо "+fmtD(P.d1)+". Дни после него останутся из прошлой загрузки."]);
  if(newStock){
    const ks=P.stq>0&&N.stq/P.stq-1<-LIM_ST?"bad":"ok"; add("Остаток, шт",P.stq,N.stq,fmtI,ks); add("Остаток по себестоимости",P.st,N.st,fx,P.st>0&&N.st/P.st-1<-LIM_ST?"bad":"ok");
    if(ks==="bad") notes.push(["bad","Остаток на складах сократился больше чем на 30%. Проверьте, что отчёт выгружен по всем складам."]);
    const br=D=>{ const m=new Map(); D.stock.forEach(r=>{ if(r[2]>0) m.set(String(D.branches[r[0]]).trim().toLowerCase(),D.branches[r[0]]); }); return m; }, b0=br(prev), b1=br(data), gone=[...b0.keys()].filter(k=>!b1.has(k)).map(k=>b0.get(k));
    if(gone.length) notes.push([gone.length>=3?"bad":"warn","Нет остатков по складам, где они были: "+few(gone,5)+"."]);
    if(isD(prev.meta.stockDate)&&md.stockDate<prev.meta.stockDate) notes.push(["bad","Дата остатков раньше, чем в текущем снимке: "+fmtD(md.stockDate)+" вместо "+fmtD(prev.meta.stockDate)+"."]);
  }
  [["hasMarCol","«Разница»","маржа"],["hasSrcCol","«Источник продажи»","каналы маркетплейсов и суперапп"],["hasOrd","«Номер заказа»","чек, допродажи и опт"]].forEach(([k,c,w])=>{ if(prev.meta[k]&&!md[k]) notes.push(["bad","В новом файле нет колонки "+c+", а раньше она была. Без неё не посчитаются "+w+"."]); });
  if(md.badDates) notes.push(["warn","Строк без даты выдачи: "+fmtI(md.badDates)+". В продажи по дням они не попадут."]);
  common(data,notes);
  return {rows,notes,bad:rows.some(r=>r[4]==="bad")||notes.some(n=>n[0]==="bad")};
}
/* проверки, которые не требуют прошлого снимка */
function common(data,notes){ const n=data.meta.salesRows; if([999,1000,9999,10000,65535,1048575].includes(n)) notes.push(["bad","В отчёте по продажам ровно "+fmtI(n)+" строк. Похоже, выгрузка обрезана: проверьте её в ERP."]);
  const d1=sumOf(data).d1; if(d1&&isD(data.meta.stockDate)&&Math.abs(Date.parse(d1)-Date.parse(data.meta.stockDate))>2*DAY) notes.push(["warn","Продажи по "+fmtD(d1)+", а остатки на "+fmtD(data.meta.stockDate)+": покрытие и закуп будут посчитаны по разным датам."]); }

let dlg=null;
function box(){ if(!dlg){ dlg=el("dialog",{class:"dlg",id:"guardDlg","aria-labelledby":"guardTitle"}); document.body.append(dlg); } dlg.textContent=""; return dlg; }
/* показать сравнение; ответ — публиковать или нет */
function ask(prev,data,okText){
  const first=!prev, C=first?{rows:[],notes:[],bad:false}:compare(prev,data); if(first){ common(data,C.notes); C.bad=C.notes.some(n=>n[0]==="bad"); if(!C.notes.length) return Promise.resolve(true); }
  return new Promise(res=>{
    const d=box(), f=el("form",{class:"dlg-box drill-box"}); let ans=false;
    f.append(el("h3",{id:"guardTitle",text:C.bad?"Проверьте выгрузку перед публикацией":"Что изменится после публикации"}));
    C.notes.sort((a,b)=>(a[0]==="bad"?0:1)-(b[0]==="bad"?0:1)).forEach(([k,t])=>f.append(el("div",{class:"msg "+(k==="bad"?"err":"warn")+" mg-alert",text:t})));
    if(C.rows.length){ const b=el("div",{class:"tablebox"}), t=el("table",{class:"guard"}), hr=el("tr"); ["Показатель","Было","Стало","Изменение"].forEach((x,i)=>hr.append(el("th",{class:i?"n":"l",text:x}))); const th=el("thead"); th.append(hr); const tb=el("tbody");
      C.rows.forEach(r=>{ const tr=el("tr"); tr.append(el("td",{class:"l",text:r[0]}),el("td",{class:"n",text:r[1]}),el("td",{class:"n",text:r[2]}),el("td",{class:"n"+(r[4]==="bad"?" down strong":""),text:r[3]==null?"—":(r[3]>0?"+":r[3]<0?"−":"")+fmtP(Math.abs(r[3]))})); tb.append(tr); }); t.append(th,tb); b.append(t); f.append(b,el("p",{class:"small muted",text:"Суммы как в выгрузке ERP, без отмен и списаний."})); }
    const go=el("button",{type:"submit",class:"btn",text:okText}), no=el("button",{type:"button",class:"btn ghost",text:"Не публиковать"}), bar=el("div",{class:"toolbar"});
    if(C.bad){ const l=el("label",{class:"chk"}), i=el("input",{type:"checkbox",id:"guardOk"}); go.disabled=true; i.onchange=()=>go.disabled=!i.checked; l.append(i,el("span",{text:"Файл проверен, данные в нём полные"})); f.append(l); }
    no.onclick=()=>d.close(); bar.append(go,no); f.append(bar); f.addEventListener("submit",e=>{ e.preventDefault(); ans=true; d.close(); });
    d.onclose=()=>res(ans); d.append(f); d.showModal();
  });
}

/* ---------- прошлые снимки ---------- */
async function renderPast(){
  const host=$("pastBox"); if(!host||!BM.can("upload")) return; host.textContent="";
  host.append(el("h2",{text:"Вернуть прошлый снимок"}),el("p",{class:"small muted",text:CL()?"База хранит 12 последних публикаций. Если загрузили не тот файл, верните предыдущую: она станет текущей для всех. Планы, решения и настройки не меняются.":"Браузер хранит два предыдущих снимка. Планы и настройки при возврате не меняются."}));
  const bx=el("div",{class:"tablebox",id:"pastTable"}), nt=el("div",{role:"status"}); host.append(bx,nt); let L=[];
  try{ L=CL()?await BM.cloud.listSnapshots():await BM.app.localPast(); }catch(e){ nt.append(el("div",{class:"msg err",text:"Список не загрузился: "+(CL()?BM.cloud.errText(e):e.message||e)})); return; }
  const cur=CL()?BM.cloud.snapId:null;
  UI.table("pastTable",[{key:"created_at",label:"Опубликован",l:1,f:v=>v?new Date(v).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—"},{key:"stock_date",label:"Остатки на",l:1,f:fmtD},
    {key:"per",label:"Продажи",l:1,get:r=>r.meta&&r.meta.sum?r.meta.sum.d1:"",render:(td,v,r)=>{ const s=r.meta&&r.meta.sum; td.textContent=s&&s.d0?fmtD(s.d0)+"–"+fmtD(s.d1):"—"; }},
    {key:"rev",label:"Сумма продаж, млн",n:1,get:r=>r.meta&&r.meta.sum?r.meta.sum.rev:null,f:fmtM},{key:"stq",label:"Остаток, шт",n:1,get:r=>r.meta&&r.meta.sum?r.meta.sum.stq:null,f:fmtI},
    {key:"rows",label:"Строк продаж в файле",n:1,get:r=>r.meta?r.meta.salesRows:null,f:fmtI},{key:"uploaded_by",label:"Кто",l:1},
    {key:"x",label:"",l:1,render:(td,v,r)=>{ if(r.id===cur||r.cur){ td.append(el("span",{class:"tag",text:"сейчас на сайте"})); return; } const b=el("button",{type:"button",class:"linkbtn",text:"Вернуть"}); b.onclick=()=>restore(r,b,nt); td.append(b); }}],L,{sort:"created_at",dir:-1,empty:"Прошлых снимков пока нет"});
}
async function restore(r,btn,nt){
  if(!window.confirm("Вернуть снимок с остатками на "+fmtD(r.stock_date)+"?"+(CL()?" Он станет текущим для всех сотрудников.":"")+" Нынешний снимок останется в списке, к нему тоже можно вернуться.")) return;
  btn.disabled=true; nt.textContent="";
  try{ const data=CL()?await BM.cloud.getSnapshot(r.id):r.data; if(!BM.parse.validSnapshot(data)) throw new Error("снимок повреждён");
    const bad=S.data&&S.data.meta.stockDate, D=JSON.parse(JSON.stringify(data)); D.meta.restored=new Date().toISOString();
    await BM.app.putBack(D,bad&&bad>D.meta.stockDate?bad:null);
    nt.textContent=""; const h=$("pastBox"); if(h) h.append(el("div",{class:"msg ok",text:"Готово: на сайте снова снимок с остатками на "+fmtD(D.meta.stockDate)+"."}));
  }catch(e){ btn.disabled=false; nt.append(el("div",{class:"msg err",text:"Не получилось: "+(CL()?BM.cloud.errText(e):e.message||e)})); }
}
BM.guard={compare,ask,sumOf,renderPast}; if(BM.cloud) BM.cloud.sumOf=sumOf;
})();
