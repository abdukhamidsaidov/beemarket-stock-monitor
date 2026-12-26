/* BeeMarket Stock Monitor — core: state, helpers, ERP parsing, model */
(function(){
"use strict";
/* ================= state ================= */
const DEF = {
  online:["Онлайн склад (ГО)","IT-Park","Uzum FBO","Uzum FBS/DBS"],
  /* статусы заказа — общие для всех вкладок: statuses — точно продажа, salesExclude — точно не продажа.
     Статус, которого нет ни в одном списке, считается продажей, и сайт просит отнести его к одному из них */
  statuses:["done","packed","placed","pick_up","delivered","new"],
  keyBrands:["Apple","Samsung","Honor","Xiaomi","Redmi","POCO","ZTE"],
  norms:{"NEW":[2,0.75],"Active":[1.5,0.5],"EOL_Active":[1,0.25],"EOL_Clearance":[0.5,0],"OLD":[0.5,0],"Без матрицы":[1,0.25]},
  K:1.5, rate:0.20, abcA:0.8, abcB:0.95,
  /* покрытие и неликвид считаются по последним N дням выгрузки продаж (0 — весь период файла) */
  covDays:30,
  /* раздел «Продажи»: логика как в Google-таблице аналитики продаж */
  salesOnline:["Онлайн склад (ГО)","102 Кабинет ГО","Uzum FBS/DBS","Uzum FBO","Яндекс FBY"],
  salesBrands:["Apple","Samsung","Honor","Xiaomi","Redmi"],
  salesExclude:["canceled","cancelled","done (списание)"],
  salesPlans:{}, salesNotes:{},
  /* НДС: view — как показывать суммы сначала; sum/diff/stock — какими пришли из ERP «Сумма», «Разница» и «Цена» остатков
     (gross — с НДС, net — без); plans/costs — как внесены планы и расходы филиалов ("" — не указано); rates — ставка по датам */
  vat:{view:"net",sum:"gross",diff:"gross",stock:"gross",plans:"",costs:"",rates:[{from:"2023-01-01",rate:0.12}]},
  /* ставки комиссий каналов и оплат (раздел «Прибыль»). В коде их нет: репозиторий открытый, ставки хранятся в общей базе */
  fees:[],
  /* справочник филиалов: {название: {type:"store"|"online"|"mp"|"office", region, mgr}}. Чего здесь нет, определяется само:
     список salesOnline — онлайн-склады, склады площадок узнаются по названию, остальные — магазины */
  branches:{},
  /* названия филиалов: [[старое название в ERP, название как в 1С, регион]]. В коде списка нет: репозиторий открытый,
     список загружается в «Настройках» и хранится в параметрах */
  brNames:[],
  /* заказ от bulk штук считается оптовым: в прогноз закупа не входит и показывается отдельно от розницы */
  bulk:5
};
const BR_TYPES={store:"Магазин",online:"Онлайн-склад",mp:"Склад площадки",office:"Офис"};
const MATRIX = ["NEW","Active","EOL_Active","EOL_Clearance","OLD","Без матрицы"];
/* переименование категорий ERP для отчётов (ключ — как в ERP). Применяется при разборе выгрузки и к ранее загруженным снимкам */
const CAT_ALIAS = {"Сетевое оборудование":"Роутеры"};
/* коды оплат из старых выгрузок ERP → нынешние названия: иначе «bank_transfer» не попадает в B2B, а «card» — в кассу */
const PAY_ALIAS = {card:"Картой",cash:"Наличными",cash_card:"Смешанная (наличные + карта)",bank_transfer:"Перечислением через банк",legal_entity:"Перечислением через банк",online_beepul:"Оплата онлайн через Beepul",corporate_card:"Корпоративной картой",upon_receipt:"Оплата при получении"};
const payNorm = p => { const k=String(p==null?"":p).trim(); return Object.prototype.hasOwnProperty.call(PAY_ALIAS,k.toLowerCase())?PAY_ALIAS[k.toLowerCase()]:k; };
function normalizePays(d){ if(d&&d.lists&&Array.isArray(d.lists.pay)) d.lists.pay=d.lists.pay.map(payNorm); }
const catName = c => Object.prototype.hasOwnProperty.call(CAT_ALIAS,c) ? CAT_ALIAS[c] : c;
function normalizeCats(d){ if(d&&Array.isArray(d.skus)) d.skus.forEach(s=>{ if(Array.isArray(s)&&typeof s[3]==="string") s[3]=catName(s[3]); }); catCache.D=null; if(d){ normalizePays(d); normalizeBranches(d); } return d; }
/* один филиал, записанный в ERP с разным регистром или пробелами («онлайн склад» и «Онлайн склад»), — один филиал */
function normalizeBranches(d){
  if(!Array.isArray(d.branches)||!Array.isArray(d.sales)||!Array.isArray(d.stock)) return;
  const cnt=new Array(d.branches.length).fill(0), g=new Map(); d.sales.forEach(r=>cnt[r[1]]++); d.stock.forEach(r=>cnt[r[0]]++);
  d.branches.forEach((b,i)=>{ const k=String(b).trim().replace(/\s+/g," ").toLowerCase(); if(!g.has(k)) g.set(k,[]); g.get(k).push(i); });
  if(g.size===d.branches.length) return;
  const map=[], names=[], city=[]; [...g.values()].forEach(ix=>{ const best=ix.slice().sort((a,b)=>cnt[b]-cnt[a])[0]; ix.forEach(i=>map[i]=names.length); if(d.city) city.push(ix.map(i=>d.city[i]).find(Boolean)||""); names.push(d.branches[best]); });
  d.branches=names; if(d.city) d.city=city; d.sales.forEach(r=>{ r[1]=map[r[1]]; }); d.stock.forEach(r=>{ r[0]=map[r[0]]; });
}
/* ================= что считается продажей: одно правило для всех вкладок =================
   продажа — любой статус, кроме списка salesExclude. Регистр и пробелы по краям не важны */
const lcSt = s => String(s==null?"":s).trim().toLowerCase();
const saleFlags = D => { const ex=new Set((S.params.salesExclude||[]).map(lcSt)); return D.lists.st.map(s=>!ex.has(lcSt(s))); };
/* статусы, которых нет ни в одном списке: сколько строк и на какую сумму */
function newStatuses(D){
  D=D||vd(); if(!D) return [];
  const known=new Set([...(S.params.statuses||[]),...(S.params.salesExclude||[])].map(lcSt)), m=new Map();
  for(const r of D.sales){ const s=D.lists.st[r[3]]; if(known.has(lcSt(s))) continue; const o=m.get(s)||{s:s||"(пусто)",n:0,v:0}; o.n++; o.v+=r[9]||0; m.set(s,o); }
  return [...m.values()].sort((a,b)=>b.v-a.v);
}
/* ================= одна точка под старым и новым названием =================
   brName — как точка называется в 1С; brView — снимок, в котором одинаковые точки сложены. Сам снимок (S.raw) остаётся с названиями ERP:
   его сохраняют, публикуют и выгружают, поэтому список можно править сколько угодно раз. Пока списка нет, всё как раньше. */
const brKey = s => String(s==null?"":s).trim().replace(/\s+/g," ").toLowerCase();
let brC={L:null};
function brList(){
  const L=S.params.brNames; if(brC.L===L) return brC;
  const c={L,on:Array.isArray(L)&&L.length>0,to:new Map(),nm:new Map(),reg:new Map(),old:new Map()};
  if(c.on){ L.forEach(r=>{ const o=brKey(r[0]), n=brKey(r[1]); if(!o||!n) return; if(!c.to.has(o)) c.to.set(o,n); if(!c.nm.has(n)) c.nm.set(n,String(r[1]).trim().replace(/\s+/g," ")); if(r[2]&&!c.reg.has(n)) c.reg.set(n,String(r[2])); });
    c.to.forEach((n,o)=>{ let k=n; for(let i=0;i<10&&c.to.has(k)&&c.to.get(k)!==k;i++) k=c.to.get(k); c.to.set(o,k); });
    L.forEach(r=>{ const o=brKey(r[0]), n=c.to.get(o); if(!n) return; if(!c.old.has(n)) c.old.set(n,new Set()); c.old.get(n).add(String(r[0]).trim()); }); }
  return brC=c;
}
function brName(x){ const c=brList(); if(!c.on||x==null||x==="") return x; const k=brKey(x), n=c.to.get(k)||k; return c.nm.get(n)||String(x).trim().replace(/\s+/g," "); }
/* все названия той же точки: для прав роли «Филиал», которые проверяет база */
const brAll = names => { const c=brList(), o=new Set(); names.forEach(x=>{ const n=brName(x); o.add(n); ((c.on&&c.old.get(brKey(n)))||[]).forEach(y=>o.add(y)); }); return [...o]; };
/* значения, записанные под названиями филиалов (планы, посетители, справочник): если есть и старое, и новое, берётся новое, они не складываются */
function brMerge(o){
  if(!o||!brList().on) return o||{}; const r={}, own=new Set();
  Object.keys(o).forEach(k=>{ const n=brName(k), mine=brKey(k)===brKey(n), v=o[k], obj=v&&typeof v==="object"; if(n in r&&obj&&!own.has(n)&&mine){ r[n]=Object.assign({},r[n],v); own.add(n); return; } if(n in r){ if(obj) r[n]=Object.assign({},v,r[n]); if(own.has(n)||!mine) return; } r[n]=v; if(mine) own.add(n); }); return r;
}
/* то же для строк расходов {month, branch, fixed} */
function brRows(L){ if(!L||!brList().on) return L; const m=new Map(); L.forEach(r=>{ const n=brName(r.branch), k=r.month+"|"+brKey(n), mine=brKey(r.branch)===brKey(n), p=m.get(k); if(!p||mine&&!p.mine) m.set(k,{mine,r:Object.assign({},r,{branch:n})}); }); return [...m.values()].map(x=>x.r); }
let brV=[];
function brView(d){
  if(!d||!Array.isArray(d.branches)||!brList().on) return d; const L=brC.L, h=brV.find(x=>x.d===d&&x.L===L&&x.b===d.branches&&x.s===d.sales&&x.t===d.stock); if(h) return h.v;
  const nm=d.branches.map(brName), g=new Map(), map=[], names=[], city=[]; let same=true;
  nm.forEach((n,i)=>{ const k=brKey(n); if(!g.has(k)){ g.set(k,names.length); names.push(n); city.push(""); } map[i]=g.get(k); if(map[i]!==i||n!==d.branches[i]) same=false; if(d.city&&!city[map[i]]) city[map[i]]=d.city[i]||""; });
  const mv=(R,j)=>R.map(r=>{ if(map[r[j]]===r[j]) return r; const y=r.slice(); y[j]=map[r[j]]; return y; });
  const v=same?d:Object.assign({},d,{branches:names,sales:mv(d.sales,1),stock:mv(d.stock,0)},d.city?{city}:{});
  brV=[{d,L,b:d.branches,s:d.sales,t:d.stock,v},...brV].slice(0,3); return v;
}
/* названия из выгрузок, которых в списке нет ни среди старых, ни среди новых: показываем, а не считаем молча новой точкой */
function newBranches(){
  const c=brList(), D=S.data; if(!D||!c.on) return []; const m=new Map(); D.branches.forEach((b,i)=>{ const k=brKey(b); if(k&&!c.to.has(k)&&!c.nm.has(k)) m.set(i,{b,v:0,n:0,d0:"",d1:""}); }); if(!m.size) return [];
  const ok=saleFlags(D); D.sales.forEach(r=>{ const o=m.get(r[1]); if(!o||!ok[r[3]]) return; o.v+=r[9]||0; o.n+=r[8]; if(!o.d0||r[0]<o.d0) o.d0=r[0]; if(r[0]>o.d1) o.d1=r[0]; }); return [...m.values()].sort((a,b)=>b.v-a.v);
}
let brD={};
function brDir(name){ const B=S.params.branches||{}; if(!brList().on) return B[name]||{}; if(brD.B!==B||brD.L!==brC.L||brD.n!==Object.keys(B).length) brD={B,L:brC.L,n:Object.keys(B).length,m:brMerge(B)}; return brD.m[brName(name)]||{}; }
/* филиал → тип, регион, управляющий, канал. Один справочник для «Продаж», «Товара» и P&L */
function branchInfo(name){
  const P=S.params, x=brDir(name), l=brKey(brName(name)), on=(P.salesOnline||[]).some(b=>brKey(brName(b))===l);
  const type=BR_TYPES[x.type]?x.type:/uzum|yandex|яндекс|ozon/i.test(name)?"mp":on?"online":"store";
  const D=S.data, i=D&&D.city?D.branches.indexOf(name):-1;
  return {name,type,typeName:BR_TYPES[type],online:type==="online"||type==="mp",region:x.region||(brList().on&&brC.reg.get(l))||(i>=0&&D.city[i])||"",mgr:x.mgr||"",set:!!BR_TYPES[x.type]};
}
const isOnline=name=>branchInfo(name).online;
/* сохранённые параметры поверх стандартных. Список статусов раньше сохранялся вместе с любой другой настройкой:
   если он остался прежним стандартным, добавляем delivered и new; изменённый вручную список не трогаем */
const OLD_STATUSES = ["done|packed|pick_up|placed","delivered|done|packed|pick_up|placed"];
function mergeParams(p){
  const P=Object.assign(JSON.parse(JSON.stringify(DEF)),p);
  if(Array.isArray(P.statuses)&&OLD_STATUSES.includes(P.statuses.map(lcSt).sort().join("|"))) P.statuses=DEF.statuses.slice();
  P.vat=Object.assign({},DEF.vat,P.vat&&typeof P.vat==="object"?P.vat:{}); if(!Array.isArray(P.vat.rates)||!P.vat.rates.length) P.vat.rates=DEF.vat.rates.slice();
  if(!Array.isArray(P.fees)) P.fees=[];
  if(!P.branches||typeof P.branches!=="object"||Array.isArray(P.branches)) P.branches={};
  P.brNames=Array.isArray(P.brNames)?P.brNames.filter(r=>Array.isArray(r)&&brKey(r[0])&&brKey(r[1])):[];
  P.bulk=Math.max(2,Math.round(Number(P.bulk)||DEF.bulk));
  return P;
}
/* ================= НДС: одни и те же данные «с НДС» или «без НДС» =================
   Исходный снимок не меняется. vd() отдаёт его копию, в которой деньги пересчитаны в выбранную базу, и все разделы считают по ней.
   S.basis: "net" — без НДС, "gross" — с НДС, "raw" — как в выгрузке (для истории загрузок). Ставка берётся на дату продажи. */
const vatRate = d => { const a=((S.params.vat||DEF.vat).rates||[]).filter(x=>x&&x.from&&x.rate>=0).sort((x,y)=>x.from<y.from?-1:1); if(!a.length) return 0.12;
  let r=a[0].rate; for(const x of a) if(d&&x.from<=d) r=x.rate; return r; };
/* множитель: сумма, пришедшая в базе from, → в базу to на дату d */
const vatK = (from,to,d) => from===to||!from||to==="raw" ? 1 : to==="net" ? 1/(1+vatRate(d)) : 1+vatRate(d);
/* множитель поля ERP (sum, diff, stock) в базу, выбранную на сайте */
const vatF = (field,d) => vatK((S.params.vat||DEF.vat)[field],S.basis,d);
const basisTxt = b => (b||S.basis)==="net" ? "без НДС" : "с НДС";
const fileBasis = () => S.basis==="net"?"-bez-nds":"-s-nds";
const vdCache = {D:null,sig:null,V:null};
function vd(D){
  D=D||S.data; if(!D) return D;
  const v=S.params.vat||DEF.vat, b=S.basis;
  if(b==="raw"||(v.sum===b&&v.diff===b&&v.stock===b&&!D.meta.noCost)) return D;
  const sig=JSON.stringify([b,v.sum,v.diff,v.stock,v.rates]);
  if(vdCache.D===D&&vdCache.sig===sig) return vdCache.V;
  const last=D.sales.reduce((m,r)=>r[0]>m?r[0]:m,""), K=new Map();
  const k=d=>{ let x=K.get(d); if(!x){ const dd=/^\d{4}-\d{2}-\d{2}$/.test(d)?d:last; x=[vatK(v.sum,b,dd),vatK(v.diff,b,dd)]; K.set(d,x); } return x; };
  const ks=vatK(v.stock,b,D.meta.stockDate||last);
  if(D.meta.noCost) return vdCache.D=D, vdCache.sig=sig, vdCache.V=noCostView(D,k);
  const V=Object.assign({},D,{sales:D.sales.map(r=>{ const x=k(r[0]), y=r.slice(); y[9]=r[9]*x[0]; y[10]=r[10]*x[1]; return y; }),
    stock:ks===1?D.stock:D.stock.map(r=>{ const y=r.slice(); y[3]=r[3]*ks; return y; })});
  vdCache.D=D; vdCache.sig=sig; vdCache.V=V; return V;
}
/* роли, которой себестоимость закрыта, база присылает снимок без неё. Чтобы покрытие и статусы товара не сломались, вместо
   себестоимости берётся средняя цена продажи: «на сколько хватит» тогда считается по штукам. Маржа и суммы стока таким ролям не показываются */
function noCostView(D,k){
  const q=new Map(); D.sales.forEach(r=>{ if(r[9]>0&&r[8]>0){ const o=q.get(r[2])||[0,0]; o[0]+=r[8]; o[1]+=r[9]*k(r[0])[0]; q.set(r[2],o); } });
  const pr=i=>{ const o=q.get(i); return o?o[1]/o[0]:1; };
  return Object.assign({},D,{sales:D.sales.map(r=>{ const y=r.slice(); y[9]=r[9]*k(r[0])[0]; y[10]=0; y[11]=1; return y; }),stock:D.stock.map(r=>{ const y=r.slice(); y[3]=r[2]*pr(r[1]); return y; })});
}
/* планы продаж в базе, выбранной на сайте. Пока не указано, внесены они с НДС или без, «без НДС» план не сравнивается (пусто),
   а «с НДС» сравнивается как раньше */
const plansEntered = () => { const p=S.params.salesPlans||{}; return Object.keys(p).some(m=>p[m]&&(p[m].total>0||Object.keys(p[m].brands||{}).length||Object.keys(p[m].channels||{}).length)); };
const planUnknown = () => plansEntered()&&!(S.params.vat||DEF.vat).plans;
function plans(){
  let P=S.params.salesPlans||{}; const from=(S.params.vat||DEF.vat).plans;
  if(brList().on&&Object.values(P).some(p=>p&&p.branches)) P=Object.fromEntries(Object.entries(P).map(([m,p])=>[m,p&&p.branches?Object.assign({},p,{branches:brMerge(p.branches)}):p]));
  if(!from) return S.basis==="net"?{}:P;
  const o={}; for(const m in P){ const k=vatK(from,S.basis,m+"-01"), p=P[m]||{}, x={}; if(k===1){ o[m]=p; continue; }
    if(p.total>0) x.total=p.total*k; ["brands","channels","branches"].forEach(g=>{ if(p[g]){ x[g]={}; for(const b in p[g]) x[g][b]=p[g][b]*k; } }); o[m]=x; }
  return o;
}
/* фильтр «Категория»: топ-10 по выручке (только продажи, без отмен и списаний) + «Прочие» одной группой */
const CAT_OTHER = "__other", CAT_TOP = 10;
const catCache = {D:null,top:null};
function topCats(D){
  D=D||S.data; if(!D) return [];
  const sig=JSON.stringify(S.params.salesExclude||[]);
  if(catCache.D===D&&catCache.sig===sig) return catCache.top;
  const ok=saleFlags(D);
  const rev=new Map(); D.skus.forEach(s=>{ if(s[3]&&!rev.has(s[3])) rev.set(s[3],0); });
  for(const r of D.sales){ if(r[9]>0&&ok[r[3]]){ const c=D.skus[r[2]]&&D.skus[r[2]][3]; if(c) rev.set(c,(rev.get(c)||0)+r[9]); } }
  const all=[...rev].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"ru"));
  catCache.D=D; catCache.sig=sig; catCache.top={list:all.map(x=>x[0]),top:new Set(all.slice(0,CAT_TOP).map(x=>x[0])),rev:new Map(all)};
  return catCache.top;
}
/* подходит ли категория товара под фильтр шапки */
const catOK = (c,f) => { f=f==null?S.filt.cat:f; if(!f) return true; if(f===CAT_OTHER) return !topCats().top.has(c); return c===f; };
const catLabel = f => f===CAT_OTHER ? "Прочие категории" : f;
const STATUS = ["Норма","Излишек","Дефицит","Нет в наличии","Новинка без продаж","Без продаж"];
const S = { basis:"net", raw:null, params:JSON.parse(JSON.stringify(DEF)), history:[], demo:false, filt:{cat:"",brand:"",chan:"",from:"",to:""}, pending:{stock:null,sales:null}, tab:"overview", actions:[], actionsAt:0, docs:{} };
/* S.raw — снимок с названиями ERP (его и сохраняют), S.data — он же, где точка под старым и новым названием одна */
Object.defineProperty(S,"data",{enumerable:true,get:()=>brView(S.raw),set:v=>{ S.raw=v; }});

