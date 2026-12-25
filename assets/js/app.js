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
  set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); return true; }catch(_){ return false; } },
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
      const b1=el("button",{type:"button",class:"btn",text:"Загрузить выгрузки"}); b1.onclick=()=>UI.selectTab("settings"); acts.append(b1);
      if(!CL()){ const b2=el("button",{type:"button",class:"btn ghost",text:"Показать демо"}); b2.onclick=loadDemo; acts.append(b2); }
      box.append(acts);
    }
    v.prepend(box);
  });
}
function clearEmpty(){ document.querySelectorAll(".empty.boot").forEach(e=>e.remove()); }
function afterData(){ if(S.data) BM.normalizeCats(S.data); clearEmpty(); UI.fillFilters(); UI.renderParams(); UI.renderAll(); $("btnExport").disabled=!S.data; }

/* ================= history ================= */
function historyDoc(data,src){
  const saveF=S.filt; S.filt={cat:"",brand:"",chan:""}; const prev=S.data; S.data=data; const M=BM.compute(); S.data=prev; S.filt=saveF;
  return {date:data.meta.stockDate,label:fmtD(M.dFrom).slice(0,5)+"–"+fmtD(M.dTo),st:M.T.st,cogs:M.T.cogs,days:M.days,cov:M.T.cov,dead:M.T.dead,rev:M.T.rev,marP:M.T.marP,src:src||("Загрузка "+new Date().toLocaleDateString("ru-RU"))};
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
      afterData();
      msg(note+" Опубликовано: данные уже видят все, у кого есть доступ.","ok");
    }catch(e){ msg("Не удалось опубликовать: "+BM.cloud.errText(e),"err"); }
    return;
  }
  S.demo=false; S.data=data; S.history=hist;
  const okHist=LS.set("bm-history",hist);
  const okSnap=await IDB.set("snapshot",data);
  afterData();
  const saved=okSnap&&okHist;
  msg(note+(saved?" Снимок сохранён в этом браузере — после перезагрузки страницы данные останутся.":" Сохранить в браузере не удалось (приватный режим или запрет хранилища) — данные пропадут после перезагрузки."),saved?"ok":"info");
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
    const data= so
      ? PZ.buildCompact(null,S.pending.sales.sh,{salesFile:S.pending.sales.file.name,uploadedAt:new Date().toISOString()},S.data)
      : PZ.buildCompact(S.pending.stock.sh,S.pending.sales.sh,{stockDate:sd,stockFile:S.pending.stock.file.name,salesFile:S.pending.sales.file.name,uploadedAt:new Date().toISOString()},S.demo?null:S.data);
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
    await commitData(data,hist,"Снимок «"+file.name+"» открыт: сток на "+fmtD(data.meta.stockDate)+".",fresh);
  }catch(e){ msg("Не удалось открыть снимок: "+((e&&e.message)||String(e)),"err"); }
}
$("fileSnap").addEventListener("change",e=>{ const f=e.target.files[0]; if(f) importSnapshot(f); e.target.value=""; });
$("btnExport").addEventListener("click",()=>{
  if(!S.data||!BM.can("export")) return;
  const body=JSON.stringify({format:"beemarket-stock-snapshot",version:1,exportedAt:new Date().toISOString(),demo:S.demo||undefined,data:S.data,history:S.demo?[]:S.history});
  const url=URL.createObjectURL(new Blob([body],{type:"application/json"}));
  const a=el("a",{href:url,download:"beemarket-snapshot-"+(S.data.meta.stockDate||todayISO())+(S.demo?"-demo":"")+".json"});
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
});
$("btnClear").addEventListener("click",async()=>{
  if(!window.confirm("Удалить сохранённый снимок, историю, параметры, планы и комментарии из этого браузера? Исходные файлы на компьютере не затрагиваются.")) return;
  await IDB.del("snapshot"); LS.del("bm-history"); LS.del("bm-params");
  S.data=null; S.history=[]; S.demo=false; S.params=JSON.parse(JSON.stringify(BM.DEF));
  UI.renderParams(); UI.renderAll(); UI.renderHistory(); $("btnExport").disabled=true; emptyState();
  msg("Данные удалены из браузера.","ok");
});

