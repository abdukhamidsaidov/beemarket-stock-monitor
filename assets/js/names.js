/* BeeMarket Stock Monitor — «Настройки» → «Названия филиалов»: старое название из ERP → название как в 1С.
   Список хранится в параметрах (brNames: [[старое, как в 1С, регион]]) и применяется при показе: снимок остаётся с названиями ERP,
   поэтому правку списка всегда можно отменить. В коде списка нет: репозиторий открытый. Само правило — brName и brView в core.js */
(function(){
"use strict";
const BM=window.BM, S=BM.S, UI=BM.UI, {el,$,fmtM,fmtI,fmtD}=BM.H, K=BM.brKey, clean=s=>String(s==null?"":s).trim().replace(/\s+/g," ");
let draft=null, msg=null, open=false;
const REG={"tashkent":"Ташкентский регион","andijan":"Андижанский регион","fergana":"Ферганский регион","kokand":"Кокандский регион","namangan":"Наманганский регион","bukhara":"Бухарский регион","navoi":"Навоийский регион","samarkand":"Самаркандский регион","jizzakh":"Джизакский регион","syrdarya":"Сырдарьинский регион","surkhandarya":"Сурхандарьинский регион","kashkadarya":"Кашкадарьинский регион","khorezm":"Хорезмский регион","republic of karakalpakstan":"Каракалпакстан"};
const region=v=>{ const s=clean(v); if(!s||s[0]==="#") return ""; const k=s.toLowerCase().replace(/_uz$/,"").replace(/ region$/,""); return REG[k]||s; };
/* файл: колонки «Наш филиал» (старое), «Филиал 1C» (новое), «ESS Region» — как в списке BeeMarket, или как в выгрузке этой же страницы */
function parse(aoa){
  const t=r=>(r||[]).map(c=>clean(c).toLowerCase()), hi=aoa.findIndex(r=>{ const h=t(r); return h.some(c=>/1[cс]/.test(c))&&h.some(c=>/наш филиал|стар/.test(c)); }); if(hi<0) throw new Error("нужны колонки «Наш филиал» (старое название) и «Филиал 1С» (новое)");
  const h=t(aoa[hi]), io=h.findIndex(c=>/наш филиал|стар/.test(c)), iN=h.findIndex(c=>/1[cс]/.test(c)), ir=h.findIndex(c=>/region|регион/.test(c)), out=[];
  aoa.slice(hi+1).forEach(r=>{ const o=clean((r||[])[io]), n=clean((r||[])[iN]); if(!o&&!n) return; out.push([o||n,n||o,ir>=0?region(r[ir]):""]); });
  if(!out.length) throw new Error("в файле нет строк с названиями"); return out;
}
/* одно старое название не может вести к двум точкам; одинаковые строки складываются */
function check(L){
  const m=new Map(), bad=[]; L.forEach(r=>{ const o=clean(r[0]), n=clean(r[1]); if(!o||!n) return; const p=m.get(K(o)); if(p&&K(p[1])!==K(n)){ bad.push("«"+o+"» указано и как «"+p[1]+"», и как «"+n+"»"); return; } if(!p) m.set(K(o),[o,n,clean(r[2])]); else if(!p[2]) p[2]=clean(r[2]); });
  const out=[...m.values()], to=new Map(out.map(r=>[K(r[0]),K(r[1])])); out.forEach(r=>{ let k=K(r[0]); for(let i=0;to.has(k)&&to.get(k)!==k;i++){ if(i>10){ bad.push("«"+r[0]+"» и «"+r[1]+"» ссылаются друг на друга"); break; } k=to.get(k); } });
  return {out,bad:[...new Set(bad)]};
}
async function save(L,btn){
  const c=check(L); if(c.bad.length){ msg=["err","Не сохранено: "+c.bad.slice(0,3).join("; ")+". Оставьте одно название."]; draft=L; return draw(); }
  S.params=Object.assign({},S.params,{brNames:c.out}); const ok=await UI.saveParams(btn); draft=null; open=true; msg=ok?["ok","Названия сохранены: "+c.out.length+". Сайт уже считает по ним."]:["warn","Применено только на этом экране до перезагрузки страницы."];
  BM.mgmt.resetCosts(); if(BM.data) BM.data.resetCosts(); BM.app.afterData();
}
const cur=()=>draft||(S.params.brNames||[]).map(r=>r.slice());
function card(){ const w=el("details",{class:"card br-names",id:"brNames"}); w.open=open||!!draft||!!msg; w.addEventListener("toggle",()=>{ open=w.open; }); fill(w); return w; }
function draw(){ const w=$("brNames"); if(w){ w.open=true; fill(w); } }
function fill(w){
  w.textContent=""; const L=cur(), un=BM.newBranches(), can=BM.can("params");
  const sm=el("summary",{text:"Названия филиалов: старые и как в 1С"}); if(un.length) sm.append(el("span",{class:"tag warn",text:"не узнал: "+un.length})); w.append(sm);
  w.append(el("p",{class:"note",text:"Точка под старым и новым названием считается одной, на всех страницах и за все годы. Регистр и лишние пробелы не важны. Загруженные данные не меняются: исправите список, и сайт сразу пересчитает."}));
  if(msg){ w.append(el("div",{class:"msg "+msg[0]+" mg-alert",role:"status",text:msg[1]})); msg=null; }
  if(!L.length) w.append(el("p",{class:"small muted",text:"Списка пока нет, поэтому каждое название считается отдельной точкой. Загрузите файл с колонками «Наш филиал», «Филиал 1С» и «ESS Region»."}));
  const row=(tds)=>{ const tr=el("tr"); tds.forEach(x=>{ const td=el("td",{class:"l"}); td.append(x); tr.append(td); }); return tr; }, tab=H=>{ const b=el("div",{class:"tablebox"}), t=el("table",{class:"plan"}), h=el("tr"), th=el("thead"), tb=el("tbody"); H.forEach(x=>h.append(el("th",{class:"l",text:x}))); th.append(h); t.append(th,tb); b.append(t); return [b,tb]; };
  const names=[...new Map(L.map(r=>[K(r[1]),clean(r[1])])).values()].filter(Boolean).sort((a,b)=>a.localeCompare(b,"ru"));
  if(un.length&&can){ const [b,tb]=tab(["Нет в списке","Это","Продажи"]);
    un.forEach(u=>{ const s=el("select",{"aria-label":"Чему соответствует "+u.b}); s.append(el("option",{value:"",text:"выберите"}),el("option",{value:"=",text:"отдельная точка"})); names.forEach(n=>s.append(el("option",{value:n,text:n})));
      s.onchange=()=>{ if(!s.value) return; draft=L; draft.push([u.b,s.value==="="?u.b:s.value,""]); msg=["info","«"+u.b+"» → «"+(s.value==="="?u.b:s.value)+"». Нажмите «Сохранить названия»."]; draw(); }; if((draft||[]).some(r=>K(r[0])===K(u.b))) return;
      tb.append(row([el("b",{text:u.b}),s,el("span",{text:u.v>0?fmtM(u.v)+" млн, "+fmtD(u.d0)+"–"+fmtD(u.d1):"только остатки"})])); }); if(tb.children.length) w.append(b); }
  if(L.length){ const [b,tb]=tab(["Старое название","Название в 1С","Регион",""]), same=r=>K(r[0])===K(r[1])&&!r.isNew, put=(r,to)=>{ const mk=(j,l)=>{ const i=el("input",{type:"text",maxlength:"200","aria-label":l,value:r[j]||""}); i.disabled=!can; i.onchange=()=>{ draft=L; r[j]=clean(i.value); }; return i; }, x=el("button",{type:"button",class:"linkbtn",text:"Убрать"}); x.hidden=!can; x.onclick=()=>{ draft=L.filter(q=>q!==r); draw(); }; to.append(row([mk(0,"Старое название"),mk(1,"Название в 1С"),mk(2,"Регион"),x])); };
    const A=L.filter(r=>!same(r)).sort((x,y)=>(y.isNew?1:0)-(x.isNew?1:0)||String(x[1]).localeCompare(String(y[1]),"ru")), Z=L.filter(same); A.forEach(r=>put(r,tb)); if(A.length) w.append(b);
    if(Z.length){ const d=el("details",{class:"br-same"}), [b2,t2]=tab(["Название в ERP","Название в 1С","Регион",""]); d.append(el("summary",{text:"Названия не менялись: "+Z.length})); Z.forEach(r=>put(r,t2)); d.append(b2); w.append(d); } }
  if(!can) return;
  const bar=el("div",{class:"toolbar mt12"}), sv=el("button",{type:"button",class:"btn",text:"Сохранить названия"}), ad=el("button",{type:"button",class:"btn ghost",text:"Добавить строку"}), fi=el("input",{type:"file",id:"brFile",accept:".xlsx,.xls,.csv,.txt",class:"sr-only"}), fl=el("label",{class:"btn ghost",for:"brFile",text:"Загрузить список (Excel)"}), dl=el("button",{type:"button",class:"btn ghost",text:"Скачать список (Excel)"});
  sv.onclick=async()=>{ sv.disabled=true; await save(cur(),sv); sv.disabled=false; };
  ad.onclick=()=>{ draft=L; const r=["","",""]; r.isNew=1; draft.push(r); draw(); const i=document.querySelector("#brNames tbody input[value='']"); if(i) i.focus(); };
  fi.onchange=async()=>{ const f=fi.files[0]; fi.value=""; if(!f) return; try{ const X=await BM.parse.loadXLSX(), txt=/\.(txt|csv)$/i.test(f.name), wb=txt?X.read(await f.text(),{type:"string",raw:true}):X.read(await f.arrayBuffer(),{type:"array"}); draft=parse(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:null})); const c=check(draft); msg=c.bad.length?["err","В файле есть противоречия: "+c.bad.slice(0,3).join("; ")+"."]:["info","Прочитано названий: "+c.out.length+", из них изменились: "+c.out.filter(r=>K(r[0])!==K(r[1])).length+". Проверьте и нажмите «Сохранить названия»."]; }catch(e){ msg=["err","Не удалось прочитать список: "+(e&&e.message||e)]; } draw(); };
  dl.onclick=async()=>{ const X=await BM.parse.loadXLSX(), wb=X.utils.book_new(), ws=X.utils.aoa_to_sheet([["Наш филиал","Филиал 1С","ESS Region"],...cur().map(r=>[r[0],r[1],r[2]||""])]); ws["!cols"]=[{wch:30},{wch:30},{wch:26}]; X.utils.book_append_sheet(wb,ws,"Филиалы"); X.writeFile(wb,"beemarket-filialy.xlsx"); };
  bar.append(sv,ad,fi,fl,dl); w.append(bar);
}
BM.names={card,parse,check,region,openCard:()=>{ open=true; }};
})();