/* ================= роли и права (общая база) =================
   Права проверяет база (RLS, supabase/setup.sql) — здесь только то, что показывать в интерфейсе.
   upload — загрузка выгрузок ERP и снимков; params — параметры, планы, комментарии к неделям;
   export — скачивание Excel и снимка; act — отметки решений во «Действиях»; members — сотрудники;
   company — итоги по всей компании (история загрузок, планы); pnl — P&L филиалов (расходы, ФОТ, аренда);
   sellers — показатели продавцов; control — сверки с партнёрами и ГНИ; oila — продажи Оила.
   sellers, control, oila и margin — флаги: кому их открыть, администратор решает в «Настройки» → «Доступ», проверяет база (bm_flag) */
const ROLES = {
  admin:  {name:"Администратор",         short:"админ",         caps:["upload","params","export","act","members","company","pnl"]},
  analyst:{name:"Аналитик",              short:"аналитик",      caps:["upload","params","export","act","company","pnl"]},
  manager:{name:"Менеджер",              short:"менеджер",      caps:["export","company"]},
  catman: {name:"Категорийный менеджер", short:"кат. менеджер", caps:["export","act"]},
  viewer: {name:"Наблюдатель",           short:"наблюдатель",   caps:["company"]},
  branch: {name:"Филиал",                short:"филиал",        caps:["export"]}
};
/* локальный режим (без базы): можно всё, кроме сотрудников и отметок решений — им нужна общая база */
/* margin — себестоимость и маржа. Кому их видно, решает администратор; закрытому доступу база отдаёт снимок уже без них (meta.noCost) */
const FLAGS = new Set(["sellers","control","oila"]);
const can = cap => { const c=window.BM&&window.BM.cloud, on=c&&c.enabled;
  if(FLAGS.has(cap)){ if(!on) return true; if(c.role==="admin"||c.role==="analyst") return true; return !!(c.me&&c.me[cap]); }
  if(cap==="margin"&&on&&c.me&&c.me.margin===false) return false;
  if(cap==="margin") return !(S.data&&S.data.meta&&S.data.meta.noCost)&&!(on&&c.role==="branch"&&!(S.data&&S.data.meta));
  if(!on) return cap==="act"?!!S.demo:cap!=="members"; const r=ROLES[c.role]; if(!r||!r.caps.includes(cap)) return false;
  return cap!=="pnl"||can("margin"); };

