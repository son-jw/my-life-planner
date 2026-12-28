import {esc} from './core.js';
import {ensureOperationsWorker} from './pwa.js';
const kinds={personal_backup:'개인 백업',group_backup:'그룹 일정 백업',morning_push:'오전 8시 TODO 푸시',test:'운영 알림 테스트'};
const states={ok:'정상',warning:'확인 필요',failed:'실패',queued:'발송 대기',processing:'발송 중',accepted:'푸시 서버 접수',displayed:'기기 표시 확인',unknown:'발송 결과 불명',expired:'구독 만료',skipped:'발송 제외'};
const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):'—';
const day=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?d:'—';
const time=t=>t&&!Number.isNaN(new Date(t).getTime())?new Date(t).toLocaleString('ko-KR'):'아직 실행되지 않음';
export function operationsMarkup(data){
 const checks=Array.isArray(data?.checks)?data.checks:[],deliveries=Array.isArray(data?.deliveries)?data.deliveries:[];
 return `<div class="panel-head"><h2>운영 상태 점검</h2><span class="tag">관리자 전용</span></div>
 <p class="muted">백업은 오전 4시 이후, TODO 푸시는 오전 8시 25분 이후 점검합니다. 확인이 필요한 항목은 관리자 계정의 알림을 켠 기기로 보냅니다.</p>
 <p>자동 점검 ${data?.enabled===true?'켜짐':'꺼짐'} · 관리자 알림 기기 ${count(data?.admin_devices)}개</p>
 <p class="fine">마지막 점검: ${esc(time(data?.last_checked_at))}</p>
 ${checks.length?checks.slice(0,6).map(c=>`<article class="backup-row"><strong>${esc(kinds[c.kind]||'점검')} · ${esc(day(c.check_day))} · ${esc(states[c.state]||'확인 필요')}</strong>
 <p class="fine">예약 실행 ${c.summary?.scheduler_ok===true?'확인':'미확인'} · 대상 ${count(c.summary?.expected)} · ${c.kind==='morning_push'?`기기 표시 ${count(c.summary?.displayed)} · 접수 ${count(c.summary?.accepted)} · 미확인 ${count(c.summary?.unconfirmed)}`:`완료 ${count(c.summary?.complete)} · 누락 ${count(c.summary?.missing)}`} · 실패 ${count(c.summary?.failed)}</p></article>`).join(''):'<p>첫 판정 시간 이후 결과가 표시됩니다.</p>'}
 ${deliveries.length?`<details><summary>관리자 알림 전달 기록</summary>${deliveries.slice(0,12).map(j=>`<p class="fine">${esc(day(j.check_day))} ${esc(kinds[j.kind]||'운영 알림')} · ${esc(states[j.status]||'확인 필요')}</p>`).join('')}</details>`:''}
 <p><button type="button" class="btn" data-ops="refresh">점검 결과 새로고침</button> <button type="button" class="btn" data-ops="test" ${data?.admin_devices>0&&data?.test_used_today<5?'':'disabled'}>관리자 알림 테스트</button></p>
 <p class="fine">관리자 테스트 오늘 ${count(data?.test_used_today)} / 5회 · 최소 1분 간격입니다. 표시 응답이 없으면 수신 성공으로 판정하지 않습니다. Supabase 전체 중단·관리자 구독 만료 시 이 경로의 알림도 도착하지 않을 수 있습니다.</p>`;
}
export async function mountOperations(store,host,notify){
 if(!host||store.mode!=='cloud')return;
 let authorized=false,busy=false;
 async function refresh(){
  try{const data=await store.operationsRequest('status');if(!host.isConnected)return;authorized=true;host.hidden=false;host.innerHTML=operationsMarkup(data);}
  catch(e){if(!host.isConnected)return;if(e.denied){host.hidden=true;host.replaceChildren();}else if(authorized){host.textContent='운영 상태를 불러오지 못했습니다. 설정 화면을 다시 열어 주세요.';}}
 }
 host.addEventListener('click',async e=>{
  const button=e.target.closest('[data-ops]');if(!button||busy)return;
  busy=true;button.disabled=true;
  try{if(button.dataset.ops==='test'){await ensureOperationsWorker();await store.operationsRequest('test');notify('관리자 테스트 알림을 요청했습니다. 휴대폰에서 확인해 주세요.');}await refresh();}
  catch(e){if(host.isConnected)notify(e.message,true);}
  finally{busy=false;if(button.isConnected)button.disabled=false;}
 });
 await refresh();
}
