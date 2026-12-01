// The composition root: the controller picks the route, the model describes it, and a view draws it.
import {lazy,Suspense} from 'react';
import {useRoute,hrefFor} from './controllers/router.controller.js';
import {useShell} from './controllers/shell.controller.js';
import {describeRoute} from './models/route.model.js';
import {AppShell} from './views/layout/AppShell.jsx';
import {HomePage} from './views/pages/HomePage.jsx';
import {ErrorBoundary} from './views/components/ErrorBoundary.jsx';

// the equipment screens, with the guide and their 3D engines, download only when an equipment page opens
const EquipmentScreen=lazy(()=>import('./views/screens/EquipmentScreen.jsx'));
const CataloguePage=lazy(()=>import('./views/pages/CataloguePage.jsx').then(module=>({default:module.CataloguePage})));

const EQUIPMENT=['module','soft-checklist','hardlab','scrubber'];

export function Page({route}){
 if(route.page==='home')return <HomePage/>;
 if(route.page==='catalogue'||route.page==='hard-checklist')return <CataloguePage inspection={route.page==='hard-checklist'}/>;
 return <EquipmentScreen route={route}/>;
}

export function App(){
 const route=useRoute(),{title,breadcrumb}=describeRoute(route),shell=useShell(route,title);
 return <AppShell route={route} shell={shell} breadcrumb={breadcrumb}>
  <ErrorBoundary key={EQUIPMENT.includes(route.page)?'equipment':route.page}><Suspense fallback={<div className="lab-loading" role="status"><p>Loading…</p></div>}><Page route={route}/></Suspense></ErrorBoundary>
 </AppShell>;
}
