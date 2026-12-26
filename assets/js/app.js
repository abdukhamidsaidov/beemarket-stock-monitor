/* BeeMarket Stock Monitor — data flow: upload, storage, snapshot import/export, demo, boot.
   Два режима:
   • локальный (config.js пустой) — всё хранится только в этом браузере;
   • общая база (config.js заполнен) — вход по аккаунту, администратор публикует снимок для всех (см. cloud.js). */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, PZ=BM.parse, {el,$,fmtD,todayISO}=BM.H;
const CL=()=>BM.cloud&&BM.cloud.enabled;
const msg=(t,kind)=>{const b=$("uploadMsg");b.textContent="";if(t)b.append(el("div",{class:"msg "+(kind||"info"),text:t}));};

/* ================= storage: IndexedDB для снимка (может весить мегабайты), localStorage для мелочей ================= */
const LS={
  get(k,def){ try{ const v=localStorage.getItem(k); return v==null?def:JSON.parse(v); }catch(_){ return def; } },
  set(k,v){ if(S.demo) return true; try{ localStorage.setItem(k,JSON.stringify(v)); return true; }catch(_){ return false; } },
  del(k){ try{ localStorage.removeItem(k); }catch(_){} }
};
const IDB=(()=>{
  let dbp=null;
  const open=()=>{ if(!dbp) dbp=new Promise((res,rej)=>{ try{ const r=indexedDB.open("beemarket-stock-monitor",1); r.onupgradeneeded=()=>r.result.createObjectStore("kv"); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }catch(e){ rej(e); } }); return dbp; };
  const tx=(mode,fn)=>open().then(db=>new Promise((res,rej)=>{ const t=db.transaction("kv",mode), s=t.objectStore("kv"), q=fn(s); t.oncomplete=()=>res(q&&q.result); t.onerror=()=>rej(t.error); t.onabort=()=>rej(t.error); }));
  return { get:k=>tx("readonly",s=>s.get(k)).catch(()=>null), set:(k,v)=>tx("readwrite",s=>s.put(v,k)).then(()=>true).catch(()=>false), del:k=>tx("readwrite",s=>s.delete(k)).catch(()=>null) };
})();

/* ================= empty state ================= */
function emptyState(){
  $("stamp").textContent="Данных пока нет";
  ["revBody","kpiRev"].forEach(id=>{ const e=$(id); if(e) e.textContent=""; });
  const viewer=CL()&&!BM.can("upload");
  const sc=S.scope, noScope=sc&&!(sc.cats||[]).length&&!(sc.brands||[]).length;
  const text= S.scopeEmpty ? (noScope ? "Вам пока не назначены категории или бренды. Попросите администратора открыть доступ — после этого обновите страницу."
      : "В последнем снимке нет товаров из ваших категорий и брендов. Если это ошибка — напишите администратору.")
    : viewer ? "Данные ещё не опубликованы. Страница обновится сама, когда администратор или аналитик их загрузит."
    : CL() ? "Загрузите «Отчёт об остатках на складах» и «Отчёт по продажам» из ERP. После публикации дашборд увидят все, у кого есть доступ."
    : "Загрузите «Отчёт об остатках на складах» и «Отчёт по продажам» из ERP — дашборд посчитается прямо в браузере. Или откройте демо с вымышленными данными, чтобы посмотреть, как всё устроено.";
  document.querySelectorAll(".view:not(#v-settings)").forEach(v=>{
    const old=v.querySelector(".empty.boot"); if(old) old.remove();
    const box=el("div",{class:"empty boot"}); box.append(el("p",{text}));
    if(!viewer){
      const acts=el("div",{class:"acts"});
      const b1=el("button",{type:"button",class:"btn",text:"Загрузить выгрузки"}); b1.onclick=()=>UI.selectTab("settings:load"); acts.append(b1);
      if(!CL()){ const b2=el("button",{type:"button",class:"btn ghost",text:"Показать демо"}); b2.onclick=loadDemo; acts.append(b2); }
      box.append(acts);
    }
    v.prepend(box);
  });
}
function clearEmpty(){ document.querySelectorAll(".empty.boot").forEach(e=>e.remove()); }
function afterData(){ if(S.raw) BM.normalizeCats(S.raw); clearEmpty(); UI.fillFilters(); UI.renderParams(); UI.renderAll(); $("btnExport").disabled=!S.data; }