/* ================= helpers ================= */
const $ = id => document.getElementById(id);
const el = (tag, attrs, ...kids) => { const e=document.createElement(tag); if(attrs) for(const k in attrs){ if(k==="class") e.className=attrs[k]; else if(k==="text") e.textContent=attrs[k]; else e.setAttribute(k,attrs[k]); } kids.forEach(c=>{ if(c==null) return; e.append(c.nodeType?c:document.createTextNode(String(c))); }); return e; };
/* минус — настоящий знак «−»; ноль после округления пишется без минуса */
const nf = (v,n) => { const t=v.toLocaleString("ru-RU",{minimumFractionDigits:n,maximumFractionDigits:n}); return t[0]==="-" ? (/[1-9]/.test(t)?"−":"")+t.slice(1) : t; };
const nil = v => v==null||!isFinite(v);
const fmtM = v => nil(v) ? "—" : nf(v/1e6,1);
const fmtI = v => nil(v) ? "—" : nf(Math.round(v),0);
const fmt2 = v => nil(v) ? "—" : nf(v,2);
const fmtP = v => nil(v) ? "—" : nf(v*100,1)+"%";
const fmt1 = v => nil(v) ? "—" : nf(v,1);
const fmtD = iso => { if(!iso||!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—"; const [y,m,d]=iso.slice(0,10).split("-"); return d+"."+m+"."+y; };
const sum = (a,f) => a.reduce((s,x)=>s+(f?f(x):x),0);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const toNum = v => { if(v==null||v==="") return null; if(typeof v==="number") return isFinite(v)?v:null; const n=Number(String(v).replace(/[\s ]/g,"").replace(",",".")); return isFinite(n)?n:null; };
const str = v => v==null ? "" : String(v).trim();
const mat = v => { const s=str(v); return (s && s!=="0") ? s : "Без матрицы"; };
const payGroup = p => { p=str(p); return p.startsWith("Alif") ? "Alif nasiya" : p.startsWith("TBC") ? "TBC nasiya" : (p||"Не указано"); };
const ST_CLS={"Норма":"s-ok","Излишек":"s-over","Дефицит":"s-low","Нет в наличии":"s-oos","Новинка без продаж":"s-new","Без продаж":"s-dead"};
const statusClass = s => ST_CLS[s]||"s-none";
/* local calendar date (Asia/Tashkent etc.), not UTC */
const todayISO = () => { const d=new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10); };

/* ================= lazy SheetJS (≈880 КБ грузится только когда нужен Excel) ================= */
let xlsxP=null;
function loadXLSX(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  if(!xlsxP) xlsxP=new Promise((res,rej)=>{
    const s=document.createElement("script"); s.src="assets/vendor/xlsx-0.20.3.full.min.js"; s.async=true;
    s.onload=()=>window.XLSX?res(window.XLSX):rej(new Error("модуль чтения Excel не инициализировался"));
    s.onerror=()=>{ xlsxP=null; rej(new Error("не удалось загрузить модуль чтения Excel — проверьте интернет")); };
    document.head.append(s);
  });
  return xlsxP;
}

/* ================= parse ERP files ================= */
/* Excel serial date → ISO (1900 date system, the one ERP exports use) */
const excelDate = n => { const d=new Date(Math.round((n-25569)*864e5)); return isNaN(d) ? "" : d.toISOString().slice(0,10); };
function normDate(v){
  if(v==null||v==="") return "";
  if(typeof v==="number") return (v>20000&&v<80000) ? excelDate(v) : "";
  let d=str(v);
  let m=d.match(/^(\d{4})-(\d{2})-(\d{2})/); if(m) return m[1]+"-"+m[2]+"-"+m[3];
  m=d.match(/^(\d{2})\.(\d{2})\.(\d{4})/); if(m) return m[3]+"-"+m[2]+"-"+m[1];
  m=d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if(m) return m[3]+"-"+m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0");
  return "";
}
async function readSheet(file){
  const X = await loadXLSX();
  const isCsv = /\.csv$/i.test(file.name);
  /* CSV читаем как UTF-8 текст: иначе кириллица в заголовках превращается в «кракозябры» */
  /* sheets:0 — разбираем только первый лист: в рабочей книге с аналитикой может быть десяток тяжёлых листов и сводных */
  const wb = isCsv ? X.read(await file.text(),{type:"string",raw:true}) : X.read(await file.arrayBuffer(),{type:"array",cellDates:false,sheets:0});
  const ws = wb.Sheets[wb.SheetNames[0]];
  if(!ws) throw new Error("в файле нет листов");
  const aoa = X.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:false});
  const head = (aoa[0]||[]).map(h=>str(h));
  return {head, rows:aoa.slice(1).filter(r=>r.some(v=>v!==null&&v!==""))};
}
function detect(head){
  if(head.includes("Остаток") && head.includes("Филиал")) return "stock";
  if(head.includes("Сумма") && head.includes("Название филиала")) return "sales";
  return null;
}
const NEED_STOCK=["Название товара","Категория","Остаток","Бренд","Филиал","Product ESS ID","Тип провайдера","Цена","Матрица"];
/* «Матрица» в продажах необязательна: статус матрицы берётся из остатков */
const NEED_SALES=["Дата выдачи","Название продукта","Название филиала","ESS_ID","Сумма","Тип оплаты","Статус заказа","Категория","Бренд","Тип провайдера"];
/* st = null и prev = прошлый снимок → обновляем только продажи, остатки остаются из prev */
function buildCompact(st, sa, meta, prev, opts){
  const I = h => { const m={}; h.forEach((k,i)=>{ if(!(k in m)) m[k]=i; }); return m; };
  const SI=st?I(st.head):{}, XI=I(sa.head);
  if(!st&&!prev) throw new Error("нет выгрузки остатков");
  const miss=[...(st?NEED_STOCK.filter(k=>!(k in SI)).map(k=>"остатки: «"+k+"»"):[]),...NEED_SALES.filter(k=>!(k in XI)).map(k=>"продажи: «"+k+"»")];
  if(miss.length) throw new Error("Не найдены колонки — "+miss.join(", "));
  let skus=[],skuIdx=new Map(),brs=[],brIdx=new Map(),lists={pt:[],st:[],pay:[],src:[],c1:[],br:[],pn:[],sel:[]};
  if(!st){
    skus=prev.skus.map(s=>{ const x=s.slice(); x[3]=catName(x[3]); return x; }); skus.forEach((s,i)=>skuIdx.set(s[0],i));
    brs=prev.branches.slice(); brs.forEach((b,i)=>brIdx.set(b,i));
    for(const k in lists) lists[k]=(prev.lists[k]||[]).slice();
  }
  const L=(n,v)=>{const a=lists[n];let i=a.indexOf(v);if(i<0){i=a.length;a.push(v);}return i;};
  const B=n=>{if(!brIdx.has(n)){brIdx.set(n,brs.length);brs.push(n);}return brIdx.get(n);};
  const K=(ess,name,brand,cat,m)=>{const k=ess?ess:"N:"+name;if(!skuIdx.has(k)){skuIdx.set(k,skus.length);skus.push([k,name,brand,cat,m]);}return skuIdx.get(k);};
  const g=(r,M,k)=> k in M ? r[M[k]] : null;
  let stock;
  if(st){
    const srt=st.rows.slice().sort((a,b)=>(toNum(g(b,SI,"Цена"))||0)-(toNum(g(a,SI,"Цена"))||0));
    const agg=new Map();
    for(const r of srt){
      const si=K(str(g(r,SI,"Product ESS ID")),str(g(r,SI,"Название товара")),str(g(r,SI,"Бренд")),catName(str(g(r,SI,"Категория"))),mat(g(r,SI,"Матрица")));
      const key=[B(str(g(r,SI,"Филиал"))),si,L("pt",str(g(r,SI,"Тип провайдера")))].join("|");
      const a=agg.get(key)||[0,0]; a[0]+=toNum(g(r,SI,"Остаток"))||0; a[1]+=toNum(g(r,SI,"Цена"))||0; agg.set(key,a);
    }
    stock=[...agg].map(([k,v])=>{const p=k.split("|").map(Number);return [p[0],p[1],+v[0].toFixed(3),+v[1].toFixed(2),p[2]];});
    /* первое появление на складе: по нему видно, что товар приехал недавно, и он не считается залежавшимся.
       Дата есть только у товаров, которых не было в остатках прошлого снимка */
    const had=new Map(); if(prev){ const q=new Map(); prev.stock.forEach(r=>q.set(r[1],(q.get(r[1])||0)+r[2])); prev.skus.forEach((s,i)=>{ if(q.get(i)>0) had.set(s[0],s[5]||null); }); }
    if(prev&&had.size){ const now=new Map(); stock.forEach(r=>now.set(r[1],(now.get(r[1])||0)+r[2]));
      now.forEach((q,i)=>{ if(!(q>0)) return; const k=skus[i][0], d=had.has(k)?had.get(k):meta.stockDate; if(d) skus[i][5]=d; }); }
  } else stock=prev.stock;
  const hasMarCol = "Разница" in XI, hasSrcCol = "Источник продажи" in XI;
  /* номер заказа — для чека, допродаж и опта; продавец — только если это разрешено (opts.sellers); чек — есть ли фискальный чек.
     Телефон, IMEI, ссылка и номер чека в снимок не попадают */
  const cOrd=["Номер заказа / номер чека","Номер заказа"].find(k=>k in XI), hasSel="Менеджер" in XI&&(!opts||opts.sellers!==false), hasFis=["Ссылка на фискальный чек","Номер чека"].some(k=>k in XI&&sa.rows.some(r=>str(g(r,XI,k))));
  const city=prev&&Array.isArray(prev.city)?prev.city.slice():[];
  const sagg=new Map(); let badDates=0;
  for(const r of sa.rows){
    const bn=str(g(r,XI,"Бренд")), pn=str(g(r,XI,"Название продукта"));
    const si=K(str(g(r,XI,"ESS_ID")),pn,bn,catName(str(g(r,XI,"Категория"))),mat(g(r,XI,"Матрица")));
    /* один ESS_ID в ERP иногда приходит с разным брендом/названием (переименование товара) — сохраняем значения строки */
    const bo = bn!==skus[si][2] ? L("br",bn) : -1, no = pn!==skus[si][1] ? L("pn",pn) : -1;
    const d=normDate(g(r,XI,"Дата выдачи")); if(!d) badDates++;
    const mar = hasMarCol ? toNum(g(r,XI,"Разница")) : null;
    const amt = toNum(g(r,XI,"Сумма"))||0;
    /* последний признак — сумма > 0: строки с нулевой/отрицательной суммой в «Продажи» не идут (как фильтр Сумма > 0 в таблице) */
    const bi=B(str(g(r,XI,"Название филиала"))); if("Город" in XI&&!city[bi]) city[bi]=str(g(r,XI,"Город"));
    let on=cOrd?str(g(r,XI,cOrd)).replace(/\|/g,"/"):""; const sl=hasSel?str(g(r,XI,"Менеджер")):"";
    const fis=hasFis?((str(g(r,XI,"Ссылка на фискальный чек"))||str(g(r,XI,"Номер чека")))?1:0):-1;
    const key=[d,bi,si,L("st",str(g(r,XI,"Статус заказа"))),L("pay",payNorm(g(r,XI,"Тип оплаты"))),L("src",str(g(r,XI,"Источник продажи"))),L("pt",str(g(r,XI,"Тип провайдера"))),L("c1",str(g(r,XI,"Категория 1 уровня"))),mar!=null?1:0,amt>0?1:0,bo,no,on,sl?L("sel",sl):-1,fis].join("|");
    const a=sagg.get(key)||[0,0,0]; a[0]+=1; a[1]+=amt; a[2]+=mar||0; sagg.set(key,a);
  }
  const sales=[...sagg].map(([k,v])=>{const p=k.split("|");return [p[0],+p[1],+p[2],+p[3],+p[4],+p[5],+p[6],+p[7],v[0],+v[1].toFixed(2),+v[2].toFixed(2),+p[8],+p[9],+p[10],+p[11],/^[1-9]\d{0,14}$/.test(p[12])?+p[12]:(p[12]||0),+p[13],+p[14]];});
  /* история продаж накапливается: новая выгрузка заменяет свои даты, даты вне её периода берутся из прошлого снимка (до 3 лет) */
  const isD=d=>/^\d{4}-\d{2}-\d{2}$/.test(d);
  const nd=sales.map(r=>r[0]).filter(isD).sort(), n0=nd[0], n1=nd[nd.length-1];
  let kept=0, k0=null, k1=null;
  if(prev&&Array.isArray(prev.sales)&&n0){
    const pl=prev.lists||{}, pS=prev.skus||[], pB=prev.branches||[];
    const oldest=new Date(Date.parse(n1+"T00:00:00Z")-1095*864e5).toISOString().slice(0,10);
    const LV=(name,i)=>L(name,name==="pay"?payNorm((pl[name]||[])[i]):str((pl[name]||[])[i]));
    const hasSelPrev=Array.isArray(pl.sel)&&(!opts||opts.sellers!==false);
    for(const r of prev.sales){
      const d=r[0]; if(!isD(d)||(d>=n0&&d<=n1)||d<oldest) continue;
      const ps=pS[r[2]], bn=pB[r[1]]; if(!ps||bn==null) continue;
      let si=skuIdx.get(ps[0]); if(si==null){ si=skus.length; skuIdx.set(ps[0],si); skus.push(ps.slice()); }
      const rb=r[13]>=0&&pl.br?pl.br[r[13]]:ps[2], rn=r[14]>=0&&pl.pn?pl.pn[r[14]]:ps[1];
      sales.push([d,B(bn),si,LV("st",r[3]),LV("pay",r[4]),LV("src",r[5]),LV("pt",r[6]),LV("c1",r[7]),r[8],r[9],r[10],r[11],r[12]!=null?r[12]:(r[9]>0?1:0),rb!==skus[si][2]?L("br",rb):-1,rn!==skus[si][1]?L("pn",rn):-1,r[15]||0,r[16]>=0&&hasSelPrev&&pl.sel[r[16]]?L("sel",pl.sel[r[16]]):-1,r[17]==null?-1:r[17]]);
      kept++; if(!k0||d<k0) k0=d; if(!k1||d>k1) k1=d;
    }
  }
  const base = st ? {stockRows:st.rows.length} : {stockRows:prev.meta.stockRows,stockDate:prev.meta.stockDate,stockFile:prev.meta.stockFile};
  brs.forEach((_,i)=>{ if(!city[i]) city[i]=""; });
  return {meta:Object.assign(base,{v:2,hasOrd:!!cOrd,hasFis,salesRows:sa.rows.length,hasMarCol,hasSrcCol,badDates,salesNew:n0?[n0,n1]:null,salesKept:kept,salesKeptRange:kept?[k0,k1]:null},meta),skus,branches:brs,city,lists,stock,sales};
}

