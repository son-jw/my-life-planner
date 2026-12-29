const VERSION='local-recovery-v2';
async function report(kind,result){
 try{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){try{const u=new URL(client.url);if(u.origin===self.location.origin&&u.pathname==='/setup/')client.postMessage({type:'LOCAL_PUSH_RECEIPT',kind,result});}catch{}}
 }catch{}
}
async function receipt(data,kind){
 for(let attempt=0;attempt<3;attempt++){
  let retry=true;
  try{
   const options={cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)};
   const page=await fetch('/setup/',options);
   if(!page.ok){retry=page.status>=500;throw Error('setup_failed');}
   const html=await page.text(),csrf=html.match(/id="csrf" type="hidden" value="([a-f0-9]+)"/)?.[1];
   if(!csrf){retry=false;throw Error('csrf_missing');}
   const r=await fetch('/setup/push/receipt',{...options,method:'POST',headers:{'Content-Type':'application/json','x-recovery-csrf':csrf},body:JSON.stringify({id:data.id,token:data.token,kind})});
   if(!r.ok){retry=r.status>=500;throw Error('receipt_failed');}
   if((await r.json()).recorded!==true){retry=false;throw Error('receipt_unconfirmed');}
   await report(kind,'recorded');return true;
  }catch{
   if(!retry||attempt===2){await report(kind,'failed');return false;}
  }
  await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
 }
}
async function openSetup(){
 const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const current=windows.find(c=>{const u=new URL(c.url);return u.origin===self.location.origin&&u.pathname==='/setup/';});
 if(current){try{await current.focus();return;}catch{}}
 await self.clients.openWindow('/setup/');
}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{if(e.data?.type==='LOCAL_PUSH_CAPABILITIES')e.ports?.[0]?.postMessage({version:VERSION});});
self.addEventListener('push',e=>e.waitUntil((async()=>{const p=e.data?.json(),d={...p,id:p?.job_id,token:p?.receipt_token};if(!d.id||!d.token)return;await self.registration.showNotification('로컬 복구 검증 · '+d.title,{body:d.body,data:d,tag:'dayweave-local-'+d.id});await receipt(d,'displayed');})()));
self.addEventListener('notificationclick',e=>{
 const data=e.notification.data;e.notification.close();
 e.waitUntil(Promise.allSettled([report('clicked','started'),receipt(data,'clicked'),openSetup()]));
});
self.addEventListener('notificationclose',e=>e.waitUntil(report('closed','received')));
