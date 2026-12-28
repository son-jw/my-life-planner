const VERSION='__BUILD_VERSION__',CACHE='mlp-shell-'+VERSION,BASE=new URL('./',self.location.href);
const STATIC=['offline.html','assets/offline.css','assets/themes.css','src/appearance.js','src/offline.js','assets/icons/icon-192.png','assets/icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC.map(p=>new Request(new URL(p,BASE).href,{cache:'reload'}))))));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith('mlp-shell-')&&n!==CACHE).map(n=>caches.delete(n)))),self.clients.claim()])));
self.addEventListener('message',event=>{
  if(event.data?.type==='SKIP_WAITING')self.skipWaiting();
  if(event.data?.type==='GET_NOTIFICATION_CAPABILITIES')event.ports?.[0]?.postMessage({operationsSettings:true,receiptRetry:true,version:VERSION});
});
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(event.request.mode==='navigate'&&u.origin===BASE.origin&&u.pathname.startsWith(BASE.pathname)){
    event.respondWith(fetch(event.request,{cache:'no-store'}).catch(()=>caches.match(new URL('offline.html',BASE).href)));
  }else if(event.request.method==='GET'&&STATIC.some(p=>u.href===new URL(p,BASE).href)){
    event.respondWith(caches.match(event.request).then(r=>r||fetch(event.request)));
  }
});
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
async function receipt(d){
  if(!uuid.test(d?.job_id)||!uuid.test(d?.receipt_token)||!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/functions\/v1\/(todo-push|ops-alerts)$/.test(d?.receipt_url||''))return;
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
    try{
      const r=await fetch(d.receipt_url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'receipt',job_id:d.job_id,receipt_token:d.receipt_token}),cache:'no-store',redirect:'error',signal:controller.signal});
      if(r.ok)return (await r.json()).recorded===true;
      if(r.status<500)return false; // Invalid/expired capabilities and rate limits are final.
    }catch{}finally{clearTimeout(timer);}
    if(attempt<2)await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
  }
  return false;
}
self.addEventListener('push',event=>event.waitUntil((async()=>{
  let d={};try{d=event.data?.json()||{};}catch{}
  await self.registration.showNotification(typeof d.title==='string'?d.title.slice(0,100):'Dayweave',{
    body:typeof d.body==='string'?d.body.slice(0,200):'할 일을 확인해 주세요.',icon:new URL('assets/icons/icon-192.png',BASE).href,
    badge:new URL('assets/icons/icon-192.png',BASE).href,tag:typeof d.tag==='string'?d.tag.slice(0,100):'mlp-todo',renotify:false,data:d});
  await receipt(d);
})()));
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
  const d=event.notification.data,operations=d?.category==='operations'||/^mlp-ops-(test|personal_backup|group_backup|morning_push)-\d{4}-\d{2}-\d{2}$/.test(d?.tag||'');
  await Promise.all([receipt(d),(async()=>{
    const target=new URL(operations?'#settings':'#tasks',BASE).href,windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const current=windows.find(c=>{const u=new URL(c.url);return u.origin===BASE.origin&&u.pathname.startsWith(BASE.pathname);});
    if(current){await current.navigate(target);await current.focus();}else await self.clients.openWindow(target);
  })()]);
})());});
