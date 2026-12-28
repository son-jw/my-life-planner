const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const labels={personal_backup:'개인 백업',group_backup:'그룹 일정 백업',morning_push:'오전 8시 TODO 푸시',test:'운영 알림 테스트'};
export function createOperationsHandler({url,publicKey,serviceKey,push,fetcher=fetch}){
 return async req=>{
  const origin=req.headers.get('origin'),allowed=!origin||origin==='https://son-jw.github.io'||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const headers={'Cache-Control':'no-store',...(allowed&&origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'}:{})};
  const reply=(status,body)=>Response.json(body,{status,headers});
  if(!allowed)return reply(403,{error:'origin_denied'});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
  if(!url||!publicKey||!serviceKey)return reply(503,{error:'server_not_ready'});
  let input;try{const text=await req.text();if(text.length>1024)throw Error();input=JSON.parse(text);}catch{return reply(400,{error:'invalid_request'});}
  async function api(path,body,key=serviceKey,token=serviceKey,method='POST'){
   const r=await fetcher(url+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
   if(!r.ok){const e=Error('upstream_failed');e.status=r.status;throw e;}return r.json();
  }
  const rpc=(name,body)=>api('/rest/v1/rpc/'+name,body);
  if(input?.action==='receipt'){
   if(!uuid.test(input.job_id)||!uuid.test(input.receipt_token))return reply(401,{error:'invalid_receipt'});
   try{return await rpc('mlp_ops_receipt',{job:input.job_id,receipt:input.receipt_token})===true?reply(200,{recorded:true}):reply(401,{error:'invalid_receipt'});}catch{return reply(503,{error:'receipt_failed'});}
  }
  if(input?.job_id||input?.token){
   if(!uuid.test(input.job_id)||!uuid.test(input.token))return reply(401,{error:'invalid_job'});
   const args={job:input.job_id,secret:input.token};let claimed=false;
   try{
    const j=await rpc('mlp_ops_claim',args);if(!j)return reply(401,{error:'invalid_or_consumed_job'});if(j.skip)return reply(200,{skipped:true});claimed=true;
    if(!Object.hasOwn(labels,j.kind)||!/^\d{4}-\d{2}-\d{2}$/.test(j.day)||!uuid.test(j.receipt_token))throw Error('invalid_job');
    const payload=JSON.stringify({title:j.kind==='test'?'Dayweave 운영 알림 테스트':'Dayweave 운영 확인 필요',
     body:j.kind==='test'?'관리자 실패 알림 연결 테스트입니다. 눌러서 운영 상태를 확인하세요.':labels[j.kind]+' 점검에서 확인이 필요합니다. 눌러서 운영 상태를 확인하세요.',
     category:'operations',tag:'mlp-ops-'+j.kind+'-'+j.day,job_id:input.job_id,receipt_token:j.receipt_token,receipt_url:url+'/functions/v1/ops-alerts'});
    const details=push.generateRequestDetails(j.subscription,payload,{vapidDetails:{subject:'https://son-jw.github.io/my-life-planner/',...j.keys},TTL:600,urgency:'normal',topic:'mlp-ops-'+j.kind});
    const endpoint=new URL(details.endpoint);
    if(endpoint.protocol!=='https:'||endpoint.port||endpoint.username||endpoint.password||!(/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(endpoint.hostname)))throw Error('invalid_provider');
    const response=await fetcher(details.endpoint,{method:details.method,headers:details.headers,body:new Uint8Array(details.body),redirect:'error',signal:AbortSignal.timeout(15000)});
    const result=response.ok?'accepted':[404,410].includes(response.status)?'expired':'failed';
    if(await rpc('mlp_ops_finish',{...args,result})!==true)throw Error('finish_unconfirmed');
    return reply(response.ok?200:502,{result});
   }catch{
    if(claimed)try{await rpc('mlp_ops_finish',{...args,result:'unknown'});}catch{}
    return reply(503,{error:'delivery_unknown'});
   }
  }
  if(!['status','test'].includes(input?.action))return reply(400,{error:'invalid_request'});
  const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!token)return reply(401,{error:'sign_in_required'});
  let user;try{user=await api('/auth/v1/user',undefined,publicKey,token,'GET');}catch{return reply(401,{error:'sign_in_required'});}
  if(!uuid.test(user?.id)||user.is_anonymous||!user.email_confirmed_at)return reply(403,{error:'administrator_required'});
  try{return reply(200,await rpc('mlp_ops_user',{actor:user.id,action:input.action}));}
  catch(e){return reply([403,409,429].includes(e.status)?e.status:503,{error:e.status===429?'test_limit':e.status===409?'no_admin_device':e.status===403?'administrator_required':'monitor_unavailable'});}
 };
}
