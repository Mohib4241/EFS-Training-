// Builds the React app into dist/next/, beside the classic app. Run after build.mjs: it clears dist/ and builds the files the two
// apps share (the hand-tracking worker, model and WebAssembly, the recorded voice, icons and the install manifest).
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {gzipSync,brotliCompressSync,constants} from 'node:zlib';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {join,basename,extname} from 'node:path';
import {quiet} from './mediapipe-quiet.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),out=join(root,'dist/next');
await mkdir(out,{recursive:true});

const shared=await readdir(join(root,'dist/static'));
const find=pattern=>{const name=shared.find(file=>pattern.test(file));if(!name)throw new Error(`dist/static is missing ${pattern}: run build.mjs first`);return name;};
const define={'process.env.NODE_ENV':'"production"',__MP_WASM_BASE__:JSON.stringify(`/static/${find(/^mediapipe-[\d.]+$/)}`),__MP_MODEL__:JSON.stringify(`/static/${find(/^hand_landmarker-[A-Za-z0-9]+\.task$/)}`),__HAND_WORKER__:JSON.stringify(`/static/${find(/^hand-worker-[A-Za-z0-9]+\.js$/)}`)};
const result=await build({entryPoints:{app:join(root,'src/react/main.jsx')},outdir:out,publicPath:'/next/',entryNames:'[name]-[hash]',chunkNames:'[name]-[hash]',assetNames:'[name]-[hash]',bundle:true,splitting:true,minify:true,format:'esm',target:'es2022',jsx:'automatic',loader:{'.woff2':'file','.png':'file','.html':'text','.hud':'text'},define,plugins:[quiet],alias:{'@mediapipe/tasks-vision':join(root,'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs')},legalComments:'eof',metafile:true,absWorkingDir:root,logLevel:'warning'});

const outputs=Object.entries(result.metafile.outputs),[js,meta]=outputs.find(([,m])=>m.entryPoint?.endsWith('main.jsx'));
const href=file=>`/next/${basename(file)}`,local=file=>join(out,basename(file));
// every chunk the entry imports statically, however deep
const eager=new Set(),walk=file=>{for(const i of result.metafile.outputs[file].imports)if(i.kind==='import-statement'){const key=outputs.map(([k])=>k).find(k=>basename(k)===basename(i.path));if(key&&!eager.has(key)){eager.add(key);walk(key);}}};
walk(js);
// the recorded voice, icons and install manifest come from the classic page, so both apps use the same files
const classic=await readFile(join(root,'dist/index.html'),'utf8');
const take=pattern=>{const found=classic.match(pattern)?.[0];if(!found)throw new Error(`dist/index.html has no ${pattern}`);return found;};
const head=[/<meta name="description"[^>]*>/,/<link rel="icon"[^>]*>/,/<link rel="manifest"[^>]*>/,/<meta name="theme-color"[^>]*>/].map(take).join('');
const html=`<!doctype html><html lang="en" data-look="studio"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<title>Learning Academy</title><link rel="stylesheet" href="${href(meta.cssBundle)}">${[...eager].map(file=>`<link rel="modulepreload" href="${href(file)}">`).join('')}</head><body><div id="root"></div>${take(/<script type="application\/json" id="guide-audio">.*?<\/script>/)}<script type="module" src="${href(js)}"></script></body></html>`;
await writeFile(join(out,'index.html'),html);

// precompressed, as build.mjs does, so the server never compresses per request
for(const name of await readdir(out)){
 if(!['.html','.js','.css','.woff2'].includes(extname(name)))continue;
 const body=await readFile(join(out,name));
 await writeFile(join(out,`${name}.br`),brotliCompressSync(body,{params:{[constants.BROTLI_PARAM_QUALITY]:11}}));
 await writeFile(join(out,`${name}.gz`),gzipSync(body,{level:9}));
}
let first=gzipSync(html,{level:9}).length;
for(const file of [js,meta.cssBundle,...eager])first+=gzipSync(await readFile(local(file)),{level:9}).length;
console.log(`React app built: dist/next/ · first load (html + css + entry + ${eager.size} preloaded) ${(first/1024).toFixed(1)} KB gzip`);
