// Disposable PostgreSQL/Auth stubs; production is verified separately.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {TABLES} from '../site/src/core.js';
import {restoreId} from '../site/src/backup.js';
import {backupFixture,fixtureId} from './backup-fixture.js';
async function expand(file){const out=[];for(const l of (await readFile(file,'utf8')).split(/\r?\n/))out.push(l.startsWith('\\ir ')?await expand(resolve(dirname(file),l.slice(4))):l);return out.join('\n');}
const db=new PGlite(),uid=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
async function asUser(n){await db.exec("reset role;set role authenticated");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid(n)]);}
async function rows(){const out={};for(const t of TABLES)out[t]=(await db.query(`select to_jsonb(r) as row from public.${t} r order by id`)).rows.map(x=>x.row);return out;}
async function restore(b){return (await db.query('select public.mlp_restore_backup($1::jsonb) as result',[JSON.stringify(b)])).rows[0].result;}
const sum=(r,k)=>Object.values(r.counts).reduce((n,c)=>n+c[k],0);
try{
  await db.exec(await expand(fileURLToPath(new URL('./signup_rls.sql',import.meta.url))));
  for(const file of ['202612220001_private_google_owner.sql','20261223015555_public_google_signup.sql','20261223041632_atomic_backup_restore.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261223041632_atomic_backup_restore.sql',import.meta.url),'utf8'));
  const old=await rows();
  for(const n of [7,8,9,10]){
    await db.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),'{\"provider\":\"google\"}')",[uid(n),`restore${n}@example.test`]);
    await db.query("insert into auth.identities(id,user_id,provider,identity_data) values($1,$2,'google',$3::jsonb)",[fixtureId(100+n),uid(n),JSON.stringify({email:`restore${n}@example.test`,email_verified:n!==9})]);
  }
  await asUser(7);const b=backupFixture();assert.equal(sum(await restore(b),'added'),6);
  const first=await rows();for(const t of TABLES)assert.equal(first[t].length,1);
  assert.equal(first.goals[0].id,await restoreId(uid(7),'goals',b.data.goals[0].id));
  assert.equal(first.tasks[0].goal_id,first.goals[0].id);assert.equal(first.habit_logs[0].habit_id,first.habits[0].id);
  assert.ok(TABLES.every(t=>first[t][0].user_id===uid(7)));
  await db.exec("update public.goals set title='Keep edited goal'");
  assert.equal(sum(await restore(b),'added'),0);assert.equal((await rows()).goals[0].title,'Keep edited goal');
  const beforeFailure=await rows(),bad=backupFixture();
  for(const t of TABLES)for(const r of bad.data[t])r.id=r.id.replace('a000','b000');
  bad.data.tasks[0].goal_id=bad.data.goals[0].id;bad.data.habit_logs[0].habit_id=bad.data.habits[0].id;
  bad.data.habit_logs[0].log_date='invalid-last-row-date';
  await assert.rejects(()=>restore(bad));assert.deepEqual(await rows(),beforeFailure);
  // A failure during inserts, after parents were inserted, rolls everything back.
  await db.exec('reset role');
  await db.exec("create function public.fail_restore_test() returns trigger language plpgsql as $$begin raise exception 'Fixture late failure';end$$;create trigger fail_restore_test before insert on public.habit_logs for each row execute function public.fail_restore_test()");
  await asUser(8);await assert.rejects(()=>restore(b),/Fixture late failure/);assert.ok(Object.values(await rows()).every(r=>r.length===0));
  await db.exec('reset role;drop trigger fail_restore_test on public.habit_logs;drop function public.fail_restore_test()');
  await asUser(8);assert.equal(sum(await restore(b),'added'),6);
  const second=await rows();assert.notEqual(first.goals[0].id,second.goals[0].id);assert.ok(TABLES.every(t=>second[t].every(r=>r.user_id===uid(8))));
  // Existing natural key wins and all child references still resolve to owned parents.
  const different=backupFixture();different.data.diary_entries[0].id=fixtureId(90);
  assert.equal(sum(await restore(different),'added'),0);
  for(const mutate of [x=>x.data.tasks[0].user_id=uid(7),x=>x.data.goals[0].progress='20',x=>x.data.tasks.push(x.data.tasks[0]),x=>x.data.tasks[0].goal_id=fixtureId(999),x=>x.data.diary_entries[0].mood='unknown',x=>x.data.habits[0].active='false',x=>delete x.data.events[0].event_date]){
    const invalid=backupFixture();mutate(invalid);await assert.rejects(()=>restore(invalid));assert.deepEqual(await rows(),second);
  }
  // A user-provided export may refer to IDs currently owned by another user.
  // Copy file content into new scoped IDs, without reading/changing those rows.
  const foreignFile={format:b.format,exported_at:b.exported_at,data:Object.fromEntries(TABLES.map(t=>[t,first[t].map(({user_id,created_at,updated_at,...r})=>r)]))};
  foreignFile.data.diary_entries[0].body='Only the supplied file content';
  await asUser(10);assert.equal(sum(await restore(foreignFile),'added'),6);
  const copied=await rows();assert.equal(copied.diary_entries[0].body,'Only the supplied file content');
  assert.ok(TABLES.every(t=>copied[t][0].user_id===uid(10)&&copied[t][0].id!==first[t][0].id));
  assert.equal((await db.query('select id from public.goals where id=$1',[first.goals[0].id])).rows.length,0);
  assert.equal(sum(await restore(foreignFile),'added'),0);
  await asUser(9);await assert.rejects(()=>restore(b),e=>e.code==='42501');
  await db.exec('reset role;set role anon');await assert.rejects(()=>restore(b),e=>e.code==='42501');
  await db.exec('reset role');
  const final=await rows();for(const t of TABLES)assert.deepEqual(final[t].filter(r=>![uid(7),uid(8),uid(10)].includes(r.user_id)),old[t]);
  await db.exec(await readFile(new URL('../supabase/verify-backup-restore.rollback.sql',import.meta.url),'utf8'));
  assert.deepEqual(await rows(),final);
  console.log('PASS: atomic six-table restore, scoped IDs/relations, repeat-after-edit idempotence, natural conflicts, early/late failure rollback, strict owner/type/reference validation, two-user RLS, unverified/anon denial and original data preservation; Auth stub');
}catch(error){console.error(error);process.exitCode=1;}finally{await db.close();}
