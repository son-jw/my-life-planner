import {access,cp,rm,writeFile} from 'node:fs/promises';import {validateConfig} from '../site/src/core.js';
import './build-auth.js';
const url=process.env.SUPABASE_URL||'',key=process.env.SUPABASE_PUBLISHABLE_KEY||'';
const deletion=process.env.ACCOUNT_DELETION_ENABLED||'false';
const privateMode=process.env.PRIVATE_GOOGLE_ONLY||'false';
const googleOnly=process.env.GOOGLE_ONLY||'true';
if(!['true','false'].includes(googleOnly))throw Error('GOOGLE_ONLY must be true or false.');
if(!['true','false'].includes(privateMode))throw Error('PRIVATE_GOOGLE_ONLY must be true or false.');
if(!['true','false'].includes(deletion))throw Error('ACCOUNT_DELETION_ENABLED must be true or false.');
if(deletion==='true'&&(!url||!key))throw Error('Enabling account deletion in a build requires both public Supabase settings.');
if((url||key)&&!validateConfig({supabaseUrl:url,supabaseKey:key}))throw Error('Invalid public Supabase configuration. Never use a secret/service-role key.');
await rm('dist',{recursive:true,force:true});
await cp('site','dist',{recursive:true});
if(url&&key){
  await writeFile('dist/src/config.js',`export const config=Object.freeze(${JSON.stringify({supabaseUrl:url,supabaseKey:key,accountDeletionEnabled:deletion==='true',googleOnly:googleOnly==='true',privateGoogleOnly:privateMode==='true'})});\n`);
}else{
  try{await access('dist/src/config.js');}
  catch(error){if(error.code!=='ENOENT')throw error;await cp('site/src/config.example.js','dist/src/config.js');}
}
await writeFile('dist/.nojekyll','');
console.log('Built dist/');
