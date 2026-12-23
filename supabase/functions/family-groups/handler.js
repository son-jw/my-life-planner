const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function createFamilyHandler({url,publicKey,serviceKey,fetcher=fetch}){return async req=>{
 const origin=req.headers.get('origin'),allowed=!origin||origin==='https://son-jw.github.io'||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
 const headers={'Cache-Control':'no-store',...(allowed&&origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'}:{})};
 const reply=(s,b)=>Response.json(b,{status:s,headers});
 if(!allowed)return reply(403,{error:'origin_denied'});if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});if(!url||!publicKey||!serviceKey)return reply(503,{error:'not_ready'});
 let b;try{const raw=await req.text();if(raw.length>16384)throw Error();b=JSON.parse(raw);if(!b?.action?.startsWith?.('calendar_')&&raw.length>4096)throw Error();}catch{return reply(400,{error:'invalid_request'});}
 if(!['list','create','detail','preview','accept','invite','revoke','remove','leave','nickname','calendar_list','calendar_create','calendar_update','calendar_delete'].includes(b?.action))return reply(400,{error:'invalid_action'});
 for(const k of ['gid','target','request_key','eid'])if(b[k]!=null&&!uuid.test(b[k]))return reply(400,{error:'invalid_request'});
 if(b.version!=null&&(!Number.isInteger(b.version)||b.version<1||b.version>2147483647))return reply(400,{error:'invalid_request'});
 if(b.token!=null&&!/^[0-9a-f]{64}$/.test(b.token))return reply(400,{error:'invalid_invite'});
 const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!token)return reply(401,{error:'sign_in_required'});
 async function api(path,body,key,bearer,method='POST'){const r=await fetcher(url+path,{method,headers:{apikey:key,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Object.assign(Error(),{status:r.status});return r.json();}
 let user;try{user=await api('/auth/v1/user',undefined,publicKey,token,'GET');if(!uuid.test(user?.id)||user.is_anonymous||!user.email_confirmed_at||await api('/rest/v1/rpc/mlp_check_access',{},publicKey,token)!==true)throw Error();}catch{return reply(401,{error:'sign_in_required'});}
 try{if(b.action.startsWith('calendar_'))return reply(200,await api('/rest/v1/rpc/mlp_family_calendar',{actor:user.id,action:b.action.slice(9),gid:b.gid||null,eid:b.eid||null,expected_version:b.version??null,payload:b.payload??{}},serviceKey,serviceKey));
 return reply(200,await api('/rest/v1/rpc/mlp_family_action',{actor:user.id,action:b.action,gid:b.gid||null,target:b.target||null,title:b.title??null,nick:b.nickname??null,token:b.token??null,request_key:b.request_key||null},serviceKey,serviceKey));}
 catch(e){return reply(e.status===409?409:400,{error:e.status===409?'calendar_conflict':'group_request_failed'});}
};}
