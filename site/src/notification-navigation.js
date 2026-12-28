const routes=new Set(['settings','tasks']);
// A full navigation fallback carries only a fixed route, never receipt/Auth tokens.
export function notificationLaunch(href,base){
 try{
  const u=new URL(href),root=new URL(base);
  if(u.origin!==root.origin||![root.pathname,root.pathname+'index.html'].includes(u.pathname))return null;
  const values=u.searchParams.getAll('mlp-notification');if(values.length!==1||!routes.has(values[0]))return null;
  const route=values[0];u.searchParams.delete('mlp-notification');u.hash=route;
  return {route,cleanUrl:u.href};
 }catch{return null;}
}
export function listenNotificationRoutes(onRoute,serviceWorker=globalThis.navigator?.serviceWorker){
 if(!serviceWorker)return ()=>{};
 const listener=event=>{
  if(!serviceWorker.controller||event.source!==serviceWorker.controller||event.data?.type!=='OPEN_NOTIFICATION_ROUTE'||!routes.has(event.data.route))return;
  let blocked=true;try{blocked=onRoute(event.data.route)===false;}catch{}
  event.ports?.[0]?.postMessage({handled:true,blocked,route:event.data.route});
 };
 serviceWorker.addEventListener('message',listener);
 return ()=>serviceWorker.removeEventListener('message',listener);
}
