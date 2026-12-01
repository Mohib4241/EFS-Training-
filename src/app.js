import {hardServices} from './content.js';
import {hardList,hardModules} from './hard-content.js';
import {vacuumModules} from './soft-content.js';
import {showScrubber} from './screens/scrubber-screen.js';
import {neighbourMachine} from './screens/machine-order.js';
import {mountGuidance} from './guidance.js';
import {initLook} from './look/look.js';
import {stopHands} from './look/hand-lazy.js';
import {loadModule,createLabLoader} from './screens/load.js';
import {createVacuumScreen} from './screens/vacuum-screen.js';
initLook();
// Registering a (do-nothing) service worker is what lets the browser offer "Install app".
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
const $=id=>document.getElementById(id),guidance=mountGuidance($('machine-guidance'));let hardLab,scrubber,page='home',navToken=0;
const loadLab=createLabLoader(()=>navToken);
const intents=[['[data-vacuum],#home-machine,#home-lab,#home-cleaning,[data-soft-entry="junior-429"]','viewer'],['[data-page="scrubber"],[data-soft-entry="hyper-2000b"]','scrubber'],['[data-hard-module],[data-home-hard],[data-page="catalogue"],[data-page="hard-checklist"]','hardLab'],['[data-step="maintenance"],#home-maintenance,#home-practice','maintenance3d']];
// Start downloading a page's code as soon as the pointer, focus or finger heads for its link.
function warm(event){const target=event.target.closest?.('button,a');if(!target||navigator.connection?.saveData)return;for(const [selector,name] of intents)if(target.matches(selector)){loadModule(name).catch(()=>{});return;}}
document.addEventListener('pointerover',warm,{passive:true});document.addEventListener('focusin',warm);document.addEventListener('touchstart',warm,{passive:true});
function enterHardLab(id,view,token,list){
 if(hardLab){hardLab.show(id,view,list);return;}
 loadLab('hardLab',$('hard-lab'),'equipment lab',token).then(module=>{if(!module)return;if(!hardLab)hardLab=module.mountHardLab($('hard-lab'),{guidance,onMachine:goMachine,onNavigate:(next,mode='explore')=>showPage('hardlab',[next,mode])});hardLab.show(id,view,list);});
}
function enterScrubber(view,token){
 loadLab('scrubber',$('scrubber-lab'),'equipment lab',token).then(module=>{
  if(module)scrubber=showScrubber(module,scrubber,$('scrubber-lab'),view,{guidance,onMachine:goMachine,onNavigate:next=>showPage('scrubber',[next])});
 });
}
function goMachine(direction){
 const route=readRoute(),next=neighbourMachine(route.page,route.path[0],direction);
 showPage(next[0],next[1]?[next[1]]:[]);
}
const narrowNav=window.matchMedia('(max-width:1050px)');
function syncMenu(){const open=document.body.classList.contains('nav-open');document.querySelector('.sidebar').inert=narrowNav.matches&&!open;document.querySelector('.app').inert=narrowNav.matches&&open;$('nav-backdrop').hidden=!narrowNav.matches||!open;$('menu').setAttribute('aria-expanded',String(open));}
function closeMenu(){document.body.classList.remove('nav-open');syncMenu();}
narrowNav.addEventListener('change',()=>{if(!narrowNav.matches)document.body.classList.remove('nav-open');syncMenu();});syncMenu();
$('menu').addEventListener('click',()=>{const open=document.body.classList.toggle('nav-open');syncMenu();if(open)document.querySelector('.brand').focus();});$('nav-backdrop').addEventListener('click',closeMenu);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('nav-open')){closeMenu();$('menu').focus();}});
for(const summary of document.querySelectorAll('.department>summary'))summary.addEventListener('click',e=>{if(document.body.classList.contains('nav-collapsed')&&!narrowNav.matches){e.preventDefault();document.body.classList.remove('nav-collapsed');summary.parentElement.open=true;$('collapse').setAttribute('aria-expanded','true');$('collapse').setAttribute('aria-label','Collapse navigation');}});
$('collapse').addEventListener('click',()=>{const collapsed=document.body.classList.toggle('nav-collapsed');$('collapse').setAttribute('aria-expanded',String(!collapsed));$('collapse').setAttribute('aria-label',collapsed?'Expand navigation':'Collapse navigation');});
function makeNameTree(items,container,path=[]){for(const item of items){const current=[...path,item.name];if(item.children){const d=document.createElement('details');d.open=true;const s=document.createElement('summary');s.textContent=item.name;d.append(s);makeNameTree(item.children,d,current);container.append(d);}else{const b=document.createElement('button');b.className='nav-leaf';b.textContent=item.name;const module=hardList.find(m=>m.path.join('/')===current.join('/'));if(module){b.dataset.hardModule=module.id;const brand=document.createElement('small');brand.className='nav-equipment-brand';brand.textContent=module.brand;b.append(brand);}b.addEventListener('click',()=>showPage(module?'hardlab':'catalogue',module?[module.id]:current));container.append(b);}}}
makeNameTree(hardServices,$('hard-tree'));
function hardNames(container,inspection=false){container.replaceChildren();const grid=document.createElement('div');grid.className='hl-catalogue';for(const m of hardList){const card=document.createElement('article'),tag=document.createElement('span'),title=document.createElement('h2'),brand=document.createElement('strong'),body=document.createElement('p'),count=document.createElement('small'),button=document.createElement('button');tag.className='hl-catalogue-symbol';tag.textContent=m.symbol;title.textContent=m.name;brand.textContent=`${m.brand} · ${m.reference}`;body.textContent=inspection?'Three checklists. Watch each guided observation lesson, then identify the areas in order with the supply isolated and respond to the visible concern.':m.intro;count.textContent=inspection?`${m.checklists.length} maintenance checklists · ${m.parts.length} major assemblies`:`${m.parts.length} major assemblies · ${m.checklists.length} maintenance checklists`;card.append(tag,title,brand,body,count);
  if(inspection){const list=document.createElement('div');list.className='hl-checklist-links';m.checklists.forEach((c,n)=>{const link=document.createElement('button');link.textContent=`${n+1} · ${c.title} →`;link.addEventListener('click',()=>showPage('hardlab',[m.id,'maintenance',String(n)]));list.append(link);});card.append(list);}
  else{button.textContent='Open equipment lab →';button.addEventListener('click',()=>showPage('hardlab',[m.id,'explore']));card.append(button);}
  grid.append(card);}container.append(grid);}