/* sanity check for snapshots opened from a .json file */
function validSnapshot(d){
  if(!d||typeof d!=="object"||!d.meta||typeof d.meta!=="object") return false;
  const arr=x=>Array.isArray(x);
  if(!arr(d.skus)||!arr(d.stock)||!arr(d.sales)||!arr(d.branches)||!d.lists) return false;
  for(const k of ["pt","st","pay","src","c1"]) if(!arr(d.lists[k])) return false;
  const nS=d.skus.length, nB=d.branches.length;
  if(!d.skus.every(s=>arr(s)&&s.length>=5&&typeof s[0]==="string")) return false;
  if(!d.stock.every(r=>arr(r)&&r.length>=5&&r[0]<nB&&r[1]<nS)) return false;
  if(!d.sales.every(r=>arr(r)&&r.length>=12&&r[1]<nB&&r[2]<nS)) return false;
  return true;
}

/* ================= model ================= */
function compute(){
  const D=vd(), P=S.params; if(!D) return null;
  const F=S.filt, onB=D.branches.map(isOnline), stOK=saleFlags(D), kb=new Set(P.keyBrands);
  const chanOf = bi => onB[bi] ? "Online" : "Offline";
  const skuOK = D.skus.map(s => catOK(s[3],F.cat) && (!F.brand || (kb.has(s[2])?s[2]:"Прочие")===F.brand));
  // dates: покрытие и неликвид — по последним covDays дням выгрузки (длинная выгрузка за год иначе «размывает» текущий спрос)
  const counted0 = D.sales.filter(r=>stOK[r[3]]);
  const dates = counted0.map(r=>r[0]).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const fullFrom = dates[0]||null, dataTo = dates[dates.length-1]||null;
  const win = Math.max(0, Math.round(Number(P.covDays)||0));
  const cut0 = (dataTo&&win) ? new Date(new Date(dataTo+"T00:00:00Z").getTime()-(win-1)*864e5).toISOString().slice(0,10) : null;
  /* период анализа: по умолчанию последние covDays дней выгрузки; фильтр «Период» (S.filt.from/to) задаёт его вручную, в пределах данных */
  const isD = x => /^\d{4}-\d{2}-\d{2}$/.test(x||"");
  const custom = !!(fullFrom && (isD(F.from)||isD(F.to)));
  let dFrom = cut0 && fullFrom && cut0>fullFrom ? cut0 : fullFrom, dTo = dataTo;
  if(custom){ dFrom = isD(F.from)&&F.from>fullFrom ? F.from : fullFrom; dTo = isD(F.to)&&F.to<dataTo ? F.to : dataTo; if(dFrom>dataTo) dFrom=dataTo; if(dTo<dFrom) dTo=dFrom; }
  const counted = dFrom && (dFrom!==fullFrom||dTo!==dataTo) ? counted0.filter(r=>r[0]>=dFrom&&r[0]<=dTo) : counted0;
  const days = dFrom ? Math.round((new Date(dTo)-new Date(dFrom))/864e5)+1 : 30;
  /* статусы, покрытие, норматив и дозаказ всегда считаются по одному окну — последним covDays дням. Фильтр «Период» меняет
     только продажи и маржу: иначе при выборе «7 дней» половина склада становится «без продаж» */
  const wFrom = cut0 && fullFrom && cut0>fullFrom ? cut0 : fullFrom, wDays = wFrom ? Math.round((new Date(dataTo)-new Date(wFrom))/864e5)+1 : 30, m30 = 30/wDays;
  // avg unit cost per sku from full stock (for sales lacking Разница)
  const ucQ=new Float64Array(D.skus.length), ucC=new Float64Array(D.skus.length);
  for(const r of D.stock){ ucQ[r[1]]+=r[2]; ucC[r[1]]+=r[3]; }
  // fallback COGS ratio
  let kr=0,kc=0; for(const r of counted){ if(r[11]){kr+=r[9];kc+=r[9]-r[10];} else if(ucQ[r[2]]>0){kr+=r[9];kc+=r[8]*ucC[r[2]]/ucQ[r[2]];} }
  const fb = kr>0 ? kc/kr : 0.93;
  const cogsOf = r => r[11] ? r[9]-r[10] : (ucQ[r[2]]>0 ? r[8]*ucC[r[2]]/ucQ[r[2]] : r[9]*fb);
  const src = r => r[11] ? "erp" : (ucQ[r[2]]>0 ? "stock" : "ratio");
  // per-sku
  const A=D.skus.map((s,i)=>({i,k:s[0],n:s[1],b:s[2],kb:kb.has(s[2])?s[2]:"Прочие",c:s[3],m:s[4],qOn:0,qOff:0,cOn:0,cOff:0,sq:0,rev:0,cogs:0,wq:0,wrev:0,wcogs:0,wmar:0,cc:0,last:"",ucMin:Infinity,ucMax:0}));
  const comm=new Set(D.lists.pt.map((p,i)=>/^Комисс|^commission/i.test(p)?i:-1).filter(i=>i>=0));
  for(const r of D.stock){ if(!skuOK[r[1]]) continue; const ch=chanOf(r[0]); if(F.chan && ch!==F.chan) continue; const a=A[r[1]]; if(comm.has(r[4])) a.cc+=r[3];
    if(ch==="Online"){a.qOn+=r[2];a.cOn+=r[3];} else {a.qOff+=r[2];a.cOff+=r[3];}
    if(r[2]>0 && r[3]>0){ const u=r[3]/r[2]; if(u<a.ucMin)a.ucMin=u; if(u>a.ucMax)a.ucMax=u; } }
  const fs = counted.filter(r=>skuOK[r[2]] && (!F.chan || chanOf(r[1])===F.chan));
  const srcCnt={erp:0,stock:0,ratio:0};
  for(const r of fs){ const a=A[r[2]]; a.sq+=r[8]; a.rev+=r[9]; const c=cogsOf(r); a.cogs+=c; srcCnt[src(r)]+=r[9]; }
  for(const r of counted0){ if(!skuOK[r[2]]||(F.chan&&chanOf(r[1])!==F.chan)) continue; const a=A[r[2]]; if(r[0]>a.last&&isD(r[0])) a.last=r[0];
    if(!wFrom||r[0]>=wFrom){ a.wq+=r[8]; a.wrev+=r[9]; const c=cogsOf(r); a.wcogs+=c; a.wmar+=r[9]-c; } }
  const asOf=isD(D.meta.stockDate)&&(!dataTo||D.meta.stockDate>dataTo)?D.meta.stockDate:dataTo, gap=d=>Math.max(0,Math.round((Date.parse(asOf)-Date.parse(d))/864e5));
  const L=[];
  for(const a of A){
    if(!skuOK[a.i]) continue;
    a.q=a.qOn+a.qOff; a.st=a.cOn+a.cOff; if(a.q===0&&a.st===0&&a.sq===0) continue;
    const mc=a.wcogs*m30, sold=a.wq>0; a.mcogs=mc;
    a.cov = mc>0 ? a.st/mc : null; a.doh = mc>0 ? a.st/(a.wcogs/wDays) : null;
    a.turn = a.st>0 ? a.wcogs*365/wDays/a.st : null;
    /* дни без продаж: от последней продажи, а если товар приехал позже неё — от первого появления на складе.
       never — продаж нет во всей истории: точный срок неизвестен, показываем «не меньше» */
    const seen=isD(D.skus[a.i][5])?D.skus[a.i][5]:"", from=a.last>seen?a.last:seen;
    a.never=!a.last; a.seen=seen; a.idle = from ? gap(from) : (fullFrom?gap(fullFrom)+1:null); a.idleMin=!from;
    a.own = a.st>0 ? Math.max(0,1-a.cc/a.st) : 1;
    const fresh = !!seen && !sold && gap(seen)<Math.min(30,win||30);
    const nm=P.norms[a.m]||P.norms["Без матрицы"]||[1,0.25]; a.tgt=nm[0]; a.min=nm[1];
    a.status = !(a.q>0) ? (sold?"Нет в наличии":"Нет движения") : !sold ? ((a.m==="NEW"&&!(a.idle>=90))||fresh?"Новинка без продаж":"Без продаж") : a.cov==null ? "Норма" : a.cov<a.min ? "Дефицит" : a.cov>a.tgt*P.K ? "Излишек" : "Норма";
    a.excess = !(a.q>0) ? 0 : !sold ? (fresh?0:a.st) : Math.max(0,a.st-a.tgt*mc);
    a.need = (a.status==="Нет в наличии"||a.status==="Дефицит") ? Math.max(0,a.tgt*mc-a.st) : 0;
    a.carry = a.excess*a.own*P.rate/12;       // комиссионный товар деньги BeeMarket не замораживает
    a.mar = a.rev-a.cogs; a.marP = a.rev>0 ? a.mar/a.rev : null;
    if(!isFinite(a.ucMin)) a.ucMin=null; a.spread = (a.ucMin&&a.ucMax) ? a.ucMax/a.ucMin-1 : null;
    a.ppv = a.ucMin ? Math.max(0,a.st-a.ucMin*a.q) : 0;
    a.onShare = a.st>0 ? a.cOn/a.st : 0;
    L.push(a);
  }
  // ABC by revenue
  const totRev=sum(L,a=>a.rev); let cum=0;
  L.slice().sort((x,y)=>y.rev-x.rev).forEach(a=>{ if(a.rev<=0){a.abc="—";return;} cum+=a.rev; const s=cum/totRev; a.abc = s<=P.abcA+1e-9?"A": s<=P.abcB+1e-9?"B":"C"; });
  const totMar=sum(L,a=>Math.max(0,a.mar||0)); let cumM=0;
  L.slice().sort((x,y)=>(y.mar||0)-(x.mar||0)).forEach(a=>{ if(!(a.rev>0)||!(a.mar>0)){ a.abcM=a.rev>0?"C":"—"; return; } cumM+=a.mar; const s=cumM/totMar; a.abcM = s<=P.abcA+1e-9?"A": s<=P.abcB+1e-9?"B":"C"; });
  // branches
  const BR=new Map();
  const gb = bi => { let b=BR.get(bi); if(!b){ b={name:D.branches[bi],ch:chanOf(bi),rows:0,q:0,st:0,dead:0,old:0,sq:0,rev:0,cogs:0,wcogs:0}; BR.set(bi,b);} return b; };
  const stOf = new Map(L.map(a=>[a.i,a]));
  for(const r of D.stock){ if(!skuOK[r[1]]) continue; if(F.chan && chanOf(r[0])!==F.chan) continue; const b=gb(r[0]); const a=stOf.get(r[1]); b.rows++; b.q+=r[2]; b.st+=r[3];
    if(a && a.status==="Без продаж") b.dead+=r[3]; const m=D.skus[r[1]][4]; if(m.startsWith("EOL")||m==="OLD") b.old+=r[3]; }
  for(const r of fs){ const b=gb(r[1]); b.sq+=r[8]; b.rev+=r[9]; b.cogs+=cogsOf(r); }
  for(const r of counted0){ if((wFrom&&r[0]<wFrom)||!skuOK[r[2]]||(F.chan&&chanOf(r[1])!==F.chan)) continue; gb(r[1]).wcogs+=cogsOf(r); }
  const branches=[...BR.values()].map(b=>Object.assign(b,{cov:b.wcogs>0?b.st/(b.wcogs*m30):null, deadP:b.st>0?b.dead/b.st:null, marP:b.rev>0?1-b.cogs/b.rev:null})).sort((x,y)=>y.st-x.st);
  // sales cuts
  const cut = f => { const m=new Map(); for(const r of fs){ const k=f(r); const o=m.get(k)||{k,q:0,rev:0,cogs:0}; o.q+=r[8]; o.rev+=r[9]; o.cogs+=cogsOf(r); m.set(k,o);} return [...m.values()].map(o=>Object.assign(o,{mar:o.rev-o.cogs,marP:o.rev>0?(o.rev-o.cogs)/o.rev:null,avg:o.q>0?o.rev/o.q:null})).sort((a,b)=>b.rev-a.rev); };
  const byDay=cut(r=>r[0]).filter(x=>x.k).sort((a,b)=>a.k<b.k?-1:1);
  const byPay=cut(r=>payGroup(D.lists.pay[r[4]]));
  const bySrc=cut(r=>D.lists.src[r[5]]||"Прямая продажа");
  const byPt=cut(r=>D.lists.pt[r[6]]||"—");
  const byCh=cut(r=>chanOf(r[1]));
  const byC1=cut(r=>D.lists.c1[r[7]]||"—");
  // totals
  const T={};
  T.zq=0; T.zc=0; for(const r of fs) if(r[9]===0&&r[8]>0){ T.zq+=r[8]; T.zc+=cogsOf(r); } // отданы по цене 0: выручки нет, себестоимость есть
  T.st=sum(L,a=>a.st); T.q=sum(L,a=>a.q); T.cogs=sum(L,a=>a.cogs); T.rev=sum(L,a=>a.rev); T.mar=T.rev-T.cogs; T.sq=sum(L,a=>a.sq);
  T.wcogs=sum(L,a=>a.wcogs); T.cov=T.wcogs>0?T.st/(T.wcogs*m30):null; T.doh=T.wcogs>0?T.st/(T.wcogs/wDays):null; T.turn=T.st>0?T.wcogs*365/wDays/T.st:null;
  T.marP=T.rev>0?T.mar/T.rev:null;
  T.on=sum(L,a=>a.cOn)/(T.st||1);
  const bySt=s=>L.filter(a=>a.status===s);
  T.dead=sum(bySt("Без продаж"),a=>a.st); T.newNo=sum(bySt("Новинка без продаж"),a=>a.st);
  T.excess=sum(L,a=>a.excess); T.carry=sum(L,a=>a.carry); T.need=sum(L,a=>a.need);
  T.oosN=bySt("Нет в наличии").length; T.oosCogs=sum(bySt("Нет в наличии"),a=>a.wcogs); T.defN=bySt("Дефицит").length;
  T.ppv=sum(L,a=>a.ppv); T.lossN=L.filter(a=>a.rev>0&&a.mar<0).length; T.loss=sum(L.filter(a=>a.mar<0&&a.rev>0),a=>a.mar);
  /* убыток двумя способами: по товару в целом (прибыльные продажи прячут убыточные) и по отдельным продажам */
  const LS=fs.filter(r=>r[9]>0&&r[11]&&r[10]<0); T.lossQ=sum(LS,r=>r[8]); T.lossS=sum(LS,r=>r[10]);
  /* сток без продаж по срокам, дней */
  T.idle={}; [30,60,90,180].forEach(d=>{ const x=L.filter(a=>a.q>0&&(a.status==="Без продаж"||a.status==="Новинка без продаж")&&a.idle!=null&&a.idle>=d); T.idle[d]={n:x.length,v:sum(x,a=>a.st),dead:sum(x.filter(a=>a.status==="Без продаж"),a=>a.st)}; });
  T.hist=fullFrom?gap(fullFrom)+1:0;
  T.inst=sum(byPay.filter(p=>p.k.endsWith("nasiya")),p=>p.rev)/(T.rev||1);
  T.onRev=sum(byCh.filter(c=>c.k==="Online"),c=>c.rev)/(T.rev||1);
  T.comm=sum(D.stock.filter(r=>comm.has(r[4])&&skuOK[r[1]]&&(!F.chan||chanOf(r[0])===F.chan)),r=>r[3]);
  T.srcErp=(srcCnt.erp)/(T.rev||1);
  // QC
  const newSt=newStatuses(D);
  const QC=[
    ["Строк в выгрузке остатков", D.meta.stockRows, null],
    ["Строк в выгрузке продаж", D.meta.salesRows, null],
    ["Колонка «Разница» в продажах", D.meta.hasMarCol!==false?"есть":"нет — себестоимость из остатков", D.meta.hasMarCol===false?"warn":"ok"],
    ["Колонка «Источник продажи» (каналы МП и суперапп)", D.meta.hasSrcCol===false?"нет — МП и Хамби не определятся":"есть", D.meta.hasSrcCol===false?"warn":"ok"],
    ["Продажи с суммой 0 — не входят в «Продажи» и «Сегодня», строк", sum(D.sales.filter(r=>r[12]===0),r=>r[8]), null],
    ["Период покрытия и неликвида", custom ? "выбран вручную: "+fmtD(dFrom)+"–"+fmtD(dTo)+", "+days+" дн." : fullFrom&&dFrom!==fullFrom ? "последние "+days+" дн. из "+(Math.round((new Date(dataTo)-new Date(fullFrom))/864e5)+1) : "весь период выгрузки", null],
    ["Выручка с себестоимостью из ERP", fmtP(T.srcErp), T.srcErp>0.99?"ok":"warn"],
    ["Продажи с нераспознанной датой, строк", D.meta.badDates||0, D.meta.badDates?"warn":"ok"],
    ["Отмены и списания — не входят в продажи, шт", sum(D.sales.filter(r=>!stOK[r[3]]),r=>r[8]), null],
    ["Статусы, которых нет в параметрах (считаются продажей)", newSt.length?newSt.map(x=>x.s+" — строк: "+fmtI(x.n)+", "+fmtM(x.v)+" млн").join("; "):"нет", newSt.length?"warn":"ok"],
    ["SKU без Product ESS ID (ключ по названию)", D.skus.filter(s=>s[0].startsWith("N:")).length, null],
    ["SKU со стоком без матрицы", L.filter(a=>a.m==="Без матрицы"&&a.st>0).length, null],
    ["SKU с разбросом себестоимости > 20%", L.filter(a=>a.spread>0.2).length, null],
    ["Продажи ниже себестоимости, шт", T.lossQ, T.lossQ?"warn":"ok"],
    ["Запасная доля себестоимости (если нет ни «Разницы», ни остатка)", fmtP(fb), null]
  ];
  return {L,T,branches,byDay,byPay,bySrc,byPt,byCh,byC1,days,dFrom,dTo,fullFrom,dataTo,custom,defFrom:cut0&&fullFrom&&cut0>fullFrom?cut0:fullFrom,QC,m30,wDays,wFrom,asOf,lossRows:LS,rows:fs,cogsOf,chanOf};
}

window.BM = { brKey, brName, brAll, brMerge, brRows, brView, newBranches, S, DEF, MATRIX, STATUS, ROLES, can, CAT_OTHER, CAT_ALIAS, catOK, catLabel, topCats, normalizeCats, saleFlags, newStatuses, mergeParams, branchInfo, isOnline, BR_TYPES, payNorm, vd, vatRate, vatK, vatF, basisTxt, fileBasis, plans, plansEntered, planUnknown,
  H:{fmtM,fmtI,fmtP,fmt1,fmt2,fmtD,el,$,sum,css,MATRIX,STATUS,payGroup,statusClass,todayISO,toNum,str,normDate},
  parse:{readSheet,detect,buildCompact,validSnapshot,loadXLSX},
  compute };
})();
