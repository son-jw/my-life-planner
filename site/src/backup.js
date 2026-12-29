import {TABLES,MOODS,blankData,parseDate} from './core.js';

export const BACKUP_FORMAT='my-life-planner/v1';
export const MAX_BACKUP_BYTES=10*1024*1024;
export const MAX_BACKUP_ROWS=10000;
export const TABLE_LABELS={goals:'목표',tasks:'할 일',events:'일정',diary_entries:'일기',habits:'습관',habit_logs:'습관 실천'};
const fields={
  goals:['id','title','category','description','start_date','target_date','progress_mode','progress'],
  tasks:['id','title','due_date','priority','priority_order','status','goal_id','notes','push_preview','reminder_minute'],
  events:['id','title','event_date','event_time','category','notes'],
  diary_entries:['id','entry_date','title','body','gratitude','tomorrow','mood'],
  habits:['id','title','start_date','active'],habit_logs:['id','habit_id','log_date']
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function invalid(message){const error=Error(message);error.code='backup_invalid';throw error;}
function keys(value,allowed){if(!object(value)||Object.keys(value).some(k=>!allowed.includes(k)))invalid('지원하지 않는 필드가 포함된 백업입니다. 계정·인증 정보는 복원할 수 없습니다.');}
function id(v){if(typeof v!=='string'||!uuid.test(v))invalid('기록 ID 형식이 올바르지 않습니다.');return v.toLowerCase();}
function text(v,fallback='',max=20000,required=false){v=v===undefined?fallback:v;if(typeof v!=='string'||v.length>max||(required&&!v.trim()))invalid('제목이나 본문의 형식·길이가 올바르지 않습니다.');return v;}
function date(v,nullable=false){if(nullable&&(v===undefined||v===null||v===''))return null;try{parseDate(v);}catch{invalid('유효하지 않은 날짜가 포함되어 있습니다.');}return v;}
function integer(v,fallback,min,max){v=v===undefined?fallback:v;if(!Number.isInteger(v)||v<min||v>max)invalid('진행률이나 순서 값이 허용 범위를 벗어났습니다.');return v;}
function choice(v,fallback,values){v=v===undefined?fallback:v;if(!values.includes(v))invalid('분류·상태·기분 값이 올바르지 않습니다.');return v;}
function timestamp(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(v)||!Number.isFinite(Date.parse(v)))invalid('백업 생성 시각 형식이 올바르지 않습니다.');return v;}
function row(table,r){
  keys(r,[...fields[table],'created_at','updated_at']);
  for(const k of ['created_at','updated_at'])if(r[k]!==undefined)timestamp(r[k]);
  const out={id:id(r.id)};
  if(['goals','tasks','events','habits'].includes(table))out.title=text(r.title,'',200,true);
  if(table==='goals'){
    Object.assign(out,{category:text(r.category,'자기계발'),description:text(r.description),start_date:date(r.start_date,true),target_date:date(r.target_date,true),progress_mode:choice(r.progress_mode,'manual',['manual','tasks']),progress:integer(r.progress,0,0,100)});
    if(out.start_date&&out.target_date&&out.start_date>out.target_date)invalid('목표일이 시작일보다 빠른 목표가 있습니다.');
  }else if(table==='tasks')Object.assign(out,{due_date:date(r.due_date,true),priority:choice(r.priority,'B',['A','B','C']),priority_order:integer(r.priority_order,1,1,999),status:choice(r.status,'open',['open','done']),goal_id:r.goal_id===undefined||r.goal_id===null||r.goal_id===''?null:id(r.goal_id),notes:text(r.notes)});
  else if(table==='events'){
    const time=r.event_time===undefined||r.event_time===null||r.event_time===''?null:r.event_time;
    if(time!==null&&(typeof time!=='string'||!/^((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?|24:00(?::00(?:\.0{1,6})?)?)$/.test(time)))invalid('일정 시각 형식이 올바르지 않습니다.');
    Object.assign(out,{event_date:date(r.event_date),event_time:time,category:text(r.category,'개인'),notes:text(r.notes)});
  }else if(table==='diary_entries')Object.assign(out,{entry_date:date(r.entry_date),title:text(r.title,'',200),body:text(r.body),gratitude:text(r.gratitude),tomorrow:text(r.tomorrow),mood:choice(r.mood,'calm',Object.keys(MOODS))});
  else if(table==='habits'){
    const active=r.active===undefined?true:r.active;
    if(typeof active!=='boolean')invalid('습관 활성 상태는 참/거짓 값이어야 합니다.');
    Object.assign(out,{start_date:date(r.start_date),active});
  }else Object.assign(out,{habit_id:id(r.habit_id),log_date:date(r.log_date)});
  if(table==='tasks'&&r.push_preview!==undefined){if(typeof r.push_preview!=='boolean')invalid('푸시 미리보기는 참/거짓 값이어야 합니다.');out.push_preview=r.push_preview;}
  if(table==='tasks'&&r.reminder_minute!==undefined){
    if(r.reminder_minute!==null&&(!Number.isInteger(r.reminder_minute)||r.reminder_minute<0||r.reminder_minute>1439||!out.due_date))invalid('할 일 알림 시각과 마감일을 확인해 주세요.');
    out.reminder_minute=r.reminder_minute;
  }
  return out;
}

export function validateBackup(backup){
  keys(backup,['format','exported_at','data']);
  if(backup.format!==BACKUP_FORMAT)invalid('Dayweave와 호환되는 v1 JSON 백업 파일을 선택해 주세요.');
  timestamp(backup.exported_at);keys(backup.data,TABLES);
  const data=blankData(),ids={},naturalKeys=new Set();let count=0;
  for(const table of TABLES){
    if(!Array.isArray(backup.data[table]))invalid('여섯 종류의 기록 목록이 모두 포함된 백업이어야 합니다.');
    count+=backup.data[table].length;if(count>MAX_BACKUP_ROWS)invalid('한 번에 복원할 수 있는 기록은 총 10,000개까지입니다.');
    ids[table]=new Set();
    for(const input of backup.data[table]){
      const r=row(table,input);
      if(ids[table].has(r.id))invalid('같은 종류의 기록 ID가 파일 안에서 중복됩니다.');ids[table].add(r.id);
      const natural=table==='diary_entries'?'diary:'+r.entry_date:table==='habit_logs'?'habit:'+r.habit_id+':'+r.log_date:null;
      if(natural&&naturalKeys.has(natural))invalid('같은 날짜의 일기 또는 같은 습관의 실천 기록이 파일 안에서 중복됩니다.');
      if(natural)naturalKeys.add(natural);data[table].push(r);
    }
  }
  if(data.tasks.some(r=>r.goal_id&&!ids.goals.has(r.goal_id))||data.habit_logs.some(r=>!ids.habits.has(r.habit_id)))invalid('연결된 목표나 습관이 백업 파일에 없습니다.');
  const result={format:BACKUP_FORMAT,exported_at:backup.exported_at,data};
  if(new TextEncoder().encode(JSON.stringify(result)).length>MAX_BACKUP_BYTES)invalid('백업 파일은 10MB 이하만 가져올 수 있습니다.');
  return result;
}
export function parseBackup(source){
  if(typeof source!=='string'||new TextEncoder().encode(source).length>MAX_BACKUP_BYTES)invalid('백업 파일은 10MB 이하만 가져올 수 있습니다.');
  let parsed;try{parsed=JSON.parse(source.replace(/^\uFEFF/,''));}catch{invalid('JSON 파일을 읽을 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.');}
  return validateBackup(parsed);
}
export function makeBackup(data){
  return {format:BACKUP_FORMAT,exported_at:new Date().toISOString(),data:Object.fromEntries(TABLES.map(t=>[t,(data[t]||[]).map(r=>Object.fromEntries([...fields[t],'created_at','updated_at'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]])))]))};
}

