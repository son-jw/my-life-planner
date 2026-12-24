import {esc as h} from './core.js';
const MAX=20*1024*1024;let current=null;
const button=(name,action,id='')=>`<button type="button" class="btn" data-gb-action="${action}" data-id="${h(id)}">${h(name)}</button>`;
export function mountGroupBackup(store,gid,isOwner,notify){
 current?.dispose();const root=document.querySelector('#group-backup');if(!root)return;
 if(!isOwner){root.innerHTML='<h3>그룹 일정 백업</h3><p class="muted">그룹 전체 백업과 복원은 그룹장이 관리합니다.</p>';current=null;return;}
 const controller=new AbortController(),state={rows:[],preview:null,file:null,busy:false,error:''};
 const instance={dispose(){controller.abort();state.file=null;state.preview=null;}};current=instance;
 const alive=()=>current===instance&&root.isConnected;
 const api=(action,fields={})=>store.groupBackupRequest(action,{gid,...fields});
 function draw(){if(!alive())return;if(state.denied){root.innerHTML=`<h3>그룹 일정 백업</h3><p class="notice" role="alert">${h(state.error)}</p>`;return;}const p=state.preview;
  root.innerHTML=`<h3>그룹 일정 백업</h3><p class="notice">매일 한국시간 03:15에 자동 백업하고 03:20·03:25에 재시도합니다. 최근 7개를 서버에 보관합니다. 전체 일정·메모가 담긴 파일은 안전하게 보관하세요.</p><p data-gb-status>${state.error?'자동 백업 상태를 확인하지 못했습니다.':state.automatic?state.automatic.last_result==='success'?`자동 백업 정상 · ${h(new Date(state.automatic.last_success_at).toLocaleString('ko-KR'))}`:`최근 자동 백업 실패${state.automatic.reason==='size_limit'?' · 20MB 한도를 확인해 주세요.':' · 연결 상태를 확인하고 지금 백업을 시도해 주세요.'}`:'첫 자동 백업 실행을 기다리는 중입니다.'}</p>${state.error?`<p class="notice" role="alert">${h(state.error)}</p>`:''}${button('지금 그룹 백업','create')}${button('그룹 백업 새로고침','refresh')}<label class="field">그룹 백업 JSON 가져오기<input type="file" data-gb-file accept=".json,application/json"></label><p class="fine">20MB 이하의 수정하지 않은 원본 파일만 허용합니다. 다른 그룹·다른 프로젝트의 파일은 복원하지 않습니다.</p>${state.rows.map(r=>`<div class="server-backup-row"><div><b>${h(new Date(r.created_at).toLocaleString('ko-KR'))}</b><small>${r.kind==='daily'?'자동':'수동'} · 일정 ${h(r.event_count)}개</small></div><div>${button('그룹 백업 다운로드','download',r.id)}${button('그룹 복원 미리보기','preview',r.id)}</div></div>`).join('')||'<p>저장된 그룹 백업이 없습니다. 지금 백업을 만들 수 있습니다.</p>'}${p?`<div class="notice" role="status"><h4>그룹 복원 미리보기</h4><p>추가 ${p.added}개 · 삭제 복구 ${p.revived}개 · 유지 ${p.skipped}개 · 충돌 ${p.conflicts}개</p><p>현재 활성 일정은 덮어쓰지 않습니다. 삭제된 일정은 삭제 직전의 최신 내용으로 복구합니다. 멤버·초대·권한은 변경하지 않습니다.</p>${p.conflicts?'<p>충돌이나 한도를 확인한 뒤 미리보기를 다시 진행해 주세요.</p>':button('확인하고 그룹 복원','restore')}${button('복원 취소','cancel')}</div>`:''}`;
  if(state.busy)root.querySelectorAll('button,input').forEach(e=>e.disabled=true);
 }
 async function list(){const r=await api('list');if(alive()){state.rows=r.backups;state.automatic=r.automatic;}}
 async function run(fn){if(state.busy||!alive())return;state.busy=true;root.querySelectorAll('button,input').forEach(e=>e.disabled=true);state.error='';
  try{await fn();}catch(e){state.rows=[];state.automatic=null;state.preview=null;state.file=null;state.denied=e.denied===true;state.error=e.message;}finally{state.busy=false;if(alive())draw();}}
 root.addEventListener('click',e=>{const b=e.target.closest('[data-gb-action]');if(!b||state.busy)return;void run(async()=>{
  const action=b.dataset.gbAction;if(action==='cancel'){state.preview=null;state.file=null;return;}
  if(action==='refresh'){state.preview=null;state.file=null;await list();}
  if(action==='create'){await api('create');await list();if(alive())notify('그룹 백업을 생성했습니다.');}
  if(action==='download'){const doc=await api('download',{bid:b.dataset.id});if(!alive())return;const blob=new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`dayweave-group-${gid.slice(0,8)}-${doc.created_at.slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  if(action==='preview'){state.file=null;state.preview=await api('preview',{bid:b.dataset.id});}
  if(action==='restore'&&state.preview){const p=state.preview;await api(state.file?'file_restore':'restore',{bid:p.backup_id,expected_state:p.state,...(state.file?{payload:state.file}:{})});state.preview=null;state.file=null;await list();if(alive())root.dispatchEvent(new CustomEvent('group-restored',{bubbles:true,detail:{gid}}));if(alive())notify('그룹 일정을 복원했습니다. 기존 활성 일정은 유지했습니다.');}
 });},{signal:controller.signal});
 root.addEventListener('change',e=>{if(!e.target.matches('[data-gb-file]'))return;const file=e.target.files?.[0];if(!file)return;void run(async()=>{
  if(file.size>MAX)throw Error('그룹 백업은 20MB까지 가져올 수 있습니다.');let doc;try{doc=JSON.parse(await file.text());}catch{throw Error('올바른 그룹 백업 JSON 파일을 선택해 주세요.');}
  if(!alive())return;state.file=doc;state.preview=await api('file_preview',{payload:doc});
 });},{signal:controller.signal});
 draw();void run(list);
}
