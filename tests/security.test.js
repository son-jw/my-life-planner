import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectFile} from '../scripts/security-check.js';
import {allowTopLevelApp} from '../site/src/security.js';

test('secret checks reject credential formats and nonpublic JWTs without echoing values',()=>{
 const samples=['sb_'+'secret_'+('a'.repeat(30)),'gh'+'p_'+('b'.repeat(36)),'GOC'+'SPX-'+('c'.repeat(24)),'-----BEGIN '+'PRIVATE KEY-----'];
 for(const secret of samples){const issues=inspectFile('site/accidental.js',Buffer.from('const value="'+secret+'"'));assert.ok(issues.length);assert.ok(!JSON.stringify(issues).includes(secret));}
 const token=role=>Buffer.from('{"alg":"HS256"}').toString('base64url')+'.'+Buffer.from(JSON.stringify({role,exp:9999999999})).toString('base64url')+'.'+('s'.repeat(32));
 assert.equal(inspectFile('site/token.js',Buffer.from(token('service_role')))[0].rule,'nonpublic-jwt');
 assert.deepEqual(inspectFile('site/public.js',Buffer.from(token('anon'))),[]);
});

test('publishable settings and explicit test fixtures are allowed, but renamed JSON backups are rejected',()=>{
 assert.deepEqual(inspectFile('site/src/config.example.js',Buffer.from('sb_publishable_'+'a'.repeat(30))),[]);
 assert.deepEqual(inspectFile('tests/auth.test.js',Buffer.from("access_token:'fixture-"+'a'.repeat(30)+"'")),[]);
 for(const format of ['my-life-planner/v1','dayweave/group-calendar-v1','dayweave/offsite-v1'])assert.equal(inspectFile('site/renamed.json',Buffer.from(JSON.stringify({format,data:{}})))[0].rule,'backup-payload');
 assert.equal(inspectFile('renamed.dat',Buffer.from('PGDMP\0fixture'))[0].rule,'database-backup');
 assert.equal(inspectFile('archive.dump',Buffer.from(''))[0].rule,'database-backup');
 for(const path of ['dayweave-2026.json','nested/dayweave-group-fixture.json','private-backups/a.txt','.env.production','secret.pem','site/src/config.js'])assert.ok(inspectFile(path,Buffer.from('')).length,path);
});

test('top-level app stays unchanged; embedded app becomes an inert notice before session work',()=>{
 const self={},calls=[],doc={createElement:()=>({}),body:{replaceChildren:message=>calls.push(message.textContent)}};
 assert.equal(allowTopLevelApp({top:self,self},doc),true);assert.deepEqual(calls,[]);
 assert.equal(allowTopLevelApp({top:{},self},doc),false);assert.deepEqual(calls,['Dayweave는 브라우저에서 직접 열어 주세요.']);
});
