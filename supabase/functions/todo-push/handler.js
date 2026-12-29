const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function createTodoPushHandler({url,publicKey,serviceKey,push,fetcher=fetch}){
  return async req=>{
    const origin=req.headers.get('origin'),allowed=!origin||origin==='https://son-jw.github.io'||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const headers={'Cache-Control':'no-store',...(allowed&&origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'}:{})};
    const reply=(code,data)=>Response.json(data,{status:code,headers});
    if(!allowed)return reply(403,{error:'origin_denied'});
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
    if(!url||!serviceKey||!publicKey)return reply(503,{error:'server_not_ready'});
    let b;try{const text=await req.text();if(text.length>8192)throw Error();b=JSON.parse(text);}catch{return reply(400,{error:'invalid_request'});}
    async function api(path,body,key=serviceKey,token=serviceKey,method='POST'){
      const res=await fetcher(url+path,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
      if(!res.ok)throw Error('upstream_failed');return res.json();
    }
    const rpc=(name,body)=>api('/rest/v1/rpc/'+name,body);
    if(b?.action==='receipt'){
      if(!uuid.test(b.job_id)||!uuid.test(b.receipt_token))return reply(400,{error:'invalid_receipt'});
      try{return await rpc('mlp_push_receipt',{job:b.job_id,receipt:b.receipt_token})===true?reply(200,{recorded:true}):reply(401,{error:'invalid_receipt'});}catch{return reply(503,{error:'receipt_failed'});}
    }
    if(b?.job_id||b?.token){
      if(!uuid.test(b.job_id)||!uuid.test(b.token))return reply(401,{error:'invalid_job'});
      const args={job:b.job_id,secret:b.token};let claimed=false;
      try{
        const j=await rpc('mlp_push_claim',args);if(!j)return reply(401,{error:'invalid_or_consumed_job'});if(j.skip)return reply(200,{skipped:true});claimed=true;
        if(j.kind==='setup'){
          if(!j.keys?.publicKey){const keys=push.generateVAPIDKeys();await rpc('mlp_push_keys',{pub:keys.publicKey,priv:keys.privateKey});}
          await rpc('mlp_push_finish',{...args,result:'accepted'});return reply(200,{configured:true});
        }
        const slot=Number.isInteger(j.schedule_minute)?j.schedule_minute:480;
        const payload=JSON.stringify({title:j.kind==='test'?'Dayweave 테스트 알림':'Dayweave 할 일 알림',
          body:j.preview_body||(j.kind==='test'?'푸시가 연결되었습니다. 눌러서 할 일을 확인하세요.':'오늘 확인할 할 일이 있습니다. 눌러서 확인하세요.'),
          tag:j.kind==='test'?'mlp-test-'+b.job_id:'mlp-todo-'+j.day+'-'+slot,job_id:b.job_id,receipt_token:j.receipt_token,
          receipt_url:url+'/functions/v1/todo-push'});
        // Established library handles VAPID and payload encryption; transport is Web fetch.
        const details=push.generateRequestDetails(j.subscription,payload,{vapidDetails:{subject:'https://son-jw.github.io/my-life-planner/',...j.keys},TTL:600,urgency:'normal',topic:j.kind==='test'?'mlp-test':'mlp-todo-'+j.day+'-'+slot});
        const endpoint=new URL(details.endpoint);
        if(endpoint.protocol!=='https:'||endpoint.port||endpoint.username||endpoint.password||!(/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(endpoint.hostname)))throw Error('invalid_provider');
        const response=await fetcher(details.endpoint,{method:details.method,headers:details.headers,body:new Uint8Array(details.body),redirect:'error',signal:AbortSignal.timeout(15000)});
        const result=response.ok?'accepted':[404,410].includes(response.status)?'expired':'failed';
        await rpc('mlp_push_finish',{...args,result});return reply(response.ok?200:502,{result});
      }catch{
        if(claimed)try{await rpc('mlp_push_finish',{...args,result:'unknown'});}catch{}
        return reply(503,{error:'delivery_unknown'});
      }
    }
    if(!['status','register','disable','test','schedule'].includes(b?.action)||!uuid.test(b.device_id))return reply(400,{error:'invalid_request'});
    if(b.action==='schedule'&&(!Number.isInteger(b.daily_minute)||b.daily_minute<0||b.daily_minute>1439))return reply(400,{error:'invalid_push_time'});
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!token)return reply(401,{error:'sign_in_required'});
    try{
      const user=await api('/auth/v1/user',undefined,publicKey,token,'GET');
      if(!uuid.test(user?.id)||user.is_anonymous||!user.email_confirmed_at||await api('/rest/v1/rpc/mlp_check_access',{},publicKey,token)!==true)return reply(403,{error:'account_unavailable'});
      const result=b.action==='schedule'?await rpc('mlp_push_schedule',{owner_id:user.id,device:b.device_id,minute:b.daily_minute}):await rpc('mlp_push_user',{owner_id:user.id,device:b.device_id,action:b.action,sub:b.action==='register'?b.subscription:null});
      return reply(200,result);
    }catch{return reply(400,{error:'push_request_failed'});}
  };
}
