import {TABLES,blankData,makeId,iso,addDays,validateConfig} from './core.js';
import {appRedirect,oauthError} from './oauth.js';
import {authOptions,providerDetails,validOAuthTarget} from './auth-providers.js';
import {validateBackup,planRestore,parseBackup} from './backup.js';
import {authStorage,refreshLock} from './session-storage.js';
const demoKey='mlp.demo.v1';
const clone=x=>JSON.parse(JSON.stringify(x));
export class DemoStore {
  constructor(storage=localStorage){this.storage=storage;this.user={id:'demo',email:'체험용 로컬 계정'};this.mode='demo';}
  async load(){const saved=this.storage.getItem(demoKey);if(saved){const x=JSON.parse(saved);if(TABLES.every(t=>Array.isArray(x[t])))return x;throw Error('체험 데이터 형식 오류. 설정에서 초기화해 주세요.');}const d=blankData();const goal=makeId();d.goals=[{id:goal,title:'2027년 성장 루틴 만들기',category:'자기계발',description:'작은 습관부터 시작하기',start_date:iso(),target_date:addDays(iso(),90),progress_mode:'tasks',progress:0}];d.tasks=[{id:makeId(),title:'올해의 목표 3개 정리하기',due_date:iso(),priority:'A',priority_order:1,status:'open',goal_id:goal,notes:''},{id:makeId(),title:'오늘의 일기 쓰기',due_date:iso(),priority:'B',priority_order:1,status:'done',goal_id:goal,notes:''}];d.events=[{id:makeId(),title:'나의 성장 계획 점검',event_date:addDays(iso(),7),event_time:null,category:'자기계발',notes:''}];d.habits=[{id:makeId(),title:'하루 20분 독서',start_date:iso(),active:true}];this.storage.setItem(demoKey,JSON.stringify(d));return d;}
  async save(table,row){assertTable(table);const d=await this.load();const idx=d[table].findIndex(x=>x.id===row.id);const r={...row,id:row.id||makeId()};if(idx<0)d[table].push(r);else d[table][idx]={...d[table][idx],...r};this.storage.setItem(demoKey,JSON.stringify(d));return clone(r);}
  async remove(table,id){assertTable(table);const d=await this.load();d[table]=d[table].filter(r=>r.id!==id);if(table==='goals')d.tasks=d.tasks.map(t=>t.goal_id===id?{...t,goal_id:null}:t);if(table==='habits')d.habit_logs=d.habit_logs.filter(x=>x.habit_id!==id);this.storage.setItem(demoKey,JSON.stringify(d));}
  async reset(){this.storage.removeItem(demoKey);}
  async restoreBackup(input){
    const backup=validateBackup(input),current=await this.load(),before=this.storage.getItem(demoKey);
    const plan=await planRestore(backup,current,this.user.id);
    if(this.storage.getItem(demoKey)!==before)throw Error('기록이 변경되었습니다. 파일을 다시 선택해 복원 내용을 확인해 주세요.');
    const next=Object.fromEntries(TABLES.map(t=>[t,[...current[t],...plan.rows[t]]]));
    this.storage.setItem(demoKey,JSON.stringify(next));
    return {counts:plan.counts};
  }
  async logout(){}
}
function assertTable(t){if(!TABLES.includes(t))throw Error('허용되지 않은 테이블입니다.');}
export class CloudStore {
  constructor(config,storage=authStorage(),fetcher=globalThis.fetch.bind(globalThis)){if(!validateConfig(config))throw Error('Supabase 설정을 확인하세요.');this.url=config.supabaseUrl.replace(/\/$/,'');this.key=config.supabaseKey;this.storage=storage;this.fetcher=fetcher;this.sessionKey='mlp.auth.v1.'+new URL(this.url).hostname;this.session=null;this.user=null;this.mode='cloud';this.refreshing=null;this.accountDeletionEnabled=config.accountDeletionEnabled===true;this.privateGoogleOnly=config.privateGoogleOnly===true;this.googleOnly=this.privateGoogleOnly||config.googleOnly!==false;const auth=authOptions(config);this.providers=auth.providers;this.linkingEnabled=auth.linking;}
  async request(path,{method='GET',body,token,headers={}}={}){const res=await this.fetcher(this.url+path,{method,headers:{apikey:this.key,...(token?{Authorization:`Bearer ${token}`} : {}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store'});const raw=await res.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{data=null;}if(!res.ok){const e=Error(data?.msg||data?.message||data?.error_description||`서버 요청 실패 (${res.status})`);e.status=res.status;e.code=data?.error_code||data?.code;throw e;}return data;}
  remember(s){if(!s?.access_token||!s?.refresh_token||!s?.user?.id)throw Error('유효하지 않은 로그인 응답입니다.');const {provider_token,provider_refresh_token,...session}=s;this.session={...session,expires_at:s.expires_at||Math.floor(Date.now()/1000)+Number(s.expires_in||3600)};this.user=s.user;this.storage.setItem(this.sessionKey,JSON.stringify(this.session));}
  clear(){this.session=null;this.user=null;this.storage.removeItem(this.sessionKey);this.cancelGoogle();}
  get oauthKey(){return this.sessionKey+'.google';}
  cancelGoogle(){this.storage.removeItem(this.oauthKey);this.storage.removeItem(this.oauthKey+'.pkce');this.storage.removeItem(this.oauthKey+'.active');}
  hasGoogleRequest(){return this.storage.getItem(this.oauthKey)!==null;}
  async googleClient(pending,session=null){
    const {createOAuthClient}=await import('./vendor/supabase-auth.js');
    return createOAuthClient({url:this.url,key:this.key,storage:this.storage,pkceKey:this.oauthKey+'.pkce',sdkKey:pending.sdkKey,session,fetcher:this.fetcher});
  }
  get authOptions(){return authOptions({authProviders:this.providers,accountLinkingEnabled:this.linkingEnabled,googleOnly:this.googleOnly,privateGoogleOnly:this.privateGoogleOnly});}
  async startGoogle(href,options={}){return this.startOAuth(href,{...options,provider:'google'});}
  async startOAuth(href,{provider='google',link=false}={}){
    const auth=this.authOptions;
    if(!auth.providers.includes(provider))throw oauthError('oauth_provider_disabled');
    if(link&&!auth.linking)throw oauthError(this.privateGoogleOnly?'private_google_only':this.googleOnly?'google_only':'manual_linking_disabled');
    if(this.oauthStarting)throw oauthError('oauth_failed');
    this.oauthStarting=true;
    let client;
    try{
      const redirectTo=appRedirect(href);
      if(link){
        if(!this.user?.id)throw oauthError('oauth_user_mismatch');
        await this.token(this.session.expires_at<Date.now()/1000+120);
        const user=await this.api('/auth/v1/user');
        if(user.id!==this.user.id||user.is_anonymous||!user.email_confirmed_at)throw oauthError('oauth_user_mismatch');
        this.remember({...this.session,user});
      }else if(this.storage.getItem(this.sessionKey))throw oauthError('oauth_user_mismatch');
      this.cancelGoogle();
      const pending={kind:link?'link':'login',returnHash:['#home','#diary','#calendar','#tasks','#goals','#habits','#review','#groups','#settings'].includes(new URL(href).hash)?new URL(href).hash:'#home',userId:link?this.user.id:null,redirectTo,startedAt:Date.now(),sdkKey:this.oauthKey+'.'+makeId()};
      client=await this.googleClient(pending,link?this.session:null);
      pending.provider=provider;
      const options={redirectTo,skipBrowserRedirect:true,...(provider==='google'?{queryParams:{prompt:'select_account'}}:{})};
      const id=providerDetails(provider).id;
      const {data,error}=link?await client.linkIdentity({provider:id,options}):await client.signInWithOAuth({provider:id,options});
      if(error)throw oauthError(error.code||'oauth_failed');
      const target=new URL(data.url);
      if(!validOAuthTarget(target,this.url,provider))throw oauthError('oauth_failed');
      this.storage.setItem(this.oauthKey+'.active',pending.sdkKey);
      this.storage.setItem(this.oauthKey,JSON.stringify({...pending,flowId:data.flowId||null}));
      return target.href;
    }catch(error){this.cancelGoogle();throw oauthError(error.code||'oauth_failed');}
    finally{if(client)await client.dispose();this.oauthStarting=false;}
  }
  async finishGoogle(params,href){return this.finishOAuth(params,href);}
  async finishOAuth(params,href){
    let pending,client;
    try{pending=JSON.parse(this.storage.getItem(this.oauthKey));}catch{pending=null;}
    // Consume before awaiting: duplicate callbacks cannot exchange twice.
    const ownsRequest=!!pending&&this.storage.getItem(this.oauthKey+'.active')===pending.sdkKey;
    if(ownsRequest)this.storage.removeItem(this.oauthKey);
    try{
      if(!ownsRequest||!['login','link'].includes(pending.kind)||!Number.isFinite(pending.startedAt)||Date.now()-pending.startedAt>10*60*1000||Date.now()<pending.startedAt||pending.redirectTo!==appRedirect(href))throw oauthError('oauth_state_missing');
      const provider=pending.provider??'google';
      if(!this.authOptions.providers.includes(provider))throw oauthError('oauth_provider_disabled');
      if(pending.kind==='link'&&!this.authOptions.linking)throw oauthError('manual_linking_disabled');
      let saved;
      try{saved=JSON.parse(this.storage.getItem(this.sessionKey));}catch{throw oauthError('oauth_user_mismatch');}
      if((saved?.user?.id||null)!==pending.userId)throw oauthError('oauth_user_mismatch');
      if(params.has('error')||params.has('error_code'))throw oauthError(params.get('error_code')||params.get('error'));
      if(!params.get('code')||(params.has('sb_flow_id')&&params.get('sb_flow_id')!==pending.flowId))throw oauthError('oauth_state_missing');
      client=await this.googleClient(pending);
      const {data,error}=await client.exchangeCodeForSession(params.get('code'),pending.flowId?{flowId:pending.flowId}:undefined);
      if(error)throw oauthError(error.code||'oauth_failed');
      const session=data?.session;
      if(!session?.access_token||!session?.refresh_token||!session?.user?.id)throw oauthError('oauth_failed');
      const user=await this.request('/auth/v1/user',{token:session.access_token});
      if(user.id!==session.user.id||(pending.kind==='link'&&user.id!==pending.userId)||user.is_anonymous||!user.email_confirmed_at)throw oauthError('oauth_user_mismatch');
      if(!user.identities?.some(identity=>identity.provider===providerDetails(provider).id&&identity.user_id===user.id))throw oauthError('oauth_identity_missing');
      // Do not overwrite a session changed while code exchange was in flight.
      const current=JSON.parse(this.storage.getItem(this.sessionKey));
      if((current?.user?.id||null)!==pending.userId||this.storage.getItem(this.oauthKey+'.active')!==pending.sdkKey)throw oauthError('oauth_user_mismatch');
      this.remember({...session,user});
      return {linked:pending.kind==='link',provider,user,returnHash:pending.returnHash||'#home'};
    }catch(error){throw oauthError(error.code||'oauth_failed');}
    finally{if(client)await client.dispose();if(ownsRequest&&this.storage.getItem(this.oauthKey+'.active')===pending.sdkKey)this.cancelGoogle();}
  }
  async login(email,password){if(this.googleOnly)throw oauthError(this.privateGoogleOnly?'private_google_only':'google_only');const s=await this.request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});this.remember(s);return this.user;}
  async signUp(email,password,redirectTo){
    if(this.googleOnly)throw oauthError(this.privateGoogleOnly?'private_google_only':'google_only');
    email=email.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('올바른 이메일 주소를 입력해 주세요.');
    if(typeof password!=='string'||password.length<8)throw Error('비밀번호는 8자 이상 입력해 주세요.');
    let redirect;
    try{redirect=new URL(redirectTo);}catch{throw Error('이메일 인증 복귀 주소를 확인해 주세요.');}
    const loopback=['localhost','127.0.0.1','[::1]'].includes(redirect.hostname);
    if((redirect.protocol!=='https:'&&!(redirect.protocol==='http:'&&loopback))||redirect.username||redirect.password||redirect.search||redirect.hash)throw Error('이메일 인증 복귀 주소를 확인해 주세요.');
    const query=new URLSearchParams({redirect_to:redirect.href});
    const result=await this.request('/auth/v1/signup?'+query,{method:'POST',body:{email,password}});
    if(!result?.id&&!result?.user?.id)throw Error('회원가입 응답을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    return {requiresEmailConfirmation:!result.access_token};
  }
  async confirmEmail(accessToken){
    if(!accessToken)throw Error('이메일 인증 링크가 올바르지 않습니다.');
    const user=await this.request('/auth/v1/user',{token:accessToken});
    if(!user?.id||!user.email_confirmed_at)throw Error('이메일 인증이 완료되지 않았습니다. 인증 링크를 다시 확인해 주세요.');
  }
  async restore(){const raw=this.storage.getItem(this.sessionKey);if(!raw)return false;try{this.session=JSON.parse(raw);this.user=this.session.user;const token=await this.token();const user=await this.request('/auth/v1/user',{token});if(user.id!==this.user.id)throw Error('계정 불일치');this.user=user;return true;}catch(e){this.clear();throw e;}}
  async token(force=false){
    if(!this.session)throw Error('로그인해 주세요.');
    const stored=JSON.parse(this.storage.getItem(this.sessionKey)||'null');
    if(!stored||stored.user?.id!==this.user?.id)throw oauthError('oauth_user_mismatch');
    if(!force&&this.session.expires_at>Date.now()/1000+60)return this.session.access_token;
    if(!this.refreshing)this.refreshing=refreshLock(this.sessionKey,this.storage,async()=>{
      const latest=JSON.parse(this.storage.getItem(this.sessionKey)||'null');
      if(!latest||latest.user?.id!==this.user?.id)throw oauthError('oauth_user_mismatch');
      if(latest.access_token!==this.session.access_token&&latest.expires_at>Date.now()/1000+60){this.session=latest;return latest.access_token;}
      const s=await this.request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:latest.refresh_token}});
      const current=JSON.parse(this.storage.getItem(this.sessionKey)||'null');
      if(s?.user?.id!==this.user?.id||current?.user?.id!==this.user?.id)throw oauthError('oauth_user_mismatch');
      this.remember(s);return s.access_token;
    }).catch(e=>{const current=JSON.parse(this.storage.getItem(this.sessionKey)||'null');if([400,401,403].includes(e.status)&&current?.user?.id===this.user?.id&&current?.refresh_token===this.session?.refresh_token)this.clear();throw e;}).finally(()=>{this.refreshing=null;});
    return this.refreshing;
  }
  async api(path,opts={}){const token=await this.token();try{return await this.request(path,{...opts,token});}catch(e){if(e.status!==401)throw e;const next=await this.token(true);return this.request(path,{...opts,token:next});}}
  async groupRequest(action,fields={}){
    try{return await this.api('/functions/v1/family-groups',{method:'POST',body:{action,...fields}});}
    catch{throw Error('그룹 요청을 처리하지 못했습니다. 연결과 가입 권한을 확인해 주세요. 초대는 만료·취소되었거나 이미 사용됐을 수 있습니다.');}
  }
  async calendarRequest(action,fields={}){
    try{return await this.api('/functions/v1/family-groups',{method:'POST',body:{...fields,action:'calendar_'+action}});}
    catch(e){const error=Error(e.status===409?'다른 멤버가 일정을 변경하거나 삭제했습니다. 작성 중인 내용을 확인한 뒤 최신 내용을 불러와 주세요.':'공유 일정을 처리하지 못했습니다. 연결·그룹 가입 상태와 입력 내용을 확인해 주세요.');error.conflict=e.status===409;throw error;}
  }
  async groupBackupRequest(action,fields={}){
    try{return await this.api('/functions/v1/group-backups',{method:'POST',body:{...fields,action}});}
    catch(e){const messages={403:'현재 그룹장만 이 그룹의 백업을 관리할 수 있습니다.',409:'공유 일정이 변경됐습니다. 복원 미리보기를 다시 확인해 주세요.',413:'그룹 백업은 20MB까지 처리할 수 있습니다.',422:'원본 그룹 백업과 일정 한도를 확인해 주세요. 수정된 파일이나 충돌이 있는 백업은 복원할 수 없습니다.',429:'백업 생성은 1분 간격, 하루 10회까지 가능합니다.'};const error=Error(messages[e.status]||'그룹 백업 요청을 완료하지 못했습니다. 연결을 확인하고 새로고침해 주세요.');error.denied=e.status===403;throw error;}
  }
  async operationsRequest(action){
    try{return await this.api('/functions/v1/ops-alerts',{method:'POST',body:{action}});}
    catch(e){const error=Error(e.status===429?'관리자 알림 테스트는 하루 5회, 최소 1분 간격으로 가능합니다.':e.status===409?'먼저 이 기기의 알림을 켜 주세요.':'운영 상태 요청을 완료하지 못했습니다.');error.denied=e.status===403;throw error;}
  }
  async pushRequest(action,device_id,fields={}){
    try{return await this.api('/functions/v1/todo-push',{method:'POST',body:{action,device_id,...fields}});}
    catch{throw Error(action==='test'?'테스트 발송을 요청하지 못했습니다. 1분 후 다시 시도해 주세요.':action==='schedule'?'알림 시간 저장 결과를 확인하지 못했습니다. 알림 상태를 새로고침한 뒤 확인해 주세요.':'알림 상태를 확인하지 못했습니다. 연결과 로그인 상태를 확인한 뒤 다시 시도해 주세요.');}
  }
  async load(){if(await this.api('/rest/v1/rpc/mlp_check_access',{method:'POST',body:{}})!==true){const error=Error('허용된 개인 계정이 아닙니다. 이메일 인증과 계정 설정을 확인해 주세요.');error.code='access_pending';throw error;}const data=blankData();await Promise.all(TABLES.map(async t=>{const rows=[];for(let offset=0;;offset+=500){const batch=await this.api(`/rest/v1/${t}?select=*&order=id.asc&offset=${offset}&limit=500`);if(!Array.isArray(batch))throw Error('잘못된 데이터 응답');rows.push(...batch);if(batch.length<500)break;}data[t]=rows;}));return data;}
  async save(t,row){assertTable(t);const {id,...fields}=row;delete fields.user_id;delete fields.created_at;delete fields.updated_at;const headers={Prefer:id?'return=representation':'return=representation,missing=default'};const r=await this.api(`/rest/v1/${t}${id?'?id=eq.'+encodeURIComponent(id):''}`,{method:id?'PATCH':'POST',body:fields,headers});if(!Array.isArray(r)||r.length!==1)throw Error('저장 대상이 없거나 권한이 없습니다.');return r[0];}
  async remove(t,id){assertTable(t);const r=await this.api(`/rest/v1/${t}?id=eq.${encodeURIComponent(id)}`,{method:'DELETE',headers:{Prefer:'return=representation'}});if(!Array.isArray(r)||r.length!==1)throw Error('삭제 대상이 없거나 권한이 없습니다.');}
  async restoreBackup(input){
    const backup=validateBackup(input);
    if(!this.user?.id)throw Error('로그인 후 백업을 복원해 주세요.');
    try{
      const result=await this.api('/rest/v1/rpc/mlp_restore_backup',{method:'POST',body:{payload:backup}});
      for(const t of TABLES){const c=result?.counts?.[t];if(!Number.isInteger(c?.added)||!Number.isInteger(c?.skipped)||c.added<0||c.skipped<0||c.added+c.skipped!==backup.data[t].length)throw Error('Invalid restore response');}
      return result;
    }catch(error){
      const message=error.code==='PGRST202'?'복원 기능의 서버 준비가 완료되지 않았습니다. 관리자에게 문의해 주세요.':'복원 결과를 확인하지 못했습니다. 새로고침해 확인한 뒤 다시 시도해 주세요. 기존 기록은 덮어쓰지 않습니다.';
      const safe=Error(message);safe.code='backup_restore_failed';throw safe;
    }
  }
  async listServerBackups(){
    try{
      const base='/rest/v1/mlp_backups?select=id,backup_day,status,created_at,completed_at,counts,byte_size,error_code';
      // Failed days must never push the last recoverable files out of the list.
      const batches=await Promise.all(['eq.complete','neq.complete'].map(status=>this.api(`${base}&status=${status}&order=backup_day.desc&limit=7`)));
      if(batches.some(rows=>!Array.isArray(rows)))throw Error();
      const rows=[...new Map(batches.flat().map(r=>[r.id,r])).values()].sort((a,b)=>String(b.backup_day).localeCompare(String(a.backup_day)));
      if(!Array.isArray(rows)||rows.some(r=>!['queued','processing','complete','failed'].includes(r.status)))throw Error();
      return rows;
    }catch{throw Error('서버 백업 상태를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.');}
  }
  async downloadServerBackup(id){
    try{
      if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))throw Error();
      const rows=await this.api(`/rest/v1/mlp_backups?id=eq.${id}&status=eq.complete&select=id,object_path`);
      const path=rows?.length===1?rows[0].object_path:'';
      if(!new RegExp('^'+this.user.id+'/\\d{4}-\\d{2}-\\d{2}/'+id+'\\.json$').test(path))throw Error();
      const backup=await this.api('/storage/v1/object/authenticated/mlp-daily-backups/'+path);
      parseBackup(JSON.stringify(backup));
      return backup;
    }catch{throw Error('백업을 내려받지 못했습니다. 보관 기간이 지났거나 연결이 끊겼을 수 있습니다. 상태를 새로고침해 주세요.');}
  }
  async deleteAccount(password,confirmation){
    if(this.accountDeletionEnabled!==true)throw Error('현재 회원 탈퇴를 사용할 수 없습니다. 관리자에게 문의해 주세요.');
    if(!this.user?.id)throw Error('다시 로그인해 주세요.');
    if(typeof password!=='string'||!password||password.length>1024||confirmation!=='회원 탈퇴')throw Error('비밀번호와 확인 문구를 확인해 주세요.');
    // Do not automatically retry an irreversible request when its outcome is uncertain.
    const result=await this.request('/functions/v1/delete-account',{method:'POST',token:await this.token(),body:{password,confirmation}});
    if(result?.deleted!==true)throw Error('탈퇴 결과를 확인하지 못했습니다. 계정 상태를 확인해 주세요.');
    this.clear();
  }
  async logout(){try{if(this.session)await this.api('/auth/v1/logout?scope=local',{method:'POST'});}finally{this.clear();}}
}
