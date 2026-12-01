// Flicking a palm (hand control) steps through all nine equipment pages in this order.
export const MACHINE_ORDER=[['module','junior-103'],['module','junior-429'],['scrubber'],['hardlab','motor-1ph'],['hardlab','motor-3ph'],['hardlab','alternator'],['hardlab','megger'],['hardlab','multimeter'],['hardlab','cascade']];
// kind is 'module', 'scrubber' or 'hardlab'; the answer is [kind, id] of the neighbouring machine.
export function neighbourMachine(kind,id,direction){
 const here=Math.max(0,MACHINE_ORDER.findIndex(([k,m])=>k===kind&&(k==='scrubber'||m===id)));
 return MACHINE_ORDER[(here+direction+MACHINE_ORDER.length)%MACHINE_ORDER.length];
}
