// Optional: npm install --no-save --package-lock=false @electric-sql/pglite
// Runs real PostgreSQL SQL/RLS with a minimal Auth stub, entirely in memory.
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const modulePath=process.env.MLP_PGLITE_MODULE;
const {PGlite}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:'@electric-sql/pglite');
const fixture=fileURLToPath(new URL('./signup_rls.sql',import.meta.url));

async function expandIncludes(file){
  const lines=(await readFile(file,'utf8')).split(/\r?\n/);
  const expanded=[];
  for(const line of lines){
    if(line.startsWith('\\ir '))expanded.push(await expandIncludes(resolve(dirname(file),line.slice(4))));
    else expanded.push(line);
  }
  return expanded.join('\n');
}

const db=new PGlite();
try{
  await db.exec(await expandIncludes(fixture));
  await db.exec("update auth.users set email_confirmed_at=now() where id='00000000-0000-0000-0000-000000000002'");
  const before=await db.query('select count(*)::int as count from public.tasks');
  const verification=(await readFile(new URL('../supabase/verify-rls.example.sql',import.meta.url),'utf8'))
    .replace('REPLACE_OWNER_UUID','00000000-0000-0000-0000-000000000001')
    .replace('REPLACE_OTHER_UUID','00000000-0000-0000-0000-000000000002');
  await db.exec(verification);
  const after=await db.query('select count(*)::int as count from public.tasks');
  if(before.rows[0].count!==after.rows[0].count)throw Error('Verification template left test records behind');
  await db.exec(await readFile(new URL('./google_rls.sql',import.meta.url),'utf8'));
  const checks=await db.exec(await readFile(new URL('../supabase/verify-google-auth.readonly.sql',import.meta.url),'utf8'));
  const enrollment=checks.flatMap(result=>result.rows||[]).find(row=>row.section==='5_enrollment');
  if(!enrollment||Number(enrollment.eligible_missing_allowlist)!==0)throw Error('OAuth enrollment preflight failed');
  const beforeResetPreview=(await db.query('select count(*)::int as n from auth.users')).rows[0].n;
  const resetPreview=await db.exec(await readFile(new URL('../supabase/prepare-account-reset.readonly.sql',import.meta.url),'utf8'));
  const previewRows=resetPreview.flatMap(result=>result.rows||[]);
  if(previewRows.length!==10||Number(previewRows.find(row=>row.section==='auth_counts')?.details.users)!==beforeResetPreview)throw Error('Account reset preview did not return every section or accurate counts');
  if((await db.query('select count(*)::int as n from auth.users')).rows[0].n!==beforeResetPreview)throw Error('Account reset preview changed users');
  console.log('PASS: migration replay, verified signup enrollment, six-table user isolation, forged-owner/FK protection, unverified/anonymous denial, existing data preservation');
  console.log('PASS: Google-provider signup trigger, unverified Google denial, six-table isolation and ownership protection, unchanged existing UUID/email/records (Auth linking simulated)');
  console.log('PASS: account reset preview returns ten sections in one result, accurate counts, and leaves users unchanged');
}catch(error){
  console.error(error.message);
  if(error.detail)console.error(error.detail);
  process.exitCode=1;
}finally{await db.close();}
