/* BeeMarket Stock Monitor — общая база (Supabase): вход, роли, публикация снимка для всех.
   Включается, только если в config.js заполнены supabaseUrl и supabaseKey.
   Защита данных — на стороне базы (Row Level Security, supabase/setup.sql): без входа и без строки
   в bm_members запросы возвращают пустоту, сколько бы ни пытались обойти интерфейс. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, {el,$}=BM.H;
const CFG=window.BM_CONFIG||{};
const URL_OK=/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(CFG.supabaseUrl||"");
const cloud={enabled:!!(URL_OK&&CFG.supabaseKey), role:null, email:null, snapId:null, sb:null};
BM.cloud=cloud;
if(!cloud.enabled) return;

const ref=(CFG.supabaseUrl.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)||[])[1];
const KEEP=12; // сколько последних снимков держать в базе (история показателей хранится отдельно и не удаляется)

/* ---------- клиент Supabase грузится только в этом режиме ----------
   Точная версия с jsDelivr + Subresource Integrity: браузер выполнит файл, только если его хэш
   совпадает с указанным, — подменённую копию он заблокирует. */
const SB_SRC="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js";
const SB_SRI="sha384-TcHRA3zBbn+Lexh5n+Oil4guNPOS3rjNDpGRAN46u/s/mB2IZ50ceC6TYDU2yvgK";
function loadClient(){
  if(window.supabase&&window.supabase.createClient) return Promise.resolve();
  return new Promise((res,rej)=>{ const s=document.createElement("script"); s.src=SB_SRC; s.integrity=SB_SRI; s.crossOrigin="anonymous"; s.referrerPolicy="no-referrer"; s.onload=res; s.onerror=()=>rej(new Error("не загрузился модуль подключения к базе (cdn.jsdelivr.net)")); document.head.append(s); });
}
const q=async p=>{ const {data,error}=await p; if(error) throw error; return data; };
cloud.errText=e=>{
  const m=(e&&(e.message||e.error_description||e.msg))||String(e);
  if(/Invalid login credentials/i.test(m)) return "неверная почта или пароль";
  if(/Email not confirmed/i.test(m)) return "аккаунт не подтверждён — попросите администратора отметить Auto Confirm";
  if(/row-level security|permission denied|not allowed|42501/i.test(m)) return "нет прав на это действие";
  if(/Failed to fetch|NetworkError|Load failed/i.test(m)) return "нет связи с базой — проверьте интернет";
  if(/JWT expired|session/i.test(m)) return "сессия истекла — войдите заново";
  if(/weak|at least|characters/i.test(m)) return "слишком простой пароль";
  if(/same_password|should be different/i.test(m)) return "новый пароль должен отличаться от временного";
  if(/Requested function was not found|NOT_FOUND|404/i.test(m)) return "функция управления сотрудниками (bm-admin) не развёрнута в Supabase";
  return m;
};
/* вызов серверной функции bm-admin (создание/сброс/удаление аккаунтов) */
async function adminCall(body){
  const {data,error}=await cloud.sb.functions.invoke("bm-admin",{body});
  if(error){
    let m=error.message||String(error);
    try{ const j=await error.context.json(); if(j&&(j.error||j.message)) m=j.error||j.message; }catch(_){}
    throw new Error(m);
  }
  if(data&&data.error) throw new Error(data.error);
  return data;
}
cloud.adminCall=adminCall;

/* ---------- данные ----------
   Снимок и параметры приходят через функции базы bm_snapshot()/bm_params(): категорийному менеджеру база
   сама отдаёт только его категории и бренды. Если функций ещё нет (старая схема) — читаем таблицы напрямую. */
