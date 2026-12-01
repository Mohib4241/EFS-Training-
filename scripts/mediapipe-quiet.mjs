import {readFile} from 'node:fs/promises';
// MediaPipe's bundle phones home to Google's logging endpoint on a timer. Replace its flush with a no-op that just empties the
// buffer (the site's CSP blocks the request anyway). The build fails loudly if the vendor code changes shape.
export const quiet={name:'mediapipe-no-telemetry',setup(build){build.onLoad({filter:/vision_bundle\.mjs$/},async args=>{
 const text=await readFile(args.path,'utf8'),needle='flush(t,e){if(this.error)e?.("net-send-failed");';
 if(text.split(needle).length!==2)throw new Error('MediaPipe logging code changed: re-check the telemetry patch in build.mjs');
 return {contents:text.replace(needle,'flush(t,e){this.i=[];t?.();return;if(this.error)e?.("net-send-failed");'),loader:'js'};
});}};
