// Service: registering the (do-nothing) service worker is what lets the browser offer "Install app".
export function registerInstallSupport(){
 if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
}
