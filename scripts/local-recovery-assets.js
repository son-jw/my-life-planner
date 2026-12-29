// These rewrites are served only by the loopback lab, never by the Pages build.
import {API,ORIGIN} from './local-recovery-config.js';
import {BackupError} from './offsite-backup.js';
export function localAsset(path,source){
 path=path.replaceAll('\\','/');
 if(path.endsWith('index.html'))return source.replace("connect-src 'self' https://*.supabase.co",`connect-src 'self' ${API}`);
 if(path.endsWith('/core.js')){
  const needle='export function validateConfig(c){';
  if(source.split(needle).length!==2)throw new BackupError('local_config_adapter_changed');
  return source.replace(needle,'function hostedValidateConfig(c){')+`\nexport function validateConfig(c){
   if(c?.localRecovery===true)return globalThis.location?.origin===${JSON.stringify(ORIGIN)} && c.supabaseUrl===${JSON.stringify(API)} && /^sb_publishable_[A-Za-z0-9_-]+$/.test(c.supabaseKey);
   return hostedValidateConfig(c);
  }\n`;
 }
 return source;
}
