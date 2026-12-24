import {mountGroupBackup} from './group-backup.js';
import {mountGroupCalendar} from './group-calendar.js';
import {esc as h} from './core.js';
const key='mlp.family.invite',ttl=24*60*60*1000;
export function captureGroupInvite(href){
 const u=new URL(href),m=/^#invite=([0-9a-f]{64})$/.exec(u.hash);
 if(m){sessionStorage.setItem(key,JSON.stringify({token:m[1],time:Date.now()}));u.hash='groups';history.replaceState(null,'',u.pathname+u.search+u.hash);return true;}
 return false;
}
function invitation(){try{const v=JSON.parse(sessionStorage.getItem(key));if(v&&Date.now()-v.time>=0&&Date.now()-v.time<ttl&&/^[0-9a-f]{64}$/.test(v.token))return v.token;}catch{}sessionStorage.removeItem(key);return null;}
export function hasGroupInvite(){return !!invitation();}
let current=null;
const btn=(label,action,id='')=>`<button type="button" class="btn" data-group-action="${action}" data-id="${h(id)}">${h(label)}</button>`;
export function mountGroups(store,notify){
 const root=document.querySelector('#family-groups');if(!root)return;
 if(store.mode!=='cloud'){root.innerHTML='<p>그룹은 Google 로그인 후 이용할 수 있습니다.</p>';return;}
 const state={store,root,list:[],detail:null,preview:null,link:null,busy:false,createKey:crypto.randomUUID(),notify};current=state;
 const alive=()=>current===state&&root.isConnected;
 const api=async(action,fields={})=>store.groupRequest(action,fields);
 function draw(error=''){
  if(!alive())return;
  root.innerHTML=`<p class="notice">개인 일기·TODO·개인 일정은 공유되지 않습니다. 공유 캘린더에 직접 등록한 일정만 멤버에게 공개됩니다.</p>${error?`<p class="notice" role="alert">${h(error)}</p>`:''}<div class="family-layout"><section class="panel"><h2>내 그룹</h2>${state.list.map(g=>btn(g.name+(g.is_owner?' · 그룹장':''),'open',g.id)).join('')||'<p>아직 가입한 그룹이 없습니다.</p>'}${btn('새로고침','refresh')}<form data-group-form="create"><h3>그룹 만들기</h3><label class="field">그룹 이름<input name="title" maxlength="60" required></label><label class="field">내 닉네임<input name="nickname" maxlength="30" required></label><input name="request_key" type="hidden" value="${state.createKey}"><button class="btn primary" type="submit">그룹 만들기</button></form></section><section class="panel">${state.preview?`<h2>그룹 초대</h2><p><b>${h(state.preview.name)}</b> 그룹으로 초대받았습니다.</p><p>가입하면 그룹의 공유 일정을 함께 볼 수 있고 멤버에게 닉네임이 공개됩니다. 링크는 24시간 이내 한 사람만 사용할 수 있습니다.</p>${state.preview.already_member?btn('이미 가입한 그룹 열기','accepted',state.preview.group_id):'<form data-group-form="accept"><label class="field">내 닉네임<input name="nickname" maxlength="30" required></label><button class="btn primary" type="submit">초대 수락하고 가입</button></form>'}${btn('초대 닫기','dismiss')}`:detailMarkup()}</section></div>`;
  root.querySelectorAll('button').forEach(b=>b.disabled=state.busy);
  if(state.detail&&!state.preview){mountGroupCalendar(store,state.detail.id,notify);mountGroupBackup(store,state.detail.id,state.detail.is_owner,notify);}
 }
 function detailMarkup(){
  const d=state.detail;if(!d)return '<p>그룹을 선택하거나 초대 링크를 열어 주세요.</p>';
  return `<h2>${h(d.name)}</h2><div id="group-calendar"></div><hr><div id="group-backup"></div><hr><h3>멤버와 초대</h3><p>${d.members.length}명 · ${d.is_owner?'그룹장':'멤버'}</p>${d.members.map(m=>`<div class="backup-row"><span>${h(m.nickname)}${m.is_owner?' · 그룹장':''}${m.is_me?' · 나':''}</span>${d.is_owner&&!m.is_owner?btn('멤버 제외','remove',m.id):''}</div>`).join('')}<form data-group-form="nickname"><label class="field">내 닉네임<input name="nickname" value="${h(d.members.find(m=>m.is_me)?.nickname||'')}" maxlength="30" required></label><button class="btn" type="submit">닉네임 저장</button></form>${d.is_owner?btn('초대 링크 만들기','invite'):btn('그룹 나가기','leave')}${state.link?`<p>이 링크로 한 사람을 초대할 수 있습니다. 받는 사람만 볼 수 있게 전달하세요.</p><input class="family-link" aria-label="초대 링크" readonly value="${h(state.link)}">${btn('초대 링크 복사','copy')}`:''}${d.is_owner?`<h3>최근 초대</h3>${d.invites.map(i=>`<div class="backup-row"><span>${i.revoked?'취소됨':i.used?'사용 완료':new Date(i.expires_at)<new Date()?'만료됨':'대기 중'} · ${h(new Date(i.expires_at).toLocaleString('ko-KR'))}</span>${!i.revoked&&!i.used?btn('초대 취소','revoke',i.id):''}</div>`).join('')||'<p>발급한 초대가 없습니다.</p>'}`:''}`;
 }
 async function load(gid){
  state.list=(await api('list')).groups;
  if(gid)state.detail=await api('detail',{gid});
  else if(state.detail){if(state.list.some(g=>g.id===state.detail.id))state.detail=await api('detail',{gid:state.detail.id});else state.detail=null;}
 }
 async function run(fn){if(state.busy)return;state.busy=true;root.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();if(alive())draw();}catch(e){state.list=[];state.detail=null;state.link=null;state.preview=null;if(alive())draw(e.message);}finally{state.busy=false;if(alive())root.querySelectorAll('button').forEach(b=>b.disabled=false);}}
 root.addEventListener('click',e=>{const b=e.target.closest('[data-group-action]');if(!b||!alive())return;const a=b.dataset.groupAction,id=b.dataset.id;
  if(a==='copy'){navigator.clipboard.writeText(state.link).then(()=>notify('초대 링크를 복사했습니다.')).catch(()=>notify('링크를 선택해 직접 복사해 주세요.',true));return;}
  void run(async()=>{
   if(a==='refresh')await load();
   if(a==='open'){state.preview=null;state.link=null;await load(id);}
   if(a==='dismiss'){sessionStorage.removeItem(key);state.preview=null;}
   if(a==='accepted'){sessionStorage.removeItem(key);state.preview=null;await load(id);}
   if(a==='invite'){const r=await api('invite',{gid:state.detail.id});state.link=new URL(location.pathname,location.origin).href+'#invite='+r.token;await load();}
   if(a==='revoke'){await api('revoke',{gid:state.detail.id,target:id});state.link=null;await load();}
   if(a==='remove'&&confirm('이 멤버를 그룹에서 제외할까요?')){await api('remove',{gid:state.detail.id,target:id});await load();}
   if(a==='leave'&&confirm('그룹에서 나갈까요? 다시 가입하려면 새 초대가 필요합니다.')){await api('leave',{gid:state.detail.id});state.detail=null;await load();}
  });
 });
 root.addEventListener('submit',e=>{const f=e.target.closest('[data-group-form]');if(!f||!alive())return;e.preventDefault();const v=Object.fromEntries(new FormData(f));void run(async()=>{
  const kind=f.dataset.groupForm;
  if(kind==='create'){const r=await api('create',v);await load(r.group_id);state.createKey=crypto.randomUUID();}
  if(kind==='accept'){const r=await api('accept',{token:invitation(),nickname:v.nickname});sessionStorage.removeItem(key);state.preview=null;await load(r.group_id);}
  if(kind==='nickname'){await api('nickname',{gid:state.detail.id,nickname:v.nickname});await load();}
 });});
 draw();void run(async()=>{await load();const token=invitation();if(token)state.preview=await api('preview',{token});});
}
