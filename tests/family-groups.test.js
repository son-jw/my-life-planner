import test from 'node:test';
import assert from 'node:assert/strict';
import {createFamilyHandler} from '../supabase/functions/family-groups/handler.js';
const uid='00000000-0000-0000-0000-000000000077';
function setup({access=true,verified=true,fail=false,failStatus=400}={}){const calls=[];const handler=createFamilyHandler({url:'https://fixture.test',publicKey:'public',serviceKey:'server',fetcher:async(url,opts)=>{
 calls.push({url,...opts,body:opts.body&&JSON.parse(opts.body)});
 if(url.endsWith('/user'))return Response.json({id:uid,email_confirmed_at:verified?'2026-12-23':null});
 if(url.endsWith('/mlp_check_access'))return Response.json(access);
 return fail?Response.json({message:'PRIVATE DATABASE DETAIL'},{status:failStatus}):Response.json({groups:[]});
 }});return {handler,calls};}
const req=(body={},options={})=>new Request('https://fixture.test/function',{method:'POST',headers:{Authorization:'Bearer user-jwt',Origin:'https://son-jw.github.io',...options.headers},body:JSON.stringify({action:'list',...body}),...options});
test('family API authenticates actor and never trusts caller identity or exposes service key',async()=>{
 const {handler,calls}=setup();const r=await handler(req({actor:'attacker',nickname:'닉네임'}));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal(calls.length,3);assert.equal(calls[0].headers.Authorization,'Bearer user-jwt');assert.equal(calls[1].headers.apikey,'public');assert.equal(calls[2].headers.apikey,'server');assert.equal(calls[2].body.actor,uid);assert.equal(calls[2].body.nick,'닉네임');assert.ok(!(await r.text()).includes('server'));
});
test('family API rejects unauthenticated/unverified/revoked access before privileged RPC',async()=>{
 for(const config of [{access:false},{verified:false}]){const {handler,calls}=setup(config);assert.equal((await handler(req())).status,401);assert.ok(!calls.some(c=>c.url.endsWith('/mlp_family_action')));}
 const {handler,calls}=setup();assert.equal((await handler(req({}, {headers:{}}))).status,401);assert.equal(calls.length,0);
});
test('family API validates origin, action, identifiers, token and size; sanitizes failures',async()=>{
 const {handler,calls}=setup();
 for(const b of [{action:'destroy'},{gid:'bad'},{target:{}},{token:'A'.repeat(64)},{title:'x'.repeat(4100)}])assert.equal((await handler(req(b))).status,400);
 assert.equal((await handler(req({}, {headers:{origin:'https://evil.test'}}))).status,403);assert.equal(calls.length,0);
 assert.equal((await handler(new Request('https://fixture.test/function'))).status,405);
 const failing=setup({fail:true});const r=await failing.handler(req());assert.equal(r.status,400);assert.deepEqual(await r.json(),{error:'group_request_failed'});
});
test('calendar API binds Auth actor, routes only calendar RPC and preserves safe conflict status',async()=>{
 const {handler,calls}=setup();const payload={title:'shared',notes:'\n'.repeat(2000),event_date:'2027-01-14',request_key:uid};
 assert.equal((await handler(req({action:'calendar_create',gid:uid,actor:'spoof',payload}))).status,200);
 assert.ok(calls[2].url.endsWith('/mlp_family_calendar'));assert.deepEqual(calls[2].body,{actor:uid,action:'create',gid:uid,eid:null,expected_version:null,payload});
 const failing=setup({fail:true,failStatus:409});const r=await failing.handler(req({action:'calendar_update',gid:uid,eid:uid,version:1,payload:{}}));assert.equal(r.status,409);assert.deepEqual(await r.json(),{error:'calendar_conflict'});
 const invalid=setup();for(const fields of [{eid:'foreign'},{version:0},{version:'1'},{version:1.5}])assert.equal((await invalid.handler(req({action:'calendar_update',...fields}))).status,400);assert.equal(invalid.calls.length,0);
});
