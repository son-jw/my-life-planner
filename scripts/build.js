import {access,cp,rm,writeFile} from 'node:fs/promises';import {validateConfig} from '../site/src/core.js';
const url=process.env.SUPABASE_URL||'',key=process.env.SUPABASE_PUBLISHABLE_KEY||'';
if((url||key)&&!validateConfig({supabaseUrl:url,supabaseKey:key}))throw Error('Invalid public Supabase configuration. Never use a secret/service-role key.');
await rm('dist',{recursive:true,force:true});
await cp('site','dist',{recursive:true});
if(url&&key){
  await writeFile('dist/src/config.js',`export const config=Object.freeze(${JSON.stringify({supabaseUrl:url,supabaseKey:key})});\n`);
}else{
  try{await access('dist/src/config.js');}
  catch(error){if(error.code!=='ENOENT')throw error;await cp('site/src/config.example.js','dist/src/config.js');}
}
await writeFile('dist/.nojekyll','');
console.log('Built dist/');
