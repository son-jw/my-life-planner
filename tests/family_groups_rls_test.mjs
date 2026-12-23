// Disposable PostgreSQL. No production credentials or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
async function expand(file){const out=[];for(const l of (await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
async function role(n){await db.exec('reset role;set role '+n);}
async function action(n,act,v={}){await role('service_role');return (await db.query('select public.mlp_family_action($1,$2,$3,$4,$5,$6,$7,$8) as r',[uid(n),act,v.gid||null,v.target||null,v.title??null,v.nick??null,v.token||null,v.key||null])).rows[0].r;}
async function no(n,act,v){await assert.rejects(()=>action(n,act,v));}
async function calendar(n,act,gid,payload={},eid=null,version=null){await role('service_role');return (await db.query('select public.mlp_family_calendar($1,$2,$3,$4,$5,$6) as r',[uid(n),act,gid,eid,version,payload])).rows[0].r;}
async function snapshot(){await db.exec('reset role');const s={};for(const t of ['goals','tasks','events','diary_entries','habits','habit_logs'])s[t]=(await db.query(`select to_jsonb(t) as r from public.${t} t order by id`)).rows;return s;}
try{
 await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
 await db.exec(await readFile(new URL('../supabase/migrations/202612220001_private_google_owner.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261223015555_public_google_signup.sql',import.meta.url),'utf8'));
 await db.exec('create role service_role bypassrls;grant usage on schema mlp_private,auth to service_role;grant select on auth.users,auth.identities,mlp_private.allowed_users to service_role;');
 for(const n of [7,8,9,10]){
  await role('supabase_auth_admin');
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`family${n}@example.test`]);
  await db.query("insert into auth.identities(id,user_id,provider,identity_data) values($1,$1,'google',$2)",[uid(n),JSON.stringify({email:`family${n}@example.test`,email_verified:n!==10})]);
 }
 const before=await snapshot();
 await db.exec(await readFile(new URL('../supabase/migrations/20261223082403_family_group_invites.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261223084649_family_shared_calendar.sql',import.meta.url),'utf8'));
 const create={title:'<img src=x onerror=alert(1)>',nick:'그룹장',key:uid(101)};
 const {group_id:gid}=await action(7,'create',create);
 assert.equal((await action(7,'create',create)).group_id,gid,'lost-response create is idempotent');
 assert.equal((await action(7,'list')).groups.length,1);assert.deepEqual((await action(8,'list')).groups,[]);
 await no(8,'detail',{gid});await no(10,'list');await no(7,'leave',{gid});await no(7,'remove',{gid,target:uid(7)});
 let invite=await action(7,'invite',{gid});assert.match(invite.token,/^[0-9a-f]{64}$/);
 const preview=await action(8,'preview',{token:invite.token});assert.equal(preview.already_member,false);
 assert.deepEqual((await action(8,'list')).groups,[],'preview never joins');
 assert.equal((await action(8,'accept',{token:invite.token,nick:'친구'})).group_id,gid);
 assert.equal((await action(8,'accept',{token:invite.token,nick:'retry'})).group_id,gid);
 await no(9,'accept',{token:invite.token,nick:'다른 사람'});await no(9,'preview',{token:invite.token});
 let d=await action(8,'detail',{gid});assert.equal(d.members.length,2);assert.deepEqual(d.invites,[]);assert.ok(!JSON.stringify(d).includes('@example.test'));
 for(const act of ['invite','revoke','remove'])await no(8,act,{gid,target:uid(7)});
 const range={from:'2027-01-01',to:'2027-01-31'},entry={title:'shared <script>',notes:'only group',event_date:'2027-01-14',event_time:'08:30',request_key:uid(501)};
 const e7=await calendar(7,'create',gid,entry),e8=await calendar(8,'create',gid,{...entry,title:'member event',event_time:'',request_key:uid(502)});
 assert.deepEqual(await calendar(7,'create',gid,entry),e7,'create retry has no duplicate');
 let items=(await calendar(8,'list',gid,range)).events;assert.equal(items.length,2);assert.equal(items.find(e=>e.id===e7.id).can_edit,false);assert.equal(items.find(e=>e.id===e8.id).event_time,null);
 await assert.rejects(()=>calendar(9,'list',gid,range));await assert.rejects(()=>calendar(10,'list',gid,range));
 await assert.rejects(()=>calendar(8,'update',gid,{...entry,request_key:undefined},e7.id,1),e=>e.code==='42501');
 await assert.rejects(()=>calendar(8,'delete',gid,{},e7.id,1),e=>e.code==='42501');
 const changed={title:'owner edit',notes:'updated',event_date:'2027-01-15',event_time:'09:00'};
 const edited=await calendar(7,'update',gid,changed,e8.id,1);assert.equal(edited.version,2);
 await assert.rejects(()=>calendar(8,'update',gid,{...changed,title:'stale overwrite'},e8.id,1),e=>e.code==='PT409');
 assert.equal((await calendar(8,'list',gid,range)).events.find(e=>e.id===e8.id).title,'owner edit');
 await calendar(8,'update',gid,{...changed,title:'author edit'},e8.id,2);
 for(const payload of [{...entry,author_id:uid(9)},{...entry,group_id:uid(9)},{...entry,event_date:'2027-02-30'},{...entry,event_time:'24:00'},{...entry,title:''},{...entry,notes:'x'.repeat(2001)}])await assert.rejects(()=>calendar(7,'create',gid,payload));
 await assert.rejects(()=>calendar(7,'list',gid,{from:'2027-01-01',to:'2027-12-31'}));
 const third=await action(7,'invite',{gid});await action(9,'accept',{token:third.token,nick:'third'});
 await assert.rejects(()=>calendar(9,'delete',gid,{},e8.id,3),e=>e.code==='42501');
 await calendar(7,'delete',gid,{},e8.id,3);assert.equal((await calendar(8,'list',gid,range)).events.length,1);
 await assert.rejects(()=>calendar(8,'update',gid,changed,e8.id,3),e=>e.code==='PT409');
 await assert.rejects(()=>calendar(8,'create',gid,{...entry,request_key:uid(502)}),e=>e.code==='PT409');
 await action(7,'remove',{gid,target:uid(9)});for(const act of ['list','create','update','delete'])await assert.rejects(()=>calendar(9,act,gid,act==='list'?range:changed,e7.id,1),e=>e.code==='42501');
 await action(8,'nickname',{gid,nick:'새 닉네임'});d=await action(7,'detail',{gid});assert.equal(d.members.find(m=>m.id===uid(8)).nickname,'새 닉네임');assert.equal(d.members.find(m=>m.is_me).nickname,'그룹장');
 await action(8,'leave',{gid});await no(8,'detail',{gid});await no(8,'accept',{token:invite.token,nick:'reuse'});
 await assert.rejects(()=>calendar(8,'list',gid,range),e=>e.code==='42501');
 invite=await action(7,'invite',{gid});await action(8,'accept',{token:invite.token,nick:'재가입'});
 await action(7,'remove',{gid,target:uid(8)});await no(8,'detail',{gid});await no(8,'accept',{token:invite.token,nick:'reuse'});
 let revoked=await action(7,'invite',{gid});await action(7,'revoke',{gid,target:revoked.id});await no(8,'accept',{token:revoked.token,nick:'x'});
 let expired=await action(7,'invite',{gid});await db.query("update mlp_private.family_invites set expires_at=now()-interval '1 second' where id=$1",[expired.id]);await no(8,'preview',{token:expired.token});
 // Group ownership is checked independently of a target invite/group ID.
 const {group_id:other}=await action(9,'create',{title:'other',nick:'other',key:uid(102)});const otherInvite=await action(9,'invite',{gid:other});
 assert.deepEqual((await calendar(9,'list',other,range)).events,[]);await assert.rejects(()=>calendar(9,'delete',other,{},e7.id,1),e=>e.code==='42501');
 // Enforced month capacity: rejected creates/moves must leave rows unchanged.
 await db.query("insert into mlp_private.family_events(group_id,author_id,request_key,title,event_date) select $1,$2,gen_random_uuid(),'capacity',date '2027-01-02' from generate_series(1,199)",[gid,uid(7)]);
 await assert.rejects(()=>calendar(7,'create',gid,{...entry,request_key:uid(503)}));
 await calendar(7,'update',gid,changed,e7.id,1);
 const feb=await calendar(7,'create',gid,{...entry,event_date:'2027-02-01',request_key:uid(504)});
 await assert.rejects(()=>calendar(7,'update',gid,changed,feb.id,1));
 assert.equal((await calendar(7,'list',gid,{from:'2027-02-01',to:'2027-02-28'})).events[0].version,1);
 await action(7,'revoke',{gid,target:otherInvite.id});assert.equal((await action(8,'preview',{token:otherInvite.token})).group_id,other);
 await no(7,'revoke',{gid:other,target:otherInvite.id});
 await role('service_role');const stored=(await db.query('select * from mlp_private.family_invites where id=$1',[otherInvite.id])).rows[0];assert.ok(!JSON.stringify(stored).includes(otherInvite.token));
 const used=Number((await db.query('select count(*) as n from mlp_private.family_invites where group_id=$1',[gid])).rows[0].n);
 for(let i=used;i<20;i++)await action(7,'invite',{gid});await no(7,'invite',{gid});
 // Membership capacity rejects the whole acceptance without consuming its token.
 await db.exec('reset role');
 for(let n=20;n<39;n++){
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`capacity${n}@example.test`]);
  await db.query('insert into mlp_private.family_members(group_id,user_id,nickname) values($1,$2,$3)',[other,uid(n),'capacity']);
 }
 await no(8,'accept',{token:otherInvite.token,nick:'full'});await role('service_role');assert.equal((await db.query('select accepted_by from mlp_private.family_invites where id=$1',[otherInvite.id])).rows[0].accepted_by,null);
 for(const r of ['anon','authenticated']){
  await role(r);
  for(const table of ['family_groups','family_members','family_invites','family_events'])await assert.rejects(()=>db.exec('select * from mlp_private.'+table),e=>e.code==='42501');
  await assert.rejects(()=>db.query("select public.mlp_family_action($1,'list')",[uid(7)]),e=>e.code==='42501');
  await assert.rejects(()=>db.query("select public.mlp_family_calendar($1,'list',$2)",[uid(7),gid]),e=>e.code==='42501');
 }
 assert.deepEqual(await snapshot(),before,'all six personal tables unchanged');
 console.log('PASS: groups/invites plus shared calendar CRUD, author/owner-only writes, nonmember/left/removed/unverified denial, cross-group isolation, immutable ownership, retries/tombstones, stale-write conflict, validation, private table/RPC denial, personal data preservation');
}finally{await db.close();}
