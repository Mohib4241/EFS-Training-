// The classic app's own code: navigation (app.js) and the vacuum screen it was split into, which the React app shares.
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(`../../src/${path}`,import.meta.url),'utf8');
export const appSource=()=>read('app.js')+read('screens/vacuum-screen.js');
