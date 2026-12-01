import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,rmSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {build} from 'esbuild';
import {parseRoute,formatRoute,describeRoute} from '../src/react/models/route.model.js';
import {HARD_TREE,TRACKS,catalogueCards} from '../src/react/models/catalogue.model.js';

const {neighbourMachine}=await import('../src/screens/machine-order.js');
const root=fileURLToPath(new URL('../',import.meta.url));

test('React routes keep the classic app addresses, and every address round-trips',()=>{
 for(const hash of ['#home','#junior-103','#junior-429','#junior-103/maintenance','#hyper-2000b','#hyper-2000b/maintenance','#hard-services','#hard-maintenance','#equipment/motor-1ph','#equipment/megger/experiment','#equipment/cascade/maintenance','#equipment/alternator/maintenance/2'])assert.equal(formatRoute(parseRoute(hash)),hash);
 assert.equal(parseRoute('#maintenance').page,'soft-checklist');assert.equal(parseRoute('#maintenance/hyper-2000b').page,'scrubber');
 for(const bad of ['','#nope','#equipment/nope','#__proto__','#constructor'])assert.equal(parseRoute(bad).page,'home',bad);
 assert.equal(parseRoute('#equipment/megger/maintenance/0').checklist,undefined);
 assert.deepEqual(describeRoute(parseRoute('#junior-429/maintenance')),{title:'Junior 429 maintenance',breadcrumb:['Soft Services','Equipment','Vacuum Cleaner','Wet','CleanTech','Junior 429','Maintenance checklist']});
});

test('the React catalogue lists the same equipment as the shared content',()=>{
 const leaves=nodes=>nodes.flatMap(n=>n.children?leaves(n.children):[n]);
 assert.equal(leaves(HARD_TREE).filter(n=>n.to).length,6);
 assert.equal(TRACKS.flatMap(t=>t.items).length,9,'nine machines');
 assert.equal(catalogueCards(true).flatMap(c=>c.links).length,18,'three checklists each');
});

// Render the views to markup: bundle the JSX for Node, then compare the words with the classic page.
const words=markup=>markup.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&mdash;/g,'—').replace(/&#x27;/g,"'").replace(/\s+/g,' ').replace(/ ([.,])/g,'$1').trim();
test('the React home and catalogue pages render, and the home page says what the classic one says',async()=>{
 const dir=join(root,'tmp/react-test');mkdirSync(dir,{recursive:true});
 try{
  const outfile=join(dir,'views.mjs');
  await build({stdin:{contents:`import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {HomePage} from './views/pages/HomePage.jsx';import {CataloguePage} from './views/pages/CataloguePage.jsx';export const home=()=>renderToStaticMarkup(createElement(HomePage));export const catalogue=()=>renderToStaticMarkup(createElement(CataloguePage,{inspection:false}));`,resolveDir:join(root,'src/react'),loader:'js'},outfile,bundle:true,platform:'node',format:'esm',jsx:'automatic',packages:'external',logLevel:'silent'});
  const views=await import(pathToFileURL(outfile).href);
  const classic=readFileSync(join(root,'src/index.html'),'utf8'),section=classic.slice(classic.indexOf('<section id="home"'),classic.indexOf('<section id="module"'));
  const mine=words(views.home()),theirs=words(section);let at=0;while(at<theirs.length&&mine[at]===theirs[at])at++;assert.ok(mine===theirs,'differs at '+at+' | react: '+mine.slice(at-60,at+90)+' | classic: '+theirs.slice(at-60,at+90));
  assert.equal((views.catalogue().match(/<article>/g)||[]).length,6);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a palm flick steps through the nine machines in the same order in both apps',()=>{
 assert.deepEqual(neighbourMachine('module','junior-429',1),['scrubber']);
 assert.deepEqual(neighbourMachine('scrubber',undefined,1),['hardlab','motor-1ph']);
 assert.deepEqual(neighbourMachine('module','junior-103',-1),['hardlab','cascade']);
});

test('the React home page never downloads the equipment screens or three.js',async()=>{
 const result=await build({entryPoints:[join(root,'src/react/main.jsx')],outdir:join(root,'tmp/never-written'),write:false,bundle:true,splitting:true,format:'esm',jsx:'automatic',metafile:true,absWorkingDir:root,loader:{'.woff2':'file','.png':'file','.html':'text','.hud':'text'},define:{__MP_WASM_BASE__:'""',__MP_MODEL__:'""',__HAND_WORKER__:'""'},logLevel:'silent'});
 const outputs=result.metafile.outputs,entry=Object.keys(outputs).find(key=>outputs[key].entryPoint?.endsWith('src/react/main.jsx'));
 const eager=new Set([entry]);for(const key of eager)for(const i of outputs[key].imports)if(i.kind==='import-statement'&&outputs[i.path])eager.add(i.path);
 const sources=[...eager].flatMap(key=>Object.keys(outputs[key].inputs));
 for(const pattern of [/node_modules\/three\//,/screens\.service/,/hard-lab\.js/,/src\/viewer\.js/,/src\/guidance\.js/,/mediapipe/])assert.ok(!sources.some(file=>pattern.test(file)),`${pattern} stays out of the first load`);
});
