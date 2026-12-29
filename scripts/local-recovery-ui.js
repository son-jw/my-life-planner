const csrf=document.querySelector('#csrf').value,message=document.querySelector('#message');
const token=()=>{for(const store of [sessionStorage,localStorage]){try{const value=JSON.parse(store.getItem('mlp.auth.v1.127.0.0.1'));if(value?.access_token)return value.access_token;}catch{}}return null;};
async function api(path,body,auth=false){const t=token();if(auth&&!t)throw Error('로컬 앱에서 먼저 Google 로그인해 주세요.');const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-recovery-csrf':csrf,...(auth?{Authorization:'Bearer '+t}:{})},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw Error(b.error||'작업을 확인해 주세요.');return b;}
for(const id of ['backup','google'])document.querySelector('#'+id).addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget;try{const data=Object.fromEntries(new FormData(f));await api('/setup/'+id,data);f.reset();message.textContent='접수했습니다. 아래 상태가 바뀔 때까지 기다려 주세요.';}catch(e){message.textContent=e.message;}});
async function status(){try{const s=await(await fetch('/setup/status')).json();document.querySelector('#status').textContent=[s.status,s.busy?'작업 진행 중':'',`DB 접근 검사 ${s.databaseChecks}개 · Storage API 검사 ${s.storageChecks}개`,`푸시 발송 ${s.pushSent} · 표시 ${s.pushDisplayed} · 클릭 ${s.pushClicked}`,s.lastError?'확인 필요: '+s.lastError:''].filter(Boolean).join('\n');}catch{document.querySelector('#status').textContent='로컬 서버 연결을 확인해 주세요.';}}
document.querySelector('#auth-check').addEventListener('click',async()=>{try{
 const key='mlp.auth.v1.127.0.0.1',store=[sessionStorage,localStorage].find(s=>s.getItem(key));
 if(!store)throw Error('로컬 앱에서 먼저 Google 로그인해 주세요.');
 const old=JSON.parse(store.getItem(key)),r=await api('/setup/auth-check',{refreshToken:old.refresh_token},true);
 store.setItem(key,JSON.stringify(r.session));message.textContent=`기존 UUID·세션 갱신·개인 데이터 격리 확인, Storage 권한 ${r.storageChecks}건 확인했습니다.`;
 }catch(e){message.textContent=e.message;}});
async function readyPushWorker(r){
 const worker=r.installing||r.waiting||r.active;
 if(!worker)throw Error('로컬 알림 워커를 확인해 주세요.');
 if(worker.state!=='activated')await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>finish(Error('로컬 알림 워커 활성화 시간이 초과했습니다.')),10000);
  const changed=()=>{if(worker.state==='activated')finish();else if(worker.state==='redundant')finish(Error('로컬 알림 워커를 다시 준비해 주세요.'));};
  function finish(error){clearTimeout(timer);worker.removeEventListener('statechange',changed);error?reject(error):resolve();}
  worker.addEventListener('statechange',changed);changed();
 });
 await new Promise((resolve,reject)=>{
  const channel=new MessageChannel(),timer=setTimeout(()=>finish(false),5000);
  function finish(ok){clearTimeout(timer);channel.port1.close();ok?resolve():reject(Error('로컬 알림 워커 버전을 확인할 수 없습니다. 화면을 새로고침해 주세요.'));}
  channel.port1.onmessage=e=>finish(e.data?.version==='local-recovery-v2');
  worker.postMessage({type:'LOCAL_PUSH_CAPABILITIES'},[channel.port2]);
 });
}
navigator.serviceWorker?.addEventListener('message',e=>{
 if(e.source?.scriptURL!==new URL('/setup/push-sw.js',location.origin).href||e.data?.type!=='LOCAL_PUSH_RECEIPT')return;
 const {kind,result}=e.data;
 if(kind==='clicked')message.textContent=result==='recorded'?'알림 클릭 응답을 서버에 저장했습니다.':result==='started'?'알림 클릭 이벤트를 받았습니다. 서버 응답을 확인하고 있습니다.':'알림 클릭 응답 저장에 실패했습니다. 서버 연결과 상태를 확인해 주세요.';
 if(kind==='displayed'&&result==='failed')message.textContent='알림은 표시했지만 표시 응답 저장에 실패했습니다.';
 if(kind==='closed')message.textContent='알림 닫기 이벤트를 받았습니다. 클릭 기록은 서버 집계에서 확인해 주세요.';
 status();
});
document.querySelector('#push').addEventListener('click',async()=>{try{
 if(!token())throw Error('로컬 앱에서 먼저 Google 로그인해 주세요.');
 const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('브라우저 알림 허용이 필요합니다.');
 const {publicKey}=await api('/setup/push-key',{},true);
 const r=await navigator.serviceWorker.register('/setup/push-sw.js',{scope:'/setup/',updateViaCache:'none'});await readyPushWorker(r);
 const b64=publicKey.replace(/-/g,'+').replace(/_/g,'/'),key=Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length/4)*4,'=')),c=>c.charCodeAt(0));
 const sub=await r.pushManager.getSubscription()||await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 await api('/setup/push-test',{subscription:sub.toJSON()},true);message.textContent='발송을 요청했습니다. 알림이 보이면 클릭해 주세요.';
 }catch(e){message.textContent=e.message;}});
setInterval(status,3000);status();
