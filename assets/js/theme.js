/* BeeMarket Stock Monitor — темы оформления.
   Подключается в <head> без defer: тема ставится до первой отрисовки, без «мигания».
   Выбор хранится в этом браузере (localStorage «bm-theme»); без выбора — как в системе. */
(function(){
"use strict";
/* защита от встраивания сайта в чужую страницу (clickjacking): GitHub Pages не позволяет задать заголовок
   frame-ancestors, поэтому внутри чужого фрейма страница прячется и пытается открыться в полном окне */
if(window.top!==window.self){
  document.documentElement.style.display="none";
  try{ window.top.location.replace(window.location.href); }catch(e){}
  return;
}
var KEY="bm-theme";
var THEMES=[
  {id:"auto",    name:"Как в системе", note:"светлая или тёмная — как в Windows и Chrome", sw:null},
  {id:"light",   name:"Светлая",       note:"тёплая бумага, янтарный акцент",               sw:["#f6f5f1","#ffffff","#17181b","#f2b705"], bar:"#f6f5f1"},
  {id:"cloud",   name:"Облако",        note:"холодная светлая, синий акцент",               sw:["#edf1f7","#ffffff","#0f1b2d","#4458d6"], bar:"#edf1f7"},
  {id:"bee",     name:"Пчела",         note:"жёлтая шапка, чёрный текст",                   sw:["#ffd200","#ffffff","#1a1a1a","#1a1a1a"], bar:"#ffd200"},
  {id:"dark",    name:"Графит",        note:"тёмная, мягкий контраст для вечера",           sw:["#111214","#1a1b1f","#ecebe6","#f5c22e"], bar:"#111214"},
  {id:"midnight",name:"Полночь",       note:"тёмно-синяя, бирюзовый акцент",                sw:["#0b1220","#131c2f","#e6ecf6","#3ccbd9"], bar:"#0b1220"}
];
var ids=THEMES.map(function(t){ return t.id; });
function saved(){ try{ var v=localStorage.getItem(KEY); return ids.indexOf(v)>0 ? v : "auto"; }catch(e){ return "auto"; } }
function apply(id){
  var root=document.documentElement;
  if(id==="auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme",id);
  /* цвет панели браузера на телефоне */
  var t=THEMES.filter(function(x){ return x.id===id; })[0], metas=document.querySelectorAll('meta[name="theme-color"]');
  for(var i=0;i<metas.length;i++){
    var m=metas[i]; if(!m.hasAttribute("data-def")) m.setAttribute("data-def",m.getAttribute("content"));
    m.setAttribute("content", t&&t.bar ? t.bar : m.getAttribute("data-def"));
  }
}
apply(saved());

function build(){
  var btn=document.getElementById("btnTheme"), menu=document.getElementById("themeMenu");
  if(!btn||!menu) return;
  var cur=saved();
  menu.textContent="";
  var title=document.createElement("div"); title.className="tm-title"; title.textContent="Тема оформления"; menu.appendChild(title);
  THEMES.forEach(function(t){
    var b=document.createElement("button"); b.type="button"; b.className="tm-item"; b.setAttribute("role","menuitemradio"); b.setAttribute("aria-checked",String(t.id===cur)); b.dataset.theme=t.id;
    var sw=document.createElement("span"); sw.className="tm-sw"; sw.setAttribute("aria-hidden","true");
    if(t.sw){ sw.style.background=t.sw[0]; var p=document.createElement("i"); p.style.background=t.sw[1]; p.style.gridColumn="2"; p.style.margin="5px 5px 5px 0"; p.style.borderRadius="4px"; sw.appendChild(document.createElement("i")); sw.appendChild(p);
      var tx=document.createElement("i"); tx.className="txt"; tx.style.background=t.sw[2]; sw.appendChild(tx);
      var ac=document.createElement("i"); ac.className="acc"; ac.style.background=t.sw[3]; sw.appendChild(ac); }
    else { sw.style.background="linear-gradient(135deg,#f6f5f1 50%,#111214 50%)"; }
    var txt=document.createElement("span"); var nb=document.createElement("b"); nb.textContent=t.name; var ns=document.createElement("small"); ns.textContent=t.note; txt.appendChild(nb); txt.appendChild(ns);
    var ck=document.createElement("span"); ck.className="tm-check"; ck.textContent="✓"; ck.setAttribute("aria-hidden","true");
    b.appendChild(sw); b.appendChild(txt); b.appendChild(ck);
    b.addEventListener("click",function(){
      try{ if(t.id==="auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY,t.id); }catch(e){}
      apply(t.id); build(); close(); btn.focus();
    });
    menu.appendChild(b);
  });
}
function open(){ var btn=document.getElementById("btnTheme"), menu=document.getElementById("themeMenu"); build(); menu.hidden=false; btn.setAttribute("aria-expanded","true");
  var c=menu.querySelector('[aria-checked="true"]')||menu.querySelector(".tm-item"); if(c) c.focus(); }
function close(){ var btn=document.getElementById("btnTheme"), menu=document.getElementById("themeMenu"); if(!menu||menu.hidden) return; menu.hidden=true; btn.setAttribute("aria-expanded","false"); }
document.addEventListener("DOMContentLoaded",function(){
  var btn=document.getElementById("btnTheme"), menu=document.getElementById("themeMenu"); if(!btn||!menu) return;
  btn.addEventListener("click",function(e){ e.stopPropagation(); if(menu.hidden) open(); else close(); });
  document.addEventListener("click",function(e){ if(!menu.hidden&&!menu.contains(e.target)) close(); });
  document.addEventListener("keydown",function(e){
    if(menu.hidden) return;
    if(e.key==="Escape"){ close(); btn.focus(); return; }
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){ var items=[].slice.call(menu.querySelectorAll(".tm-item")), i=items.indexOf(document.activeElement);
      e.preventDefault(); items[(i+(e.key==="ArrowDown"?1:-1)+items.length)%items.length].focus(); }
  });
});
/* тема поменялась в другой вкладке */
window.addEventListener("storage",function(e){ if(e.key===KEY) apply(saved()); });
window.BMTheme={list:THEMES,apply:apply,current:saved};
})();
