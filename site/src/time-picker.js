import {esc} from './core.js';
import {pushMinute,clockTime,koreanPushTime} from './push-schedule.js';

export function timePicker(name,value,title,id=''){
 const minute=value===''?null:pushMinute(value),hour=minute===null?0:Math.floor(minute/60);
 const period=minute===null?'':hour<12?'am':'pm';
 const options=(items,selected)=>items.map(([v,text])=>`<option value="${esc(v)}"${String(v)===String(selected)?' selected':''}>${esc(text)}</option>`).join('');
 return `<fieldset class="field time-picker" data-time-picker><legend>${esc(title)}</legend>
 <input type="hidden" name="${esc(name)}" value="${esc(value)}"${id?` id="${esc(id)}"`:''}>
 <div class="time-picker-controls">
 <label><span>오전·오후</span><select data-clock-part="period" aria-label="오전·오후">${options([['','시간 미지정'],['am','오전 · AM'],['pm','오후 · PM']],period)}</select></label>
 <label><span>시 (1~12)</span><select data-clock-part="hour" aria-label="시 (1~12)"${period?'':' disabled'}>${options(Array.from({length:12},(_,i)=>[i+1,`${i+1}시`]),hour%12||12)}</select></label>
 <label><span>분</span><select data-clock-part="minute" aria-label="분"${period?'':' disabled'}>${options(Array.from({length:60},(_,i)=>[String(i).padStart(2,'0'),`${String(i).padStart(2,'0')}분`]),minute===null?'00':String(minute%60).padStart(2,'0'))}</select></label>
 </div><output class="time-picker-summary" aria-live="polite">${minute===null?'시간 미지정 · 기본 시간 사용':esc(koreanPushTime(minute))}</output>
 <small class="fine">오전 12시는 자정(00시), 오후 12시는 정오(12시)입니다.</small></fieldset>`;
}

export function updateTimePicker(target){
 const picker=target.closest?.('[data-time-picker]');if(!picker||!target.matches('[data-clock-part]'))return;
 const part=name=>picker.querySelector(`[data-clock-part="${name}"]`),period=part('period').value;
 const value=clockTime(period,part('hour').value,part('minute').value);
 picker.querySelector('input[type="hidden"]').value=value;
 part('hour').disabled=part('minute').disabled=period==='';
 picker.querySelector('output').textContent=value===''?'시간 미지정 · 기본 시간 사용':koreanPushTime(pushMinute(value));
}
