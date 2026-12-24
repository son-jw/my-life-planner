import {access,cp,rm,writeFile,readFile,readdir} from 'node:fs/promises';import {validateConfig} from '../site/src/core.js';
import './build-auth.js';
import {authOptions} from '../site/src/auth-providers.js';
const url=process.env.SUPABASE_URL||'',key=process.env.SUPABASE_PUBLISHABLE_KEY||'';
const deletion=process.env.ACCOUNT_DELETION_ENABLED||'false';
const privateMode=process.env.PRIVATE_GOOGLE_ONLY||'false';
const googleOnly=process.env.GOOGLE_ONLY||'true';
const authProviders=(process.env.AUTH_PROVIDERS||'google').split(',').map(p=>p.trim());
const linking=process.env.ACCOUNT_LINKING_ENABLED||'false';
if(!['true','false'].includes(linking))throw Error('ACCOUNT_LINKING_ENABLED must be true or false.');
authOptions({authProviders,accountLinkingEnabled:linking==='true',privateGoogleOnly:privateMode==='true'});
if(!['true','false'].includes(googleOnly))throw Error('GOOGLE_ONLY must be true or false.');
if(!['true','false'].includes(privateMode))throw Error('PRIVATE_GOOGLE_ONLY must be true or false.');
if(!['true','false'].includes(deletion))throw Error('ACCOUNT_DELETION_ENABLED must be true or false.');
if(deletion==='true'&&(!url||!key))throw Error('Enabling account deletion in a build requires both public Supabase settings.');
if((url||key)&&!validateConfig({supabaseUrl:url,supabaseKey:key}))throw Error('Invalid public Supabase configuration. Never use a secret/service-role key.');
await rm('dist',{recursive:true,force:true});
await cp('site','dist',{recursive:true});
if(url&&key){
  await writeFile('dist/src/config.js',`export const config=Object.freeze(${JSON.stringify({supabaseUrl:url,supabaseKey:key,accountDeletionEnabled:deletion==='true',googleOnly:googleOnly==='true',privateGoogleOnly:privateMode==='true',authProviders,accountLinkingEnabled:linking==='true'})});\n`);
}else{
  try{await access('dist/src/config.js');}
  catch(error){if(error.code!=='ENOENT')throw error;await cp('site/src/config.example.js','dist/src/config.js');}
}
// Pages/browser caches must not mix an old auth configuration with new code.
// Version every local module import, including config and the dynamic SDK.
const assetVersion=(process.env.GITHUB_SHA||Date.now().toString(36)).replace(/[^a-zA-Z0-9]/g,'').slice(0,16);
for(const name of await readdir('dist/src')){
  if(!name.endsWith('.js'))continue;
  const path='dist/src/'+name,source=await readFile(path,'utf8');
  await writeFile(path,source.replace(/(from\s*|import\s*\()(['"])(\.{1,2}\/[^'"]+\.js)\2/g,(_,prefix,quote,file)=>`${prefix}${quote}${file}?v=${assetVersion}${quote}`));
}
const html=await readFile('dist/index.html','utf8');
await writeFile('dist/index.html',html.replace('./src/app.js',`./src/app.js?v=${assetVersion}`).replace('./src/appearance.js',`./src/appearance.js?v=${assetVersion}`).replace('./assets/style.css',`./assets/style.css?v=${assetVersion}`).replace('./assets/themes.css',`./assets/themes.css?v=${assetVersion}`));
await writeFile('dist/sw.js',(await readFile('dist/sw.js','utf8')).replace('__BUILD_VERSION__',assetVersion));
await writeFile('dist/.nojekyll','');
console.log('Built dist/');
