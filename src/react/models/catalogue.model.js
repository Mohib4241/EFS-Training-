// Model: what the academy teaches, shaped for navigation, the home page and the catalogue. The equipment facts themselves stay
// in the shared content files, so both apps read the same source.
import {hardServices} from '../../content.js';
import {hardList} from '../../hard-content.js';

export const SOFT_TREE=[{name:'Vacuum Cleaner',children:[
 {name:'Dry',children:[{name:'CleanTech',children:[{name:'Junior 103',live:true,to:{page:'module',machine:'junior-103'}}]}]},
 {name:'Wet',children:[{name:'CleanTech',children:[{name:'Junior 429',note:'Wet & dry',to:{page:'module',machine:'junior-429'}}]}]}
]},{name:'Scrubber Dryers',children:[{name:'Lavor',children:[{name:'HYPER 2000B',to:{page:'scrubber'}}]}]}];

const hardNode=(item,path)=>{
 const here=[...path,item.name];
 if(item.children)return {name:item.name,children:item.children.map(child=>hardNode(child,here))};
 const module=hardList.find(m=>m.path.join('/')===here.join('/'));
 return module?{name:item.name,note:module.brand,to:{page:'hardlab',machine:module.id}}:{name:item.name};
};
export const HARD_TREE=hardServices.map(item=>hardNode(item,[]));

// shorter titles used on the home page
const HOME_NAMES={alternator:'Brushless alternator'};
export const TRACKS=[
 {id:'soft',mark:'◈',eyebrow:'SOFT SERVICES',title:'Cleaning equipment',items:[
  {name:'Junior 103 · Dry vacuum',detail:'Operate · Filter wash · Dust bag · Connector check',label:'Start Junior 103',to:{page:'module',machine:'junior-103'}},
  {name:'Junior 429 · Wet & dry vacuum',detail:'Wet and dry pickup · Caged filter · Dust bag · Connector check',label:'Start Junior 429',to:{page:'module',machine:'junior-429'}},
  {name:'HYPER 2000B · Scrubber dryer',detail:'Floor-cleaning run · Ordered inspection lesson',label:'Start HYPER 2000B',to:{page:'scrubber'}}
 ]},
 {id:'hard',mark:'⌘',eyebrow:'HARD SERVICES',title:'Electrical & MEP',all:{label:'See all Hard Services →',to:{page:'catalogue'}},items:hardList.map(m=>(
  {name:HOME_NAMES[m.id]||m.name,detail:`${m.brand} · Explore · Experiment · ${m.checklists.length} maintenance checklists`,label:`Start ${HOME_NAMES[m.id]||m.name}`,to:{page:'hardlab',machine:m.id}}
 ))}
];

export function catalogueCards(inspection){
 return hardList.map(m=>({
  id:m.id,symbol:m.symbol,name:m.name,brand:`${m.brand} · ${m.reference}`,
  body:inspection?'Three checklists. Watch each guided observation lesson, then identify the areas in order with the supply isolated and respond to the visible concern.':m.intro,
  count:inspection?`${m.checklists.length} maintenance checklists · ${m.parts.length} major assemblies`:`${m.parts.length} major assemblies · ${m.checklists.length} maintenance checklists`,
  links:inspection?m.checklists.map((c,n)=>({label:`${n+1} · ${c.title} →`,to:{page:'hardlab',machine:m.id,view:'maintenance',checklist:n}})):[{label:'Open equipment lab →',to:{page:'hardlab',machine:m.id}}]
 }));
}
