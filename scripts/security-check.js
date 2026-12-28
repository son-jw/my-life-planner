// Bounded pattern/format checks, not a claim of exhaustive secret detection.
// Output only file names, line numbers and rule IDs; never echo matched values.
import {spawnSync} from 'node:child_process';
import {readFile,lstat,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const rules=[
 ['supabase-secret',/\bsb_secret_[A-Za-z0-9_-]{20,}/g],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
 ['google-client-secret',/\bGOCSPX-[A-Za-z0-9_-]{20,}/g],
 ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
 ['private-key',/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g],
 ['credential-literal',/\b(?:client_secret|service_role_key|supabase_secret_key|private_key|refresh_token|access_token)\b\s*[:=]\s*(['"])([A-Za-z0-9_./+=-]{24,})\1/g]
];

export function inspectFile(path,bytes){
 const file=path.replaceAll('\\','/'),issues=[];
 const add=(rule,line=1)=>issues.push({file,rule,line});
 if(/(?:^|\/)(?:dayweave-|my-life-planner-)[^/]*\.json$/i.test(file)||/(?:^|\/)(?:private-backups|backups)\//i.test(file))add('private-backup-path');
 if(/\.(?:dump|backup)$/i.test(file)||/(?:^|\/)offsite-repository\//i.test(file)||bytes.subarray(0,5).toString()==='PGDMP')add('database-backup');
 if(/(?:^|\/)\.env(?:\..+)?$/i.test(file)&&!file.endsWith('.env.example'))add('environment-file');
 if(/\.(?:pem|key)$/i.test(file)||/(?:^|\/)site\/src\/config\.js$/.test(file))add('private-config-path');
 if(bytes.includes(0))return issues; // Binary/OCR/metadata inspection is out of scope.
 const source=bytes.toString('utf8'),lineAt=i=>source.slice(0,i).split('\n').length;
 for(const [name,pattern] of rules){
  pattern.lastIndex=0;
  for(const match of source.matchAll(pattern)){
   // Explicit synthetic literals in tests/examples remain usable as fixtures.
   if(name==='credential-literal'&&/^(?:tests\/|.*\.example(?:\.|$))/.test(file)&&/^(?:fixture|fake|test|dummy|example|replace|your)[_-]/i.test(match[2]))continue;
   add(name,lineAt(match.index));
  }
 }
 for(const match of source.matchAll(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g)){
  try{const claims=JSON.parse(Buffer.from(match[0].split('.')[1],'base64url').toString());
   if(claims.role!=='anon')add('nonpublic-jwt',lineAt(match.index));
  }catch{/* Non-token strings are not credentials. */}
 }
 if(/\.json$/i.test(file)){
  try{const value=JSON.parse(source);if(['my-life-planner/v1','dayweave/group-calendar-v1','dayweave/offsite-v1'].includes(value?.format))add('backup-payload');}catch{/* Not a JSON backup. */}
 }
 return issues;
}

function git(args){
 const r=spawnSync('git',['-c','safe.directory='+root.replaceAll('\\','/'),'-C',root,...args],{encoding:null,maxBuffer:32*1024*1024});
 if(r.status!==0)throw Error('Git security inspection failed; no content was printed.');
 return r.stdout;
}
async function scanDist(){
 const files=[];
 async function visit(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=resolve(dir,item.name);if(item.isSymbolicLink())throw Error('Symlink in publish output');if(item.isDirectory())await visit(path);else files.push(path);}}
 await visit(resolve(root,'dist'));
 const issues=[];for(const path of files){const name=relative(resolve(root,'dist'),path).replaceAll('\\','/');const bytes=await readFile(path);
  // A generated publishable browser config is expected in dist, never in Git.
  issues.push(...inspectFile('dist/'+name,bytes));
 }
 return {files:files.length,issues};
}
export async function runScan({staged=false,dist=false}={}){
 if(dist)return scanDist();
 const paths=git(staged?['diff','--cached','--name-only','--diff-filter=ACMR','-z']:['ls-files','--cached','--others','--exclude-standard','-z']).toString('utf8').split('\0').filter(Boolean);
 const issues=[];
 for(const path of paths){
  let bytes;
  if(staged){
   const mode=git(['ls-files','--stage','--',path]).toString().split(' ')[0];
   if(mode==='120000'){issues.push({file:path,rule:'symlink',line:1});continue;}
   bytes=git(['show',':'+path]);
  }else{
   let stat;try{stat=await lstat(resolve(root,path));}catch(e){if(e.code==='ENOENT')continue;throw e;}
   if(stat.isSymbolicLink()){issues.push({file:path,rule:'symlink',line:1});continue;}
   if(!stat.isFile())continue;bytes=await readFile(resolve(root,path));
  }
  issues.push(...inspectFile(path,bytes));
 }
 return {files:paths.length,issues};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const result=await runScan({staged:process.argv.includes('--staged'),dist:process.argv.includes('--dist')});
  if(result.issues.length){for(const item of result.issues)console.error(`${item.file}:${item.line}: ${item.rule}`);process.exitCode=1;}
  else console.log(`PASS: security pattern/backup check (${result.files} files); matched values are never printed.`);
 }catch(error){console.error(error.message);process.exitCode=1;}
}