const noFn=e=>/PGRST202|42883|Could not find the function|function .* does not exist/i.test(((e&&e.message)||"")+" "+((e&&e.code)||""));
const rpc=async name=>{ const {data,error}=await cloud.sb.rpc(name); if(error) throw error; return data; };
cloud.myRole=async()=>{ const r=await q(cloud.sb.from("bm_members").select("role").eq("email",cloud.email).maybeSingle()); return r?r.role:null; };
cloud.loadSettings=async()=>{
  try{ return await rpc("bm_params"); }catch(e){ if(!noFn(e)) throw e; }
  const r=await q(cloud.sb.from("bm_settings").select("params").eq("id",1).maybeSingle()); return r?r.params:null;
};
cloud.loadHistory=async()=> (await q(cloud.sb.from("bm_history").select("stock_date,summary").order("stock_date"))).map(x=>Object.assign({},x.summary,{date:x.stock_date}));
cloud.loadLatest=async()=>{
  try{ return await rpc("bm_snapshot"); }catch(e){ if(!noFn(e)) throw e; }
  return q(cloud.sb.from("bm_snapshots").select("id,created_at,stock_date,uploaded_by,data").order("id",{ascending:false}).limit(1).maybeSingle());
};
cloud.latestId=async()=>{
  try{ const v=await rpc("bm_latest_id"); return v==null?null:Number(v); }catch(e){ if(!noFn(e)) throw e; }
  const r=await q(cloud.sb.from("bm_snapshots").select("id").order("id",{ascending:false}).limit(1).maybeSingle()); return r?r.id:null;
};
/* отметки решений во вкладке «Действия» (журнал; последняя запись по SKU — текущее решение) */
cloud.actionsOn=true;
cloud.loadActions=async()=>{
  try{ return await q(cloud.sb.from("bm_actions").select("id,created_at,created_by,sku,decision,comment,sku_name,brand,cat").order("id",{ascending:false}).limit(5000)); }
  catch(e){ if(/bm_actions|PGRST205|42P01|schema cache/i.test(((e&&e.message)||"")+" "+((e&&e.code)||""))){ cloud.actionsOn=false; return []; } throw e; }
};
/* расходы филиалов для P&L — таблица bm_costs, читать и писать могут только администратор и аналитик */
cloud.loadCosts=async()=>{
  try{ return await q(cloud.sb.from("bm_costs").select("month,branch,fixed,updated_at,updated_by").order("month")); }
  catch(e){ if(/bm_costs|PGRST205|42P01|schema cache/i.test(((e&&e.message)||"")+" "+((e&&e.code)||""))) return null; throw e; }
};
cloud.saveCosts=async(month,rows)=>{
  await q(cloud.sb.from("bm_costs").delete().eq("month",month));
  if(rows.length) await q(cloud.sb.from("bm_costs").insert(rows.map(r=>({month,branch:r.branch,fixed:r.fixed}))));
};
cloud.addAction=(sku,decision,comment)=>q(cloud.sb.from("bm_actions").insert({sku,decision,comment:comment||null}));
cloud.delAction=id=>q(cloud.sb.from("bm_actions").delete().eq("id",id));
cloud.setScope=(email,cats,brands)=>q(cloud.sb.from("bm_members").update({cats,brands}).eq("email",email));
cloud.setRole=(email,role)=>q(cloud.sb.from("bm_members").update({role}).eq("email",email));
cloud.upsertHistory=async list=>{ if(!list.length) return; await q(cloud.sb.from("bm_history").upsert(list.map(h=>({stock_date:h.date,summary:h,updated_at:new Date().toISOString()})),{onConflict:"stock_date"})); };
cloud.publish=async(data,hist)=>{
  const meta={stockRows:data.meta.stockRows,salesRows:data.meta.salesRows,stockFile:data.meta.stockFile,salesFile:data.meta.salesFile,skus:data.skus.length};
  const row=await q(cloud.sb.from("bm_snapshots").insert({stock_date:data.meta.stockDate,meta,data}).select("id").single());
  cloud.snapId=row.id;
  await cloud.upsertHistory(hist);
  try{ // чистим старые снимки, чтобы не упереться в лимит бесплатной базы
    const old=await q(cloud.sb.from("bm_snapshots").select("id").order("id",{ascending:false}).range(KEEP,KEEP));
    if(old.length) await q(cloud.sb.from("bm_snapshots").delete().lte("id",old[0].id));
  }catch(_){}
  return row.id;
};
cloud.saveParams=p=>q(cloud.sb.from("bm_settings").upsert({id:1,params:p,updated_at:new Date().toISOString(),updated_by:cloud.email}));
cloud.members=async()=>{
  try{ return await q(cloud.sb.from("bm_members").select("email,role,created_at,cats,brands").order("created_at")); }
  catch(e){ if(!/cats|brands|42703/i.test(((e&&e.message)||"")+((e&&e.code)||""))) throw e; } // старая схема без областей
  return q(cloud.sb.from("bm_members").select("email,role,created_at").order("created_at"));
};

