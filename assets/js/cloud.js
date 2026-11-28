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

/* ---------- данные ---------- */
cloud.myRole=async()=>{ const r=await q(cloud.sb.from("bm_members").select("role").eq("email",cloud.email).maybeSingle()); return r?r.role:null; };
cloud.loadSettings=async()=>{ const r=await q(cloud.sb.from("bm_settings").select("params").eq("id",1).maybeSingle()); return r?r.params:null; };
cloud.loadHistory=async()=> (await q(cloud.sb.from("bm_history").select("stock_date,summary").order("stock_date"))).map(x=>Object.assign({},x.summary,{date:x.stock_date}));
cloud.loadLatest=async()=> q(cloud.sb.from("bm_snapshots").select("id,created_at,stock_date,uploaded_by,data").order("id",{ascending:false}).limit(1).maybeSingle());
cloud.latestId=async()=>{ const r=await q(cloud.sb.from("bm_snapshots").select("id").order("id",{ascending:false}).limit(1).maybeSingle()); return r?r.id:null; };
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
cloud.members=()=>q(cloud.sb.from("bm_members").select("email,role,created_at").order("created_at"));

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
  if(!role){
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
async function openDashboard(){
  const role=cloud.role;
  $("pwBox").hidden=true;
  body.classList.toggle("admin",role==="admin");
  hideLogin();
  $("who").hidden=false; $("whoEmail").textContent=cloud.email; $("whoEmail").title=cloud.email; $("whoRole").textContent=role==="admin"?"админ":"просмотр";
  $("footNote").textContent="BeeMarket Stock Monitor · данные видны только сотрудникам с доступом";
  BM.app.paramsButtons(); BM.app.updateApply();
  await loadAll();
  if(role==="admin") renderMembers();
  startWatch();
}

async function loadAll(){
  $("stamp").textContent="Загружаю данные…";
  try{
    const [params,hist,snap]=await Promise.all([cloud.loadSettings(),cloud.loadHistory(),cloud.loadLatest()]);
    if(params&&typeof params==="object"&&Array.isArray(params.online)) S.params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),params);
    S.history=hist||[];
    body.classList.remove("booting");
    if(snap&&snap.data&&BM.parse.validSnapshot(snap.data)){ cloud.snapId=snap.id; S.data=snap.data; S.demo=false; BM.app.afterData(); }
    else { S.data=null; BM.UI.renderParams(); BM.UI.renderAll(); BM.UI.renderHistory(); BM.app.emptyState(); }
  }catch(e){
    body.classList.remove("booting");
    $("stamp").textContent="Ошибка загрузки: "+cloud.errText(e);
  }
}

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
const ROLE_RU={admin:"Администратор",viewer:"Просмотр"};
const SITE_URL="https://abdukhamidsaidov.github.io/beemarket-stock-monitor/";
function note(text,kind){ const b=$("memberNote"); b.textContent=""; if(text) b.append(el("div",{class:"msg "+(kind||"info"),text})); }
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
async function renderMembers(){
  let list=[], viaFn=true;
  try{ list=(await adminCall({action:"list_users"})).users||[]; }
  catch(e){ viaFn=false; try{ list=await cloud.members(); }catch(_){} note("Управление аккаунтами недоступно: "+cloud.errText(e),"err"); }
  BM.UI.table("membersTable",[
    {key:"email",label:"Почта",l:1},
    {key:"role",label:"Роль",l:1,render:(td,v,r)=>{
      if(r.email===cloud.email){ td.textContent=ROLE_RU[v]+" (вы)"; return; }
      const s=el("select",{"aria-label":"Роль "+r.email}); ["viewer","admin"].forEach(x=>s.append(el("option",{value:x,text:ROLE_RU[x]}))); s.value=v;
      s.onchange=async()=>{ try{ await q(cloud.sb.from("bm_members").update({role:s.value}).eq("email",r.email)); note("Роль "+r.email+": "+ROLE_RU[s.value],"ok"); }catch(e){ note("Роль не изменилась: "+cloud.errText(e),"err"); s.value=v; } };
      td.append(s);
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
  const btn=$("btnCreateUser"); btn.disabled=true; btn.textContent="Создаю…";
  try{
    await adminCall({action:"create_user",email,role,password});
    $("memberEmail").value=""; $("memberPass").value="";
    showCreds(email,password,"Аккаунт создан: "+email+" ("+ROLE_RU[role]+")");
    renderMembers();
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