const pageHashes={home:'home','soft-checklist':'maintenance',catalogue:'hard-services','hard-checklist':'hard-maintenance'};
function readRoute(){const [prefix,id,view,list]=location.hash.slice(1).split('/');if(Object.hasOwn(vacuumModules,prefix))return {page:id==='maintenance'?'soft-checklist':'module',path:[prefix]};if(prefix==='maintenance'&&id==='hyper-2000b')return {page:'scrubber',path:['maintenance']};if(prefix==='equipment'&&Object.hasOwn(hardModules,id))return {page:'hardlab',path:[id,view,list?String(Number(list)-1):undefined]};if(prefix==='hyper-2000b')return {page:'scrubber',path:[id||'explore']};return {page:Object.keys(pageHashes).find(p=>pageHashes[p]===prefix)||'home',path:id?[id]:[]};}
function setCollapsed(collapsed){document.body.classList.toggle('nav-collapsed',collapsed);$('collapse').setAttribute('aria-expanded',String(!collapsed));$('collapse').setAttribute('aria-label',collapsed?'Expand navigation':'Collapse navigation');}
function showPage(next,path=[],historyMode='push'){
 page=next;const token=++navToken;
 guidance.setMachine(null);   // first of all: whatever the guide was saying stops the moment the page is left
 if(next!=='hardlab')hardLab?.release();if(next!=='scrubber')scrubber?.release();vacuum.leave(next);
 guidance.setMachine(null);
 for(const [id,page] of [['home','home'],['hard-lab','hardlab'],['scrubber-lab','scrubber']])$(id).hidden=next!==page;
 $('module').hidden=!['module','soft-checklist'].includes(next);
 $('catalogue').hidden=!['catalogue','hard-checklist'].includes(next);setCollapsed(next!=='home');let title='Learning Academy',hash=pageHashes[next]||'home',hardId=null;
 if(next==='module'||next==='soft-checklist'){
  vacuum.enter(next,path[0],token);
  const machine=vacuum.machine,trail=`Soft Services / Equipment / Vacuum Cleaner / ${machine.category} / CleanTech / ${machine.name}`;
  if(next==='module'){$('breadcrumb').textContent=trail;hash=machine.id;}
  else{$('breadcrumb').textContent=`${trail} / Maintenance checklist`;hash=`${machine.id}/maintenance`;}
  title=next==='module'?machine.name:machine.name+' maintenance';
 }else if(next==='hardlab'){
  hardId=Object.hasOwn(hardModules,path[0])?path[0]:hardList[0].id;const view=['maintenance','experiment'].includes(path[1])?path[1]:'explore',list=view==='maintenance'&&path[2]!==undefined&&Number.isInteger(Number(path[2]))&&Number(path[2])>=0?Number(path[2]):undefined;
  $('breadcrumb').textContent=`Hard Services / Equipment / ${hardModules[hardId].path.join(' / ')} / ${hardModules[hardId].brand}`;
  enterHardLab(hardId,view,token,list);title=hardModules[hardId].name;hash=`equipment/${hardId}${view==='explore'?'':`/${view}`}${list===undefined?'':`/${list+1}`}`;
 }else if(next==='scrubber'){
  const view=path[0]==='maintenance'?'maintenance':'explore';enterScrubber(view,token);$('breadcrumb').textContent='Soft Services / Equipment / Scrubber Dryers / Lavor / HYPER 2000B';title='HYPER 2000B';hash=`hyper-2000b${view==='maintenance'?'/maintenance':''}`;
 }else if(next==='home')$('breadcrumb').textContent='Welcome to Learning Academy';
 else{$('breadcrumb').textContent=`Hard Services / ${next==='hard-checklist'?'Maintenance Checklist':'Equipment'}`;$('catalogue-title').textContent=next==='hard-checklist'?'Maintenance learning':'Hard Services equipment';hardNames($('catalogue-names'),next==='hard-checklist');title='Hard Services';}
 for(const b of document.querySelectorAll('[data-vacuum]')){const selected=['module','soft-checklist'].includes(next)&&b.dataset.vacuum===vacuum.machine.id;b.classList.toggle('selected',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 for(const b of document.querySelectorAll('[data-hard-module]')){const selected=next==='hardlab'&&b.dataset.hardModule===hardId;b.classList.toggle('selected',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 if(['hardlab','catalogue','hard-checklist'].includes(next))$('hard-nav').open=true;
 for(const b of document.querySelectorAll('[data-page]')){const selected=b.dataset.page===next;b.classList.toggle('selected',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
 document.body.dataset.view=['module','hardlab','scrubber'].includes(next)?'equipment':next;
 if(document.body.dataset.view!=='equipment')stopHands();
 document.title=title==='Learning Academy'?title:`${title} · Learning Academy`;
 if(historyMode!=='none')history[historyMode==='replace'?'replaceState':'pushState']({page:next,path},'',`#${hash}`);
 closeMenu();window.scrollTo({top:0,behavior:'instant'});vacuum.render();
}
for(const b of document.querySelectorAll('[data-vacuum]'))b.addEventListener('click',()=>showPage('module',[b.dataset.vacuum]));document.querySelector('.brand').addEventListener('click',e=>{e.preventDefault();showPage('home');});
for(const b of document.querySelectorAll('[data-page]'))b.addEventListener('click',()=>showPage(b.dataset.page));
for(const id of ['home-maintenance','home-practice'])$(id).addEventListener('click',()=>showPage('soft-checklist'));
$('machine-view').addEventListener('click',()=>showPage('module',[vacuum.machine.id]));
for(const id of ['home-machine','home-lab'])$(id).addEventListener('click',()=>showPage('module',['junior-103']));
for(const b of document.querySelectorAll('[data-home-hard]'))b.addEventListener('click',()=>showPage('hardlab',[b.dataset.homeHard,'explore']));
for(const b of document.querySelectorAll('[data-soft-entry]'))b.addEventListener('click',()=>b.dataset.softEntry==='hyper-2000b'?showPage('scrubber'):showPage('module',[b.dataset.softEntry]));
$('home-cleaning').addEventListener('click',()=>{showPage('module',['junior-103']);vacuum.practiseCleaning();});
window.addEventListener('popstate',()=>{const route=readRoute();showPage(route.page,route.path,'none');});
const vacuum=createVacuumScreen({guidance,loadLab,goMachine,page:()=>page,token:()=>navToken,showChecklist:id=>showPage('soft-checklist',[id])});
const route=readRoute();showPage(route.page,route.path,'replace');
