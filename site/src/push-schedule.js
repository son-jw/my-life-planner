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
