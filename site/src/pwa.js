let registration,installPrompt;
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
export async function initializePwa(onChange=()=>{}){
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;onChange();});
  window.addEventListener('appinstalled',()=>{installPrompt=null;onChange();});
  if(!('serviceWorker' in navigator))return;
  try{
    registration=await navigator.serviceWorker.register(new URL('../sw.js',import.meta.url).pathname,{scope:new URL('../',import.meta.url).pathname,updateViaCache:'none'});
    const changed=()=>onChange();registration.addEventListener('updatefound',()=>registration.installing?.addEventListener('statechange',changed));
    if(!navigator.serviceWorker.controller&&registration.waiting)registration.waiting.postMessage({type:'SKIP_WAITING'});
    onChange();
  }catch{onChange();}
}
export function installationStatus(){return {installed:standalone(),canInstall:!!installPrompt,updateReady:!!registration?.waiting,supported:'serviceWorker' in navigator};}
export async function installPwa(){if(!installPrompt)return false;const p=installPrompt;installPrompt=null;await p.prompt();return (await p.userChoice).outcome==='accepted';}
export function updatePwa(){navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true});registration?.waiting?.postMessage({type:'SKIP_WAITING'});}
export function pushSupported(){return globalThis.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in globalThis&&'Notification' in globalThis;}
export function deviceId(userId){const key='mlp.push.device.'+userId;let id=localStorage.getItem(key);if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id||'')){id=crypto.randomUUID();localStorage.setItem(key,id);}return id;}
async function worker(){if(!pushSupported())throw Error('이 브라우저는 푸시 알림을 지원하지 않습니다. Android Chrome으로 열어 주세요.');if(!registration)throw Error('설치 기능을 준비 중입니다. 잠시 후 다시 시도해 주세요.');return navigator.serviceWorker.ready;}
function keyBytes(key){const s=atob(key.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(s,c=>c.charCodeAt(0));}
export async function enablePush(cloud){
  if(!pushSupported())throw Error('이 브라우저는 푸시 알림을 지원하지 않습니다.');
  // Call permission synchronously from the user's button interaction.
  const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
  if(permission!=='granted')throw Error('알림이 허용되지 않았습니다. 브라우저의 사이트 설정에서 알림을 허용해 주세요.');
  const id=deviceId(cloud.user.id),state=await cloud.pushRequest('status',id);
  if(!state.configured)throw Error('푸시 서버를 준비 중입니다. 잠시 후 다시 시도해 주세요.');
  const r=await worker();let sub=await r.pushManager.getSubscription();
  // An expired provider endpoint can remain in the browser even with the same
  // VAPID key. Renew it on this explicit user interaction instead of reusing it.
  if(sub){const current=new Uint8Array(sub.options.applicationServerKey||[]),expected=keyBytes(state.public_key);if(state.last_result==='expired'||current.length!==expected.length||current.some((b,i)=>b!==expected[i])){if(await sub.unsubscribe()!==true)throw Error('이전 알림 연결을 해제하지 못했습니다. 잠시 후 다시 눌러 주세요.');sub=null;}}
  if(!sub)sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(state.public_key)});
  try{return await cloud.pushRequest('register',id,{subscription:sub.toJSON()});}
  catch(error){await sub.unsubscribe().catch(()=>{});throw error;}
}
export async function disablePush(cloud,{logout=false}={}){
  let failed=false;
  try{await cloud.pushRequest('disable',deviceId(cloud.user.id));}catch{failed=true;}
  try{if(registration){const sub=await registration.pushManager.getSubscription();if(sub)await sub.unsubscribe();}}catch{failed=true;}
  if(failed&&!logout)throw Error('수신 해제를 완전히 확인하지 못했습니다. 연결 후 다시 눌러 주세요.');
}
export async function pushState(cloud){return cloud.pushRequest('status',deviceId(cloud.user.id));}
export async function testPush(cloud){return cloud.pushRequest('test',deviceId(cloud.user.id));}