/* ================= history ================= */
function historyDoc(data,src){
  /* история хранится в суммах выгрузки (basis raw), а в «с НДС / без НДС» пересчитывается при показе */
  const saveF=S.filt, saveB=S.basis, prev=S.raw; let M, F=null; S.filt={cat:"",brand:"",chan:""}; S.basis="raw"; S.data=data; try{ M=BM.compute(); const X=BM.mgmt&&BM.mgmt.monthForecast(); F=X&&!X.F.closed?{fc:X.F.fc,mk:X.mk}:null; } finally{ S.data=prev; S.filt=saveF; S.basis=saveB; }
  return {date:data.meta.stockDate,label:fmtD(M.dFrom).slice(0,5)+"–"+fmtD(M.dTo),st:M.T.st,cogs:M.T.cogs,days:M.days,cov:M.T.cov,dead:M.T.dead,rev:M.T.rev,marP:M.T.marP,fc:F?F.fc:undefined,fcM:F?F.mk:undefined,src:src||("Загрузка "+new Date().toLocaleDateString("ru-RU"))};
}
const upsertHist=(arr,h)=>arr.filter(x=>x.date!==h.date).concat([h]);
const validHist=h=>Array.isArray(h)?h.filter(x=>x&&typeof x==="object"&&/^\d{4}-\d{2}-\d{2}$/.test(String(x.date||""))&&isFinite(x.st)):[];

/* ================= persist: локально или публикация в общую базу ================= */
async function commitData(data,hist,note,newEntries){
  if(CL()){
    msg("Публикую снимок для всех…","info");
    try{
      await BM.cloud.publish(data,newEntries||[]);
      S.demo=false; S.data=data; S.history=await BM.cloud.loadHistory().catch(()=>hist);
      afterData(); BM.guard.renderPast();
      msg(note+" Опубликовано: данные уже видят все, у кого есть доступ.","ok");
    }catch(e){ msg("Не удалось опубликовать: "+BM.cloud.errText(e),"err"); }
    return;
  }
  await leaveDemo(); S.data=data; S.history=hist;
  const okHist=LS.set("bm-history",hist); await keepPast();
  const okSnap=await IDB.set("snapshot",data);
  afterData(); BM.guard.renderPast();
  const saved=okSnap&&okHist;
  msg(note+(saved?" Снимок сохранён в этом браузере — после перезагрузки страницы данные останутся.":" Сохранить в браузере не удалось (приватный режим или запрет хранилища) — данные пропадут после перезагрузки."),saved?"ok":"info");
}

/* локальный режим: два предыдущих снимка хранятся в этом же браузере */
async function keepPast(){ const old=await IDB.get("snapshot"); if(!old||!old.meta) return; const L=(await IDB.get("past"))||[]; L.unshift({at:old.meta.restored||old.meta.uploadedAt||new Date().toISOString(),data:old}); await IDB.set("past",L.slice(0,2)); }
async function localPast(){ const L=(await IDB.get("past"))||[], row=(d,at,cur,id)=>({id,cur,created_at:at,stock_date:d.meta.stockDate,uploaded_by:"",meta:{sum:BM.guard.sumOf(d),salesRows:d.meta.salesRows},data:d}); const now=S.data&&!S.demo?[row(S.raw,S.raw.meta.restored||S.raw.meta.uploadedAt,true,"now")]:[]; return now.concat(L.map((x,i)=>row(x.data,x.at,false,i))); }
/* откат: старый снимок публикуется заново; точка истории ошибочной загрузки убирается, если она была на более позднюю дату */
async function putBack(data,badDate){
  const h=historyDoc(data);
  if(CL()){ await BM.cloud.publish(data,[h]); if(badDate) await BM.cloud.delHistory(badDate).catch(()=>{}); S.data=data; S.history=await BM.cloud.loadHistory().catch(()=>S.history); }
  else { await leaveDemo(); await keepPast(); S.data=data; S.history=upsertHist(S.history.filter(x=>x.date!==badDate),h); LS.set("bm-history",S.history); await IDB.set("snapshot",data); }
  afterData(); await BM.guard.renderPast();
}

