// Disposable PostgreSQL only. Never connects to a real Supabase project.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';

async function expand(file){
  const lines=(await readFile(file,'utf8')).split(/\r?\n/),output=[];
  for(const line of lines)output.push(line.startsWith('\\ir ')?await expand(resolve(dirname(file),line.slice(4))):line);
  return output.join('\n');
}
const db=new PGlite(),owner='00000000-0000-0000-0000-000000000007';
const tables=['goals','tasks','events','diary_entries','habits','habit_logs'];
async function oldData(){const data={};for(const table of tables)data[table]=(await db.query(`select to_jsonb(t) as row from public.${table} t order by id`)).rows;return data;}
async function authRole(){await db.exec('reset role; set role supabase_auth_admin');}
async function asUser(id){await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id}',false)`);}
async function ownerBound(){return (await db.query('select user_id from mlp_private.site_owner')).rows[0]?.user_id||null;}
async function denied(sql){await assert.rejects(()=>db.exec(sql),error=>error.code==='42501');}

try{
  await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
  const before=await oldData(),userCount=(await db.query('select count(*)::int as n from auth.users')).rows[0].n;
  const migration=await readFile(new URL('../supabase/migrations/202612220001_private_google_owner.sql',import.meta.url),'utf8');
  await db.exec(migration);await db.exec(migration);
  assert.deepEqual(await oldData(),before);
  assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n,userCount);
  await authRole();
  await denied(`insert into auth.users(id,email,raw_app_meta_data) values('${owner}','owner@example.test','{"provider":"google"}')`);
  await db.exec('reset role');
  const example=await readFile(new URL('../supabase/provision-site-owner.example.sql',import.meta.url),'utf8');
  await assert.rejects(()=>db.exec(example));await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int as n from mlp_private.site_owner')).rows[0].n,0);
  await db.exec(example.replaceAll('REPLACE_OWNER_GOOGLE_EMAIL','owner@example.test'));

  // Existing users (including previously allowlisted users) cannot read/write
  // after policy activation. The migration has not deleted their data.
  await asUser('00000000-0000-0000-0000-000000000001');
  assert.equal((await db.query('select public.mlp_check_access() as allowed')).rows[0].allowed,false);
  for(const table of tables)assert.equal((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n,0);
  await denied("insert into public.tasks(title) values('not admitted')");
  await denied('select * from mlp_private.site_owner');
  await denied("update mlp_private.site_owner set google_email='attacker@example.test'");
  await denied(`select mlp_private.bind_google_owner('${owner}')`);
  await denied("update auth.identities set identity_data='{}'");

  // The real Auth role is the only writer in these fixtures; browser-supplied
  // metadata cannot impersonate the provider or bootstrap an administrator.
  await authRole();
  for(const [email,provider,anonymous] of [['other@example.test','google',false],['owner@example.test','email',false],['owner@example.test','google',true]]){
    await denied(`insert into auth.users(id,email,is_anonymous,raw_app_meta_data,raw_user_meta_data) values('${owner}','${email}',${anonymous},'{"provider":"${provider}"}','{"provider":"google","email_verified":true,"is_admin":true}')`);
  }
  await db.exec(`insert into auth.users(id,email,raw_app_meta_data) values('${owner}','owner@example.test','{"provider":"google"}')`);
  await db.exec(`insert into auth.identities(id,user_id,provider,identity_data) values('70000000-0000-0000-0000-000000000001','${owner}','google','{"email":"owner@example.test","email_verified":false}')`);
  await db.exec(`update auth.users set email_confirmed_at=now() where id='${owner}'`);
  await db.exec('reset role');assert.equal(await ownerBound(),null);
  await authRole();
  await db.query('update auth.identities set identity_data=$1::jsonb where id=$2',[JSON.stringify({email:'owner@example.test',email_verified:true}),'70000000-0000-0000-0000-000000000001']);
  await db.exec('reset role');assert.equal(await ownerBound(),owner);
  await assert.rejects(()=>db.exec(example.replaceAll('REPLACE_OWNER_GOOGLE_EMAIL','different@example.test')));await db.exec('rollback');
  assert.equal(await ownerBound(),owner);
  await authRole();
  await denied("insert into auth.users(id,email,raw_app_meta_data) values('00000000-0000-0000-0000-000000000008','owner@example.test','{\"provider\":\"google\"}')");

  await asUser(owner);
  assert.equal((await db.query('select public.mlp_check_access() as allowed')).rows[0].allowed,true);
  await db.exec("insert into public.goals(id,title) values('10000000-0000-0000-0000-000000000007','Owner goal'); insert into public.tasks(title) values('Owner task'); insert into public.events(title,event_date) values('Owner event',current_date); insert into public.diary_entries(entry_date,body) values(current_date,'Owner diary'); insert into public.habits(id,title) values('50000000-0000-0000-0000-000000000007','Owner habit'); insert into public.habit_logs(habit_id,log_date) values('50000000-0000-0000-0000-000000000007',current_date)");
  for(const table of tables){
    assert.equal((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n,1);
    const col=table==='habit_logs'?'log_date':table==='diary_entries'?'body':'title';
    assert.equal((await db.query(`update public.${table} set ${col}=${col} returning id`)).rows.length,1);
    await denied(`update public.${table} set user_id='00000000-0000-0000-0000-000000000001'`);
  }
  for(const table of [...tables].reverse())assert.equal((await db.query(`delete from public.${table} returning id`)).rows.length,1);
  await db.exec('reset role');assert.deepEqual(await oldData(),before);

  // Identity removal/revocation immediately denies the still-same user ID.
  await authRole();await db.query('update auth.identities set identity_data=$1::jsonb where id=$2',[JSON.stringify({email:'different@example.test',email_verified:true}),'70000000-0000-0000-0000-000000000001']);
  await asUser(owner);assert.equal((await db.query('select public.mlp_check_access() as allowed')).rows[0].allowed,false);
  await denied("insert into public.tasks(title) values('revoked identity')");
  await db.exec('reset role');assert.equal(await ownerBound(),owner);assert.deepEqual(await oldData(),before);
  // Explicit disposable reset: no binding is inherited by a replacement UUID.
  // Reproduce Auth's normal user -> identity -> email confirmation sequence.
  await authRole();await db.exec(`delete from auth.users where id='${owner}'`);
  await db.exec('reset role');assert.equal(await ownerBound(),null);
  const replacement='00000000-0000-0000-0000-000000000008';
  await authRole();
  await db.exec(`insert into auth.users(id,email,raw_app_meta_data) values('${replacement}','owner@example.test','{"provider":"google"}')`);
  await db.query('insert into auth.identities(id,user_id,provider,identity_data) values($1,$2,$3,$4::jsonb)',['70000000-0000-0000-0000-000000000002',replacement,'google',JSON.stringify({email:'owner@example.test',email_verified:true})]);
  await db.exec('reset role');assert.equal(await ownerBound(),null);
  await authRole();await db.exec(`update auth.users set email_confirmed_at=now() where id='${replacement}'`);
  await db.exec('reset role');assert.equal(await ownerBound(),replacement);
  await asUser(owner);assert.equal((await db.query('select public.mlp_check_access() as allowed')).rows[0].allowed,false);
  await asUser(replacement);assert.equal((await db.query('select public.mlp_check_access() as allowed')).rows[0].allowed,true);
  await db.exec('reset role');assert.deepEqual(await oldData(),before);
  console.log('PASS: private-owner migration replay/no deletion, fail-closed bootstrap, provider/email/anonymous checks, verified Google identity binding, one UUID, private-settings ACL, six-table owner CRUD/RLS, immediate identity revocation; disposable Auth stub');
}catch(error){console.error(error.message);process.exitCode=1;}finally{await db.close();}
