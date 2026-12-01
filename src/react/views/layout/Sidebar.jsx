import {useEffect,useRef} from 'react';
import {SOFT_TREE,HARD_TREE} from '../../models/catalogue.model.js';
import {navigate} from '../../controllers/router.controller.js';

const isCurrent=(to,route)=>to.page===route.page?(!to.machine||to.machine===route.machine):to.page==='module'&&route.page==='soft-checklist'&&to.machine===route.machine;

function Tree({nodes,route}){
 return nodes.map(node=>{
  if(node.children)return <details key={node.name} open><summary>{node.name}</summary><Tree nodes={node.children} route={route}/></details>;
  if(!node.to)return <button type="button" key={node.name} className="nav-leaf">{node.name}</button>;
  const current=isCurrent(node.to,route);
  return <button type="button" key={node.name} className={current?'nav-leaf selected':'nav-leaf'} aria-current={current?'page':undefined} onClick={()=>navigate(node.to)}>
   {node.name} {node.note&&<small className="nav-equipment-brand">{node.note}</small>}{node.live&&<span className="live-dot"/>}
  </button>;
 });
}

function Department({id,symbol,title,tree,route,startsOpen,openHere,shell}){
 const box=useRef(null);
 // arriving on one of its pages opens a department; leaving never closes it again
 useEffect(()=>{if(openHere)box.current.open=true;},[openHere,route]);
 const onSummary=event=>{if(shell.collapsed&&!shell.narrow){event.preventDefault();shell.expand();event.currentTarget.parentElement.open=true;}};
 return <details ref={box} className="department" id={id} open={startsOpen}>
  <summary onClick={onSummary}><span className="department-symbol">{symbol}</span>{title}</summary>
  <div className="department-content"><details open><summary>Equipment</summary><Tree nodes={tree} route={route}/></details></div>
 </details>;
}

export function Sidebar({route,shell}){
 const hard=['hardlab','catalogue','hard-checklist'].includes(route.page);
 return <aside className="sidebar" aria-label="Learning hub navigation" inert={shell.narrow&&!shell.open}>
  <a href="#home" className="brand" aria-label="Learning Academy home"><span className="brand-full">LEARNING ACADEMY</span><span className="brand-mark" aria-hidden="true">LA</span></a>
  <div className="nav-caption">LEARNING LIBRARY</div>
  <nav id="library">
   <Department id="soft-nav" symbol="◈" title="Soft Services" tree={SOFT_TREE} route={route} startsOpen shell={shell}/>
   <Department id="hard-nav" symbol="⌘" title="Hard Services" tree={HARD_TREE} route={route} openHere={hard} shell={shell}/>
  </nav>
  <div className="sidebar-bottom"><p><span className="live-dot"/> Explore. Understand. Apply.</p><button type="button" id="collapse" aria-expanded={!shell.collapsed} aria-label={shell.collapsed?'Expand navigation':'Collapse navigation'} onClick={shell.toggleCollapsed}>⇤ <span>Collapse sidebar</span></button></div>
 </aside>;
}