/* ================= parameters ================= */
function paramsButtons(){
  $("btnSaveParams").textContent = !CL() ? "Сохранить параметры" : BM.can("params") ? "Сохранить для всех" : "Применить (только у меня)";
}
$("btnSaveParams").addEventListener("click",async()=>{
  const p=UI.readParams(); S.params=p; UI.fillFilters(); UI.renderAll();
  if(CL()){
    if(!BM.can("params")){ $("paramsNote").textContent="Применено только у вас до перезагрузки страницы"; return; }
    try{ await BM.cloud.saveParams(p); $("paramsNote").textContent="Сохранено для всех"; }
    catch(e){ $("paramsNote").textContent="Не сохранилось: "+BM.cloud.errText(e); }
    return;
  }
  $("paramsNote").textContent = LS.set("bm-params",p) ? "Сохранено в этом браузере" : "Применено до перезагрузки страницы (хранилище браузера недоступно)";
});
$("btnResetParams").addEventListener("click",()=>{
  /* планы и комментарии раздела «Продажи» — не параметры расчёта, их не сбрасываем */
  S.params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),{salesPlans:S.params.salesPlans||{},salesNotes:S.params.salesNotes||{}});
  if(!CL()) LS.set("bm-params",S.params); UI.renderParams(); UI.fillFilters(); UI.renderAll();
  $("paramsNote").textContent= CL()&&BM.can("params") ? "Стандартные значения подставлены — нажмите «Сохранить для всех», чтобы применить их для всех" : "Стандартные параметры восстановлены";
});

