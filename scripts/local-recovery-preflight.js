// Actual local service checks. No source DB connection or production push send.
import assert from 'node:assert/strict';
import {Client} from 'pg';
import {loadLab,API,ORIGIN} from './local-recovery-config.js';
import {localDb} from './local-recovery-restore.js';
import {verifyLocalHttpAccess} from './local-recovery-http-check.js';
const lab=await loadLab();let checks=0;
try{
 const request=async(path,options={})=>fetch(ORIGIN+path,{...options,signal:AbortSignal.timeout(10000)});
 let r=await request('/setup/');assert.equal(r.status,200);const html=await r.text();checks++;
 assert.ok(r.headers.get('content-security-policy').includes("frame-ancestors 'none'"));checks++;
 for(const value of [lab.env.POSTGRES_PASSWORD,lab.env.SUPABASE_SECRET_KEY,lab.env.JWT_SECRET])assert.ok(!html.includes(value));checks++;
 const csrf=html.match(/id="csrf" type="hidden" value="([a-f0-9]+)"/)[1];
 for(const headers of [{Origin:'https://evil.example','x-recovery-csrf':csrf},{Origin:ORIGIN,'x-recovery-csrf':'wrong'},{Host:'evil.example'}]){
  r=await request('/setup/backup',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{}'});assert.equal(r.status,403);checks++;
 }
 r=await request('/setup/push-key',{method:'POST',headers:{Origin:ORIGIN,'x-recovery-csrf':csrf,'Content-Type':'application/json'},body:'{}'});assert.equal(r.status,400);assert.equal((await r.json()).error,'local_login_required');checks++;
 r=await request('/setup/status');const status=await r.json();assert.equal(status.googleConfigured,lab.env.GOOGLE_ENABLED==='true');
 for(const key of ['env','backup','vapid','originalUserIds','pushSubscription'])assert.ok(!Object.hasOwn(status,key));checks++;
 for(const path of ['/auth/v1/health','/storage/v1/status']){r=await fetch(API+path,{headers:{apikey:lab.env.SUPABASE_PUBLISHABLE_KEY},signal:AbortSignal.timeout(10000)});assert.equal(r.status,200);checks++;}
 r=await fetch(API+'/auth/v1/settings',{headers:{apikey:lab.env.SUPABASE_PUBLISHABLE_KEY}});const settings=await r.json();
 assert.equal(settings.external.google,lab.env.GOOGLE_ENABLED==='true');assert.equal(settings.external.email,false);assert.equal(settings.external.anonymous_users,false);checks++;
 const db=new Client(localDb(lab,lab.restoreAdmin));await db.connect();
 try{
  assert.equal((await db.query('select id from dayweave_recovery_guard.instance')).rows[0].id,lab.id);checks++;
  if(!lab.restored){assert.equal(Number((await db.query('select count(*) n from auth.users')).rows[0].n),0);checks++;}
  else{assert.equal(Number((await db.query('select count(*) n from mlp_private.push_devices where enabled and id<>all($1::uuid[])',[Object.values(lab.localPushDevices||{})])).rows[0].n),0);checks++;}
 }finally{await db.end();}
 if(lab.restored)checks+=await verifyLocalHttpAccess(lab);
 console.log(`PASS: ${checks} actual local HTTP/DB safety and health checks. Actual Google consent and push receipt are separate manual checks.`);
}catch{console.error('FAIL: local recovery preflight; private diagnostics were withheld.');process.exitCode=1;}
