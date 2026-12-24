const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function createGroupBackupHandler({url,publicKey,serviceKey,fetcher=fetch}){return async req=>{
 const origin=req.headers.get('origin'),allowed=!origin||origin==='https://son-jw.github.io'||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
 const headers={'Cache-Control':'no-store',...(allowed&&origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'}:{})};
 const reply=(status,body)=>Response.json(body,{status,headers});
 if(!allowed)return reply(403,{error:'origin_denied'});if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});if(!url||!publicKey||!serviceKey)return reply(503,{error:'not_ready'});
 const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!token)return reply(401,{error:'sign_in_required'});
 async function api(path,body,key,bearer,method='POST'){const r=await fetcher(url+path,{method,headers:{apikey:key,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Object.assign(Error(),{status:r.status});return r.json();}
 let user;try{user=await api('/auth/v1/user',undefined,publicKey,token,'GET');if(!uuid.test(user?.id)||user.is_anonymous||!user.email_confirmed_at||await api('/rest/v1/rpc/mlp_check_access',{},publicKey,token)!==true)throw Error();}catch{return reply(401,{error:'sign_in_required'});}
 let b;try{const raw=await req.text();if(new TextEncoder().encode(raw).length>21037056)return reply(413,{error:'backup_size_limit'});b=JSON.parse(raw);}catch{return reply(400,{error:'invalid_request'});}
 if(!['list','create','download','preview','restore','file_preview','file_restore'].includes(b?.action)||!uuid.test(b.gid)||b.bid!=null&&!uuid.test(b.bid)||b.expected_state!=null&&!/^[0-9a-f]{64}$/.test(b.expected_state))return reply(400,{error:'invalid_request'});
 try{return reply(200,await api('/rest/v1/rpc/mlp_group_backup',{actor:user.id,action:b.action,gid:b.gid,bid:b.bid??null,payload:b.payload??null,expected_state:b.expected_state??null},serviceKey,serviceKey));}
 catch(e){const status=[403,409,413,422,429].includes(e.status)?e.status:e.status===401?403:503;return reply(status,{error:status===409?'backup_preview_stale':'backup_request_failed'});}
};}