/* ================= upload flow ================= */
const drops={stock:["dropStock","fileStock","fnStock"],sales:["dropSales","fileSales","fnSales"]};
async function takeFile(file){
  if(CL()&&!BM.can("upload")) return;
  if(/\.json$/i.test(file.name)) return importSnapshot(file);
  try{
    msg("Читаю «"+file.name+"»…","info");
    const sh=await PZ.readSheet(file); const kind=PZ.detect(sh.head);
    if(!kind){ msg("Не узнал файл «"+file.name+"»: в нём нет колонок «Остаток»/«Филиал» или «Сумма»/«Название филиала».","err"); return; }
    S.pending[kind]={file,sh};
    $(drops[kind][2]).textContent="✓ "+file.name+" · "+sh.rows.length.toLocaleString("ru-RU")+" строк"+(kind==="sales"&&!sh.head.includes("Разница")?" · ⚠ нет колонки «Разница»":"");
    if(kind==="stock"){ const m=file.name.match(/(\d{10})/); const d=m?new Date(Number(m[1])*1000):null; $("stockDate").value = d&&!isNaN(d) ? new Date(d.getTime()+5*3600e3).toISOString().slice(0,10) : todayISO(); }
    msg(""); updateApply();
  }catch(e){ msg("Не удалось прочитать «"+file.name+"»: "+(e&&e.message||e),"err"); }
}
/* только продажи (без нового файла остатков) — если уже есть сохранённый снимок: остатки берутся из него */
const salesOnly=()=>!S.pending.stock&&!!S.pending.sales&&!!S.data&&!S.demo;
function updateApply(){
  const both=!!(S.pending.stock&&S.pending.sales), so=salesOnly(), ok=both||so; $("btnApply").disabled=!ok;
  $("btnApply").textContent= so ? (CL()?"Опубликовать продажи для всех":"Обновить продажи") : (CL()?"Опубликовать для всех":"Обновить дашборд");
  $("applyNote").textContent= so ? "Остатки останутся от снимка на "+fmtD(S.data.meta.stockDate)+" — добавьте файл остатков, чтобы обновить и их"
    : ok ? (CL()?"Снимок сразу увидят все, у кого есть доступ":"Данные сохранятся только в этом браузере")
    : S.pending.stock ? "Добавьте отчёт по продажам" : S.pending.sales ? "Нужен и файл остатков: сохранённого снимка пока нет" : "Нужны оба файла (или только продажи, если снимок уже есть)";
}
Object.entries(drops).forEach(([k,[d,f]])=>{
  const dz=$(d), inp=$(f);
  inp.addEventListener("change",()=>{ if(inp.files[0]) takeFile(inp.files[0]); });
  dz.addEventListener("dragover",e=>{e.preventDefault();dz.classList.add("over");});
  dz.addEventListener("dragleave",()=>dz.classList.remove("over"));
  dz.addEventListener("drop",e=>{e.preventDefault();dz.classList.remove("over");[...e.dataTransfer.files].forEach(takeFile);});
});
/* файл, брошенный мимо зоны загрузки, не должен открываться вместо сайта */
window.addEventListener("dragover",e=>e.preventDefault());
window.addEventListener("drop",e=>{ if(!e.target.closest||!e.target.closest(".drop")) e.preventDefault(); });

$("btnApply").addEventListener("click",async()=>{
  const btn=$("btnApply"); btn.disabled=true;
  try{
    const so=salesOnly(), sd=so?S.data.meta.stockDate:($("stockDate").value||todayISO());
    /* продавцы попадают в снимок, только когда база умеет их скрывать от остальных ролей */
    const optS={sellers:!CL()||BM.cloud.v>=2};
    const data= so
      ? PZ.buildCompact(null,S.pending.sales.sh,{salesFile:S.pending.sales.file.name,uploadedAt:new Date().toISOString()},S.raw,optS)
      : PZ.buildCompact(S.pending.stock.sh,S.pending.sales.sh,{stockDate:sd,stockFile:S.pending.stock.file.name,salesFile:S.pending.sales.file.name,uploadedAt:new Date().toISOString()},S.demo?null:S.raw,optS);
    BM.normalizeCats(data);
    if(!await BM.guard.ask(S.demo?null:S.data,data,CL()?"Опубликовать для всех":"Обновить дашборд")){ msg("Публикация отменена: данные на сайте не изменились. Файлы остались выбранными.","info"); return; }
    const md=data.meta, acc = md.salesKept&&md.salesKeptRange&&md.salesNew ? " Продажи в файле: "+fmtD(md.salesNew[0])+"–"+fmtD(md.salesNew[1])+"; из прошлых загрузок сохранены "+fmtD(md.salesKeptRange[0])+"–"+fmtD(md.salesKeptRange[1])+"." : "";
    const h=historyDoc(data);
    const hist=upsertHist(S.demo?[]:S.history,h);
    S.pending={stock:null,sales:null}; $("fnStock").textContent=""; $("fnSales").textContent=""; $("fileStock").value=""; $("fileSales").value="";
    await commitData(data,hist, (so ? "Готово: продажи обновлены — "+data.meta.salesRows.toLocaleString("ru-RU")+" строк; остатки прежние, на "+fmtD(sd)+"."
      : "Готово: сток на "+fmtD(sd)+", "+data.meta.stockRows.toLocaleString("ru-RU")+" строк остатков и "+data.meta.salesRows.toLocaleString("ru-RU")+" строк продаж.")+acc,[h]);
  }catch(e){
    msg("Не удалось обновить: "+((e&&e.message)||String(e)),"err");
  } finally { updateApply(); }
});

