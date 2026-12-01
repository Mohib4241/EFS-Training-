// Lazy chunks shared by every screen: three.js and the labs download when their page opens, never on the home page.
const modules={viewer:()=>import('../viewer.js'),maintenance3d:()=>import('../maintenance3d.js'),maintenanceText:()=>import('../maintenance-text.js'),hardLab:()=>import('../hard-lab.js'),scrubber:()=>import('../scrubber.js'),lookUi:()=>import('../look/ui.js')},pending={};
export const loadModule=name=>pending[name]??=modules[name]().catch(error=>{delete pending[name];throw error;});
// A failed import() stays failed for that URL until the page reloads (which also picks up a newer deploy).
const note=(text,failed=false)=>{const box=document.createElement('div'),message=document.createElement('p');box.className=failed?'lab-error':'lab-loading';box.setAttribute('role',failed?'alert':'status');message.textContent=text;box.append(message);if(failed){const button=document.createElement('button');button.textContent='Reload page';button.addEventListener('click',()=>location.reload());box.append(button);}return box;};
// Resolves the module, or null when the learner already moved on or the chunk could not be fetched.
function loadLab(name,container,label,at,token){
 if(!container.firstElementChild||container.querySelector(':scope>.lab-error'))container.replaceChildren(note(`Loading ${label}…`));
 return loadModule(name).then(module=>at===token()?module:null).catch(error=>{console.warn(`${label} could not be loaded:`,error.message);if(at===token())container.replaceChildren(note(`The ${label} could not be loaded. Check your connection, then reload the page.`,true));return null;});
}
// token(): a number that changes on every navigation.
export function createLabLoader(token){
 return (name,container,label,at)=>loadLab(name,container,label,at,token);
}