/* ---------- экраны ---------- */
const body=document.body;
function showLogin(text,kind){
  body.classList.add("anon"); body.classList.remove("admin","booting");
  $("loginBox").hidden=false; $("who").hidden=true;
  const m=$("loginMsg"); m.textContent=""; if(text) m.append(el("div",{class:"msg "+(kind||"err"),text}));
  $("footNote").textContent="BeeMarket Stock Monitor · доступ только по аккаунту";
  setTimeout(()=>{ const e=$("loginEmail"); if(e&&!e.value) e.focus(); },50);
}
function hideLogin(){ body.classList.remove("anon"); $("loginBox").hidden=true; }

async function enter(session){
  cloud.email=String(session.user.email||"").toLowerCase();
  let role=null;
  try{ role=await cloud.myRole(); }catch(e){ showLogin("Не удалось проверить доступ: "+cloud.errText(e)); return; }
  if(!role||!BM.ROLES[role]){
    showLogin("Вход выполнен, но доступ к данным для "+cloud.email+" не выдан. Напишите администратору дашборда.","info");
    $("who").hidden=false; $("whoEmail").textContent=cloud.email; $("whoRole").textContent="нет доступа";
    return;
  }
  cloud.role=role;
  const meta=(session.user&&session.user.user_metadata)||{};
  if(meta.must_change_password){ showPwChange(); return; }
  await openDashboard();
}
function showPwChange(){
  body.classList.add("anon"); body.classList.remove("booting");
  $("loginBox").hidden=true; $("pwBox").hidden=false;
  $("who").hidden=false; $("whoEmail").textContent=cloud.email; $("whoRole").textContent="смена пароля";
  $("pwMsg").textContent="";
  setTimeout(()=>{ const e=$("pwNew"); if(e) e.focus(); },50);
}
/* права роли → классы на body: интерфейс прячет то, что роли недоступно (сами запреты — в базе) */
function applyCaps(role){
  const R=BM.ROLES[role]||{caps:[],short:role};
  [...body.classList].filter(c=>c.startsWith("cap-")).forEach(c=>body.classList.remove(c));
  R.caps.forEach(c=>body.classList.add("cap-"+c));
  body.dataset.role=role;
  $("whoRole").textContent=R.short;
}
async function openDashboard(){
  const role=cloud.role;
  $("pwBox").hidden=true;
  applyCaps(role);
  hideLogin();
  $("who").hidden=false; $("whoEmail").textContent=cloud.email; $("whoEmail").title=cloud.email;
  $("footNote").textContent="BeeMarket Stock Monitor · данные видны только сотрудникам с доступом";
  BM.app.paramsButtons(); BM.app.updateApply();
  await loadAll();
  if(BM.can("members")) renderMembers();
  startWatch();
}

