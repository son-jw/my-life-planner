export const MOODS = {happy:'행복', calm:'평온', tired:'피곤', sad:'속상', angry:'화남', study:'열공', win:'성취', travel:'여행', love:'사랑', rest:'휴식', focus:'집중', hope:'기대'};
export const TABLES = ['goals','tasks','events','diary_entries','habits','habit_logs'];
export const iso = (d=new Date()) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function parseDate(s){ const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||''); if(!m) throw Error('날짜 형식이 올바르지 않습니다.'); const d=new Date(+m[1],+m[2]-1,+m[3],12); if(iso(d)!==s) throw Error('유효하지 않은 날짜입니다.'); return d; }
export function addDays(s,n){const d=parseDate(s);d.setDate(d.getDate()+n);return iso(d);}
export function shiftMonth(s,n){const d=parseDate(s),day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+n);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));return iso(d);}
export function daysBetween(a,b){const ord=s=>{const d=parseDate(s);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;};return ord(b)-ord(a);}
export function dday(date,today=iso()){if(!date)return '—';const n=daysBetween(today,date);return n===0?'D-Day':n>0?`D-${n}`:`D+${-n}`;}
export function monthGrid(s){const d=parseDate(s);d.setDate(1);const start=addDays(iso(d),-d.getDay());return Array.from({length:42},(_,i)=>addDays(start,i));}
export function weekGrid(s){const start=addDays(s,-parseDate(s).getDay());return Array.from({length:7},(_,i)=>addDays(start,i));}
export function progress(goal,tasks){if(goal.progress_mode==='tasks'){const items=tasks.filter(t=>t.goal_id===goal.id);return items.length?Math.round(items.filter(t=>t.status==='done').length/items.length*100):0;}return Math.max(0,Math.min(100,Number(goal.progress)||0));}
export function sortTasks(tasks){const p={A:0,B:1,C:2};return [...tasks].sort((a,b)=>(a.status==='done')-(b.status==='done')||(p[a.priority]??3)-(p[b.priority]??3)||(a.priority_order??1)-(b.priority_order??1)||(a.due_date||'9999').localeCompare(b.due_date||'9999')||a.title.localeCompare(b.title,'ko'));}
export const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeMood(v){return Object.hasOwn(MOODS,v)?v:'calm';}
export function validateConfig(c){try{const u=new URL(c.supabaseUrl);return u.protocol==='https:'&&/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&( /^sb_publishable_[A-Za-z0-9_-]+$/.test(c.supabaseKey)||isAnon(c.supabaseKey));}catch{return false;}}
function isAnon(k){try{return typeof k==='string'&&k.split('.').length===3&&JSON.parse(atob(k.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon';}catch{return false;}}
export const blankData=()=>Object.fromEntries(TABLES.map(t=>[t,[]]));
export const makeId=()=>crypto.randomUUID();
