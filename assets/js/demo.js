/* BeeMarket Stock Monitor — демо-данные: все модели, филиалы, продавцы, суммы, ставки, планы и расходы вымышленные.
   Открываются кнопкой в «Настройках» (локальный режим) или ссылкой с ?demo в адресе, вход не нужен. Ничего не сохраняется. */
(function(){
"use strict";
const BM=window.BM, S=BM.S, {todayISO}=BM.H, DAY=864e5, iso=t=>new Date(t).toISOString().slice(0,10);
function rng(seed){ return ()=>{ seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
/* категория: вид в названии, себестоимость с НДС (от, до), наценка, доля спроса */
const CATS=[["Смартфоны","Телефоны","Демо-фон",1.6e6,14e6,.075,30],["Планшеты","Телефоны","Демо-планшет",2e6,8e6,.08,5],["Ноутбуки","Компьютеры","Демо-ноутбук",5e6,16e6,.07,4],["Телевизоры","ТВ","Демо-экран",2.4e6,9e6,.09,4],["Смарт-часы и браслеты","Гаджеты","Демо-часы",3e5,3.2e6,.16,7],["Наушники","Аксессуары","Демо-наушники",1.2e5,1.9e6,.2,9],["Чехлы","Аксессуары","Демо-чехол",3e4,1.6e5,.45,10],["Кабели и зарядные устройства","Аксессуары","Демо-зарядка",4e4,2.6e5,.35,9]];
const BRANDS=["Apple","Samsung","Honor","Xiaomi","Redmi","POCO","ZTE"], COLOR=["чёрный","белый","синий","зелёный","серый"], MAT=["NEW","Active","Active","Active","Active","EOL_Active","EOL_Clearance","OLD"];
/* филиал: доля спроса, город */
const BR=[["Онлайн склад (ГО)",26,"Демо-город 1"],["Uzum FBS/DBS",15,"Демо-город 1"],["Uzum FBO",7,"Демо-город 1"],["Магазин Север",11,"Демо-город 1"],["Магазин Центр",10,"Демо-город 1"],["Магазин Юг",8,"Демо-город 2"],["Магазин Восток",7,"Демо-город 2"],["Магазин Парк",5,"Демо-город 3"],["Магазин Река",4,"Демо-город 3"],["Магазин Рынок",4,"Демо-город 4"],["Магазин Запад",3,"Демо-город 4"]];
const wpick=(R,a,w)=>{ let s=0; for(const x of a) s+=w(x); let r=R()*s; for(const x of a){ r-=w(x); if(r<=0) return x; } return a[a.length-1]; };

function sheets(){
  const R=rng(20261119), pick=a=>a[Math.floor(R()*a.length)], end=Date.parse(todayISO()+"T00:00:00Z")-DAY, y=+iso(end).slice(0,4), from=Date.UTC(y-1,0,3), days=Math.round((end-from)/DAY)+1;
  const skus=[]; CATS.forEach(([c,c1,kind,lo,hi,mk,w])=>{ const n=c==="Смартфоны"?46:c==="Чехлы"||c==="Кабели и зарядные устройства"?12:9; for(let i=0;i<n;i++){ const b=c==="Чехлы"||c.startsWith("Кабели")?pick(["Borofone","Baseus"]):pick(BRANDS), g=2+Math.floor(R()*8), k=lo*Math.pow(hi/lo,R()), m=pick(MAT);
    skus.push({ess:String(900000+skus.length),name:b+" "+kind+" "+g+(R()<.3?" Pro":"")+", "+(c==="Смартфоны"||c==="Планшеты"?pick(["128","256","512"])+" ГБ, ":"")+pick(COLOR)+" ("+String(i+1).padStart(2,"0")+")",b,c,c1,m,cost:Math.round(k/1e4)*1e4,mk,w:w/n*(.15+R()*R()*3)*(m==="OLD"?.15:m==="EOL_Clearance"?.4:1),prov:R()<.1?"commission":"fix",
      // новинки появились недавно, выводимые модели почти перестали продаваться
      a:m==="NEW"?days-15-Math.floor(R()*60):R()<.35?Math.floor(days*.5*R()):0,z:m==="OLD"&&R()<.7?days-40-Math.floor(R()*170):days}); } });
  const live=[]; const H=["Дата выдачи","Название продукта","Название филиала","ESS_ID","Сумма","Тип оплаты","Статус заказа","Категория","Бренд","Тип провайдера","Матрица","Разница","Источник продажи","Категория 1 уровня","Номер заказа / номер чека","Менеджер","Ссылка на фискальный чек","Город"], sa=[], sold=new Map();
  let no=100000; const phones=skus.filter(s=>s.c==="Смартфоны"), acc=skus.filter(s=>s.c1==="Аксессуары");
  for(let d=0;d<days;d++){
    const t=from+d*DAY, day=iso(t), wd=new Date(t).getUTCDay(), mo=+day.slice(5,7), k=(1+.28*(d/365))*(wd===0?.75:wd===6?1.15:1)*(mo===11||mo===12?1.25:mo===1?.8:1)*(.75+R()*.5), n=Math.round(17*k);
    for(let i=0;i<n;i++){
      const br=wpick(R,BR,x=>x[1]), mp=br[0].startsWith("Uzum"), online=br[0].startsWith("Онлайн"), on=s=>d>=s.a&&d<=s.z?s.w:0, s=wpick(R,skus,on), items=[s], ord=String(++no);
      if(s.c==="Смартфоны"&&!mp&&R()<.13) items.push(wpick(R,acc,on)); else if(!mp&&R()<.07) items.push(wpick(R,skus,on));
      const bulk=online&&R()<.012; if(bulk){ const q=5+Math.floor(R()*20); for(let j=0;j<q;j++) items.push(s); }
      const src=mp?"uzum_market":online&&R()<.45?"hambi_app":"", pay=bulk?"Перечислением через банк":mp?"Перечислением через банк":src?"Оплата онлайн через Beepul":wpick(R,[["Наличными",26],["Картой",30],["Alif nasiya (12 мес., 38%)",16],["Alif nasiya (6 мес., 25%)",8],["TBC nasiya (12 мес., 39%)",9],["Оплата онлайн через Beepul",11]],x=>x[1])[0];
      const st=R()<.03?"canceled":t>end-3*DAY&&R()<.2?"placed":"done", kassa=pay==="Наличными"||pay==="Картой", chk=!kassa||st!=="done"||R()>.012, sel="Продавец "+br[0].replace("Магазин ","").replace(/ .*/,"")+" "+(1+Math.floor(R()*3));
      for(const x of items){ const pr=Math.round(x.cost*(1+x.mk*(bulk?.4:mp?1.5:1)*(.55+R()*.9)-(R()<.05?.11:0))/1e3)*1e3; sa.push([day,x.name,br[0],x.ess,pr,pay,st,x.c,x.b,x.prov,x.m,pr-x.cost,src,x.c1,ord,mp||online?"":sel,chk&&kassa?"есть":"",br[2]]); if(st!=="canceled"&&d>=days-30) sold.set(x.ess,(sold.get(x.ess)||0)+1); } } }
  /* страница «Офлайн»: «Головной» с редкими крупными покупками и магазин, который перестал продавать. Свой генератор: остальные продажи не сдвигаются */
  { const Q=rng(41), dear=phones.filter(s=>s.cost>7e6), one=a=>a[Math.floor(Q()*a.length)]; for(let d=Math.max(0,days-200);d<days;d++){ if(Q()>(d>days-30?.62:.3)) continue; const day=iso(from+d*DAY), s=one(dear), q=Q()<.12?5+Math.floor(Q()*5):1+Math.floor(Q()*2), ord=String(++no), pay=one(["Наличными","Картой","Alif nasiya (12 мес., 38%)"]);
      for(let j=0;j<q;j++){ const pr=Math.round(s.cost*(1+s.mk*(.3+Q()*.5))/1e3)*1e3; sa.push([day,s.name,"Головной",s.ess,pr,pay,"done",s.c,s.b,s.prov,s.m,pr-s.cost,"",s.c1,ord,"Продавец Головной 1","есть","Демо-город 1"]); } } }
  { const cut=iso(end-18*DAY); for(let i=sa.length-1;i>=0;i--) if(sa[i][2]==="Магазин Запад"&&sa[i][0]>cut) sa.splice(i,1); }
  sa.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  // остатки: у ходовых товаров на 0–2 месяца продаж, у старых — залежи
  const stR=[]; skus.forEach((s,i)=>{ const q30=sold.get(s.ess)||0, cov=i%9===0?0:i%7===0?.15:.4+R()*1.9; let q=Math.round(q30*cov); if(s.m==="OLD"||s.m==="EOL_Clearance") q=3+Math.floor(R()*9); else if(!q30&&R()<.6) q=1+Math.floor(R()*5); const by=new Map(); for(let j=0;j<q;j++){ const b=wpick(R,BR,x=>x[1])[0]; by.set(b,(by.get(b)||0)+1); } by.forEach((n,b)=>stR.push([s.name,s.c,n,s.b,b,s.ess,s.prov,Math.round(s.cost*(R()<.08?1.06:1)*n),s.m])); });
  return {st:{head:["Название товара","Категория","Остаток","Бренд","Филиал","Product ESS ID","Тип провайдера","Цена","Матрица"],rows:stR},sa:{head:H,rows:sa}};
}

/* планы, ставки, расходы, решения и дополнительные данные к демо-продажам */
function extras(D){
  const R=rng(7), ok=BM.saleFlags(D), end=D.sales.reduce((m,r)=>r[0]>m?r[0]:m,""), ym=end.slice(0,7), y=+ym.slice(0,4), rev=new Map(), brv=new Map(), sku=new Map(), back=m=>(+m.slice(0,4)-1)+m.slice(4), pad=n=>String(n).padStart(2,"0");
  D.sales.forEach(r=>{ if(!ok[r[3]]) return; const m=r[0].slice(0,7), b=D.branches[r[1]]; rev.set(m,(rev.get(m)||0)+r[9]); const k=m+"|"+b; brv.set(k,(brv.get(k)||0)+r[9]); if(r[0]>=iso(Date.parse(end)-29*DAY)) sku.set(r[2],(sku.get(r[2])||0)+r[9]); });
  const months=[...rev.keys()].sort(), rnd=v=>Math.round(v/5e7)*5e7, salesPlans={};
  months.filter(m=>m.slice(0,4)===String(y)).forEach(m=>{ const base=(rev.get(back(m))||rev.get(m))*1.24, o={total:rnd(base)}; if(m===ym){ o.branches={}; D.branches.forEach(b=>{ const v=brv.get(back(m)+"|"+b); if(v) o.branches[b]=Math.round(v*1.24/1e7)*1e7; }); } salesPlans[m]=o; });
  const f=(t,k,p,b)=>({t,k,cats:[],p,u:0,v:"in",b:b||"gross",from:(y-1)+"-01-01",note:"выдуманная ставка для демо"});
  const params=Object.assign(JSON.parse(JSON.stringify(BM.DEF)),{salesPlans,fees:[f("src","uzum_market",.05),f("src","hambi_app",.02),f("pay","alif",.04),f("pay","tbc",.04),f("pay","online",.01),f("pay","card",.01),f("pay","mixed",.01),f("pay","corp",.01),f("pay","cash",0),f("pay","transfer",0),f("pay","receipt",0)],salesNotes:{},brNames:[]});
  params.vat.plans="gross"; params.vat.costs="net"; params.purchase={lead:{Apple:14,Samsung:10},moq:{},transit:{},coef:{all:0,cat:{},brand:{}},budget:0};
  const costs=[]; months.slice(-6).forEach(m=>D.branches.forEach(b=>{ if(/^Магазин/.test(b)) costs.push({month:m,branch:b,fixed:Math.round((5e6+R()*8e6)/1e5)*1e5}); else if(/^Онлайн/.test(b)) costs.push({month:m,branch:b,fixed:1.5e7}); }));
  const items={}; months.slice(-6).forEach(m=>{ const v=(rev.get(m)||0)/1.12; items[m]=[["out","ФОТ офиса",3e7,""],["out","Аренда офиса",8e6,""],["out","Маркетинг",Math.round(v*.006/1e5)*1e5,""],["out","Логистика и доставка",Math.round(v*.004/1e5)*1e5,""],["in","Бонусы и компенсации поставщиков",Math.round(v*.008/1e5)*1e5,"Samsung"],["in","Бонусы и компенсации поставщиков",Math.round(v*.005/1e5)*1e5,"Honor"]]; });
  const at=new Date().toISOString(), doc=data=>({data,at,by:"Демо"}), prevM=months[months.length-2]||ym;
  /* Оила: 12 точек, у каждой свой темп; последние 40 дней одни растут, другие проседают */
  const oB=[["Точка Север",9,1.35],["Точка Юг",7,.55],["Точка Центр",12,.7],["Точка Запад",6,1.05],["Точка Восток",5,.6],["Точка Парк",4,1.5],["Точка Вокзал",4,.95],["Точка Базар",8,.8],["Точка Площадь",3,1.6],["Точка Озеро",3,.4],["Точка Мост",2,1.2],["Точка Сад",2,0]], oT=["Демо-тариф 3","Демо-тариф 5","Демо-тариф 7"], oM=["Демо-фон А","Демо-фон Б","Демо-фон В"], oS=["ERP","Приложение","Оператор"], od={}, day0=iso(Date.parse(end)-150*DAY);
  for(let d=150;d>=0;d--){ const day=iso(Date.parse(end)-d*DAY), wd=new Date(day+"T00:00:00Z").getUTCDay(), g=new Map(); oB.forEach((b,bi)=>{ const n=Math.round(b[1]*(d<20?b[2]:1)*(wd===0?.6:1)*(.6+R()*.8)); for(let q=0;q<n;q++){ const x=R(), t=x<.5?0:x<.82?1:2, m=R()<.6?0:R()<.7?1:2, k=[bi,t,m,R()<.5?0:R()<.6?1:2].join("|"); g.set(k,(g.get(k)||0)+1); } }); od[day]=[...g].map(([k,q])=>[...k.split("|").map(Number),q,q*1.65e6]); }
  const oila={v:2,l:{b:oB.map(b=>b[0]),r:oB.map((b,i)=>"Демо-регион "+(1+i%4)),t:oT,m:oM,o:oS},days:od,cov:[[day0,end]]};
  /* реальная маржа: последние 40 дней продаж с выдуманными сертификатами и компенсациями */
  const cl={b:D.branches.slice(),n:D.skus.map(x=>x[1]),br:[...new Set(D.skus.map(x=>x[2]))],c:[...new Set(D.skus.map(x=>x[3]))],k:["","Серт 2 млн","SPOT","Honor","не SEUZ","SPOT сверх лимита","цена сайта ниже закупа","EOL, согласовано с финансами","Asbis Жума"]}, cd={}, c0=iso(Date.parse(end)-39*DAY), Q=rng(19);
  D.sales.forEach(r=>{ if(r[0]<c0||!ok[r[3]]||!(r[9]>0)) return; const x=D.skus[r[2]], q=r[8]||1; for(let i=0;i<q;i++){ const amt=r[9]/q, fr=r[10]/q; let ct=0, cp=0, wt=0, k=0; if(fr<0||Q()<.06){ const z=Q(); if(z<.3){ k=1; ct=Math.min(2e6,Math.round(Math.abs(fr)+2e5)); } else if(x[2]==="Samsung"){ if(z<.75){ k=2; cp=3e5; } else k=z<.88?4:5; } else if(x[2]==="Honor"){ k=3; cp=3e5; } else if(x[2]==="Apple"&&z<.7){ k=8; wt=Math.round(Math.abs(fr)*1.4); } else if(fr<0) k=z<.8?6:7; }
    (cd[r[0]]=cd[r[0]]||[]).push([+r[15]||0,r[1],r[2],cl.br.indexOf(x[2]),cl.c.indexOf(x[3]),k,Math.round(amt),Math.round(fr),ct,cp,0,/uzum/i.test(D.branches[r[1]])&&fr>amt*.04?-Math.round(amt*.03):0,wt]); } });
  const comp={v:1,l:cl,days:cd,cov:[[c0,end]]};
  const L=(k,ok,n,v,dn,dv)=>({k,at,by:"Демо",from:prevM+"-01",to:end,ok,erpN:n,erpV:v,extN:n+dn,extV:v+dv,bad:ok?0:Math.max(1,Math.abs(dn))});
  const top=[...sku].sort((a,b)=>b[1]-a[1]).slice(0,14).map(x=>x[0]), prices=[]; top.forEach(i=>{ const s=D.skus[i], q=D.sales.filter(r=>r[2]===i&&ok[r[3]]).slice(-30), p=q.reduce((a,r)=>a+r[9],0)/(q.reduce((a,r)=>a+r[8],0)||1); ["Конкурент А","Конкурент Б"].forEach(c=>prices.push([s[0],end,c,Math.round(p*(.94+R()*.13)/1e3)*1e3])); });
  const traffic={}; [prevM,ym].forEach(m=>{ traffic[m]={}; D.branches.forEach(b=>{ if(!/^Магазин/.test(b)) return; const v=brv.get(m+"|"+b)||0; traffic[m][b]=Math.round(v/3e6*(9+R()*10)); }); });
  const dead=new Map(); D.stock.forEach(r=>{ if(!sku.has(r[1])) dead.set(r[1],(dead.get(r[1])||0)+r[3]); }); const dl=[...dead].sort((a,b)=>b[1]-a[1]).slice(2,8).map(x=>x[0]), now=Date.now(), W=["Ответственный 1","Ответственный 2","Ответственный 3"];
  const act=(i,n,dec,due,cm,ago)=>({id:100-n,created_at:new Date(now-ago*DAY).toISOString(),created_by:"Демо",sku:D.skus[i][0],sku_name:D.skus[i][1],brand:D.skus[i][2],cat:D.skus[i][3],decision:dec,comment:cm,due:due==null?null:iso(now+due*DAY),owner:W[n%3]});
  const actions=dl.length>4?[act(dl[0],0,"markdown",5,"Скидка 10% до конца месяца",1),act(dl[1],1,"move",2,"В «Магазин Центр»",2),act(dl[2],2,"return",-3,"Письмо поставщику отправлено",9),act(dl[3],3,"promo",8,"",3),act(dl[4],4,"done",0,"Продали 4 из 5 шт",4)]:[];
  return {params,costs,actions,docs:{company:doc({comp,months:items,terms:{alif:3,tbc:5,uzum:14,yandex:14,online:2,card:2,transfer:10,supplier:30,brand:{Apple:14}}}),oila:doc(oila),checks:doc({log:[L("alif",true,214,9.1e8,0,0),L("tbc",true,83,3.6e8,0,0),L("gni",false,402,1.4e9,2,3.4e6)]}),traffic:doc(traffic),prices:doc(prices)}};
}
BM.demo={sheets,extras};
})();