/* полоска «Ваш доступ» у категорийного менеджера */
function scopeText(sc){
  const c=(sc&&sc.cats)||[], b=(sc&&sc.brands)||[];
  if(!c.length&&!b.length) return "";
  return "Ваш доступ: "+(c.length?"категории — "+c.join(", "):"все категории")+" · "+(b.length?"бренды — "+b.join(", "):"все бренды");
}
async function loadAll(){
  $("stamp").textContent="Загружаю данные…";
  try{
    const [params,hist,snap,acts]=await Promise.all([cloud.loadSettings(),cloud.loadHistory(),cloud.loadLatest(),cloud.loadActions().catch(()=>[])]);
    if(params&&typeof params==="object"&&Array.isArray(params.online)) S.params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),params);
    S.history=hist||[]; S.actions=acts||[]; S.actionsAt=Date.now();
    body.classList.remove("booting");
    const sc=snap&&snap.data&&snap.data.meta&&snap.data.meta.scope;
    const bar=$("scopeBar"); if(bar){ const t=sc?scopeText(sc):""; bar.textContent=t; bar.hidden=!t; }
    S.scope=sc||null; S.scopeEmpty=!!(sc&&snap.data.skus.length===0);
    if(snap&&snap.data&&BM.parse.validSnapshot(snap.data)&&!S.scopeEmpty){ cloud.snapId=snap.id; S.data=snap.data; S.demo=false; BM.app.afterData(); }
    else { if(snap) cloud.snapId=snap.id; S.data=null; BM.UI.renderParams(); BM.UI.renderAll(); BM.UI.renderHistory(); BM.app.emptyState(); }
  }catch(e){
    body.classList.remove("booting");
    $("stamp").textContent="Ошибка загрузки: "+cloud.errText(e);
  }
}
cloud.reloadActions=async()=>{ S.actions=await cloud.loadActions(); S.actionsAt=Date.now(); return S.actions; };

/* ---------- новые данные: проверяем раз в 5 минут и при возврате на вкладку ---------- */
let watchT=null;
function startWatch(){
  if(watchT) return;
  const check=async()=>{
    if(document.hidden||!cloud.role) return;
    try{
      const id=await cloud.latestId();
      if(id&&id!==cloud.snapId&&!$("newData")){
        const b=el("button",{type:"button",class:"newdata",id:"newData",text:"Есть новые данные · обновить"});
        b.onclick=async()=>{ b.remove(); await loadAll(); };
        $("stamp").append(b);
      }
    }catch(_){}
  };
  watchT=setInterval(check,5*60*1000);
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden) check(); });
}

/* ---------- сотрудники и доступ (только админ) ---------- */
const RN=r=>(BM.ROLES[r]&&BM.ROLES[r].name)||r;
const ROLE_ORDER=["viewer","manager","catman","analyst","admin"];
const SITE_URL="https://abdukhamidsaidov.github.io/beemarket-stock-monitor/";
function note(text,kind){ const b=$("memberNote"); b.textContent=""; if(text) b.append(el("div",{class:"msg "+(kind||"info"),text})); }
/* сообщение, которое не стирает карточку с временным паролем (её ещё могут не успеть скопировать) */
function noteKeep(text,kind){ const b=$("memberNote"); if(!b.querySelector(".creds")) return note(text,kind); const old=b.querySelector(":scope > .msg"); if(old) old.remove(); b.append(el("div",{class:"msg "+(kind||"info"),text})); }
/* временный пароль: 12 символов без похожих букв и цифр (0/O, 1/l/I) */
function genPassword(){
  const A="ABCDEFGHJKMNPQRSTUVWXYZ", a="abcdefghijkmnpqrstuvwxyz", d="23456789", all=A+a+d;
  const r=new Uint32Array(12); crypto.getRandomValues(r);
  const ch=[...r].map((x,i)=> i===0?A[x%A.length]: i===1?a[x%a.length]: i===2?d[x%d.length]: all[x%all.length]);
  for(let i=ch.length-1;i>0;i--){ const j=r[i]%(i+1); [ch[i],ch[j]]=[ch[j],ch[i]]; }
  return ch.join("");
}
/* карточка с данными для входа — админ копирует и передаёт сотруднику */
function showCreds(email,password,title){
  const b=$("memberNote"); b.textContent="";
  const text="Сайт: "+SITE_URL+"\nЛогин: "+email+"\nВременный пароль: "+password+"\nПри первом входе сайт попросит придумать свой пароль.";
  const box=el("div",{class:"creds"}); box.append(el("b",{text:title}),el("pre",{text}));
  const bar=el("div",{class:"toolbar"});
  const copy=el("button",{type:"button",class:"btn ghost",text:"Скопировать"});
  copy.onclick=async()=>{ try{ await navigator.clipboard.writeText(text); copy.textContent="Скопировано ✓"; }catch(_){ copy.textContent="Выделите текст и скопируйте вручную"; } };
  bar.append(copy,el("span",{class:"small muted",text:"Пароль показывается один раз — передайте его лично или в рабочем мессенджере."}));
  box.append(bar); b.append(box);
}
const fmtLogin=r=> !r.has_login ? el("span",{class:"tag warn",text:"нет аккаунта"})
  : r.must_change ? el("span",{class:"tag warn",text:r.last_sign_in_at?"ждёт смены пароля":"ещё не входил"})
  : r.last_sign_in_at ? document.createTextNode(new Date(r.last_sign_in_at).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}))
  : el("span",{class:"tag",text:"ещё не входил"});
