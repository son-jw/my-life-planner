// Actual HTTP/RLS checks with locally minted test JWTs, NOT Google consent.
import {Client} from 'pg';
import {createHmac,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';import {join} from 'node:path';
import {API,assertLocalLab} from './local-recovery-config.js';
import {localDb} from './local-recovery-restore.js';
import {BackupError} from './offsite-backup.js';
const requireTrue=v=>{if(!v)throw new BackupError('local_http_access_check_failed');};
function token(lab,id){
 const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const data=b64({alg:'HS256',typ:'JWT'})+'.'+b64({role:'authenticated',aud:'authenticated',sub:id,iss:API+'/auth/v1',exp:Math.floor(Date.now()/1000)+120});
 return data+'.'+createHmac('sha256',lab.env.JWT_SECRET).update(data).digest('base64url');
}
export async function verifyLocalHttpAccess(lab){
 assertLocalLab(lab);if(!lab.restored)throw new BackupError('restore_backup_first');
 const db=new Client(localDb(lab));await db.connect();let checks=0;
 try{
  requireTrue((await db.query('select id from dayweave_recovery_guard.instance')).rows[0]?.id===lab.id);
  const manifest=JSON.parse(await readFile(join(lab.dir,'download','manifest.json'),'utf8'));
  const get=(path,headers)=>fetch(API+path,{headers,signal:AbortSignal.timeout(15000)});
  for(const id of lab.originalUserIds){
   const headers={apikey:lab.env.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+token(lab,id)};
   for(const table of ['goals','tasks','events','diary_entries','habits','habit_logs','mlp_backups']){
    const expected=Number((await db.query('select count(*) n from public.'+table+' where user_id=$1',[id])).rows[0].n);
    const r=await get('/rest/v1/'+table+'?select=user_id',headers);requireTrue(r.ok);
    const rows=await r.json();requireTrue(rows.length===expected&&rows.every(row=>row.user_id===id));checks++;
   }
   for(const obj of manifest.objects.filter(o=>o.bucket==='mlp-daily-backups')){
    const path='/storage/v1/object/authenticated/'+encodeURIComponent(obj.bucket)+'/'+obj.name.split('/').map(encodeURIComponent).join('/');
    const r=await get(path,headers);
    if(obj.name.split('/')[0]===id)requireTrue(r.ok&&createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')===obj.sha256);
    else requireTrue([400,401,403,404].includes(r.status));checks++;
   }
   const r=await fetch(API+'/functions/v1/family-groups',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action:'list'}),signal:AbortSignal.timeout(30000)});
   requireTrue(r.ok);checks++;
  }
  const r=await get('/rest/v1/diary_entries?select=user_id',{apikey:lab.env.SUPABASE_PUBLISHABLE_KEY});requireTrue([401,403].includes(r.status));checks++;
  return checks;
 }finally{await db.end();}
}