/* ================= demo: вымышленные данные, ничего не сохраняется (только локальный режим) ================= */
function rng(seed){ return ()=>{ seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
function demoSheets(){
  const R=rng(20261119), pick=a=>a[Math.floor(R()*a.length)];
  const brands=["Apple","Samsung","Honor","Xiaomi","Redmi","POCO","ZTE","Tecno","Infinix"];
  const cats=[["Смартфоны","Телефоны"],["Планшеты","Телефоны"],["Наушники","Аксессуары"],["Чехлы","Аксессуары"],["Зарядные устройства","Аксессуары"],["Умные часы","Гаджеты"]];
  const mats=["NEW","Active","Active","Active","EOL_Active","EOL_Clearance","OLD","0"];
  const brs=["Онлайн склад (ГО)","IT-Park","Uzum FBO","Uzum FBS/DBS","Демо-филиал Север","Демо-филиал Юг","Демо-филиал Восток","Демо-филиал Запад","Демо-филиал Центр","Демо-филиал Река","Демо-филиал Парк","Демо-филиал Рынок"];
  const pays=["Наличными","Картой","Картой","Alif nasiya (12 мес., 38%)","Alif nasiya (6 мес., 25%)","TBC Nasiya (12 мес., 39%)","Оплата онлайн через Beepul","Перечислением через банк"];
  const sts=["done","done","done","done","done","done","packed","placed","pick_up","canceled"];
  const srcs=["","","","","","hambi_app","uzum_market","uzum_market","yandex_market",null];
  const skus=[]; for(let i=0;i<90;i++){ const b=pick(brands), c=pick(cats); skus.push({ess:String(900000+i),name:b+" Демо "+c[0].toLowerCase()+" "+String(i+1).padStart(3,"0"),b,c:c[0],c1:c[1],m:pick(mats),cost:pick([180e3,420e3,950e3,2.4e6,4.9e6,8.7e6,13.5e6]),prov:R()<.15?"Комиссионный":"Собственный",pop:R()}); }
  const stH=["Название товара","Категория","Остаток","Бренд","Филиал","Product ESS ID","Тип провайдера","Цена","Матрица"], stR=[];
  for(const s of skus){ const n=1+Math.floor(R()*5); for(let j=0;j<n;j++){ const q=1+Math.floor(R()*(s.pop<.2?14:7)); const uc=s.cost*(R()<.2?1.07:1); stR.push([s.name,s.c,q,s.b,pick(brs),s.ess,s.prov,Math.round(uc*q),s.m]); } }
  for(const s of skus.slice(0,6)) s.oos=true; // продаются, но нет на складе
  const saH=["Дата выдачи","Название продукта","Название филиала","ESS_ID","Сумма","Тип оплаты","Статус заказа","Категория","Бренд","Тип провайдера","Матрица","Разница","Источник продажи","Категория 1 уровня"], saR=[];
  const end=new Date(todayISO()+"T00:00:00Z");
  for(let d=125;d>=0;d--){ const day=new Date(end.getTime()-(d+1)*864e5).toISOString().slice(0,10);
    for(const s of skus){ if(s.pop<.22) continue; const k=Math.floor(R()*s.pop*2.6); for(let j=0;j<k;j++){ const price=s.cost*(0.95+R()*0.3); saR.push([day,s.name,pick(brs),s.ess,Math.round(price),pick(pays),pick(sts),s.c,s.b,s.prov,s.m,Math.round(price-s.cost),pick(srcs),s.c1]); } } }
  const oosSet=new Set(skus.filter(s=>s.oos).map(s=>s.name));
  return {st:{head:stH,rows:stR.filter(r=>!oosSet.has(r[0]))},sa:{head:saH,rows:saR}};
}
function loadDemo(){
  if(CL()) return;
  try{
    const {st,sa}=demoSheets();
    const data=PZ.buildCompact(st,sa,{stockDate:todayISO(),stockFile:"demo",salesFile:"demo",uploadedAt:new Date().toISOString(),demo:true});
    S.demo=true; S.data=data;
    const h0=historyDoc(data,"Демо"); const hist=[];
    for(let i=4;i>=1;i--){ const d=new Date(new Date(h0.date+"T00:00:00Z").getTime()-i*7*864e5).toISOString().slice(0,10); const f=1+i*0.06; hist.push(Object.assign({},h0,{date:d,label:fmtD(d).slice(0,5),st:h0.st*f,cov:h0.cov!=null?h0.cov*f:null,src:"Демо"})); }
    hist.push(h0); S.history=hist;
    afterData();
    UI.selectTab("overview");
    msg("Открыты демо-данные: все товары, филиалы и суммы вымышленные. Они не сохраняются — загрузите свои выгрузки, чтобы заменить их.","info");
  }catch(e){ console.error(e); msg("Не удалось построить демо: "+(e&&e.message||e),"err"); }
}
$("btnDemo").addEventListener("click",loadDemo);

BM.app={afterData,emptyState,clearEmpty,msg,updateApply,paramsButtons,LS};

/* ================= boot ================= */
(async function boot(){
  let tab="overview"; try{ tab=localStorage.getItem("bm-tab")||tab; }catch(_){}
  if(CL()){ // общая база: вход, роль, загрузка опубликованного снимка
    UI.renderParams(); paramsButtons(); updateApply();
    UI.selectTab(tab,{scroll:false});
    await BM.cloud.boot();
    return;
  }
  const p=LS.get("bm-params",null); if(p&&typeof p==="object"&&Array.isArray(p.online)&&p.norms) S.params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),p);
  S.history=validHist(LS.get("bm-history",[]));
  UI.renderParams(); paramsButtons(); updateApply();
  UI.selectTab(tab,{scroll:false});
  const snap=await IDB.get("snapshot");
  if(snap&&PZ.validSnapshot(snap)){ S.data=snap; afterData(); }
  else { emptyState(); UI.renderHistory(); }
  if(new URLSearchParams(location.search).has("demo")&&!S.data) loadDemo(); // ссылка ?demo сразу открывает демо
})();
})();
