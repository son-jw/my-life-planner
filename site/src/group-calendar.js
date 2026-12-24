import {esc as h,iso,parseDate,shiftMonth} from './core.js';
let current=null;
const button=(text,action,attrs='')=>`<button type="button" class="btn" data-cal-action="${action}" ${attrs}>${h(text)}</button>`;
export function mountGroupCalendar(store,gid,notify){
 current?.dispose();
 const root=document.querySelector('#group-calendar');if(!root)return;
 const state={day:iso(),events:[],edit:null,draft:null,key:crypto.randomUUID(),busy:false,blocked:false,conflict:false,message:''};
 const controller=new AbortController();let timer;
 const alive=()=>current===instance&&root.isConnected;
 const instance={dispose(){clearInterval(timer);controller.abort();}};current=instance;
 const api=(action,fields={})=>store.calendarRequest(action,{gid,...fields});
 const validDay=day=>/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(day);
 const days=()=>{const first=parseDate(state.day);first.setDate(1);first.setDate(1-first.getDay());return Array.from({length:42},(_,i)=>{const d=new Date(first);d.setDate(d.getDate()+i);return iso(d);});};
 function draw(){
  if(!alive())return;
  if(state.blocked){root.innerHTML=`<h3>그룹 공유 캘린더</h3><p role="alert" class="notice">${h(state.message)}</p>${button('일정 새로고침','refresh')}`;return;}
  const selected=state.events.filter(e=>e.event_date===state.day),d=state.draft||state.edit||{event_date:state.day};
  root.innerHTML=`<h3>그룹 공유 캘린더</h3><p class="notice">여기에 등록하는 제목과 메모는 이 그룹 멤버에게 공개됩니다. 개인 일정은 별도로 유지됩니다.</p>${state.message?`<p role="status" class="notice">${h(state.message)}</p>`:''}<div class="calendar-tools">${button('이전 달','prev')}<strong>${h(state.day.slice(0,7))}</strong>${button('다음 달','next')}${button('오늘','today')}${button('일정 새로고침','refresh')}</div><div class="shared-calendar-grid">${['일','월','화','수','목','금','토'].map(w=>`<span class="muted">${w}</span>`).join('')}${days().map(day=>{const n=state.events.filter(e=>e.event_date===day).length;return `<button type="button" class="shared-day ${day===state.day?'selected':''} ${day.slice(0,7)!==state.day.slice(0,7)?'muted':''}" data-cal-action="day" data-date="${day}" ${validDay(day)?'':'disabled'} aria-label="${day}${n?' 일정 '+n+'개':''}" aria-pressed="${day===state.day}"><b>${Number(day.slice(-2))}</b>${n?`<small>${n}개</small>`:''}</button>`;}).join('')}</div><h4>${h(state.day)} · 공유 일정 ${selected.length}개</h4>${selected.map(e=>`<article class="shared-event"><strong>${h(e.event_time||'종일')} · ${h(e.title)}</strong><small>작성자: ${h(e.author_nickname)}${e.is_mine?' · 나':''}</small>${e.notes?`<p class="shared-notes">${h(e.notes)}</p>`:''}${e.can_edit?button('공유 일정 수정','edit',`data-id="${h(e.id)}"`)+button('공유 일정 삭제','delete',`data-id="${h(e.id)}"`):''}</article>`).join('')||'<p>이 날짜에 공유 일정이 없습니다.</p>'}<form data-calendar-form><h4>${state.edit?'공유 일정 수정':'공유 일정 추가'}</h4><label class="field">제목<input name="title" value="${h(d.title||'')}" maxlength="120" required></label><div class="form-grid"><label class="field">날짜<input name="event_date" type="date" value="${h(d.event_date)}" min="1000-01-01" max="9999-12-31" required></label><label class="field">시간 (비우면 종일)<input name="event_time" type="time" value="${h(d.event_time||'')}"></label></div><label class="field">공유 메모<textarea name="notes" maxlength="2000" rows="3">${h(d.notes||'')}</textarea></label><button type="submit" class="btn primary" ${state.conflict?'disabled':''}>${state.edit?'공유 일정 변경 저장':'그룹에 일정 공유'}</button>${state.conflict?button('최신 내용 불러오기','latest'):''}${state.edit||state.draft?button('작성 취소','cancel'):''}</form>`;
  root.querySelectorAll('button,input,textarea').forEach(el=>{if(state.busy)el.disabled=true;});
 }
 async function load(){const grid=days().filter(validDay);const result=await api('list',{payload:{from:grid[0],to:grid.at(-1)}});if(!alive())return;state.events=result.events;state.blocked=false;}
 async function run(fn){
  if(state.busy||!alive())return;state.busy=true;root.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);
  try{await fn();}catch(e){
   if(!alive())return;
   if(e.conflict){state.conflict=true;state.message=e.message;try{await load();}catch{state.blocked=true;state.events=[];state.edit=null;state.draft=null;}}
   else{state.events=[];state.edit=null;state.draft=null;state.blocked=true;state.message=e.message;}
  }finally{state.busy=false;if(alive())draw();}
 }
 function clearEdit(){state.edit=null;state.draft=null;state.conflict=false;state.message='';}
 function discard(){return !state.draft||confirm('작성 중인 변경을 버릴까요?');}
 root.addEventListener('input',e=>{if(e.target.closest('[data-calendar-form]'))state.draft=Object.fromEntries(new FormData(root.querySelector('form')));},{signal:controller.signal});
 root.addEventListener('click',e=>{const b=e.target.closest('[data-cal-action]');if(!b||state.busy)return;const a=b.dataset.calAction;
  if(['prev','next','today','day','edit','cancel','latest'].includes(a)&&!discard())return;
  void run(async()=>{
   if(['prev','next','today','day'].includes(a)){const day=a==='today'?iso():a==='day'?b.dataset.date:shiftMonth(state.day,a==='prev'?-1:1);if(!validDay(day)){notify('1000년부터 9999년까지 선택할 수 있습니다.',true);return;}clearEdit();state.day=day;await load();}
   if(a==='refresh'){await load();state.message='일정을 새로 불러왔습니다.';}
   if(a==='cancel')clearEdit();
   if(a==='edit'){clearEdit();state.edit=state.events.find(v=>v.id===b.dataset.id&&v.can_edit)||null;}
   if(a==='latest'){const id=state.edit?.id;await load();clearEdit();state.edit=state.events.find(v=>v.id===id&&v.can_edit)||null;}
   if(a==='delete'){const event=state.events.find(v=>v.id===b.dataset.id&&v.can_edit);if(event&&confirm('이 공유 일정을 삭제할까요? 그룹의 모든 멤버에게서 숨겨집니다.')){await api('delete',{eid:event.id,version:event.version});clearEdit();await load();notify('공유 일정을 삭제했습니다.');}}
  });
 },{signal:controller.signal});
 root.addEventListener('submit',e=>{if(!e.target.matches('[data-calendar-form]'))return;e.preventDefault();if(state.busy||state.conflict)return;
  const payload=Object.fromEntries(new FormData(e.target));try{parseDate(payload.event_date);}catch(e){notify(e.message,true);return;}
  void run(async()=>{if(state.edit)await api('update',{eid:state.edit.id,version:state.edit.version,payload});else await api('create',{payload:{...payload,request_key:state.key}});
   // A lost response/failed reload retains the create key to avoid duplicates.
   state.day=payload.event_date;await load();state.key=crypto.randomUUID();clearEdit();notify('그룹에 공유 일정을 저장했습니다.');});
 },{signal:controller.signal});
 function refresh(){if(!alive()){instance.dispose();return;}if(document.visibilityState==='visible')void run(load);}
 document.addEventListener('group-restored',e=>{if(e.detail?.gid===gid)refresh();},{signal:controller.signal});
 window.addEventListener('focus',refresh,{signal:controller.signal});document.addEventListener('visibilitychange',refresh,{signal:controller.signal});
 timer=setInterval(refresh,60000);draw();void run(load);
}
