// The Soft Services vacuum screen: the 3D machine, its working sequence and the maintenance checklist. It drives the markup of
// the #module section and is shared by the classic app and the React app, so there is one copy of how a vacuum behaves.
// host: {guidance, loadLab, page(), token(), showChecklist(id), goMachine(direction)}
import {operatorChecks} from '../content.js';
import {initialState,transition} from '../machine-state.js';
import {vacuumModules,vacuumPartList} from '../soft-content.js';
import {isHidden,layerOf} from '../look/layers.js';
import {revealOpening,runView} from '../look/motion.js';
import {faultsFor} from '../look/faults.js';
import {handHandle} from '../look/hand-lazy.js';
import {loadModule} from './load.js';

export function createVacuumScreen(host){
const {guidance,loadLab}=host,$=id=>document.getElementById(id);
let machine=vacuumModules['junior-103'],parts=machine.parts,state=initialState(machine.id),viewer,viewerReady,ui,uiReady,maintenance,partsKey,tourMessage='',tourSnapshot;
const withViewer=run=>viewer?run(viewer):viewerReady?.then(ready=>ready&&run(ready));
function ensureViewer(){
 if(viewer)return Promise.resolve(viewer);
 if(viewerReady)return viewerReady;
 $('viewer-loading').hidden=false;$('viewer-fallback').hidden=true;
 return viewerReady=loadModule('viewer').then(({createViewer})=>{
  viewer=createViewer($('machine'),selectPart,value=>action('open',value),progress=>{$('pickup-progress').textContent=`${progress.picked} / ${progress.total} markers picked up`;$('pickup-progress').classList.toggle('complete',progress.picked===progress.total);if(progress.picked===progress.total)$('operation-message').textContent='All virtual debris markers collected. Reset dust to practise again.';},{onHover:guidance.hover,onFloor:()=>action('floor',state.floorMode==='hard'?'soft':'hard'),onCallouts:(items,width,height)=>ui?.drawCallouts(items,width,height)});
  viewer.setActive(host.page()==='module');render();if(ui)vacuumAdapter.hand.attach();return viewer;
 }).catch(error=>{viewerReady=undefined;$('viewer-loading').hidden=true;$('viewer-fallback').hidden=false;console.warn('3D view unavailable:',error.message);return null;});
}
// ---- Maintenance checklist: every task is a 3D simulation (a lazy chunk). Without WebGL2 the written steps are shown instead. ----
let webgl2;
function hasWebGL2(){if(webgl2===undefined){const gl=document.createElement('canvas').getContext('webgl2');webgl2=Boolean(gl);gl?.getExtension('WEBGL_lose_context')?.loseContext();}return webgl2;}
function viewNotice(text=''){$('view-notice').textContent=text;$('view-notice').hidden=!text;}
let stepsText=null;
function writtenSteps(container,token,text){
 viewNotice(text);if(stepsText){stepsText.setMachine(machine.id);return;}
 loadLab('maintenanceText',container,'maintenance steps',token).then(module=>{if(module&&!stepsText)stepsText=module.mountMaintenanceText(container,{machine:machine.id,getLanguage:()=>guidance.language});});
}
function enterMaintenance(token){
 const container=$('maintenance-practice');
 if(!hasWebGL2()){writtenSteps(container,token,'This browser cannot show 3D (WebGL2 is missing), so the written steps are shown instead.');return;}
 if(maintenance){viewNotice();maintenance.setMachine(machine.id);maintenance.resume();return;}
 loadLab('maintenance3d',container,'3D maintenance practice',token).then(module=>{
  if(!module||maintenance)return;
  try{
   container.replaceChildren();viewNotice();
   maintenance=module.mountMaintenance3D(container,{machine:machine.id,getLanguage:()=>guidance.language,onProgress:guidance.clearNotice,onSay:(text,key,done)=>guidance.speakStep(text,key,done),onUnavailable:()=>{maintenance?.destroy();maintenance=null;writtenSteps(container,host.token(),'The 3D view lost its graphics context, so the written steps are shown instead. Reload the page to try 3D again.');}});
  }catch(error){console.warn('3D maintenance unavailable:',error.message);maintenance=null;writtenSteps(container,token,'3D could not start on this device, so the written steps are shown instead.');}
 });
}
function action(type,value){
 let assembled=false;if(['plug','power'].includes(type)&&state.open>0){state=transition(state,{type:'open',value:0}).state;state.xray=true;assembled=true;}
 const wasRunning=state.running,result=transition(state,{type,value});state=result.state;state.autoRotate=guidance.autoRotate;if(type==='pickup')viewer?.resetDust();
 // switching on starts the floor tool sweeping over the dust; switching off (or unplugging, or opening) stops it
 if(state.running!==wasRunning)state.stroke=state.running;
 let message=result.message;
 // the orange floor selector: a fresh floor (tiles or carpet) and the machine starts picking up straight away
 if(type==='floor'){
  viewer?.resetDust();
  if(state.open>0)state=transition(state,{type:'open',value:0}).state;
  if(!state.connected)state=transition(state,{type:'plug'}).state;
  if(!state.running)state=transition(state,{type:'power'}).state;
  state.condition='clear';state.fault='';state.stroke=true;
  message=value==='hard'?'Hard floor (tiles): bristles down. The floor tool is picking up the dust.':'Soft floor (carpet): bristles up. The floor tool is picking up the dust.';
 }
 if(type==='power'&&state.running)message=state.pickupMode==='wet'?'Motor and fan running. The squeegee tool sweeps the floor and the water travels up the hose into the tank.':'Motor and fan running. The floor tool sweeps the floor and the dust travels up the hose into the bag.';
 if(assembled&&type==='plug')message='Machine put back together to run. You still see inside through the shell; use See outside to close it.';
 if(message)$('operation-message').textContent=message;render();
}
function selectPart(id){
 if(!parts.some(p=>p.id===id))return;guidance.sayPart(id);if(machine.id==='junior-429'&&(['filter','collector'].includes(id)&&state.pickupMode==='wet'||id==='float'&&state.pickupMode==='dry')){state=transition(state,{type:'pickup',value:id==='float'?'wet':'dry'}).state;viewer?.resetDust();}state.part=id;
 if(isHidden(machine.id,id)){
  if(state.running)state.xray=true;else if(state.open<revealOpening(layerOf(machine.id,id))){const result=transition(state,{type:'open',value:revealOpening(layerOf(machine.id,id))});state=result.state;$('operation-message').textContent=result.message;}
 }
 render();
}
function render(){
 state=runView(state,'air',{seeInside:true});
 if(partsKey!==machine.id+state.pickupMode){buildVacuumContent();guidance.updateMachine({...machine,parts});ui?.refreshParts();}
 state.glowParts=faultsFor(machine.id).find(f=>f.id===state.fault)?.parts||[];
 for(const [id,key] of [['stroke-toggle','stroke'],['power-toggle','running']])$(id).setAttribute('aria-pressed',String(state[key]));
 $('plug-toggle').lastElementChild.textContent=state.connected?'Disconnect plug':'Connect plug';$('power-toggle').lastElementChild.textContent=state.running?'Switch off':'Switch on';
 $('power-status').textContent=state.running?'Running':state.connected?'Connected · off':'Unplugged';$('power-status').classList.toggle('running',state.running);
 $('stroke-toggle').textContent=state.stroke?'Pause floor tool':'Move floor tool';$('pickup-instruction').textContent=state.condition==='clear'?'Connect the plug, switch on, then move the floor tool over the dust.':'Choose Clear air path for this pickup exercise. Fault-specific cleaning performance is not modelled.';
 const wet=state.pickupMode==='wet';$('pickup-modes').hidden=machine.id!=='junior-429';$('floor-modes').hidden=wet;
 $('configuration-note').textContent=wet?'Wet configuration: wide rubber squeegee, no dry bag/filter in this illustration. Exact fitted setup follows the unit manual.':`${state.floorMode==='hard'?'Hard floor: bristles extended.':'Soft floor: bristles retracted.'} Clean, dry media shown for dry pickup.`;
 for(const b of document.querySelectorAll('[data-floor]'))b.setAttribute('aria-pressed',String(b.dataset.floor===state.floorMode));for(const b of document.querySelectorAll('[data-pickup]'))b.setAttribute('aria-pressed',String(b.dataset.pickup===state.pickupMode));
 if(wet)$('pickup-instruction').textContent='Assemble, connect and switch on. Move the wet squeegee over the virtual liquid markers. No recovery rate is predicted.';
 ui?.update();viewer?.setState(state);
}
function vacuumTourStart(){tourSnapshot={...state};tourMessage=$('operation-message').textContent;state={...state,part:'overview',open:0,connected:false,running:false,stroke:false,xray:false,air:false};viewer?.clearHover();viewer?.cameraAction('reset');render();}
function vacuumTourFrame(frame,kind,act=true){
 $('startup-panel').open=['connect','run','see','isolate'].includes(frame.id);if(!act)return;
 if(frame.id==='inside')action('open',100);
 if(frame.id==='point'){state.part='cover';render();}
 if(frame.id==='outside'){state.part='overview';action('open',0);}
 if(frame.id==='connect'&&!state.connected)action('plug');
 if(frame.id==='run'){if(!state.connected)action('plug');if(!state.running)action('power');render();}
 if(frame.id==='see'){if(!state.connected)action('plug');if(!state.running)action('power');state.xray=false;render();}
 if(frame.id==='isolate'||frame.id==='next'){if(state.running)action('power');if(state.connected)action('plug');render();}
}
function vacuumTourEnd(preserve){if(!preserve)guidance.setFocused(true);if(!preserve&&tourSnapshot){state={...tourSnapshot,connected:false,running:false,stroke:false};$('startup-panel').open=false;viewer?.cameraAction('reset');render();$('operation-message').textContent=tourMessage;}tourSnapshot=null;}
// Tour targets on the 3D checklist, looked up when the tour reaches them (the 3D view mounts after the page opens).
const inPractice=selector=>$('maintenance-practice').querySelector(selector)||$('maintenance-practice');
const maintenanceTargets={get canvas(){return inPractice('.s3-stage');},get tasks(){return inPractice('.s3-tabs');},get lesson(){return inPractice('.s3-modes');},get practice(){return inPractice('.s3-stage');}};
function configureVacuum(maintenanceView=false){guidance.setMachine({...machine,parts},{maintenance:maintenanceView,autoGuide:!maintenanceView,ready:maintenanceView?undefined:Promise.all([ensureViewer(),ensureUi()]).then(([,controls])=>controls?.whenLoaded()),toolbarHost:$('vacuum-guides-host'),dock:!maintenanceView,focused:true,targets:maintenanceView?maintenanceTargets:{canvas:$('machine'),get camera(){return ui?.cameraGroup||$('viewport');},get inside(){return ui?.insideButton||$('machine');},startup:$('startup-panel'),get maintenance(){return ui?.slot.querySelector('[data-step=maintenance]')||$('viewport');}},onGuideOpen:()=>{if(maintenanceView)maintenance?.pause();},onTourStart:maintenanceView?undefined:vacuumTourStart,onTourFrame:maintenanceView?undefined:vacuumTourFrame,onTourEnd:maintenanceView?undefined:vacuumTourEnd,onAutoRotate:value=>{state.autoRotate=value;render();},onPanels:value=>ui?.setFocus(value)});}
function loadVacuum(id){if(!Object.hasOwn(vacuumModules,id))id='junior-103';if(machine.id!==id){machine=vacuumModules[id];parts=machine.parts;state=initialState(id);for(const input of document.querySelectorAll('#operator-checks input'))input.checked=false;updateChecks();viewer?.clearHover();viewer?.resetDust();viewer?.cameraAction('reset');}buildVacuumContent();render();}

function buildVacuumContent(){
 parts=vacuumPartList(machine.id,state.pickupMode);partsKey=machine.id+state.pickupMode;
$('vacuum-title').textContent=machine.name+'.';$('vacuum-intro').textContent=machine.intro;$('vacuum-category').textContent=machine.id==='junior-429'?'Wet & dry vacuum cleaner':'Dry vacuum cleaner';$('vacuum-specs-tag').textContent=`CLEANTECH · ${machine.name.toUpperCase()}`;$('vacuum-scope').textContent='Learn safely. Switch off and unplug before opening. '+machine.scope;
 $('machine').setAttribute('aria-label',`Interactive ${machine.name} schematic. Hover to identify, drag to rotate, scroll or pinch to reveal. Arrow Up and Down reveal, Home assembles, End explodes. Use plus and minus buttons to zoom.`);
 $('specs').replaceChildren();for(const [name,value,source] of machine.specs){const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd'),small=document.createElement('small');dt.textContent=name;dd.textContent=value;small.textContent=source;dd.append(small);row.append(dt,dd);$('specs').append(row);}
 const links=$('vacuum-sources').querySelectorAll('a');links[0].href=machine.product;links[1].href=machine.sheet;$('vacuum-sources').querySelector('p').textContent='Nameplate and supplier values are separate. Geometry, exact fitted filters and usable collection limits remain unverified. A wet/dry model must use the correct configuration.';
}
for(const b of document.querySelectorAll('[data-floor]'))b.addEventListener('click',()=>action('floor',b.dataset.floor));
for(const b of document.querySelectorAll('[data-pickup]'))b.addEventListener('click',()=>action('pickup',b.dataset.pickup));
for(const [id,key] of [['stroke-toggle','stroke']])$(id).addEventListener('click',()=>{state[key]=!state[key];if(((key==='air'&&state.air)||(key==='stroke'&&state.stroke))&&state.open>0){const result=transition(state,{type:'open',value:0});state=result.state;}if(key==='stroke'&&state.stroke){withViewer(ready=>ready.cameraAction('floor'));$('operation-message').textContent=state.running?'Move the powered tool over the markers to collect them.':'The tool can move by hand. Connect the plug and switch on for dust pickup.';}render();});
$('plug-toggle').addEventListener('click',()=>action('plug'));$('power-toggle').addEventListener('click',()=>action('power'));
$('reset').addEventListener('click',()=>{viewer?.clearHover();action('reset');viewer?.resetDust();viewer?.cameraAction('reset');});
$('floor-view').addEventListener('click',()=>viewer?.cameraAction('floor'));
$('reset-dust').addEventListener('click',()=>viewer?.resetDust());
$('single-pass').addEventListener('click',()=>{if(state.open>0||!state.connected||!state.running){$('operation-message').textContent='Assemble the machine, connect the plug and switch on before a pickup pass.';return;}if(state.condition!=='clear'){$('operation-message').textContent='Choose Clear air path for the pickup practice. Fault-specific pickup rates are not modelled.';return;}state.stroke=false;render();withViewer(ready=>{ready.cameraAction('floor');ready.makeCleaningPass();});$('operation-message').textContent='The tool is making a full practice pass. Markers are counted, not cleaning efficiency.';});
// ---- shared look-and-controls: the adapter lets the lazy UI module drive this page without knowing about it ----
const ELECTRICAL=['cable','plug','switch','motor','fan'];
function setFault(id){
 state.fault=id;state.condition=id||'clear';if(id)state.air=true;
 if(id&&state.open>0){const result=transition(state,{type:'open',value:0});state=result.state;state.fault=id;state.condition=id;$('operation-message').textContent='Machine assembled for the airflow lesson. Connect the plug, then switch on.';}
 render();
}
function setFlag(name,on){
 if(name==='orbit'){guidance.setAutoRotate(on);return;}
 if(name==='flow'){state.air=on;if(on&&state.open>0)state=transition(state,{type:'open',value:0}).state;}
 else if(['xray','callouts','guides','glow'].includes(name))state[name]=on;
 render();
}
const vacuumAdapter={
 get machine(){return machine;},
 get parts(){return parts.slice(1);},
 safety:'Switch off and unplug before opening the machine or removing this part.',
 source:'Conceptual teaching model (Fidelity A), not a service drawing. Exact fitted parts are unverified.',
 get(){return {part:state.part,open:state.open,running:Boolean(state.running),connected:Boolean(state.connected),fault:state.fault||'',flags:{xray:state.xray,callouts:state.callouts,flow:state.air,guides:Boolean(state.guides),glow:state.glow!==false,orbit:Boolean(state.autoRotate)}};},
 info:id=>ELECTRICAL.includes(id)?{safety:'Isolate first: switch off and unplug before touching or inspecting this part.'}:{},
 select:id=>selectPart(id||'overview'),
 setOpen:value=>action('open',value),
 setFlag,setFault,
 camera:(name,animate)=>viewer?.cameraAction(name,animate),
 flyTo:id=>viewer?.flyTo(id),
 onFocus:value=>{guidance.setFocused(value);viewer?.hands.invalidate();},
 hand:handHandle(()=>({host:$('viewport'),ui,adapter:vacuumAdapter,viewer:()=>viewer,nextMachine:host.goMachine}))
};
function ensureUi(){
 if(ui)return Promise.resolve(ui);
 return uiReady??=loadModule('lookUi').then(({mountLookUI})=>{
  ui=mountLookUI($('viewport'),vacuumAdapter,{focus:true,ids:{'rotate-left':'rotate-left','rotate-right':'rotate-right','zoom-out':'zoom-out','zoom-in':'zoom-in','camera-reset':'camera-reset'}});
  const checklist=document.createElement('button');checklist.type='button';checklist.className='lk-step';checklist.dataset.step='maintenance';checklist.innerHTML='<span class="lk-step-name">Maintenance checklist</span><small>Practise this machine’s tasks in 3D</small>';
  checklist.addEventListener('click',()=>host.showChecklist(machine.id));
  // Settings & facts: floor type, wet/dry pickup, reset and the specs, kept beside the machine instead of below it
  const settings=document.createElement('details');settings.className='startup-panel lk-settings';settings.innerHTML='<summary><span>Settings &amp; facts</span></summary>';
  const inner=document.createElement('div');inner.className='lk-settings-body';inner.append(document.querySelector('#module .floor-mode-controls'),document.querySelector('#module .toggle-row'),$('specs-panel'),$('vacuum-scope'));settings.append(inner);
  ui.slot.append($('startup-panel'),checklist,settings);render();if(viewer)vacuumAdapter.hand.attach();return ui;
 }).catch(error=>{uiReady=undefined;console.warn('Controls unavailable:',error.message);return null;});
}
for(const check of operatorChecks){const label=document.createElement('label');label.className='check-row';const input=document.createElement('input');input.type='checkbox';input.id=`check-${check.id}`;const text=document.createElement('span');const title=document.createElement('strong');title.textContent=check.name;const desc=document.createElement('small');desc.textContent=check.text;text.append(title,desc);label.append(input,text);$('operator-checks').append(label);input.addEventListener('change',()=>updateChecks(input));}
function updateChecks(changed){const inputs=[...document.querySelectorAll('#operator-checks input')],index=inputs.indexOf(changed);if(index>=0){if(changed.checked){const previous=inputs.slice(0,index).findIndex(input=>!input.checked);if(previous>=0){changed.checked=false;guidance.notify('See the checklist: '+operatorChecks[previous].name+' comes first.');}else guidance.clearNotice();}else{for(const input of inputs.slice(index+1))input.checked=false;guidance.clearNotice();}}$('check-progress').textContent=`${document.querySelectorAll('#operator-checks input:checked').length} / ${operatorChecks.length} checked`;}
$('clear-checks').addEventListener('click',()=>{for(const input of document.querySelectorAll('#operator-checks input'))input.checked=false;updateChecks();});
buildVacuumContent();
document.addEventListener('academy-guide-language',()=>render());
render();

return {
 get machine(){return machine;},
 render,
 // another page is about to show: stop whatever runs and free the GPU
 leave(next){
  if(next!=='soft-checklist')maintenance?.pause();
  viewer?.clearHover();if(next!=='module'){state.connected=false;state.running=false;state.stroke=false;}viewer?.setActive(next==='module');
  if(next!=='module'&&viewer){viewer.destroy();viewer=null;viewerReady=undefined;}
 },
 // next is 'module' or 'soft-checklist'
 enter(next,id,token){
  if(next==='module'){const model=ensureViewer();Promise.all([model,ensureUi()]).then(([ready,controls])=>{if(token!==host.token()||!ready)return;controls?.showLoading();requestAnimationFrame(()=>{$('viewer-loading').hidden=true;});});}
  // the maintenance checklist is part of the machine page: it takes the place of the machine view
  const checklistView=next==='soft-checklist';
  // in the checklist the Machine view button and machine name sit on the guide toolbar's row; they go back with the page
  const bar=$('module-maintenance').querySelector('.maintenance-bar')||$('module').querySelector('.maintenance-bar');if(bar){if(checklistView)$('module').querySelector('.equipment-heading').prepend(bar);else $('module-maintenance').prepend(bar);}
  $('viewport').hidden=checklistView;$('module-maintenance').hidden=!checklistView;
  loadVacuum(id||machine.id);configureVacuum(checklistView);
  if(!checklistView){state={...state,part:'overview',open:0,connected:false,running:false,stroke:false};$('startup-panel').open=false;for(const drawer of document.querySelectorAll('#module .module-options,#module .cleaning-practice'))drawer.open=false;render();}
  else{$('maintenance-title').textContent=machine.name;$('checklist-machine-name').textContent=machine.name;enterMaintenance(token);}
 },
 // the home page's "Try floor cleaning"
 practiseCleaning(){document.querySelector('#module .cleaning-practice').open=true;$('startup-panel').open=true;withViewer(ready=>ready.cameraAction('floor'));$('operation-message').textContent='Connect the plug and switch on: the floor tool then sweeps and picks up the virtual dust.';}
};
}
