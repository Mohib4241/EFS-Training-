// Controller: keeps the equipment screen in step with the route, for as long as an equipment page is on show.
import {useEffect,useLayoutEffect,useRef} from 'react';
import {createScreenService} from '../services/screens.service.js';
import {navigate} from './router.controller.js';
import {takeCleaningRequest} from './intent.controller.js';

let service;
export function useEquipmentScreen(route){
 const host=useRef(null);
 // a layout effect: its clean-up runs before React takes the host off the page, while the screens can still find their elements
 useLayoutEffect(()=>{service??=createScreenService({navigate});return ()=>service.hide();},[]);
 useEffect(()=>{service.show(host.current,route,{practiseCleaning:route.page==='module'&&takeCleaningRequest()});},[route]);
 return host;
}