const ru=(a,b)=>a.localeCompare(b,"ru");
const listText=(a,all)=>!a||!a.length?all:a.length<=3?a.join(", "):a.slice(0,3).join(", ")+" и ещё "+(a.length-3);

/* ---------- область категорийного менеджера: категории 2 уровня × бренды ---------- */
/* что попадёт в область по текущему снимку — та же логика, что в базе (bm_scope_data) */
function scopeStats(cats,brands){
  const D=S.data; if(!D||S.demo) return null;
  if(!cats.length&&!brands.length) return {n:0,st:0};
  const ok=D.skus.map(s=>(!cats.length||cats.includes(s[3]))&&(!brands.length||brands.includes(s[2])));
  let st=0; D.stock.forEach(r=>{ if(ok[r[1]]) st+=r[3]||0; });
  return {n:ok.filter(Boolean).length,st};
}
function openScope(r){
  const dlg=$("scopeDlg"); if(!dlg||!dlg.showModal){ note("Браузер не поддерживает окно настройки — обновите Chrome","err"); return; }
  const D=S.data&&!S.demo?S.data:null;
  const allCats=[...new Set([...(D?D.skus.map(s=>s[3]):[]),...(r.cats||[])])].filter(Boolean).sort(ru);
  const allBr=[...new Set([...(D?D.skus.map(s=>s[2]):[]),...(D&&D.lists.br?D.lists.br:[]),...(r.brands||[])])].filter(Boolean).sort(ru);
  const inData={c:new Set(D?D.skus.map(s=>s[3]):[]),b:new Set(D?[...D.skus.map(s=>s[2]),...(D.lists.br||[])]:[])};
  const sel={c:new Set(r.cats||[]),b:new Set(r.brands||[])};
  dlg.textContent="";
  const f=el("form",{class:"dlg-box",method:"dialog"});
  f.append(el("h3",{id:"scopeTitle",text:"Доступ категорийного менеджера"}),el("p",{class:"small muted",text:r.email}));
  const sum=el("p",{class:"scope-sum","aria-live":"polite"});
  const col=(key,title,all,ph)=>{
    const fs=el("fieldset",{class:"scope-col"}); const lg=el("legend"); const cnt=el("span",{class:"small muted"}); lg.append(title+" ",cnt);
    const srch=el("input",{type:"search",placeholder:ph,"aria-label":ph});
    const box=el("div",{class:"checklist"});
    all.forEach(v=>{ const lab=el("label"); const cb=el("input",{type:"checkbox",value:v}); cb.checked=sel[key].has(v);
      cb.onchange=()=>{ if(cb.checked) sel[key].add(v); else sel[key].delete(v); upd(); };
      lab.append(cb,el("span",{text:v})); if(D&&!inData[key].has(v)) lab.append(el("small",{class:"muted",text:" · нет в снимке"})); box.append(lab); });
    srch.oninput=()=>{ const t=srch.value.trim().toLowerCase(); [...box.children].forEach(l=>{ l.hidden=!!t&&!l.textContent.toLowerCase().includes(t); }); };
    const clr=el("button",{type:"button",class:"linkbtn",text:"Снять все"}); clr.onclick=()=>{ sel[key].clear(); box.querySelectorAll("input").forEach(c=>c.checked=false); upd(); };
    fs.append(lg,srch,box,clr); fs._cnt=cnt; return fs;
  };
  const fc=col("c","Категории 2 уровня",allCats,"Найти категорию"), fb=col("b","Бренды",allBr,"Найти бренд");
  function upd(){
    const none=!sel.c.size&&!sel.b.size;
    fc._cnt.textContent=sel.c.size?"выбрано "+sel.c.size:none?"":"все"; fb._cnt.textContent=sel.b.size?"выбрано "+sel.b.size:none?"":"все";
    const c=[...sel.c].sort(ru), b=[...sel.b].sort(ru);
    if(!c.length&&!b.length){ sum.textContent="Ничего не выбрано — сотрудник не увидит ни одного товара."; sum.className="scope-sum warn"; return; }
    const st=scopeStats(c,b);
    sum.className="scope-sum";
    sum.textContent="Увидит: "+(c.length?listText(c):"все категории")+" × "+(b.length?listText(b):"все бренды")+
      (st?" · в текущем снимке "+st.n.toLocaleString("ru-RU")+" SKU, сток "+(st.st/1e6).toLocaleString("ru-RU",{maximumFractionDigits:1})+" млн сум":"");
  }
  const cols=el("div",{class:"scope-cols"}); cols.append(fc,fb);
  f.append(el("p",{class:"small muted",text:"Только категории — все бренды в них; только бренды — все категории этих брендов; и то и другое — пересечение (например, «Смартфоны» × «Apple»)."}),cols,sum);
  const msg=el("div",{role:"status"});
  const bar=el("div",{class:"toolbar"}); const save=el("button",{type:"submit",class:"btn",text:"Сохранить доступ"}); const cancel=el("button",{type:"button",class:"btn ghost",text:"Отмена"});
  cancel.onclick=()=>dlg.close(); bar.append(save,cancel); f.append(msg,bar);
  f.addEventListener("submit",async e=>{
    e.preventDefault(); save.disabled=true; save.textContent="Сохраняю…";
    const c=[...sel.c].sort(ru), b=[...sel.b].sort(ru);
    try{ await cloud.setScope(r.email,c,b); dlg.close(); noteKeep("Доступ "+r.email+": "+(c.length?listText(c):"все категории")+" × "+(b.length?listText(b):"все бренды")+". Изменение действует со следующей загрузки страницы сотрудника.","ok"); renderMembers(); }
    catch(err){ msg.textContent=""; msg.append(el("div",{class:"msg err",text:"Не сохранилось: "+cloud.errText(err)})); }
    finally{ save.disabled=false; save.textContent="Сохранить доступ"; }
  });
  dlg.append(f); upd(); dlg.showModal(); setTimeout(()=>{ const i=f.querySelector("input[type=search]"); if(i) i.focus(); },30);
}