// Stable per-user import IDs make repeated restores safe even after edits.
// IDs identify records only; database RLS remains the authorization boundary.
export async function restoreId(userId,table,sourceId){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`my-life-planner/restore/v1:${userId.toLowerCase()}:${table}:${sourceId.toLowerCase()}`));
  const hex=Array.from(new Uint8Array(bytes).slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export async function planRestore(backup,current,userId){
  const normalized=validateBackup(backup),rows=blankData(),counts={},maps={goals:new Map(),habits:new Map()};
  for(const table of TABLES){
    const existing=new Map(current[table].map(r=>[r.id.toLowerCase(),r]));
    const dates=new Map(current[table].map(r=>[table==='habit_logs'?r.habit_id+':'+r.log_date:r.entry_date,r]));
    counts[table]={added:0,skipped:0};
    for(const source of normalized.data[table]){
      const targetId=await restoreId(userId,table,source.id);
      const candidate={...source,id:targetId};
      if(table==='tasks'&&source.goal_id)candidate.goal_id=maps.goals.get(source.goal_id);
      if(table==='habit_logs')candidate.habit_id=maps.habits.get(source.habit_id);
      const found=existing.get(source.id)||existing.get(targetId)||(table==='diary_entries'?dates.get(source.entry_date):table==='habit_logs'?dates.get(candidate.habit_id+':'+source.log_date):null);
      if(maps[table])maps[table].set(source.id,found?.id||targetId);
      if(found)counts[table].skipped++;
      else{rows[table].push(candidate);existing.set(targetId,candidate);if(table==='diary_entries')dates.set(candidate.entry_date,candidate);if(table==='habit_logs')dates.set(candidate.habit_id+':'+candidate.log_date,candidate);counts[table].added++;}
    }
  }
  return {backup:normalized,rows,counts,added:Object.values(counts).reduce((n,c)=>n+c.added,0),skipped:Object.values(counts).reduce((n,c)=>n+c.skipped,0)};
}
