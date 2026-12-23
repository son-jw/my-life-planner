// Disposable PostgreSQL with Auth stubs; never connects to production.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';

async function expand(file){
  const output=[];
  for(const line of (await readFile(file,'utf8')).split(/\r?\n/))output.push(line.startsWith('\\ir ')?await expand(resolve(dirname(file),line.slice(4))):line);
  return output.join('\n');
}
const db=new PGlite(),tables=['goals','tasks','events','diary_entries','habits','habit_logs'];
const uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const rowId=(prefix,n)=>`${prefix}0000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
async function role(name){await db.exec(`reset role; set role ${name}`);}
async function asUser(n){await role('authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);}
async function allowed(){return (await db.query('select public.mlp_check_access() as ok')).rows[0].ok;}
async function denied(sql){await assert.rejects(()=>db.exec(sql),e=>e.code==='42501');}
async function snapshot(names){await db.exec('reset role');const rows={};for(const t of names)rows[t]=(await db.query(`select to_jsonb(t) as row from ${t} t order by id`)).rows;return rows;}
async function createGoogle(n,{confirmed=true,verified=true}={}){
  await role('supabase_auth_admin');
  await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,'{\"provider\":\"google\"}','{\"email_verified\":true,\"is_admin\":true}')",[uid(n),`google${n}@example.test`,confirmed?'2026-12-22T00:00:00Z':null]);
  await db.query('insert into auth.identities(id,user_id,provider,identity_data) values($1,$2,$3,$4::jsonb)',[rowId(7,n),uid(n),'google',JSON.stringify({email:`google${n}@example.test`,email_verified:verified})]);
}
async function insertRows(n){
  await asUser(n);
  await db.exec(`insert into public.goals(id,title) values('${rowId(1,n)}','Google goal');
    insert into public.tasks(id,title,goal_id) values('${rowId(2,n)}','Google task','${rowId(1,n)}');
    insert into public.events(id,title,event_date) values('${rowId(3,n)}','Google event',current_date);
    insert into public.diary_entries(id,entry_date,body) values('${rowId(4,n)}',current_date,'Google diary');
    insert into public.habits(id,title) values('${rowId(5,n)}','Google habit');
    insert into public.habit_logs(id,habit_id,log_date) values('${rowId(6,n)}','${rowId(5,n)}',current_date)`);
}
try{
  await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
  await db.exec(await readFile(new URL('../supabase/migrations/202612220001_private_google_owner.sql',import.meta.url),'utf8'));
  await db.exec((await readFile(new URL('../supabase/provision-site-owner.example.sql',import.meta.url),'utf8')).replaceAll('REPLACE_OWNER_GOOGLE_EMAIL','google7@example.test'));
  await createGoogle(7);await insertRows(7);
  const business=await snapshot(tables.map(t=>'public.'+t));
  const auth=await snapshot(['auth.users','auth.identities']);
  const owner=(await db.query('select to_jsonb(s) as row from mlp_private.site_owner s')).rows;
  const migration=await readFile(new URL('../supabase/migrations/20261223015555_public_google_signup.sql',import.meta.url),'utf8');
  await db.exec(migration);await db.exec(migration);
  assert.deepEqual(await snapshot(tables.map(t=>'public.'+t)),business);
  assert.deepEqual(await snapshot(['auth.users','auth.identities']),auth);
  assert.deepEqual((await db.query('select to_jsonb(s) as row from mlp_private.site_owner s')).rows,owner);
  await asUser(7);assert.equal(await allowed(),true);
  await asUser(1);assert.equal(await allowed(),false,'legacy email allowlist is not a Google identity');

  // Auth order: user -> verified identity -> email confirmation.
  await createGoogle(8,{confirmed:false});await asUser(8);assert.equal(await allowed(),false);
  await role('supabase_auth_admin');await db.query('update auth.users set email_confirmed_at=now() where id=$1',[uid(8)]);
  await asUser(8);assert.equal(await allowed(),true);
  // Auth order: already-confirmed user -> identity verified afterwards.
  await createGoogle(9,{verified:false});await asUser(9);assert.equal(await allowed(),false);
  await role('supabase_auth_admin');await db.query("update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','true') where user_id=$1",[uid(9)]);
  await asUser(9);assert.equal(await allowed(),true);
  await createGoogle(10,{verified:false});
  await db.exec('reset role');await db.query('insert into mlp_private.allowed_users(user_id) values($1)',[uid(10)]);
  await asUser(10);assert.equal(await allowed(),false,'metadata and stale allowlist cannot verify Google');
  await role('supabase_auth_admin');
  for(const [provider,anonymous,email] of [['email',false,'bad@example.test'],['google',true,'anon@example.test'],['google',false,null]]){
    await assert.rejects(()=>db.query("insert into auth.users(id,email,is_anonymous,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,jsonb_build_object('provider',$4::text),'{\"provider\":\"google\",\"email_verified\":true}')",[uid(11),email,anonymous,provider]),e=>e.code==='42501');
  }

  await insertRows(8);await insertRows(9);
  for(const n of [7,8,9]){
    await asUser(n);assert.equal(await allowed(),true);
    const other=n===8?9:8;
    for(const [index,t] of tables.entries()){
      assert.equal((await db.query(`select count(*)::int as n from public.${t}`)).rows[0].n,1);
      assert.equal((await db.query(`select id from public.${t} where id=$1`,[rowId(index+1,other)])).rows.length,0);
      const col=t==='habit_logs'?'log_date':t==='diary_entries'?'body':'title';
      assert.equal((await db.query(`update public.${t} set ${col}=${col} where id=$1 returning id`,[rowId(index+1,other)])).rows.length,0);
      assert.equal((await db.query(`delete from public.${t} where id=$1 returning id`,[rowId(index+1,other)])).rows.length,0);
      await denied(`update public.${t} set user_id='${uid(other)}'`);
      if(n!==7)assert.equal((await db.query(`update public.${t} set ${col}=${col} returning id`)).rows.length,1);
    }
    await denied(`insert into public.tasks(title,user_id) values('Forged','${uid(other)}')`);
    await assert.rejects(()=>db.exec(`insert into public.tasks(title,goal_id) values('Foreign goal','${rowId(1,other)}')`),e=>e.code==='23503');
    await assert.rejects(()=>db.exec(`insert into public.habit_logs(habit_id,log_date) values('${rowId(5,other)}',current_date)`),e=>e.code==='23503');
    await denied('select * from mlp_private.site_owner');
    await denied(`select mlp_private.enroll_google_user('${uid(n)}')`);
    await denied("update auth.users set raw_app_meta_data='{\"is_admin\":true}'");
  }
  // Clean only disposable new-user fixtures, preserve owner and older records.
  for(const n of [8,9]){await asUser(n);for(const t of [...tables].reverse())assert.equal((await db.query(`delete from public.${t} returning id`)).rows.length,1);}
  assert.deepEqual(await snapshot(tables.map(t=>'public.'+t)),business);
  await role('supabase_auth_admin');await db.query("update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','false') where user_id=$1",[uid(8)]);
  await asUser(8);assert.equal(await allowed(),false);await denied("insert into public.tasks(title) values('Revoked')");
  await role('supabase_auth_admin');await db.query('delete from auth.identities where user_id=$1',[uid(9)]);
  await asUser(9);assert.equal(await allowed(),false);
  await role('anon');for(const t of tables)await denied(`select * from public.${t}`);
  await denied('select public.mlp_check_access()');
  await db.exec('reset role; alter table auth.identities add column provider_id text; alter table auth.identities alter column id set default gen_random_uuid()');
  const beforeRollback=await snapshot(['auth.users','auth.identities',...tables.map(t=>'public.'+t)]);
  await db.exec(await readFile(new URL('../supabase/verify-public-google-rls.rollback.sql',import.meta.url),'utf8'));
  assert.deepEqual(await snapshot(['auth.users','auth.identities',...tables.map(t=>'public.'+t)]),beforeRollback);
  console.log('PASS: public Google signup/replay, existing owner UUID/Auth/business preservation, both Auth orders, verified-identity gate, three-user six-table CRUD/isolation, forged ownership/FK denial, identity revocation, private ACL and anonymous denial; Auth stub');
}catch(error){console.error(error);process.exitCode=1;}finally{await db.close();}
