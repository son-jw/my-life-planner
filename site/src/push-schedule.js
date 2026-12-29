export function pushMinute(value){
 if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('알림 시간을 00:00부터 23:59 사이로 선택해 주세요.');
 const [hour,minute]=value.split(':').map(Number);return hour*60+minute;
}
export function pushTime(minute=480){
 if(!Number.isInteger(minute)||minute<0||minute>1439)throw Error('알림 시간 응답을 확인하지 못했습니다.');
 return String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
}
export function taskReminderMinute(value){return value===''?null:pushMinute(value);}
export function defaultPushMinute(value){return value===''?480:pushMinute(value);}
export function clockTime(period,hour,minute){
 if(period==='')return '';
 if(!['am','pm'].includes(period)||!/^([1-9]|1[0-2])$/.test(String(hour))||!/^([0-5]\d)$/.test(String(minute)))throw Error('오전·오후와 시·분을 선택해 주세요.');
 return pushTime((Number(hour)%12+(period==='pm'?12:0))*60+Number(minute));
}
export function koreanPushTime(minute){
 const time=pushTime(minute),hour=Math.floor(minute/60);
 return `${hour<12?'오전':'오후'} ${hour%12||12}:${time.slice(3)} (${time})`;
}
