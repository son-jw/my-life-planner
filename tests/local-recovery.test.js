import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {stringify} from 'yaml';
import {assertLocalLab,laboratoryCompose,localBackupSource,PORTS,ORIGIN,API,CALLBACK} from '../scripts/local-recovery-config.js';
import {localAsset} from '../scripts/local-recovery-assets.js';

test('local backup source requires an explicit B2 repository and snapshot without credentials or arbitrary hosts',()=>{
 const source={repository:'s3:https://s3.us-east-005.backblazeb2.com/fixture-backups',snapshot:'a'.repeat(64)};
 assert.deepEqual(localBackupSource(source),source);
 for(const patch of [{repository:'https://evil.test/bucket'},{repository:'s3:http://127.0.0.1/bucket'},{repository:source.repository+'?secret=fixture'},{snapshot:'latest'},{snapshot:undefined}])assert.throws(()=>localBackupSource({...source,...patch}),/backup_source_invalid/);
});

test('local recovery cannot target an existing container name or arbitrary directory',()=>{
 const project='dayweave-recovery-aabbccddeeff',lab={project,id:'aabbccddeeff',dir:join(tmpdir(),project)};
 assert.doesNotThrow(()=>assertLocalLab(lab));
 for(const patch of [{project:'postgres'},{dir:resolve('.')},{dir:join(lab.dir,'..','other')},{id:'different'}])assert.throws(()=>assertLocalLab({...lab,...patch}),/invalid_local_lab_state/);
});
test('laboratory compose removes original host bindings and leaves unrelated services out',()=>{
 const names=['db','auth','rest','storage','imgproxy','api-gw','functions'];
 const source={services:Object.fromEntries([...names,'studio','analytics','supavisor'].map(n=>[n,{image:'example/'+n,container_name:n,ports:['0.0.0.0:5432:5432'],restart:'always',environment:{}}])),volumes:{db_config:{}}};
 const original=structuredClone(source),project='dayweave-recovery-aabbccddeeff',c=laboratoryCompose(stringify(source),project);
 assert.deepEqual(Object.keys(c.services),names);
 assert.deepEqual(Object.values(c.services).flatMap(s=>s.ports||[]),[`127.0.0.1:${PORTS.db}:5432`,`127.0.0.1:${PORTS.api}:8000`]);
 for(const [name,s] of Object.entries(c.services)){assert.equal(s.container_name,project+'-'+name);assert.equal(s.restart,'no');}
 assert.equal(c.services.auth.environment.GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI,CALLBACK);
 assert.deepEqual(source,original);
 source.services.auth.depends_on={analytics:{condition:'service_started'}};
 assert.throws(()=>laboratoryCompose(stringify(source),project),/unexpected_upstream_dependency/);
 assert.throws(()=>laboratoryCompose(stringify(original),'postgres'),/invalid_local_project/);
});
test('only local served assets accept the fixed loopback API; production remains strict',async()=>{
 const source=await readFile('site/src/core.js','utf8'),hosted={supabaseUrl:'https://fixture.supabase.co',supabaseKey:'sb_publishable_fixture'},local={supabaseUrl:API,supabaseKey:'sb_publishable_fixture',localRecovery:true};
 for(const path of ['/app/src/core.js','C:\\dayweave\\site\\src\\core.js']){
 const compiled=localAsset(path,source).replaceAll('export ','');
 const validate=(origin,c)=>runInNewContext(compiled+'\nvalidateConfig(input)',{URL,atob,location:{origin},input:c});
 assert.equal(validate(ORIGIN,local),true);
 for(const origin of ['https://son-jw.github.io','http://localhost:54350','https://evil.example'])assert.equal(validate(origin,local),false);
 for(const c of [{...local,supabaseUrl:API+'/other'},{...local,supabaseKey:'sb_secret_fixture'},{...local,localRecovery:false}])assert.equal(validate(ORIGIN,c),false);
 assert.equal(validate(ORIGIN,hosted),true);
 }
 const {validateConfig}=await import('../site/src/core.js');
 assert.equal(validateConfig(local),false);
 assert.equal(validateConfig(hosted),true);
 assert.throws(()=>localAsset('/app/src/core.js','changed format'),/local_config_adapter_changed/);
});
test('local CSP has no production Supabase network destination',async()=>{
 const html=localAsset('/app/index.html',await readFile('site/index.html','utf8'));
 const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
 assert.ok(csp.includes("connect-src 'self' "+API));
 assert.ok(!csp.includes('supabase.co'));
});
