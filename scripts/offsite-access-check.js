// Run ONLY against the new loopback database owned by restoreDrill. Every test
// write is rolled back, including synthetic Auth identities. No payload is logged.
import {randomUUID} from 'node:crypto';
import {BackupError} from './offsite-backup.js';
const tables=['goals','tasks','events','diary_entries','habits','habit_logs'];
const requireTrue=(value)=>{if(!value)throw new BackupError('restored_access_check_failed');};
export async function verifyRestoredAccess(db){
 const qi=s=>'"'+s.replaceAll('"','""')+'"';
 const sequences=(await db.query("select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='S' and n.nspname=any($1)",[['public','mlp_private','auth','storage','supabase_migrations']])).rows;
 for(const s of sequences){s.path=qi(s.nspname)+'.'+qi(s.relname);Object.assign(s,(await db.query('select last_value::text,is_called from '+s.path)).rows[0]);}
 const users=(await db.query('select id from auth.users order by id')).rows;
 let checks=0;
 const role=async(name,uid)=>{
  await db.query('reset role');await db.query('set local role '+name);
  if(uid){await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[uid,JSON.stringify({sub:uid,role:'authenticated',aal:'aal1'})]);}
 };
 const deny=async(sql,args=[])=>{
  await db.query('savepoint denied_request');let denied=false;
  try{await db.query(sql,args);}catch(e){denied=e.code==='42501';}
  await db.query('rollback to savepoint denied_request');await db.query('release savepoint denied_request');requireTrue(denied);checks++;
 };
 await db.query('begin');
 try{
  for(const u of users){
   await role('postgres');const counts={};
   for(const t of [...tables,'mlp_backups'])counts[t]=Number((await db.query(`select count(*) n from public.${t} where user_id=$1`,[u.id])).rows[0].n);
   await role('authenticated',u.id);
   const allowed=(await db.query('select public.mlp_check_access() ok')).rows[0].ok;
   for(const t of [...tables,'mlp_backups']){
    const rows=(await db.query(`select count(*) n,count(*) filter(where user_id<>$1) foreign_rows from public.${t}`,[u.id])).rows[0];
    requireTrue(Number(rows.n)===(allowed?counts[t]:0)&&Number(rows.foreign_rows)===0);checks++;
   }
  }
  await role('anon');await deny('select * from public.diary_entries');
  await role('postgres');
  const actors=[randomUUID(),randomUUID(),randomUUID()];
  const hasProviderId=(await db.query("select exists(select 1 from information_schema.columns where table_schema='auth' and table_name='identities' and column_name='provider_id') present")).rows[0].present;
  for(const id of actors){
   const email='restore-'+id+'@example.test';
   await db.query("insert into auth.users(id,email,email_confirmed_at,is_anonymous,raw_app_meta_data) values($1,$2,now(),false,'{\"provider\":\"google\"}')",[id,email]);
   await db.query(`insert into auth.identities(id,user_id,provider,identity_data${hasProviderId?',provider_id':''}) values($1,$1,'google',$2${hasProviderId?',$3':''})`,hasProviderId?[id,{email,email_verified:true},id]:[id,{email,email_verified:true}]);
   await role('authenticated',id);requireTrue((await db.query('select public.mlp_check_access() ok')).rows[0].ok);
   await db.query("insert into public.tasks(title) values('restore-only fixture')");
   requireTrue(Number((await db.query('select count(*) n from public.tasks')).rows[0].n)===1);checks++;
   await role('postgres');
  }
  await role('service_role');
  const gid=(await db.query("select public.mlp_family_action($1,'create',null,null,'restore fixture','owner',null,$2) r",[actors[0],randomUUID()])).rows[0].r.group_id;
  const token=(await db.query("select public.mlp_family_action($1,'invite',$2) r",[actors[0],gid])).rows[0].r.token;
  await db.query("select public.mlp_family_action($1,'accept',null,null,null,'member',$2)",[actors[1],token]);
  await db.query("select public.mlp_family_calendar($1,'create',$2,null,null,$3)",[actors[1],gid,{title:'restore-only event',event_date:'2027-01-15',event_time:'08:00',notes:'fixture',request_key:randomUUID()}]);
  const bid=(await db.query("select public.mlp_group_backup($1,'create',$2) r",[actors[0],gid])).rows[0].r.backup_id;
  requireTrue((await db.query("select public.mlp_group_backup($1,'download',$2,$3) r",[actors[0],gid,bid])).rows[0].r.events.length===1);checks++;
  for(const actor of actors.slice(1))await deny("select public.mlp_group_backup($1,'download',$2,$3)",[actor,gid,bid]);
  const range={from:'2027-01-01',to:'2027-01-31'};
  requireTrue((await db.query("select public.mlp_family_calendar($1,'list',$2,null,null,$3) r",[actors[1],gid,range])).rows[0].r.events.length===1);checks++;
  await deny("select public.mlp_family_calendar($1,'list',$2,null,null,$3)",[actors[2],gid,range]);
  await role('authenticated',actors[0]);await deny('select * from mlp_private.group_calendar_backups');
  await role('postgres');await db.query('rollback');
  return {checks,existingAccounts:users.length,syntheticWrites:'rolled_back',externalGoogleLogin:'not_tested'};
 }catch(e){await db.query('rollback').catch(()=>{});throw e;}
 finally{
  await db.query('reset role');
  // Sequence increments are not transactional, even when all fixture rows roll
  // back. Restore their exact state inside this disposable recovery database.
  for(const s of sequences)await db.query('select pg_catalog.setval($1::regclass,$2::bigint,$3)',[s.path,s.last_value,s.is_called]);
 }
}
