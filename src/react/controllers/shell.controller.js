// Controller: the frame around every page (sidebar open or collapsed, document title, per-page styling hook).
import {useCallback,useEffect,useState,useSyncExternalStore} from 'react';
const NARROW='(max-width:1050px)';
const subscribeNarrow=notify=>{const media=matchMedia(NARROW);media.addEventListener('change',notify);return ()=>media.removeEventListener('change',notify);};
const EQUIPMENT=['module','hardlab','scrubber'];

export function useShell(route,title){
 const narrow=useSyncExternalStore(subscribeNarrow,()=>matchMedia(NARROW).matches,()=>false);
 const [open,setOpen]=useState(false),[collapsed,setCollapsed]=useState(route.page!=='home');
 // every new page starts with the menu closed, and only the home page shows the full sidebar
 useEffect(()=>{setOpen(false);setCollapsed(route.page!=='home');scrollTo({top:0,behavior:'instant'});},[route]);
 useEffect(()=>{document.title=title?`${title} · Learning Academy`:'Learning Academy';},[title]);
 useEffect(()=>{document.body.dataset.view=EQUIPMENT.includes(route.page)?'equipment':route.page;},[route]);
 useEffect(()=>{document.body.classList.toggle('nav-open',open);},[open]);
 useEffect(()=>{document.body.classList.toggle('nav-collapsed',collapsed);},[collapsed]);
 useEffect(()=>{if(!narrow)setOpen(false);},[narrow]);
 useEffect(()=>{if(!open)return;const onKey=event=>{if(event.key==='Escape')setOpen(false);};addEventListener('keydown',onKey);return ()=>removeEventListener('keydown',onKey);},[open]);
 return {
  narrow,open,collapsed,
  toggleMenu:useCallback(()=>setOpen(value=>!value),[]),
  closeMenu:useCallback(()=>setOpen(false),[]),
  toggleCollapsed:useCallback(()=>setCollapsed(value=>!value),[]),
  expand:useCallback(()=>setCollapsed(false),[])
 };
}
