// Controller: turns the browser address into the current route, and user intent into a new address.
import {useMemo,useSyncExternalStore} from 'react';
import {parseRoute,formatRoute} from '../models/route.model.js';
const subscribe=notify=>{addEventListener('hashchange',notify);addEventListener('popstate',notify);return ()=>{removeEventListener('hashchange',notify);removeEventListener('popstate',notify);};};
const snapshot=()=>location.hash;
export function useRoute(){
 const hash=useSyncExternalStore(subscribe,snapshot,()=>'');
 return useMemo(()=>parseRoute(hash),[hash]);
}
// Every move changes the address, so back, forward, reload and shared links all work.
export const navigate=to=>{location.hash=formatRoute(to);};
export const hrefFor=formatRoute;
