import {access,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {validateConfig} from '../site/src/core.js';

const {config}=await import('../dist/src/config.js');
if(!validateConfig(config)||typeof config.accountDeletionEnabled!=='boolean')throw Error('Missing or invalid production public configuration');
if(config.googleOnly!==true||config.privateGoogleOnly!==false)throw Error('Production must allow public Google signup without password forms');
for(const file of ['.nojekyll','src/app.js','src/store.js','src/oauth.js','src/vendor/supabase-auth.js','src/vendor/supabase-auth.LICENSE'])await access(new URL('../dist/'+file,import.meta.url));
const {createOAuthClient}=await import('../dist/src/vendor/supabase-auth.js');
if(typeof createOAuthClient!=='function')throw Error('Missing local OAuth SDK entry');
const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
if(!html.includes("script-src 'self'")||!html.includes('./src/app.js'))throw Error('Missing CSP or relative module path');
if(existsSync(new URL('../dist/supabase',import.meta.url)))throw Error('Server files must not be published');
console.log('PASS: production public config, public Google signup, Pages files, local OAuth SDK/license, CSP, server-source exclusion; account deletion '+(config.accountDeletionEnabled?'ON':'OFF'));