async function renderMembers(){
  let list=[], viaFn=true, scopes=[];
  const [fn,mem]=await Promise.allSettled([adminCall({action:"list_users"}),cloud.members()]);
  if(mem.status==="fulfilled") scopes=mem.value||[];
  if(fn.status==="fulfilled") list=fn.value.users||[];
  else { viaFn=false; list=scopes; note("Управление аккаунтами недоступно: "+cloud.errText(fn.reason),"err"); }
  const sm=new Map(scopes.map(x=>[x.email,x])); list=list.map(x=>Object.assign({},x,{cats:(sm.get(x.email)||{}).cats||[],brands:(sm.get(x.email)||{}).brands||[]}));
  BM.UI.table("membersTable",[
    {key:"email",label:"Почта",l:1},
    {key:"role",label:"Роль",l:1,get:r=>RN(r.role),render:(td,v,r)=>{
      if(r.email===cloud.email){ td.textContent=RN(r.role)+" (вы)"; return; }
      const s=el("select",{"aria-label":"Роль "+r.email}); ROLE_ORDER.forEach(x=>s.append(el("option",{value:x,text:RN(x)}))); s.value=r.role;
      s.onchange=async()=>{
        const nv=s.value;
        if(nv==="admin"&&!window.confirm("Сделать "+r.email+" администратором? Он сможет управлять сотрудниками и всеми данными.")){ s.value=r.role; return; }
        try{ await cloud.setRole(r.email,nv); note("Роль "+r.email+": "+RN(nv),"ok"); const was=r.role; r.role=nv; renderMembers();
          if(nv==="catman"&&was!=="catman"&&!r.cats.length&&!r.brands.length) openScope(r); }
        catch(e){ note("Роль не изменилась: "+cloud.errText(e),"err"); s.value=r.role; }
      };
      td.append(s);
    }},
    {key:"scope",label:"Что видит",l:1,get:r=>r.role==="catman"?(r.cats.join(",")+"|"+r.brands.join(",")):"",render:(td,v,r)=>{
      if(r.role!=="catman"){ td.append(el("span",{class:"muted",text:"всю компанию"})); return; }
      const empty=!r.cats.length&&!r.brands.length;
      td.append(empty?el("span",{class:"tag warn",text:"ничего — не настроено"}):el("span",{text:(r.cats.length?listText(r.cats):"все категории")+" × "+(r.brands.length?listText(r.brands):"все бренды")}));
      const b=el("button",{type:"button",class:"linkbtn",text:"Настроить"}); b.onclick=()=>openScope(r); td.append(" ",b);
    }},
    {key:"last_sign_in_at",label:"Последний вход",l:1,render:(td,v,r)=>{ if(viaFn) td.append(fmtLogin(r)); else td.textContent="—"; }},
    {key:"created_at",label:"Добавлен",l:1,f:v=>new Date(v).toLocaleDateString("ru-RU")},
    {key:"x",label:"",l:1,render:(td,v,r)=>{
      if(r.email===cloud.email||!viaFn) return;
      const wrap=el("div",{class:"rowacts"});
      const reset=el("button",{type:"button",class:"linkbtn",text:"Сбросить пароль"});
      reset.onclick=async()=>{
        if(!window.confirm("Выдать "+r.email+" новый временный пароль? Старый перестанет работать.")) return;
        const pw=genPassword();
        try{ await adminCall({action:"reset_password",email:r.email,password:pw}); showCreds(r.email,pw,"Новый временный пароль для "+r.email); renderMembers(); }
        catch(e){ note("Пароль не сброшен: "+cloud.errText(e),"err"); }
      };
      const del=el("button",{type:"button",class:"linkbtn bad",text:"Удалить"});
      del.onclick=async()=>{
        if(!window.confirm("Удалить аккаунт "+r.email+"? Он сразу потеряет доступ к дашборду. Отменить нельзя — понадобится создать аккаунт заново.")) return;
        try{ await adminCall({action:"delete_user",email:r.email}); note("Аккаунт "+r.email+" удалён","ok"); renderMembers(); }
        catch(e){ note("Не удалось удалить: "+cloud.errText(e),"err"); }
      };
      wrap.append(reset,del); td.append(wrap);
    }}
  ],list,{empty:"Пока никого нет"});
}
$("btnGenPass").addEventListener("click",()=>{ $("memberPass").value=genPassword(); });
$("memberForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const email=$("memberEmail").value.trim().toLowerCase(), role=$("memberRole").value;
  if(!$("memberPass").value) $("memberPass").value=genPassword();
  const password=$("memberPass").value;
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ note("Введите почту полностью","err"); return; }
  if(password.length<10){ note("Временный пароль — не короче 10 символов","err"); return; }
  if(!BM.ROLES[role]){ note("Выберите роль","err"); return; }
  const btn=$("btnCreateUser"); btn.disabled=true; btn.textContent="Создаю…";
  try{
    await adminCall({action:"create_user",email,role,password});
    /* функция bm-admin создаёт аккаунт как «Наблюдатель» или «Администратор»; остальные роли выставляем сразу.
       Не получилось — удаляем аккаунт, чтобы у сотрудника не остался доступ шире нужного */
    if(role!=="admin"&&role!=="viewer"){
      try{ await cloud.setRole(email,role); }
      catch(err){ try{ await adminCall({action:"delete_user",email}); }catch(_){} throw new Error("не удалось назначить роль «"+RN(role)+"» ("+cloud.errText(err)+"), аккаунт удалён — попробуйте ещё раз"); }
    }
    $("memberEmail").value=""; $("memberPass").value="";
    showCreds(email,password,"Аккаунт создан: "+email+" ("+RN(role)+")"+(role==="catman"?" — теперь выберите его категории и бренды":""));
    await renderMembers();
    if(role==="catman") openScope({email,role,cats:[],brands:[]});
  }catch(err){ note("Аккаунт не создан: "+cloud.errText(err),"err"); }
  finally{ btn.disabled=false; btn.textContent="Создать аккаунт"; }
});