/* ================= snapshot import / export ================= */
async function importSnapshot(file){
  try{
    if(file.size>50*1024*1024) throw new Error("файл больше 50 МБ — это не похоже на снимок");
    const j=JSON.parse(await file.text());
    if(Array.isArray(j)){ // history.json
      const h=validHist(j); if(!h.length) throw new Error("в файле нет записей истории");
      if(CL()){ await BM.cloud.upsertHistory(h); S.history=await BM.cloud.loadHistory(); }
      else { let hist=S.demo?[]:S.history.slice(); h.forEach(x=>hist=upsertHist(hist,x)); S.history=hist; LS.set("bm-history",hist); }
      UI.renderAll(); UI.renderHistory();
      msg("История загрузок дополнена: "+h.length+" записей.","ok"); return;
    }
    const data = j&&j.data&&j.data.meta ? j.data : j; // формат сайта {format,data,history} и формат артефакта {ver,data}
    if(!PZ.validSnapshot(data)) throw new Error("структура файла не похожа на снимок BeeMarket Stock Monitor");
    if(!data.meta.stockDate) data.meta.stockDate=todayISO();
    let hist=S.demo?[]:S.history.slice(); const fresh=[];
    validHist(j.history).forEach(x=>{ hist=upsertHist(hist,x); fresh.push(x); });
    if(!hist.some(x=>x.date===data.meta.stockDate)){ const hd=historyDoc(data,"Снимок "+file.name); hist=upsertHist(hist,hd); fresh.push(hd); }
    if(S.data&&!S.demo&&!await BM.guard.ask(S.data,Object.assign({},data,{meta:Object.assign({},data.meta,{salesNew:null})}),CL()?"Опубликовать для всех":"Открыть снимок")){ msg("Снимок не открыт, данные на сайте не изменились.","info"); return; }
    const rest=j.full&&BM.can("params")&&window.confirm("В файле полная копия: планы, параметры, ставки, расходы и дополнительные данные. Восстановить и их? Нынешние будут заменены. Решения по товарам не восстанавливаются, они остаются в файле.");
    await commitData(data,hist,"Снимок «"+file.name+"» открыт: сток на "+fmtD(data.meta.stockDate)+".",fresh); if(rest) await restoreRest(j);
  }catch(e){ msg("Не удалось открыть снимок: "+((e&&e.message)||String(e)),"err"); }
}
$("fileSnap").addEventListener("change",e=>{ const f=e.target.files[0]; if(f) importSnapshot(f); e.target.value=""; });
$("btnExport").addEventListener("click",()=>{
  if(!S.data||!BM.can("export")) return;
  const body=JSON.stringify({format:"beemarket-stock-snapshot",version:1,exportedAt:new Date().toISOString(),demo:S.demo||undefined,data:S.raw,history:S.demo?[]:S.history});
  const url=URL.createObjectURL(new Blob([body],{type:"application/json"}));
  const a=el("a",{href:url,download:"beemarket-snapshot-"+(S.data.meta.stockDate||todayISO())+(S.demo?"-demo":"")+".json"});
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
});
/* полная копия: снимок, история, планы и параметры, расходы, решения, дополнительные данные. Паролей и списка сотрудников в ней нет */
$("btnBackup").addEventListener("click",async e=>{
  const b=e.currentTarget; b.disabled=true;
  try{ const costs=await BM.mgmt.loadCosts().catch(()=>[]), body=JSON.stringify({format:"beemarket-stock-snapshot",version:2,full:true,exportedAt:new Date().toISOString(),demo:S.demo||undefined,data:S.raw,history:S.demo?[]:S.history,params:S.params,costs:costs||[],docs:Object.fromEntries(Object.entries(S.docs).map(([k,v])=>[k,v.data])),actions:S.actions||[]});
    const url=URL.createObjectURL(new Blob([body],{type:"application/json"})), a=el("a",{href:url,download:"beemarket-full-copy-"+todayISO()+(S.demo?"-demo":"")+".json"}); document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
  }catch(x){ msg("Копию собрать не удалось: "+(x&&x.message||x),"err"); } finally{ b.disabled=false; }
});
async function restoreRest(j){ // параметры, расходы и дополнительные данные из полной копии
  if(j.params&&Array.isArray(j.params.online)){ S.params=BM.mergeParams(j.params); if(CL()) await BM.cloud.saveParams(S.params); else LS.set("bm-params",S.params); }
  const by=new Map(); (Array.isArray(j.costs)?j.costs:[]).forEach(c=>{ if(!/^\d{4}-\d{2}$/.test(c.month)||!c.branch||!(+c.fixed>=0)) return; if(!by.has(c.month)) by.set(c.month,[]); by.get(c.month).push({branch:c.branch,fixed:+c.fixed}); }); for(const [m,r] of by) await BM.mgmt.saveCosts(m,r);
  for(const k of Object.keys(j.docs||{})) if(["oila","company","checks","traffic","prices"].includes(k)&&j.docs[k]) await BM.data.put(k,j.docs[k]);
  UI.initBasis(); afterData();
}
$("btnClear").addEventListener("click",async()=>{
  if(!window.confirm("Удалить сохранённый снимок, историю, параметры, планы и комментарии из этого браузера? Исходные файлы на компьютере не затрагиваются.")) return;
  await IDB.del("snapshot"); await IDB.del("past"); await IDB.del("docs"); S.docs={}; LS.del("bm-history"); LS.del("bm-params");
  S.data=null; S.history=[]; S.demo=false; S.demoCosts=null; S.actions=[]; S.params=JSON.parse(JSON.stringify(BM.DEF));
  UI.renderParams(); UI.renderAll(); UI.renderHistory(); $("btnExport").disabled=true; emptyState();
  msg("Данные удалены из браузера.","ok");
});

