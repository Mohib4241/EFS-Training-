// Service: the equipment screens. Each is a self-contained module that owns its own DOM, 3D viewer and state, so React does not
// render inside it. The service creates each one once, in a node it keeps, moves that node into the page React gives it, and
// frees the GPU when the learner leaves. Nothing here is loaded until the first equipment page opens.
import classicPage from '../../index.html';
import {mountGuidance} from '../../guidance.js';
import {stopHands} from '../../look/hand-lazy.js';
import {createLabLoader} from '../../screens/load.js';
import {createVacuumScreen} from '../../screens/vacuum-screen.js';
import {showScrubber} from '../../screens/scrubber-screen.js';
import {neighbourMachine} from '../../screens/machine-order.js';

const SECTIONS={vacuum:'module',hardlab:'hard-lab',scrubber:'scrubber-lab'};
export const screenKind=page=>page==='module'||page==='soft-checklist'?'vacuum':page;

export function createScreenService({navigate}){
 let token=0,route=null,guidance=null,guideNode=null,vacuum=null,hardLab=null,scrubber=null;
 const nodes={},loadLab=createLabLoader(()=>token);
 // Screens off the page wait here. They stay in the document, because a screen may still repaint (a language change, say).
 const parking=document.createElement('div');parking.hidden=true;parking.id='screen-parking';document.body.append(parking);
 const park=node=>{if(node.parentElement!==parking)parking.append(node);};
 function guide(){
  if(!guidance){guideNode=document.createElement('div');guideNode.id='machine-guidance';parking.append(guideNode);guidance=mountGuidance(guideNode);}
  return guidance;
 }
 function nodeFor(kind){
  if(nodes[kind])return nodes[kind];
  // the vacuum's markup has one source: the #module section of the classic page
  const node=kind==='vacuum'?document.importNode(new DOMParser().parseFromString(classicPage,'text/html').getElementById('module'),true):document.createElement('section');
  node.id=SECTIONS[kind];node.hidden=false;return nodes[kind]=node;
 }
 const goMachine=direction=>{const [page,machine]=neighbourMachine(route.page,route.machine,direction);navigate({page,machine});};
 return {
  show(host,next,{practiseCleaning=false}={}){
   const at=++token,kind=screenKind(next.page),node=nodeFor(kind),narrator=guide();route=next;
   narrator.setMachine(null);   // whatever the guide was saying stops as soon as the page is left
   if(kind!=='hardlab')hardLab?.release();if(kind!=='scrubber')scrubber?.release();vacuum?.leave(next.page);
   // moved only when needed: re-inserting a node would drop focus and scroll position
   if(guideNode.parentElement!==host)host.prepend(guideNode);
   for(const other of Object.values(nodes))if(other!==node)park(other);
   if(node.parentElement!==host)host.append(node);
   if(kind==='vacuum'){
    if(!vacuum){
     vacuum=createVacuumScreen({guidance:narrator,loadLab,goMachine,page:()=>route?.page,token:()=>token,showChecklist:machine=>navigate({page:'soft-checklist',machine})});
     node.querySelector('#machine-view').addEventListener('click',()=>navigate({page:'module',machine:vacuum.machine.id}));
    }
    vacuum.enter(next.page,next.machine,at);vacuum.render();
    if(practiseCleaning)vacuum.practiseCleaning();
   }else if(kind==='hardlab'){
    loadLab('hardLab',node,'equipment lab',at).then(module=>{
     if(!module)return;
     hardLab??=module.mountHardLab(node,{guidance:narrator,onMachine:goMachine,onNavigate:(machine,view='explore')=>navigate({page:'hardlab',machine,view})});
     hardLab.show(next.machine,next.view,next.checklist);
    });
   }else{
    loadLab('scrubber',node,'equipment lab',at).then(module=>{
     if(module)scrubber=showScrubber(module,scrubber,node,next.view,{guidance:narrator,onMachine:goMachine,onNavigate:view=>navigate({page:'scrubber',view})});
    });
   }
  },
  // leaving the equipment pages altogether
  hide(){
   token++;route=null;
   guidance?.setMachine(null);hardLab?.release();scrubber?.release();vacuum?.leave('home');stopHands();
   for(const node of Object.values(nodes))park(node);
   if(guideNode)park(guideNode);
  }
 };
}
