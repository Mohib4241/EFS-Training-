// The scrubber dryer page: creates it once, shows a view and connects the Guide. Shared by the classic app and the React app.
import {scrubberModule} from '../soft-content.js';

export function showScrubber(module,current,container,view,{guidance,onMachine,onNavigate}){
 const scrubber=current||module.mountScrubber(container,{guidance,onMachine,onNavigate});
 scrubber.show(view);if(view==='maintenance')container.querySelector('[data-maintenance]')?.scrollIntoView({block:'nearest'});
 guidance.setMachine(scrubberModule,{maintenance:view==='maintenance',autoGuide:view!=='maintenance',ready:scrubber.whenLoaded(),toolbarHost:container.querySelector('.equipment-heading'),targets:scrubber.targets,onGuideOpen:scrubber.pauseLesson,onTourStart:view==='maintenance'?undefined:scrubber.tourStart,onTourFrame:view==='maintenance'?undefined:scrubber.tourFrame,onTourEnd:view==='maintenance'?undefined:scrubber.tourEnd,onAutoRotate:scrubber.setAutoRotate,onPanels:scrubber.setFocused,dock:true,focused:true});
 return scrubber;
}