/* ================= parameters ================= */
function paramsButtons(){
  $("btnSaveParams").textContent = !CL() ? "Сохранить параметры" : BM.can("params") ? "Сохранить для всех" : "Применить (только у меня)";
}
$("btnSaveParams").addEventListener("click",async()=>{
  const p=UI.readParams(); S.params=p; UI.initBasis(); UI.fillFilters(); UI.renderAll();
  if(CL()){
    if(!BM.can("params")){ $("paramsNote").textContent="Применено только у вас до перезагрузки страницы"; return; }
    try{ await BM.cloud.saveParams(p); $("paramsNote").textContent="Сохранено для всех"; }
    catch(e){ $("paramsNote").textContent="Не сохранилось: "+BM.cloud.errText(e); }
    return;
  }
  $("paramsNote").textContent = LS.set("bm-params",p) ? "Сохранено в этом браузере" : "Применено до перезагрузки страницы (хранилище браузера недоступно)";
});
$("btnResetParams").addEventListener("click",()=>{
  /* планы, комментарии, ставки комиссий, справочник филиалов и заказы «в пути» — не параметры расчёта, их не сбрасываем */
  const oldVat=S.params.vat||{};
  S.params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),{salesPlans:S.params.salesPlans||{},salesNotes:S.params.salesNotes||{},fees:S.params.fees||[],branches:S.params.branches||{},brNames:S.params.brNames||[],purchase:S.params.purchase||{}});
  S.params.vat=Object.assign({},S.params.vat,{plans:oldVat.plans||"",costs:oldVat.costs||""});
  if(!CL()) LS.set("bm-params",S.params); UI.renderParams(); UI.fillFilters(); UI.renderAll();
  $("paramsNote").textContent= CL()&&BM.can("params") ? "Стандартные значения подставлены — нажмите «Сохранить для всех», чтобы применить их для всех" : "Стандартные параметры восстановлены";
});

