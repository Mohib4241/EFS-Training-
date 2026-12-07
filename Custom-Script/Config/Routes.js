// Page table: which markup, styles and script belong to each route name. Paths are source paths; the build maps them to
// hashed files (see Services/AssetService.js).
const page = (folder, file, load) => ({
  html: `Pages(fix)/${folder}/${file}.html`,
  styles: [`Pages(fix)/${folder}/${file}.css`],
  load,
});

export const PAGES = Object.freeze({
  home: { title: 'Home', ...page('Home', 'Home', () => import('../../Pages(fix)/Home/Home.js')) },
  'soft-services': { title: 'Soft Services', ...page('Soft-Services', 'SoftServices', () => import('../../Pages(fix)/Soft-Services/SoftServices.js')) },
  'soft-equipment': { title: 'Soft Services equipment', ...page('Soft-Services/Equipment', 'Equipment', () => import('../../Pages(fix)/Soft-Services/Equipment/Equipment.js')) },
  'soft-maintenance': { title: 'Soft Services maintenance', ...page('Soft-Services/MaintenanceChecklist', 'MaintenanceChecklist', () => import('../../Pages(fix)/Soft-Services/MaintenanceChecklist/MaintenanceChecklist.js')) },
  'hard-services': { title: 'Hard Services', ...page('Hard-Services', 'HardServices', () => import('../../Pages(fix)/Hard-Services/HardServices.js')) },
  'hard-equipment': { title: 'Hard Services equipment', ...page('Hard-Services/Equipment', 'Equipment', () => import('../../Pages(fix)/Hard-Services/Equipment/Equipment.js')) },
  'hard-maintenance': { title: 'Hard Services maintenance', ...page('Hard-Services/MaintenanceChecklist', 'MaintenanceChecklist', () => import('../../Pages(fix)/Hard-Services/MaintenanceChecklist/MaintenanceChecklist.js')) },
});
