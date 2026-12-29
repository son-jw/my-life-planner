import {access,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {validateConfig} from '../site/src/core.js';
import {authOptions} from '../site/src/auth-providers.js';

const {config}=await import('../dist/src/config.js');
if(!validateConfig(config)||typeof config.accountDeletionEnabled!=='boolean')throw Error('Missing or invalid production public configuration');
if(config.googleOnly!==true||config.privateGoogleOnly!==false)throw Error('Production must allow public Google signup without password forms');
const auth=authOptions(config);
for(const file of ['.nojekyll','sw.js','offline.html','assets/icons/icon-192.png','assets/icons/icon-512.png','src/pwa.js','src/session-storage.js','src/app.js','src/store.js','src/backup.js','src/oauth.js','src/vendor/supabase-auth.js','src/vendor/supabase-auth.LICENSE'])await access(new URL('../dist/'+file,import.meta.url));
const {createOAuthClient}=await import('../dist/src/vendor/supabase-auth.js');
if(typeof createOAuthClient!=='function')throw Error('Missing local OAuth SDK entry');
const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
if(!html.includes("script-src 'self'")||!html.includes('./src/app.js'))throw Error('Missing CSP or relative module path');
if(!html.includes('<meta name="referrer" content="no-referrer">')||!html.includes("frame-src 'none'"))throw Error('Missing browser security policy');
const assetVersion=html.match(/\.\/src\/app\.js\?v=([a-zA-Z0-9]+)/)?.[1];
if(!assetVersion)throw Error('Missing Pages module cache version');
if(!html.includes(`./assets/style.css?v=${assetVersion}`))throw Error('Mixed deployment stylesheet version');
for(const path of ['src/appearance.js','assets/themes.css'])if(!html.includes(`./${path}?v=${assetVersion}`))throw Error('Mixed Dayweave appearance version');
for(const path of ['src/appearance.js','src/offline.js','assets/themes.css','assets/icons/favicon.png','assets/icons/apple-touch-icon.png','assets/icons/icon-maskable-192.png','assets/icons/icon-maskable-512.png'])await access(new URL('../dist/'+path,import.meta.url));
const manifest=JSON.parse(await readFile(new URL('../dist/manifest.webmanifest',import.meta.url),'utf8'));
for(const i of manifest.icons){if(!i.src.startsWith('./assets/icons/dayweave-'))throw Error('Missing platform icon refresh URL');await access(new URL('../dist/'+i.src.slice(2),import.meta.url));}
if(!html.includes('sizes="180x180" href="./assets/icons/dayweave-apple-touch-icon.png"'))throw Error('Missing iPhone Dayweave icon');
if(manifest.name!=='Dayweave'||manifest.short_name!=='Dayweave'||manifest.id!=='./'||manifest.start_url!=='./'||manifest.scope!=='./')throw Error('Brand or existing installed PWA identity changed');
for(const [file,imports] of [['app.js',['notification-navigation.js','operations.js','security.js','auth-providers.js','config.js','store.js','oauth.js','core.js','backup.js','pwa.js','push-schedule.js','session-storage.js','groups.js']],['store.js',['auth-providers.js','core.js','oauth.js','backup.js','session-storage.js','vendor/supabase-auth.js']],['groups.js',['core.js','group-calendar.js','group-backup.js']],['group-backup.js',['core.js']],['group-calendar.js',['core.js']],['operations.js',['core.js','pwa.js']],['backup.js',['core.js']],['pwa.js',['push-schedule.js']]]){
  const source=await readFile(new URL('../dist/src/'+file,import.meta.url),'utf8');
  for(const path of imports)if(!source.includes(`./${path}?v=${assetVersion}`))throw Error('Mixed deployment module versions: '+file);
}
if(existsSync(new URL('../dist/supabase',import.meta.url)))throw Error('Server files must not be published');
const sw=await readFile(new URL('../dist/sw.js',import.meta.url),'utf8');if(sw.includes('__BUILD_VERSION__')||!sw.includes(assetVersion))throw Error('Missing service worker build version');
console.log('PASS: production public config, public Google signup, Pages files, local OAuth SDK/license, CSP, server-source exclusion; account deletion '+(config.accountDeletionEnabled?'ON':'OFF'));
console.log('OAuth providers: '+auth.providers.join(', ')+'; manual linking '+(auth.linking?'ON':'OFF'));