/* ---------- первый вход: временный пароль → свой ---------- */
$("pwForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const a=$("pwNew").value, b=$("pwNew2").value, m=$("pwMsg"), btn=$("btnPw");
  const say=(t,k)=>{ m.textContent=""; if(t) m.append(el("div",{class:"msg "+(k||"err"),text:t})); };
  if(a.length<10){ say("Пароль должен быть не короче 10 символов"); return; }
  if(a!==b){ say("Пароли не совпадают"); return; }
  btn.disabled=true; btn.textContent="Сохраняю…";
  try{
    const {error}=await cloud.sb.auth.updateUser({password:a,data:{must_change_password:false}});
    if(error) throw error;
    $("pwNew").value=""; $("pwNew2").value="";
    await openDashboard();
  }catch(err){ say("Не получилось: "+cloud.errText(err)); }
  finally{ btn.disabled=false; btn.textContent="Сохранить и войти"; }
});

/* ---------- смена пароля ---------- */
$("passForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const a=$("newPass").value, b=$("newPass2").value, note=$("passNote");
  if(a.length<10){ note.textContent="Пароль должен быть не короче 10 символов"; return; }
  if(a!==b){ note.textContent="Пароли не совпадают"; return; }
  try{ const {error}=await cloud.sb.auth.updateUser({password:a,data:{must_change_password:false}}); if(error) throw error; $("newPass").value=""; $("newPass2").value=""; note.textContent="Пароль изменён"; }
  catch(err){ note.textContent="Не получилось: "+cloud.errText(err); }
});

