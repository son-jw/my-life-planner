// Pure Web APIs: testable with Node, hosted by Deno. Never log payloads or keys.
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const bucket='mlp-daily-backups';
export function createDailyBackupHandler({url,serviceKey,fetcher=fetch}){
  return async request=>{
    const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
    if(request.method!=='POST')return reply(405,{error:'method_not_allowed'});
    if(!url||!serviceKey)return reply(503,{error:'server_not_ready'});
    let input;try{if(Number(request.headers.get('content-length'))>1024)return reply(400,{error:'invalid_job'});const text=await request.text();if(text.length>1024)throw Error();input=JSON.parse(text);}catch{return reply(400,{error:'invalid_job'});}
    if(!uuid.test(input?.job_id)||!uuid.test(input?.token))return reply(401,{error:'invalid_job'});
    const args={job_id:input.job_id,job_token:input.token};
    async function api(path,body,method='POST',extra={}){
      const response=await fetcher(url+path,{method,headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json',...extra},body:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw Error('server_request_failed');
      return response.json();
    }
    const rpc=(name,body)=>api('/rest/v1/rpc/'+name,body);
    let phase='snapshot_failed';
    try{
      const job=await rpc('mlp_backup_claim',args);
      if(!job)return reply(401,{error:'invalid_or_consumed_job'});
      if(!uuid.test(job.user_id)||!new RegExp('^'+job.user_id+'/\\d{4}-\\d{2}-\\d{2}/'+input.job_id+'\\.json$').test(job.object_path))throw Error('invalid_path');
      const content=JSON.stringify(job.payload);
      if(job.payload?.format!=='my-life-planner/v1'||new TextEncoder().encode(content).length>10485760)throw Error('invalid_snapshot');
      phase='upload_failed';
      await api('/storage/v1/object/'+bucket+'/'+job.object_path,content,'POST',{'x-upsert':'true'});
      phase='finalize_failed';
      if(await rpc('mlp_backup_finish',args)!==true)throw Error('finalize_failed');
      // A retention failure never discards the new, successfully committed backup.
      let retentionPending=false;
      try{
        const stale=await rpc('mlp_backup_retention',args);
        for(const old of stale){
          if(!uuid.test(old.id)||!old.object_path.startsWith(job.user_id+'/'))throw Error('invalid_retention_path');
          const deleted=await api('/storage/v1/object/'+bucket,{prefixes:[old.object_path]},'DELETE');
          if(!Array.isArray(deleted)||!deleted.some(o=>o.name===old.object_path))throw Error('delete_not_confirmed');
          await rpc('mlp_backup_retention',{...args,removed:[old.id]});
        }
      }catch{retentionPending=true;}
      return reply(200,{completed:true,retention_pending:retentionPending});
    }catch{
      try{await rpc('mlp_backup_finish',{...args,failure:phase});}catch{}
      return reply(500,{error:phase});
    }
  };
}
