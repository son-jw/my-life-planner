const VERSION='__BUILD_VERSION__',CACHE='mlp-shell-'+VERSION,BASE=new URL('./',self.location.href);
const STATIC=['offline.html','assets/offline.css','assets/themes.css','src/appearance.js','src/offline.js','assets/icons/icon-192.png','assets/icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC.map(p=>new Request(new URL(p,BASE).href,{cache:'reload'}))))));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith('mlp-shell-')&&n!==CACHE).map(n=>caches.delete(n)))),self.clients.claim()])));
self.addEventListener('message',event=>{
  if(event.data?.type==='SKIP_WAITING')self.skipWaiting();
  if(event.data?.type==='GET_NOTIFICATION_CAPABILITIES')event.ports?.[0]?.postMessage({operationsSettings:true,receiptRetry:true,routeHandoff:true,version:VERSION});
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
async function requestRoute(client,route){
  if(typeof MessageChannel!=='function'||typeof client.postMessage!=='function')return null;
  return new Promise(resolve=>{
    const channel=new MessageChannel();let done=false;
    const finish=value=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value);};
    const timer=setTimeout(()=>finish(null),1200);
    channel.port1.onmessage=e=>finish(e.data?.handled===true&&e.data?.route===route?e.data:null);
    try{client.postMessage({type:'OPEN_NOTIFICATION_ROUTE',route},[channel.port2]);}catch{channel.port2.close();finish(null);}
  });
}
async function focusClient(client){try{await client?.focus();}catch{}}
async function openNotificationRoute(route){
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const candidates=windows.filter(c=>{try{const u=new URL(c.url);return u.origin===BASE.origin&&[BASE.pathname,BASE.pathname+'index.html'].includes(u.pathname);}catch{return false;}});
  candidates.sort((a,b)=>(Number(b.focused)*2+Number(b.visibilityState==='visible'))-(Number(a.focused)*2+Number(a.visibilityState==='visible')));
  const current=candidates[0],fallback=new URL('./',BASE);fallback.searchParams.set('mlp-notification',route);fallback.hash=route;
  if(current){
    const handled=await requestRoute(current,route);
    if(handled){await focusClient(current);return;}
    try{
      const navigated=await current.navigate(fallback.href);
      if(navigated){await requestRoute(navigated,route);await focusClient(navigated);return;}
    }catch{}
  }
  // Cold starts keep the existing in-scope hash route; an existing returned
  // PWA client also receives the route explicitly in case the OS only focused it.
  const opened=await self.clients.openWindow(new URL('#'+route,BASE).href);
  if(opened){await requestRoute(opened,route);await focusClient(opened);}
}
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
  const d=event.notification.data,operations=d?.category==='operations'||/^mlp-ops-(test|personal_backup|group_backup|morning_push)-\d{4}-\d{2}-\d{2}$/.test(d?.tag||'');
  await Promise.all([receipt(d),openNotificationRoute(operations?'settings':'tasks')]);
})());});