/* ---------- вход / выход ---------- */
$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const email=$("loginEmail").value.trim(), password=$("loginPass").value, btn=$("btnLogin");
  if(!email||!password){ showLogin("Введите почту и пароль"); return; }
  btn.disabled=true; btn.textContent="Вхожу…";
  try{
    const {data,error}=await cloud.sb.auth.signInWithPassword({email,password});
    if(error) throw error;
    $("loginPass").value="";
    await enter(data.session);
  }catch(err){ showLogin("Не удалось войти: "+cloud.errText(err)); }
  finally{ btn.disabled=false; btn.textContent="Войти"; }
});
$("btnLogout").addEventListener("click",async()=>{
  try{ await cloud.sb.auth.signOut(); }catch(_){}
  location.reload(); // перезагрузка гарантированно стирает данные из памяти страницы
});

/* ---------- запуск ---------- */
cloud.boot=async()=>{
  body.classList.add("cloud","booting");
  $("stamp").textContent="Подключаюсь к базе…";
  try{
    await loadClient();
    cloud.sb=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:"bm-auth"}});
    cloud.sb.auth.onAuthStateChange(ev=>{ if(ev==="SIGNED_OUT"&&cloud.role){ location.reload(); } });
    const {data}=await cloud.sb.auth.getSession();
    if(data&&data.session) await enter(data.session); else showLogin();
  }catch(e){ showLogin("Сайт не смог подключиться к базе: "+cloud.errText(e)); }
};
})();