/* ================= demo: вымышленные данные, ничего не сохраняется (assets/js/demo.js) ================= */
async function loadDemo(){
  if(CL()) return;
  try{
    await demoCode(); const {st,sa}=BM.demo.sheets();
    const data=PZ.buildCompact(st,sa,{stockDate:todayISO(),stockFile:"demo",salesFile:"demo",uploadedAt:new Date().toISOString(),demo:true}), X=BM.demo.extras(data);
    S.demo=true; S.data=data; S.params=X.params; S.docs=X.docs; S.actions=X.actions; S.actionsAt=Date.now(); S.demoCosts=X.costs; BM.data.resetCosts();
    /* решения в демо живут до перезагрузки страницы */
    Object.assign(BM.cloud,{v:2,errText:e=>String(e&&e.message||e),reloadActions:async()=>S.actions,addAction:async(sku,decision,comment,x)=>{ const s=S.data.skus.find(q=>q[0]===sku)||[sku,sku,"",""]; S.actions=[{id:Date.now(),created_at:new Date().toISOString(),created_by:"Вы",sku,sku_name:s[1],brand:s[2],cat:s[3],decision,comment:comment||null,due:x&&x.due||null,owner:x&&x.owner||null},...S.actions]; }});
    UI.initBasis(); UI.renderParams();
    const h0=historyDoc(data,"Демо"); const hist=[];
    for(let i=4;i>=1;i--){ const d=new Date(new Date(h0.date+"T00:00:00Z").getTime()-i*7*864e5).toISOString().slice(0,10); const f=1+i*0.06; hist.push(Object.assign({},h0,{date:d,label:fmtD(d).slice(0,5),st:h0.st*f,cov:h0.cov!=null?h0.cov*f:null,src:"Демо"})); }
    hist.push(h0); S.history=hist;
    afterData();
    UI.selectTab(DEMO_URL&&S.page?S.page:"today");
    msg("Открыты демо-данные: все товары, филиалы, ставки и суммы вымышленные. Они не сохраняются — загрузите свои выгрузки, чтобы заменить их.","info");
  }catch(e){ console.error(e); msg("Не удалось построить демо: "+(e&&e.message||e),"err"); }
}
/* файл демо подгружается только по требованию */
const demoCode=()=>BM.demo?Promise.resolve():new Promise((res,rej)=>{ const v=(document.querySelector('script[src*="app.js"]')||{src:""}).src.split("?")[1]||"", x=el("script",{src:"assets/js/demo.js"+(v?"?"+v:"")}); x.onload=res; x.onerror=()=>rej(new Error("файл демо не загрузился")); document.head.append(x); });
const DEMO_URL=new URLSearchParams(location.search).has("demo");
/* свои данные вместо демо: возвращаем сохранённые в браузере параметры, а не демонстрационные */
async function leaveDemo(){ if(!S.demo) return; S.demo=false; S.demoCosts=null; S.actions=[]; const q=LS.get("bm-params",null); S.params=q&&Array.isArray(q.online)&&q.norms?BM.mergeParams(q):JSON.parse(JSON.stringify(BM.DEF)); const dc=await IDB.get("docs"); S.docs=dc&&typeof dc==="object"?dc:{}; BM.data.resetCosts(); UI.initBasis(); UI.renderParams(); }
$("btnDemo").addEventListener("click",()=>loadDemo());

/* дополнительные данные в локальном режиме */
const saveDocs=()=>S.demo?Promise.resolve(true):IDB.set("docs",S.docs);
BM.app={saveDocs,localPast,putBack,historyDoc,afterData,emptyState,clearEmpty,msg,updateApply,paramsButtons,LS};

/* ================= boot ================= */
(async function boot(){
  const tab=S.want=UI.startPage();
  if(CL()){ // общая база: вход, роль, загрузка опубликованного снимка
    UI.renderParams(); paramsButtons(); updateApply();
    UI.initBasis(); UI.selectTab(tab,{scroll:false});
    await BM.cloud.boot();
    return;
  }
  const p=LS.get("bm-params",null); if(p&&typeof p==="object"&&Array.isArray(p.online)&&p.norms) S.params=BM.mergeParams(p);
  S.history=validHist(LS.get("bm-history",[]));
  UI.renderParams(); paramsButtons(); updateApply();
  UI.initBasis(); UI.selectTab(tab,{scroll:false}); S.want=null;
  if(DEMO_URL){ await loadDemo(); return; } // ссылка ?demo: вымышленные данные без входа
  const dc=await IDB.get("docs"); if(dc&&typeof dc==="object") S.docs=dc;
  const snap=await IDB.get("snapshot");
  if(snap&&PZ.validSnapshot(snap)){ S.data=snap; afterData(); }
  else { emptyState(); UI.renderHistory(); }
})();
})();
