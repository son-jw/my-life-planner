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
  console.log('PASS: migration replay, verified signup enrollment, six-table user isolation, forged-owner/FK protection, unverified/anonymous denial, existing data preservation');
}catch(error){
  console.error(error.message);
  if(error.detail)console.error(error.detail);
  process.exitCode=1;
}finally{await db.close();}
