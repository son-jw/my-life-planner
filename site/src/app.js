import {timePicker,updateTimePicker} from './time-picker.js';
import {captureGroupInvite,hasGroupInvite,mountGroups} from './groups.js';
import {config} from './config.js';
import {DemoStore,CloudStore} from './store.js';
import {readAuthCallback,oauthMessage} from './oauth.js';
import {authOptions,providerDetails} from './auth-providers.js';
import {allowTopLevelApp} from './security.js';
import {mountOperations} from './operations.js';
import {notificationLaunch,listenNotificationRoutes} from './notification-navigation.js';
import {parseBackup,makeBackup,planRestore,TABLE_LABELS,MAX_BACKUP_BYTES} from './backup.js';
import {initializePwa,installationStatus,installPwa,updatePwa,pushSupported,enablePush,disablePush,pushState,testPush,savePushTime} from './pwa.js';
import {pushTime,taskReminderMinute,koreanPushTime} from './push-schedule.js';
import {rememberDevice} from './session-storage.js';
import {MOODS,iso,parseDate,addDays,shiftMonth,daysBetween,dday,monthGrid,weekGrid,progress,sortTasks,esc,safeMood,blankData,validateConfig} from './core.js';
if(!allowTopLevelApp(window,document))throw Error('Embedded Dayweave execution blocked');
const notificationEntry=notificationLaunch(location.href,new URL('../',import.meta.url));
let notificationRoute=notificationEntry?.route||null;
if(notificationEntry)history.replaceState(null,'',notificationEntry.cleanUrl);
captureGroupInvite(location.href);
const authCallback=readAuthCallback(location.href);
if(authCallback)history.replaceState(null,'',authCallback.cleanUrl);
const root=document.querySelector('#app'),toast=document.querySelector('#toast');
const nav=[['home','⌂','홈'],['diary','▤','다이어리'],['calendar','▦','캘린더'],['tasks','✓','투두리스트'],['goals','◎','목표 & 성장'],['habits','◈','습관 관리'],['review','◷','회고'],['groups','♧','가족·친구 그룹'],['settings','⚙','설정']];
let authMode='login';
let restorePreview=null;
let serverBackups={store:null,rows:null,error:'',loading:false},serverBackupTimer;
let pushUi={store:null,data:null,error:'',loading:false},pushPoll;
let store=null,data=blankData(),date=iso(),view='month',filter='open',modal=null,mood='calm',busy=false,toastTimer;
const appearance=globalThis.DayweaveAppearance;
const h=esc, today=()=>iso(), fmt=s=>s?parseDate(s).toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'short'}):'미정',short=s=>s?s.slice(5).replace('-','.'):'미정', get=(t,id)=>data[t].find(x=>x.id===id), list=(xs,fn,empty='아직 기록이 없습니다.')=>xs.length?xs.map(fn).join(''):`<p class="empty">${h(empty)}</p>`;
const cat=(m='happy',cls='')=>`<img class="cat ${cls}" src="./assets/stickers/${safeMood(m)}.svg" alt="${h(MOODS[safeMood(m)])}"><span class="mood-mark ${cls}" role="img" aria-label="${h(MOODS[safeMood(m)])}">${h(MOODS[safeMood(m)].slice(0,1))}</span>`;
const button=(text,action,attrs='',cls='')=>`<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const select=(name,opts,value)=>`<select name="${name}">${opts.map(([v,l])=>`<option value="${h(v)}" ${String(value)===String(v)?'selected':''}>${h(l)}</option>`).join('')}</select>`;
const input=(name,value='',type='text',extra='')=>`<input name="${name}" type="${type}" value="${h(value)}" ${extra}>`;
const label=(t,el)=>`<label class="field"><span>${t}</span>${el}</label>`;
const area=(name,value='',placeholder='')=>`<textarea name="${name}" rows="4" maxlength="20000" placeholder="${h(placeholder)}">${h(value)}</textarea>`;
const bar=p=>`<progress value="${p}" max="100" aria-label="진행률 ${p}%"></progress>`;
const page=()=>{const r=location.hash.slice(1);return nav.some(n=>n[0]===r)?r:'home';};
function notify(msg,error=false){clearTimeout(toastTimer);toast.textContent=msg;toast.className=error?'show error':'show';toastTimer=setTimeout(()=>{toast.className='';},5000);}
function syncAppearanceUi(){
 const v=appearance.get();
 document.querySelectorAll('[data-action="theme"]').forEach(b=>{b.textContent=b.classList.contains('icon-btn')?(v.resolvedMode==='dark'?'☀':'☾'):(v.resolvedMode==='dark'?'☀ 라이트 모드':'☾ 다크 모드');b.setAttribute('aria-label','컬러 모드 전환');});
 document.querySelectorAll('[data-appearance-theme]').forEach(b=>{const chosen=b.dataset.appearanceTheme===v.theme;b.setAttribute('aria-pressed',String(chosen));b.querySelector('.appearance-selected').textContent=chosen?'✓ 선택됨':'';});
 document.querySelectorAll('button[data-color-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.colorMode===v.colorMode)));
 const status=document.querySelector('#appearance-mode-status');if(status){const text=`현재 ${v.resolvedMode==='dark'?'다크':'라이트'} 모드${v.colorMode==='system'?' · 시스템 설정에 따라 변경됩니다.':''}`;if(status.textContent!==text)status.textContent=text;}
 const message=document.querySelector('#appearance-storage');if(message)message.textContent=v.persistent?'이 브라우저에 계정별로 저장됩니다. 다른 기기에는 자동 동기화되지 않습니다.':'브라우저 저장소를 사용할 수 없어 현재 화면에서만 설정을 유지합니다.';
 const meta=document.querySelector('meta[name="theme-color"]'),color=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();if(meta&&color)meta.content=color;
}
appearance.subscribe(syncAppearanceUi);
function loginScreen(message='',email=''){
  appearance.setScope('guest');
  const privateMode=config.privateGoogleOnly===true,googleOnly=privateMode||config.googleOnly!==false,signingUp=!googleOnly&&authMode==='signup';
  const inviteNotice=hasGroupInvite()?`<p class="notice">그룹 초대가 있습니다. ${authOptions(config).providers.length===1?'Google 로그인':'로그인'} 후 가입 내용을 확인해 주세요.</p>`:'';
  const form=validateConfig(config)?googleOnly?`<p class="notice">${privateMode?'지정된 Google 계정으로만 사용할 수 있는 개인 공간입니다.':(authOptions(config).providers.length>1?'소셜 계정으로 시작하세요. 처음 이용하면 자동으로 가입되며, 내 기록은 나만 볼 수 있습니다.':'Google 계정으로 누구나 시작할 수 있습니다. 처음 이용하면 자동으로 가입되며, 내 기록은 나만 볼 수 있습니다.')}</p><label class="field remember-device"><span><input type="checkbox" id="remember-device" ${localStorage.getItem('mlp.remember-device')==='true'?'checked':''}> 이 개인 기기에서 로그인 유지</span></label><p class="fine">공용 기기에서는 선택하지 마세요. 로그아웃하면 저장된 로그인도 삭제합니다.</p>${oauthLoginButtons()}`:`<form id="${signingUp?'signup-form':'login-form'}">
    ${label('이메일',input('email',email,'email','required autocomplete="username"'))}
    ${label('비밀번호',input('password','','password',signingUp?'required minlength="8" autocomplete="new-password" aria-describedby="signup-password-help"':'required autocomplete="current-password"'))}
    ${signingUp?`<p class="fine" id="signup-password-help">비밀번호는 8자 이상 입력해 주세요.</p><p class="fine">이메일 인증 후 나만의 다이어리를 사용할 수 있습니다.</p>${label('비밀번호 확인',input('passwordConfirm','','password','required minlength="8" autocomplete="new-password"'))}`:''}
    <p class="notice auth-error" data-auth-error role="alert" hidden></p>
    <button class="btn primary wide" type="submit">${signingUp?'회원가입':'로그인'}</button>
  </form>${oauthLoginButtons()}${button(signingUp?'이미 계정이 있나요? 로그인':'처음이신가요? 회원가입',signingUp?'auth-login':'auth-signup','','wide')}`:`<div class="notice">Supabase 설정 전입니다. 설치 가이드에 따라 URL과 공개 키를 입력하면 로그인할 수 있습니다.</div>`;
  root.innerHTML=`<main class="login"><section class="login-card"><div class="login-art"><img class="brand-logo" src="./assets/icons/icon-192.png" alt="">${cat('hope')}<p class="eyebrow">Better days, together.</p><h1>Dayweave<span>.</span></h1><p>나의 하루와 소중한 사람들의 일정을<br>함께 엮어가요.</p></div><div class="login-form"><p class="eyebrow">YOUR PERSONAL SPACE</p><h2>${signingUp?'나만의 기록 시작하기':'나만의 다이어리'}</h2><p class="muted">${signingUp?'이메일과 비밀번호로 계정을 만들어 주세요.':'개인 계정으로 로그인해 주세요.'}</p>${message?`<p class="notice" role="status">${h(message)}</p>`:''}${inviteNotice}${form}<button type="button" class="btn wide" data-action="demo">체험 모드 시작 →</button><p class="fine">체험 데이터는 이 브라우저에만 저장됩니다. 실제 개인정보는 입력하지 마세요.</p>${button(appearance.get().resolvedMode==='dark'?'☀ 라이트 모드':'☾ 다크 모드','theme')}</div></section></main>`;syncAppearanceUi();
}
function authErrorMessage(error){
  const messages={signup_disabled:'현재 회원가입이 비활성화되어 있습니다. 관리자에게 문의해 주세요.',weak_password:'더 안전한 비밀번호를 사용해 주세요. 8자 이상 입력하고 프로젝트의 비밀번호 조건을 확인해 주세요.',email_address_invalid:'올바른 이메일 주소를 입력해 주세요.',email_address_not_authorized:'현재 이 이메일로 가입할 수 없습니다. 관리자에게 문의해 주세요.',user_already_exists:'이미 등록된 계정입니다. 로그인해 주세요.',email_exists:'이미 등록된 계정입니다. 로그인해 주세요.',email_not_confirmed:'이메일 인증을 완료한 뒤 로그인해 주세요.',invalid_credentials:'이메일 또는 비밀번호를 확인해 주세요.',over_email_send_rate_limit:'인증 메일 요청이 많습니다. 잠시 후 다시 시도해 주세요.',over_request_rate_limit:'요청이 많습니다. 잠시 후 다시 시도해 주세요.'};
  return messages[error.code]||(error.status===429?'요청이 많습니다. 잠시 후 다시 시도해 주세요.':/[가-힣]/.test(error.message||'')?error.message:'요청을 처리하지 못했습니다. 연결 상태를 확인하고 잠시 후 다시 시도해 주세요.');
}
async function submitAuth(form,values){
  if(config.privateGoogleOnly===true||config.googleOnly!==false){notify('Google로 계속하기를 눌러 가입하거나 로그인해 주세요.',true);return;}
  const signingUp=form.id==='signup-form',errorBox=form.querySelector('[data-auth-error]'),submit=form.querySelector('button[type=submit]');
  const showError=message=>{errorBox.textContent=message;errorBox.hidden=false;};
  errorBox.hidden=true;
  if(signingUp&&values.password!==values.passwordConfirm){showError('비밀번호가 일치하지 않습니다. 다시 확인해 주세요.');form.elements.passwordConfirm.focus();return;}
  busy=true;submit.disabled=true;submit.textContent=signingUp?'가입 중…':'로그인 중…';
  try{
    const cloud=new CloudStore(config);
    if(signingUp){
      const result=await cloud.signUp(values.email,values.password,new URL('./',location.href).href);
      authMode='login';
      loginScreen(result.requiresEmailConfirmation?'가입 요청을 접수했습니다. 이메일의 인증 링크를 확인한 뒤 로그인해 주세요. 메일이 오지 않으면 스팸함과 기존 계정 여부를 확인해 주세요.':'회원가입이 완료되었습니다. 로그인해 나만의 다이어리를 시작하세요.',values.email.trim());
    }else{await cloud.login(values.email.trim(),values.password);await start(cloud);}
  }catch(error){showError(authErrorMessage(error));}
  finally{busy=false;if(submit.isConnected){submit.disabled=false;submit.textContent=signingUp?'회원가입':'로그인';}}
}
async function start(s){
  appearance.setScope(s.mode==='demo'?'demo':'user:'+s.user.id);
  // Publish the store only after loading: a hash change during Auth restore
  // must not expose a blank editable form and later overwrite its draft.
  try{data=await s.load();store=s;render();}
  catch(e){
    if(s.mode==='cloud')s.clear();
    store=null;data=blankData();
    const denied=s.privateGoogleOnly?'지정된 Google 계정과 관리자 설정을 확인해 주세요.':s.googleOnly?(s.providers.length>1?'계정의 인증을 확인하지 못했습니다. 기존에 사용하던 로그인 방식으로 다시 시도해 주세요.':'Google 계정의 인증을 확인하지 못했습니다. 다시 로그인해 주세요.'):'계정 사용 준비가 완료되지 않았습니다. 이메일 인증을 확인하고 계속되면 관리자에게 문의해 주세요.';
    loginScreen(e.code==='access_pending'?denied:'데이터를 불러오지 못했습니다: '+e.message);
  }
}
function render(){if(!store){loginScreen();return;}const p=page();root.innerHTML=`<div class="shell"><aside class="sidebar"><a href="#home" class="brand"><img class="brand-logo" src="./assets/icons/icon-192.png" alt=""><div>Dayweave<small>데이위브</small></div></a><p class="nav-label">WORKSPACE</p><nav aria-label="주 메뉴">${nav.map(([r,i,t])=>`<a href="#${r}" class="nav ${p===r?'active':''}" ${p===r?'aria-current="page"':''}><span class="nav-icon">${i}</span>${t}</a>`).join('')}</nav><div class="sidebar-bottom"><div class="quote">${cat('study')}<span>천천히, 꾸준히.<br><b>나의 속도로 성장하기</b></span></div><small>${store.mode==='demo'?'LOCAL DEMO · 체험':'PRIVATE · 개인 공간'}</small></div></aside><main class="main"><header class="topbar"><div><span class="eyebrow">DAYWEAVE · 데이위브</span><strong>${h(nav.find(n=>n[0]===p)[2])}</strong></div><div class="top-actions">${store.mode==='demo'?'<span class="demo-tag">체험 모드</span>':''}<span class="top-date">${h(fmt(today()))}</span>${button(appearance.get().resolvedMode==='dark'?'☀':'☾','theme','aria-label="컬러 모드 전환"','icon-btn')}${button('로그아웃','logout','','small')}</div></header><div class="content">${({home:home,diary:diary,calendar:calendar,tasks:tasks,goals:goals,habits:habits,review:review,settings:settings,groups:groups})[p]()}</div></main><nav class="mobile-nav" aria-label="모바일 메뉴">${nav.map(([r,i,t])=>`<a href="#${r}" class="${p===r?'active':''}"><span>${i}</span>${t}</a>`).join('')}</nav></div>`;if(p==='settings'&&store.mode==='cloud'&&pushUi.store!==store)void refreshPush();if(p==='groups')mountGroups(store,notify);if(p==='settings'&&store.mode==='cloud')void mountOperations(store,document.querySelector('#operations-panel'),notify);syncAppearanceUi();}
function groups(){return heading('TOGETHER','가족·친구 그룹','초대받은 사람들과 그룹을 만드세요.')+'<div id="family-groups"></div>';}
function heading(k,title,sub,action=''){return `<div class="page-heading"><div><p class="eyebrow">${k}</p><h1>${title}</h1><p class="muted">${sub}</p></div>${action}</div>`;}
function panel(title,body,action=''){return `<section class="panel"><div class="panel-head"><h2>${title}</h2>${action}</div>${body}</section>`;}
function taskRow(t){return `<article class="task-row ${t.status==='done'?'done':''}"><button type="button" class="check ${t.status==='done'?'checked':''}" aria-label="${t.status==='done'?'미완료로 변경':'완료 처리'}: ${h(t.title)}" data-action="toggle-task" data-id="${h(t.id)}">${t.status==='done'?'✓':''}</button><div class="row-grow"><b>${h(t.title)}</b><small>${h(t.due_date?short(t.due_date)+' · '+dday(t.due_date):'마감일 없음')}${t.due_date?' · 알림 '+(t.reminder_minute==null?'기본 시간':h(koreanPushTime(t.reminder_minute))):''}${t.goal_id&&get('goals',t.goal_id)?' · '+h(get('goals',t.goal_id).title):''}</small></div>${button('미리보기 '+(t.push_preview===true?'ON':'OFF'),'toggle-push-preview',`data-id="${h(t.id)}" aria-label="푸시 미리보기: ${h(t.title)}" aria-pressed="${t.push_preview===true}"`,'small')}<span class="priority p${h(t.priority)}">${h(t.priority)}${h(t.priority_order)}</span>${button('⋯','edit-task',`data-id="${h(t.id)}" aria-label="할 일 수정"`,'icon-btn')}</article>`;}
function eventRow(e){return `<article class="event-row"><div class="date-chip"><b>${h(short(e.event_date))}</b><small>${h(dday(e.event_date))}</small></div><div class="row-grow"><b>${h(e.title)}</b><small>${h(e.event_time?.slice(0,5)||'종일')} · ${h(e.category||'기타')}</small></div>${button('⋯','edit-event',`data-id="${h(e.id)}" aria-label="일정 수정"`,'icon-btn')}</article>`;}
function goalRow(g){const p=progress(g,data.tasks);return `<article class="goal-row"><div class="goal-line"><div><b>${h(g.title)}</b><small>${h(g.category)} · ${h(g.target_date?dday(g.target_date):'목표일 미정')}</small></div><strong>${p}%</strong></div>${bar(p)}${button('상세 / 수정','edit-goal',`data-id="${h(g.id)}"`,'small')}</article>`;}
function home(){const t=today(),ts=data.tasks.filter(x=>x.due_date===t),done=ts.filter(x=>x.status==='done').length,up=data.events.filter(e=>e.event_date>=t).sort((a,b)=>a.event_date.localeCompare(b.event_date)),yearGoals=data.goals.filter(g=>g.target_date?.startsWith(t.slice(0,4))),avg=yearGoals.length?Math.round(yearGoals.reduce((s,g)=>s+progress(g,data.tasks),0)/yearGoals.length):0;const entry=data.diary_entries.find(e=>e.entry_date===t);return `<div class="hero"><div><p class="eyebrow">HELLO, MY FUTURE SELF · ${t.slice(0,4)}</p><h1>오늘도 조금 더<br>성장하는 나<span>.</span></h1><p>작은 실천이 20년 후의 나를 만듭니다.</p><div class="hero-progress"><span>올해 목표 진행률</span><b>${avg}%</b></div>${bar(avg)}</div>${cat('hope','hero-cat')}</div><div class="stats"><a class="stat" href="#tasks"><small>오늘의 할 일</small><strong>${done}<em> / ${ts.length}</em></strong><span>오늘의 성취</span></a><a class="stat" href="#goals"><small>진행 중인 목표</small><strong>${data.goals.filter(g=>progress(g,data.tasks)<100).length}<em> 개</em></strong><span>나의 성장</span></a><a class="stat" href="#calendar"><small>다음 일정</small><strong>${h(up[0]?dday(up[0].event_date):'—')}</strong><span>${h(up[0]?.title||'일정을 추가하세요')}</span></a><a class="stat" href="#diary"><small>오늘의 기분</small><strong class="mood-stat">${cat(entry?.mood||'calm')} ${h(entry?MOODS[safeMood(entry.mood)]:'미기록')}</strong><span>하루를 기록해요</span></a></div><div class="dashboard-grid">${panel('오늘의 할 일',list(sortTasks(ts),taskRow,'오늘의 할 일을 추가해 보세요.'),button('+ 추가','new-task','','small'))}${panel('다가오는 일정',list(up.slice(0,5),eventRow,'예정된 일정이 없습니다.'),button('+ 일정','new-event','','small'))}${panel('나의 성장 목표',list(data.goals.slice(0,4),goalRow,'첫 번째 목표를 설정하세요.'),`<a class="text-link" href="#goals">전체 보기 →</a>`)}${panel('하루의 작은 습관',habitList(t),`<a class="text-link" href="#habits">전체 보기 →</a>`)}</div>`;}
function dateToolbar(){return `<div class="date-toolbar">${button('‹','prev-day','aria-label="이전 날짜"','icon-btn')}${input('selected-date',date,'date','aria-label="선택 날짜"')}${button('›','next-day','aria-label="다음 날짜"','icon-btn')}${button('오늘','today','','small')}</div>`;}
function moodPicker(selected){return `<div class="mood-grid" role="group" aria-label="기분 선택">${Object.entries(MOODS).map(([v,n])=>`<button type="button" class="mood ${v===selected?'chosen':''}" aria-pressed="${v===selected}" data-action="mood" data-mood="${v}">${cat(v)}<span>${n}</span></button>`).join('')}</div>`;}
function diary(){const e=data.diary_entries.find(e=>e.entry_date===date)||{};mood=safeMood(e.mood);const ts=data.tasks.filter(t=>t.due_date===date),es=data.events.filter(t=>t.event_date===date);return heading('DEAR DIARY','나의 다이어리','한 페이지씩 채워가는 나의 이야기.',dateToolbar())+`<div class="diary-grid"><section class="panel paper"><div class="panel-head"><div><p class="eyebrow">DAILY JOURNAL</p><h2>${h(fmt(date))}</h2></div>${cat(mood)}</div><form id="diary-form" data-id="${h(e.id||'')}"><h3>오늘의 기분</h3>${moodPicker(mood)}${label('오늘의 제목',input('title',e.title||'','text','maxlength="200" placeholder="오늘을 한 문장으로"'))}${label('오늘의 이야기',`<textarea name="body" class="journal" rows="12" maxlength="20000" placeholder="오늘 있었던 일, 느낀 점, 나에게 하고 싶은 말을 기록해 보세요.">${h(e.body)}</textarea>`)}${label('오늘 감사한 일',area('gratitude',e.gratitude,'작고 소중한 순간'))}${label('내일의 나에게',area('tomorrow',e.tomorrow,'다음 하루를 위한 다짐'))}<div class="form-actions">${e.id?button('삭제','delete-diary',`data-id="${h(e.id)}"`,'danger'):''}<button class="btn primary" type="submit">일기 저장</button></div></form></section><div class="stack">${panel('선택 날짜의 일정',list(es,eventRow),button('+ 일정','new-event','','small'))}${panel('선택 날짜의 할 일',list(sortTasks(ts),taskRow),button('+ 할 일','new-task','','small'))}${panel('최근 다이어리',list([...data.diary_entries].sort((a,b)=>b.entry_date.localeCompare(a.entry_date)).slice(0,7),r=>`<button class="entry-link" data-action="choose-date" data-date="${h(r.entry_date)}">${cat(r.mood)}<span><b>${h(r.title||'제목 없는 일기')}</b><small>${h(r.entry_date)}</small></span>›</button>`))}</div></div>`;}
function calendar(){const year=date.slice(0,4),month=date.slice(0,7),title=view==='year'?`${year}년`:view==='week'?`${short(weekGrid(date)[0])} ~ ${short(weekGrid(date)[6])}`:view==='day'?fmt(date):`${+month.slice(0,4)}년 ${+month.slice(5)}월`;const tabs=['year','month','week','day'].map((v,i)=>button(['연간','월간','주간','일간'][i],'calendar-view',`data-view="${v}" aria-pressed="${v===view}"`,v===view?'selected small':'small')).join('');const tool=`<div class="calendar-tools"><div class="tabs">${tabs}</div><div class="date-toolbar">${button('‹','prev-period','aria-label="이전 기간"','icon-btn')}<b>${h(title)}</b>${button('›','next-period','aria-label="다음 기간"','icon-btn')}${button('오늘','today','','small')}</div></div>`;const dayCell=d=>{const es=data.events.filter(x=>x.event_date===d),ts=data.tasks.filter(x=>x.due_date===d),entry=data.diary_entries.find(x=>x.entry_date===d);return `<button class="day-cell ${d===date?'selected-day':''} ${d===today()?'current-day':''} ${view==='month'&&!d.startsWith(month)?'outside':''}" data-action="select-cal-date" data-date="${d}"><span class="day-num">${+d.slice(8)} ${entry?cat(entry.mood):''}</span>${es.slice(0,2).map(e=>`<span class="cal-event">${h(e.title)}</span>`).join('')}${ts.slice(0,1).map(t=>`<span class="cal-task">${t.status==='done'?'✓':'○'} ${h(t.title)}</span>`).join('')}${es.length+ts.length>3?`<small>+${es.length+ts.length-3}</small>`:''}</button>`;};const days=view==='week'?weekGrid(date):monthGrid(date);const grid=view==='year'?`<div class="year-grid">${Array.from({length:12},(_,i)=>{const m=`${year}-${String(i+1).padStart(2,'0')}`;return `<button class="year-month" data-action="open-month" data-date="${m}-01"><b>${i+1}월</b><span>일정 ${data.events.filter(e=>e.event_date.startsWith(m)).length} · 할 일 ${data.tasks.filter(e=>e.due_date?.startsWith(m)).length}</span><small>일기 ${data.diary_entries.filter(e=>e.entry_date.startsWith(m)).length}개</small></button>`;}).join('')}</div>`:view==='day'?`<div class="day-view"><h3>${h(fmt(date))}</h3>${list(data.events.filter(x=>x.event_date===date),eventRow,'등록된 일정이 없습니다.')}${list(sortTasks(data.tasks.filter(x=>x.due_date===date)),taskRow,'등록된 할 일이 없습니다.')}</div>`:`<div class="calendar-grid">${['일','월','화','수','목','금','토'].map(x=>`<span class="weekday">${x}</span>`).join('')}${days.map(dayCell).join('')}</div>`;return heading('MAKE TIME COUNT','나의 캘린더','연간 계획부터 하루의 일정까지.',button('+ 일정 추가','new-event','','primary'))+`<section class="panel calendar-panel">${tool}${grid}</section><div class="dashboard-grid">${panel(h(fmt(date))+' · 일정',list(data.events.filter(x=>x.event_date===date),eventRow),button('+ 추가','new-event','','small'))}${panel('할 일 & 일기',list(sortTasks(data.tasks.filter(x=>x.due_date===date)),taskRow)+button('선택 날짜 일기 열기 →','open-diary'),button('+ 할 일','new-task','','small'))}</div>`;}
function tasks(){const f=[['open','미완료'],['today','오늘'],['done','완료'],['all','전체']];const items=sortTasks(data.tasks.filter(t=>filter==='all'||filter==='today'&&t.due_date===today()||filter==='open'&&t.status!=='done'||filter==='done'&&t.status==='done'));return heading('FOCUS ON WHAT MATTERS','투두리스트','중요한 일부터 차근차근 실행하세요.',button('+ 할 일 추가','new-task','','primary'))+`<section class="panel"><div class="panel-head"><div class="tabs">${f.map(([v,n])=>button(n,'task-filter',`data-filter="${v}" aria-pressed="${filter===v}"`,filter===v?'selected small':'small')).join('')}</div><span class="muted">${items.length}개</span></div>${list(items,taskRow,'조건에 맞는 할 일이 없습니다.')}</section>`;}
function goals(){return heading('GROW AT YOUR OWN PACE','목표 & 성장','장기 비전에서 오늘의 실행까지.',button('+ 목표 추가','new-goal','','primary'))+`<div class="goal-cards">${list(data.goals,g=>`<section class="panel goal-card"><div class="panel-head"><span class="tag">${h(g.category)}</span><span class="tag">${h(dday(g.target_date))}</span></div><h2>${h(g.title)}</h2><p class="muted">${h(g.description||'설명 없음')}</p><small>${h(g.start_date||'시작일 미정')} → ${h(g.target_date||'목표일 미정')}</small>${goalRow(g)}<div class="goal-tasks">${list(sortTasks(data.tasks.filter(t=>t.goal_id===g.id)),taskRow,'연결한 할 일이 없습니다.')}</div>${button('+ 연결 할 일','new-task',`data-goal="${h(g.id)}"`,'small')}</section>`,'아직 목표가 없습니다. 새로운 목표를 추가하세요.')}</div>`;}
function habitList(day){return list(data.habits.filter(x=>x.active&&(!x.start_date||x.start_date<=day)),a=>{const log=data.habit_logs.find(x=>x.habit_id===a.id&&x.log_date===day);return `<article class="task-row"><button class="check ${log?'checked':''}" data-action="habit-toggle" data-id="${h(a.id)}" data-date="${day}" aria-label="${h(a.title)} ${log?'실천 취소':'실천 완료'}">${log?'✓':''}</button><div class="row-grow"><b>${h(a.title)}</b><small>${log?'오늘 실천 완료':'아직 미실천'}</small></div>${button('⋯','edit-habit',`data-id="${h(a.id)}" aria-label="습관 수정"`,'icon-btn')}</article>`;},'아직 습관이 없습니다.');}
function habits(){const week=weekGrid(date);return heading('ONE DAY AT A TIME','습관 관리','완벽함보다 꾸준함을 기록하세요.',button('+ 습관 추가','new-habit','','primary'))+`<section class="panel"><div class="panel-head"><h2>주간 실천</h2>${dateToolbar()}</div><div class="table-scroll"><table><thead><tr><th>습관</th>${week.map(d=>`<th>${h(short(d))}</th>`).join('')}<th>관리</th></tr></thead><tbody>${list(data.habits,a=>`<tr><th>${h(a.title)}${a.active?'':' (중지)'}</th>${week.map(d=>{const l=data.habit_logs.some(x=>x.habit_id===a.id&&x.log_date===d);return `<td>${a.start_date>d||d>today()||!a.active?'<span class="muted">—</span>':`<button class="check ${l?'checked':''}" aria-label="${h(a.title)} ${d} ${l?'실천 취소':'실천 완료'}" data-action="habit-toggle" data-id="${h(a.id)}" data-date="${d}">${l?'✓':''}</button>`}</td>`;}).join('')}<td>${button('수정','edit-habit',`data-id="${h(a.id)}"`,'small')}</td></tr>`,'').replace('<p class="empty"></p>','<tr><td colspan="9">습관을 추가해 주세요.</td></tr>')}</tbody></table></div></section>${panel('선택 날짜 실천',date>today()?'<p class="empty">미래 날짜는 기록할 수 없습니다.</p>':habitList(date))}`;}
function review(){const month=date.slice(0,7),ts=data.tasks.filter(t=>t.due_date?.startsWith(month)),ds=data.diary_entries.filter(t=>t.entry_date.startsWith(month)),done=ts.filter(t=>t.status==='done').length,p=ts.length?Math.round(done/ts.length*100):0;return heading('REFLECT & RESET','월간 회고','숫자로 돌아보는 나의 기록.',`<div class="date-toolbar">${button('‹','prev-month','','icon-btn')}${h(month)}${button('›','next-month','','icon-btn')}</div>`)+`<div class="stats"><div class="stat"><small>할 일 완료율</small><strong>${p}%</strong>${bar(p)}</div><div class="stat"><small>완료한 할 일</small><strong>${done}<em> / ${ts.length}</em></strong></div><div class="stat"><small>일기 작성</small><strong>${ds.length}<em> 일</em></strong></div><div class="stat"><small>습관 실천</small><strong>${data.habit_logs.filter(x=>x.log_date.startsWith(month)).length}<em> 회</em></strong></div></div>${panel('이번 달의 기분',`<div class="mood-summary">${Object.entries(MOODS).map(([v,n])=>`<div>${cat(v)}<b>${ds.filter(e=>e.mood===v).length}</b><small>${n}</small></div>`).join('')}</div>`)}${panel('이번 달 일기',list([...ds].sort((a,b)=>b.entry_date.localeCompare(a.entry_date)),r=>`<button class="entry-link" data-action="choose-date" data-date="${h(r.entry_date)}">${cat(r.mood)}<span><b>${h(r.title||'제목 없는 일기')}</b><small>${h(r.entry_date)}</small></span>›</button>`))}`;}
function accountDeletionPanel(){return store.mode==='cloud'&&store.accountDeletionEnabled?panel('회원 탈퇴',`<p class="muted">탈퇴하면 계정과 일기·목표·할 일·일정·습관 기록이 영구 삭제됩니다. 먼저 데이터를 내보내 안전하게 보관하세요.</p>${button('회원 탈퇴','delete-account','','danger')}`):'';}
function oauthLoginButtons(){
  return authOptions(config).providers.map(provider=>button(`${h(providerDetails(provider).label)}로 계속하기`,provider==='google'?'google-login':'oauth-login',`data-provider="${provider}"`,'google-button wide')).join('');
}
function googleAccountPanel(){
  if(store.mode!=='cloud')return '';
  if(store.providers.length>1||(store.googleOnly&&store.authOptions.linking)){
    const rows=store.providers.map(provider=>{
      const details=providerDetails(provider),identities=store.user.identities?.filter(i=>i.provider===details.id&&i.user_id===store.user.id)||[];
      return `<div><p>${h(details.label)}: ${identities.length?'연결됨':'연결 안 됨'}</p>${identities.map(i=>`<p class="account-email">${h(i.identity_data?.email||i.email||'이메일 정보 없음')}</p>`).join('')}${!identities.length&&store.authOptions.linking?button(`${h(details.label)} 계정 연결`,provider==='google'?'google-link':'oauth-link',`data-provider="${provider}"`,'google-button'):''}</div>`;
    }).join('');
    return panel('연결된 계정',`<p class="account-id">계정 ID: <code data-account-id>${h(store.user.id)}</code></p>${rows}<p class="muted">기존 기록을 계속 사용하려면 여기에서 계정을 연결하세요. 다른 이메일도 연결할 수 있으며, 이미 별도로 가입한 계정의 기록은 자동으로 합쳐지지 않습니다.</p>`);
  }
  const identities=store.user.identities?.filter(i=>i.provider==='google')||[];
  if(store.privateGoogleOnly)return panel('Google 계정',`<p>개인 계정 전용</p><p class="account-id">계정 ID: <code data-account-id>${h(store.user.id)}</code></p>${identities.map(i=>`<p class="account-email">Google 이메일: ${h(i.identity_data?.email||i.email||'이메일 정보 없음')}</p>`).join('')}<p class="muted">지정된 Google 계정 하나로만 사용합니다.</p>`);
  if(store.googleOnly)return panel('Google 계정',`<p>Google로 가입·로그인</p><p class="account-id">계정 ID: <code data-account-id>${h(store.user.id)}</code></p>${identities.map(i=>`<p class="account-email">Google 이메일: ${h(i.identity_data?.email||i.email||'이메일 정보 없음')}</p>`).join('')}<p class="muted">현재 Google 계정의 기록만 표시합니다. 다른 계정으로 로그인하면 별도의 공간을 사용합니다.</p>`);
  return panel('Google 계정',`<p class="muted">기존 기록을 유지하려면 이 화면에서 Google 계정을 연결하세요. 다른 이메일의 Google 계정도 연결할 수 있습니다.</p><p class="account-id">계정 ID: <code data-account-id>${h(store.user.id)}</code></p>${identities.length?`<p role="status">Google 연결됨</p>${identities.map(i=>`<p class="account-email">Google 이메일: ${h(i.identity_data?.email||i.email||'이메일 정보 없음')}</p>`).join('')}`:`<p>Google 계정이 연결되어 있지 않습니다.</p>${button('Google 계정 연결','google-link','','google-button')}`}`);
}
function appearanceSettings(){
 const v=appearance.get();return panel('테마와 컬러 모드',
 '<div class="appearance-options" role="group" aria-label="테마 선택">'+[['productivity','생산성','정돈된 Modern Navy'],['cozy','감성','아이보리와 세이지'],['cat','고양이','고양이 캐릭터']].map(([id,name,desc])=>`<button type="button" class="appearance-choice" data-action="appearance-theme" data-appearance-theme="${id}" aria-pressed="${v.theme===id}"><strong>${name}</strong><span class="appearance-swatch swatch-${id}" aria-hidden="true"><i></i><i></i><i></i></span><small>${desc}</small><span class="appearance-selected">${v.theme===id?'✓ 선택됨':''}</span></button>`).join('')+'</div>'+
 '<div class="tabs" role="group" aria-label="컬러 모드 선택">'+[['light','라이트'],['dark','다크'],['system','시스템 설정']].map(([id,name])=>`<button type="button" class="btn" data-action="appearance-mode" data-color-mode="${id}" aria-pressed="${v.colorMode===id}">${name}</button>`).join('')+'</div><p class="fine" id="appearance-mode-status" role="status"></p><p class="fine" id="appearance-storage">이 브라우저에 계정별로 저장됩니다. 다른 기기에는 자동 동기화되지 않습니다.</p>');
}
function settings(){return heading('MAKE IT YOURS','설정','나의 데이터와 사용 환경을 관리합니다.')
  +panel('계정',`<p>${h(store.user.email||'개인 계정')}</p><p class="muted">${store.mode==='demo'?'로컬 체험 모드 · 서버로 전송되지 않습니다.':'Supabase 로그인 모드 · 개인 데이터는 RLS로 보호합니다.'}</p>`)
  +appearanceSettings()
  +panel('데이터 백업',`<p class="muted">JSON 백업을 내려받거나 가져올 수 있습니다. 복원은 현재 계정에 없는 기록만 추가하며 기존 기록은 덮어쓰지 않습니다. 파일에는 개인 기록이 포함되므로 안전하게 보관하세요.</p>${button('JSON 내보내기','export','','primary')}${button('백업 JSON 가져오기','import-backup')}<input id="backup-file" type="file" accept=".json,application/json" aria-label="복원할 JSON 백업" hidden><p class="fine">Dayweave · 기존 v1 JSON 호환 · 최대 10MB / 10,000개 기록</p>${store.mode==='demo'?button('체험 데이터 초기화','reset-demo','','danger'):''}`)
  +panel('앱 설치',`<div id="pwa-install">${installMarkup()}</div>`)
  +panel('매일 TODO 알림',`<p class="muted">할 일 작성·수정에서 한국시간 알림 시각을 선택하세요. 비우면 이 기기의 기본 시간을 사용하며, 기본 시간도 지정하지 않으면 오전 8시입니다. 오늘 및 기한 지난 미완료 할 일을 같은 시각끼리 묶어 이 기기로 보냅니다. 기한 없는 할 일·일기 본문은 포함하지 않습니다. TODO별 미리보기 ON 항목만 제목과 메모 일부를 표시합니다. OFF 항목은 내용을 숨깁니다.</p>${store.mode==='demo'?'<p>Google 로그인 후 이 기기의 알림을 연결할 수 있습니다.</p>':`<div id="push-state" aria-live="polite">${pushMarkup()}</div>`}<p class="fine">통신·절전·방해 금지 설정에 따라 수신이 늦어질 수 있습니다. Supabase 프로젝트가 중지되면 발송도 중단됩니다.</p>`)
  +googleAccountPanel()
  +(store.mode==='cloud'?'<section id="operations-panel" class="panel" hidden aria-live="polite"></section>':'')
  +accountDeletionPanel()
  +panel('다음 버전 예정',`<p class="muted">커리어·자격증, 재무·예산·자산·저축, 여행, 사진 갤러리, 사용자 정의 게시판, 이력서 생성 및 선택적 AI 연동은 현재 버전에서 제공되지 않습니다.</p><small>Dayweave v0.1.0 · 핵심 다이어리 MVP</small>`);}
function edit(kind,id,goalId){const table={task:'tasks',event:'events',goal:'goals',habit:'habits'}[kind],r=id?get(table,id):{};if(!r)return;const d=page()==='home'||page()==='tasks'?today():date;let body='';const title=label('제목',input('title',r.title||'','text','required maxlength="200"'));if(kind==='task'){body=title+`<div class="form-grid">${label('마감일',input('due_date',id?(r.due_date||''):d,'date'))}${timePicker('reminder_time',r.reminder_minute==null?'':pushTime(r.reminder_minute),'알림 시각 (선택 · 한국시간)')}${label('우선순위',select('priority',[['A','A · 반드시'],['B','B · 중요'],['C','C · 여유']],r.priority||'B'))}${label('순서',input('priority_order',r.priority_order||1,'number','min="1" max="999" required'))}${label('상태',select('status',[['open','미완료'],['done','완료']],r.status||'open'))}</div>${label('연결 목표',select('goal_id',[['','연결하지 않음'],...data.goals.map(g=>[g.id,g.title])],r.goal_id||goalId||''))}${label('메모',area('notes',r.notes))}<p class="fine">알림 시각을 비우면 설정의 기본 시간을 사용합니다. 설정도 미지정이면 오전 8시입니다. 마감일이 있는 미완료 할 일만 알리며 같은 시각의 할 일은 묶어 보냅니다.</p>${label('푸시 알림 미리보기',select('push_preview',[['false','OFF · 내용 숨김'],['true','ON · 제목과 메모 일부 표시']],String(r.push_preview===true)))}<p class="fine">ON 항목은 잠금 화면에 내용이 표시될 수 있습니다.</p>`;}else if(kind==='event'){body=title+`<div class="form-grid">${label('일정 날짜',input('event_date',r.event_date||d,'date','required'))}${label('시각 (선택)',input('event_time',r.event_time?.slice(0,5)||'','time'))}</div>${label('분류',select('category',['자기계발','업무','학습','기념일','여행','개인','기타'].map(x=>[x,x]),r.category||'개인'))}${label('메모',area('notes',r.notes))}`;}else if(kind==='goal'){body=title+label('분류',select('category',['장기 비전','연간 목표','커리어','자격증','학력','자기계발','건강','재무','여행','기타'].map(x=>[x,x]),r.category||'자기계발'))+`<div class="form-grid">${label('시작일',input('start_date',r.start_date||d,'date'))}${label('목표일',input('target_date',r.target_date||'','date'))}${label('진행률 방식',select('progress_mode',[['manual','직접 입력'],['tasks','연결된 할 일 완료율']],r.progress_mode||'manual'))}${label('직접 진행률 (%)',input('progress',r.progress??0,'number','min="0" max="100" required'))}</div>${label('목표 설명',area('description',r.description))}`;}else{body=title+label('시작일',input('start_date',r.start_date||d,'date','required'))+label('상태',select('active',[['true','활성'],['false','중지']],String(r.active??true)));}modal=document.createElement('dialog');modal.className='edit-dialog';modal.innerHTML=`<form id="edit-form" data-kind="${kind}" data-id="${h(id||'')}"><div class="panel-head"><h2>${id?'수정':'새로 추가'} · ${{task:'할 일',event:'일정',goal:'목표',habit:'습관'}[kind]}</h2>${button('×','close-modal','aria-label="닫기"','icon-btn')}</div>${body}<div class="form-actions">${id?button('삭제','delete-row',`data-table="${table}" data-id="${h(id)}"`,'danger'):''}${button('취소','close-modal')}<button class="btn primary" type="submit">저장</button></div></form>`;document.body.append(modal);modal.addEventListener('close',()=>{modal?.remove();modal=null;});modal.showModal();}
function closeModal(){if(modal?.open)modal.close();}
function openDeleteAccount(){
  if(store?.mode!=='cloud'||!store.accountDeletionEnabled)return;
  closeModal();
  modal=document.createElement('dialog');modal.className='edit-dialog';
  modal.innerHTML=`<form id="delete-account-form"><div class="panel-head"><h2>회원 탈퇴</h2>${button('×','close-modal','aria-label="닫기"','icon-btn')}</div><p>${h(store.user.email)}</p><p class="notice">탈퇴하면 계정과 일기·목표·할 일·일정·습관 기록이 영구 삭제됩니다. 되돌릴 수 없습니다.</p>${button('먼저 JSON 내보내기','export')}${label('현재 비밀번호',input('password','','password','required autocomplete="current-password" maxlength="1024"'))}${label('확인을 위해 회원 탈퇴를 입력하세요',input('confirmation','','text','required autocomplete="off" pattern="회원 탈퇴"'))}<p class="notice" data-delete-error role="alert" hidden></p><div class="form-actions">${button('취소','close-modal')}<button class="btn danger" type="submit">영구 탈퇴</button></div></form>`;
  const dialog=modal;
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();if(modal===dialog)modal=null;});
  document.body.append(dialog);dialog.showModal();dialog.querySelector('[name="password"]').focus();
}
async function submitDeleteAccount(form,values){
  if(busy||store?.mode!=='cloud'||!store.accountDeletionEnabled)return;
  const current=store,submit=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('[data-delete-error]');
  errorBox.hidden=true;busy=true;submit.disabled=true;submit.textContent='탈퇴 처리 중…';
  try{
    await current.deleteAccount(values.password,values.confirmation);
    store=null;data=blankData();closeModal();loginScreen('회원 탈퇴가 완료되었습니다.');
  }catch(error){
    if(form.isConnected){errorBox.textContent=authErrorMessage(error);errorBox.hidden=false;form.elements.password.value='';form.elements.password.focus();}
  }finally{
    values.password='';busy=false;
    if(submit.isConnected){submit.disabled=false;submit.textContent='영구 탈퇴';}
  }
}
async function mutate(fn,message='저장했습니다.'){if(busy)return;busy=true;const active=document.activeElement;let wrote=false;try{await fn();wrote=true;data=await store.load();closeModal();render();notify(message);}catch(e){notify(wrote?'변경은 저장되었으나 새 데이터를 불러오지 못했습니다. 재로그인 후 확인하세요.':(e.message||'작업 실패'),true);if(store?.mode==='cloud'&&!store.session){store=null;data=blankData();closeModal();loginScreen('세션이 만료되었습니다. 다시 로그인하세요.');}else if(wrote){closeModal();store=null;data=blankData();loginScreen('저장 후 새 데이터를 가져오지 못했습니다. 다시 접속해 확인하세요.');}else active?.focus();}finally{busy=false;}}
function setDate(d){date=iso(parseDate(d));render();}
function movePeriod(n){setDate(view==='year'?shiftMonth(date,12*n):view==='month'?shiftMonth(date,n):addDays(date,(view==='week'?7:1)*n));}
function downloadJson(content,name){const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function download(){downloadJson(makeBackup(data),`dayweave-${today()}.json`);notify('백업 파일을 만들었습니다.');}
function serverBackupMarkup(){
  if(serverBackups.store!==store||serverBackups.loading)return '<p class="muted">서버 백업 상태를 확인하는 중입니다…</p>';
  if(serverBackups.error)return `<p class="notice" role="alert">${h(serverBackups.error)}</p>`;
  if(!serverBackups.rows?.length)return '<p class="notice">아직 서버 백업이 없습니다. 다음 예약 실행 이후 이곳에서 확인할 수 있습니다.</p>';
  const rows=serverBackups.rows,latest=rows.find(r=>r.status==='complete'),time=s=>s?new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'없음';
  return `<p>마지막 성공: <b>${h(latest?time(latest.completed_at):'아직 없음')}</b> (한국시간)</p>`+rows.map(r=>{
    const state={queued:'대기 중',processing:'생성 중',complete:'완료',failed:'실패'}[r.status];
    const late=['queued','processing'].includes(r.status)&&Date.now()-new Date(r.created_at).getTime()>10*60*1000;
    const total=Object.values(r.counts||{}).reduce((n,c)=>n+Number(c||0),0);
    return `<article class="server-backup-row"><div><b>${h(r.backup_day)} · ${late?'지연 · 확인 필요':h(state)}</b>${r.status==='complete'?`<small>${h(time(r.completed_at))} · ${total}개 기록 · 약 ${Math.ceil((r.byte_size||0)/1024)}KB</small>`:r.status==='failed'||late?'<small>이전 성공 백업은 유지됩니다. 예약 재시도 후에도 계속되면 관리자에게 문의해 주세요.</small>':''}</div>${r.status==='complete'?`<div class="backup-actions">${button('다운로드','download-server-backup',`data-id="${h(r.id)}" data-day="${h(r.backup_day)}" aria-label="${h(r.backup_day)} 백업 다운로드"`)}${button('복원','restore-server-backup',`data-id="${h(r.id)}" data-day="${h(r.backup_day)}" aria-label="${h(r.backup_day)} 백업 복원"`)}</div>`:''}</article>`;
  }).join('');
}
async function refreshServerBackups(current=store){
  if(!current||current.mode!=='cloud'||(serverBackups.store===current&&serverBackups.loading))return;
  clearTimeout(serverBackupTimer);serverBackups={store:current,rows:serverBackups.store===current?serverBackups.rows:null,error:'',loading:true};
  const update=()=>{if(store===current&&page()==='settings'){const el=document.querySelector('#server-backups');if(el)el.innerHTML=serverBackupMarkup();}};
  update();
  try{const rows=await current.listServerBackups();if(store!==current)return;serverBackups={store:current,rows,error:'',loading:false};}
  catch(error){if(store!==current)return;serverBackups={store:current,rows:null,error:error.message,loading:false};}
  update();
  if(store===current&&page()==='settings'&&serverBackups.rows?.some(r=>['queued','processing'].includes(r.status)&&Date.now()-new Date(r.created_at).getTime()<10*60*1000))serverBackupTimer=setTimeout(()=>{if(store===current&&page()==='settings')void refreshServerBackups(current);},10000);
}
async function prepareBackup(file){
  if(busy||!store||!canLeave())return;
  const current=store;busy=true;notify('백업 파일을 확인하는 중입니다.');
  try{
    if(file.size>MAX_BACKUP_BYTES)throw Error('백업 파일은 10MB 이하만 가져올 수 있습니다.');
    const backup=parseBackup(await file.text()),fresh=await current.load();
    const plan=await planRestore(backup,fresh,current.user.id);
    if(store!==current)throw Error('계정이 변경되었습니다. 파일을 다시 선택해 주세요.');
    data=fresh;render();closeModal();
    const dialog=document.createElement('dialog');dialog.className='edit-dialog';
    dialog.innerHTML=`<div class="panel-head"><h2>백업 복원 미리보기</h2>${button('×','close-modal','aria-label="닫기"','icon-btn')}</div><p class="backup-file">${h(file.name)}</p><p>복원 계정: <b>${h(current.user.email||'체험 모드')}</b></p><p class="notice">없는 기록만 추가합니다. 같은 ID의 기록, 같은 날짜의 일기, 같은 습관·날짜의 실천 기록은 현재 내용을 유지합니다.</p><div class="backup-counts">${Object.entries(plan.counts).map(([t,c])=>`<div class="backup-row"><span>${h(TABLE_LABELS[t])}</span><span>추가 ${c.added}개 · 유지 ${c.skipped}개</span></div>`).join('')}</div><p><b>총 추가 ${plan.added}개 · 기존 기록 유지 ${plan.skipped}개</b></p>${!plan.added?'<p class="muted">추가할 기록이 없습니다.</p>':''}<p class="notice" role="alert" data-restore-error hidden></p><div class="form-actions">${button('현재 기록 JSON 내보내기','export')}${button('취소','close-modal')}${button('없는 기록 추가하기','restore-backup',plan.added?'':'disabled','primary')}</div>`;
    restorePreview={store:current,backup:plan.backup};modal=dialog;
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>{dialog.remove();if(modal===dialog){modal=null;restorePreview=null;}});
    document.body.append(dialog);dialog.showModal();
  }catch(error){notify(error.message||'백업 파일을 확인해 주세요.',true);}
  finally{busy=false;}
}
function installMarkup(){
  const s=installationStatus();
  return `<p>${s.installed?'홈 화면 앱으로 실행 중입니다.':'Android Chrome 메뉴 → 홈 화면에 추가 → 설치를 선택해 앱처럼 사용할 수 있습니다.'}</p>${s.canInstall?button('홈 화면에 설치','install-pwa','','primary'):''}${s.updateReady?button('새 버전으로 업데이트','update-pwa'):''}<p class="fine">네트워크 연결이 있어야 기록을 불러오고 저장할 수 있습니다. iPhone은 Safari에서 홈 화면에 추가한 뒤 알림을 허용하세요.</p>`;
}
function pushMarkup(){
  if(!pushSupported())return '<p class="notice">이 환경에서는 푸시를 지원하지 않습니다. Android Chrome 또는 지원되는 홈 화면 앱으로 열어 주세요.</p>';
  if(pushUi.store!==store||pushUi.loading)return '<p>알림 상태를 확인하는 중입니다…</p>';
  const d=pushUi.data,time=s=>s?new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'아직 없음';
  if(pushUi.error)return `<p class="notice" role="alert">${h(pushUi.error)}</p>${button('알림 상태 새로고침','push-refresh')}`;
  if(!d?.configured)return `<p class="notice">푸시 서버를 준비 중입니다.</p>${button('알림 상태 새로고침','push-refresh')}`;
  const state={registered:'기기 연결됨',disabled:'수신 해제',accepted:'발송 서비스 접수 · 기기 표시 확인 대기',displayed:'기기 알림 표시 확인',failed:'발송 실패',unknown:'발송 결과 확인 불가',expired:'구독 만료 · 다시 연결 필요'}[d.last_result]||'미연결';
  const scheduled=pushTime(d.daily_minute??480);
  const schedule=d.schedule_supported?`<div class="form-grid">${timePicker('push_time',scheduled,'시간 미지정 할 일의 기본 알림 (한국시간)','push-time')}</div>${button('알림 시간 저장','push-time-save')}<p class="fine">할 일에서 시각을 지정하면 해당 시각을 우선합니다. 여기를 비워 저장하면 기본 08:00입니다. 같은 날짜·같은 시각의 알림은 중복 발송하지 않습니다.</p>`:'<p class="fine">시간 선택 기능은 준비 중입니다. 현재 알림 시간은 기존 설정을 유지합니다.</p>';
  return `<p><b>이 기기: ${d.enabled?'수신 ON':'수신 OFF'}</b> · ${h(state)}</p><p>매일 ${h(koreanPushTime(d.daily_minute??480))} (한국시간)</p>${d.enabled?schedule:''}<p class="fine">마지막 발송 접수: ${h(time(d.last_sent_at))}<br>마지막 기기 표시 응답: ${h(time(d.last_displayed_at))} (한국시간)</p>${button(d.enabled?'알림 연결 다시 확인':'이 기기 알림 켜기','push-enable','','primary')}${d.enabled?button('알림 끄기','push-disable')+button('테스트 알림 보내기','push-test'):''}${button('알림 상태 새로고침','push-refresh')}<p class="fine">테스트는 1분에 한 번, 하루 5회까지 가능합니다. 표시 확인은 기기의 알림 표시 API 응답이며 실제 읽음 여부와는 다릅니다.</p>`;
}
function updatePwaWidgets(){const el=document.querySelector('#pwa-install');if(el)el.innerHTML=installMarkup();}
let pushPollBudget=0;
async function refreshPush(){
  const current=store;if(!current||current.mode!=='cloud'||(pushUi.store===current&&pushUi.loading))return;
  clearTimeout(pushPoll);pushUi={...pushUi,store:current,loading:true,error:''};
  const show=()=>{const el=document.querySelector('#push-state');if(store===current&&el)el.innerHTML=pushMarkup();};show();
  try{const d=await pushState(current);if(store!==current)return;pushUi={store:current,data:d,loading:false,error:''};}
  catch(error){if(store!==current)return;pushUi={store:current,data:null,loading:false,error:error.message};}
  show();if(pushPollBudget-->0&&page()==='settings'&&pushUi.data?.enabled)pushPoll=setTimeout(()=>{if(store===current&&page()==='settings')void refreshPush();},5000);
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');if(!b||busy)return;const a=b.dataset.action;
  if(a==='install-pwa'){await installPwa();updatePwaWidgets();return;}
  if(a==='update-pwa'){if(canLeave())updatePwa();return;}
  if(!['push-enable','push-disable','push-test','push-refresh','push-time-save'].includes(a)||store?.mode!=='cloud')return;
  if(a==='push-refresh'){await refreshPush();return;}
  const current=store;busy=true;b.disabled=true;
  try{
    if(a==='push-enable'){await enablePush(current);notify('이 기기의 아침 알림을 연결했습니다. 테스트 알림으로 수신을 확인해 주세요.');}
    else if(a==='push-disable'){await disablePush(current);notify('이 기기 알림을 해제했습니다.');}
    else if(a==='push-time-save'){await savePushTime(current,document.querySelector('#push-time')?.value);notify('이 기기의 알림 시간을 저장했습니다.');}
    else{await testPush(current);pushPollBudget=12;notify('테스트 발송을 요청했습니다. 휴대폰 알림을 확인해 주세요.');}
    if(store===current)await refreshPush();
  }catch(error){notify(error.message,true);}finally{busy=false;if(b.isConnected)b.disabled=false;}
});
void initializePwa(updatePwaWidgets);
async function confirmBackupRestore(){
  if(busy||!restorePreview||restorePreview.store!==store)return;
  const current=store,dialog=modal,backup=restorePreview.backup,errorBox=dialog.querySelector('[data-restore-error]');
  const buttons=[...dialog.querySelectorAll('button')],submit=dialog.querySelector('[data-action="restore-backup"]');buttons.forEach(b=>b.disabled=true);submit.textContent='복원 중…';errorBox.hidden=true;busy=true;let committed=false;
  try{
    const result=await current.restoreBackup(backup);committed=true;
    data=await current.load();closeModal();render();
    const counts=Object.values(result.counts),added=counts.reduce((n,c)=>n+c.added,0),skipped=counts.reduce((n,c)=>n+c.skipped,0);
    notify(`복원 완료: ${added}개 추가, 기존 기록 ${skipped}개 유지.`);
  }catch(error){
    if(committed){closeModal();store=null;data=blankData();loginScreen('복원은 저장되었으나 기록을 다시 불러오지 못했습니다. 다시 로그인해 확인해 주세요.');}
    else if(current.mode==='cloud'&&!current.session){closeModal();store=null;data=blankData();loginScreen('세션이 만료되었습니다. 다시 로그인해 백업을 복원해 주세요.');}
    else{errorBox.textContent=error.name==='QuotaExceededError'?'브라우저 저장 공간이 부족합니다. 기존 기록은 유지되었습니다.':error.message||'복원 결과를 확인하지 못했습니다. 새로고침 후 확인해 주세요.';errorBox.hidden=false;}
  }finally{busy=false;if(dialog.isConnected){buttons.forEach(b=>b.disabled=false);submit.textContent='없는 기록 추가하기';}}
}
document.addEventListener('change',e=>{if(e.target.id!=='backup-file')return;const file=e.target.files?.[0];e.target.value='';if(file)void prepareBackup(file);});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');if(!b||busy)return;
  if(b.dataset.action==='import-backup')document.querySelector('#backup-file')?.click();
  else if(b.dataset.action==='restore-backup')await confirmBackupRestore();
  else if(b.dataset.action==='refresh-server-backups')await refreshServerBackups();
  else if(b.dataset.action==='restore-server-backup'){
    const current=store,id=b.dataset.id,name=`dayweave-auto-${b.dataset.day}.json`;
    await prepareBackup({name,size:0,text:async()=>JSON.stringify(await current.downloadServerBackup(id))});
  }else if(b.dataset.action==='download-server-backup'){
    const current=store;busy=true;b.disabled=true;
    try{const backup=await current.downloadServerBackup(b.dataset.id);if(store!==current)throw Error('계정이 변경되었습니다.');downloadJson(backup,`dayweave-auto-${b.dataset.day}.json`);notify('서버 백업을 내려받았습니다.');}
    catch(error){notify(error.message,true);}finally{busy=false;if(b.isConnected)b.disabled=false;}
  }
});
function dirtyDiary(){const f=document.querySelector('#diary-form');if(!f)return false;const e=data.diary_entries.find(x=>x.entry_date===date)||{},v=Object.fromEntries(new FormData(f));return ['title','body','gratitude','tomorrow'].some(k=>v[k]!==String(e[k]??''))||mood!==safeMood(e.mood);}
function canLeave(){return !dirtyDiary()||confirm('저장하지 않은 일기 변경사항이 있습니다. 이동할까요?');}
let lastPage=page();
listenNotificationRoutes(route=>{
  if(busy||dirtyDiary()||modal?.open){notify('작성 중인 내용을 저장한 뒤 알림의 대상 화면으로 이동해 주세요.',true);return false;}
  notificationRoute=route;
  history.replaceState(null,'',location.pathname+location.search+'#'+route);
  lastPage=route;closeModal();if(store)render();else loginScreen();return true;
});
window.addEventListener('hashchange',()=>{const invited=captureGroupInvite(location.href),p=page();if(p===lastPage&&!invited)return;if(lastPage==='diary'&&p!==lastPage&&!canLeave()){location.hash=lastPage;return;}lastPage=p;if(store)render();else if(invited)loginScreen();});
window.addEventListener('beforeunload',e=>{if(dirtyDiary()||(busy&&restorePreview)){e.preventDefault();e.returnValue='';}});
document.addEventListener('change',e=>{updateTimePicker(e.target);if(e.target.name==='selected-date'){if(canLeave())setDate(e.target.value||date);else e.target.value=date;}});

document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action="google-login"], [data-action="google-link"], [data-action="oauth-login"], [data-action="oauth-link"]');
  if(!b||busy||!canLeave())return;
  const linking=['google-link','oauth-link'].includes(b.dataset.action),provider=b.dataset.provider||'google';
  if(linking&&store?.mode!=='cloud')return;
  busy=true;b.disabled=true;
  try{if(!linking)rememberDevice(document.querySelector('#remember-device')?.checked===true);const cloud=linking?store:new CloudStore(config);location.assign(await cloud.startOAuth(location.href,{provider,link:linking}));}
  catch(error){notify(oauthMessage(error),true);busy=false;b.disabled=false;}
});
window.addEventListener('pageshow',event=>{
  if(event.persisted){busy=false;if(validateConfig(config))new CloudStore(config).cancelGoogle();if(store)render();else loginScreen();}
});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action,id=b.dataset.id;if(busy)return;try{if(a==='auth-signup'||a==='auth-login'){authMode=a==='auth-signup'?'signup':'login';loginScreen();document.querySelector('.login-form input')?.focus();return;}if(a==='theme'){appearance.toggle();return;}if(a==='appearance-theme'){appearance.set({theme:b.dataset.appearanceTheme});return;}if(a==='appearance-mode'){appearance.set({colorMode:b.dataset.colorMode});return;}if(a==='demo'){await start(new DemoStore());return;}if(a==='delete-account'){if(!canLeave())return;openDeleteAccount();return;}if(a==='logout'){if(!canLeave())return;try{if(store.mode==='cloud')await disablePush(store,{logout:true});await store.logout();}catch(e){notify('서버 로그아웃 확인 실패. 로컬 세션은 삭제했습니다.',true);}store=null;data=blankData();closeModal();loginScreen();return;}if(a==='mood'){mood=safeMood(b.dataset.mood);document.querySelectorAll('.mood').forEach(x=>{x.classList.toggle('chosen',x.dataset.mood===mood);x.setAttribute('aria-pressed',String(x.dataset.mood===mood));});const im=document.querySelector('.paper .panel-head img');if(im){im.src=`./assets/stickers/${mood}.svg`;im.alt=MOODS[mood];}const mark=document.querySelector('.paper .panel-head .mood-mark');if(mark){mark.textContent=MOODS[mood].slice(0,1);mark.setAttribute('aria-label',MOODS[mood]);}return;}if(a==='close-modal'){closeModal();return;}if(a.startsWith('new-')||a.startsWith('edit-')){if(!canLeave())return;edit(a.split('-')[1],id,b.dataset.goal);return;}if(a==='toggle-push-preview'){const t=get('tasks',id);await mutate(()=>store.save('tasks',{...t,push_preview:t.push_preview!==true}),'푸시 미리보기 설정을 저장했습니다.');return;}if(a==='toggle-task'){if(!canLeave())return;const t=get('tasks',id);await mutate(()=>store.save('tasks',{...t,status:t.status==='done'?'open':'done'}),'할 일 상태를 변경했습니다.');return;}if(a==='habit-toggle'){const day=b.dataset.date||today(),habit=get('habits',id);if(!habit||day>today()||day<habit.start_date||!habit.active)return;const l=data.habit_logs.find(x=>x.habit_id===id&&x.log_date===day);await mutate(()=>l?store.remove('habit_logs',l.id):store.save('habit_logs',{habit_id:id,log_date:day}),'습관 기록을 변경했습니다.');return;}if(a==='delete-row'||a==='delete-diary'){if(confirm('이 기록을 삭제할까요? 되돌릴 수 없습니다.'))await mutate(()=>store.remove(a==='delete-diary'?'diary_entries':b.dataset.table,id),'삭제했습니다.');return;}if(a==='task-filter'){filter=b.dataset.filter;render();return;}if(a==='calendar-view'){view=b.dataset.view;render();return;}if(a==='select-cal-date'){setDate(b.dataset.date);return;}if(a==='open-month'){view='month';setDate(b.dataset.date);return;}if(a==='open-diary'){location.hash='diary';return;}if(a==='choose-date'){if(!canLeave())return;date=b.dataset.date;if(page()==='diary')render();else location.hash='diary';return;}if(['prev-day','next-day','today','prev-period','next-period','prev-month','next-month'].includes(a)){if(!canLeave())return;if(a==='today')setDate(today());else if(a.endsWith('period'))movePeriod(a==='prev-period'?-1:1);else if(a.endsWith('month'))setDate(shiftMonth(date,a==='prev-month'?-1:1));else setDate(addDays(date,a==='prev-day'?-1:1));return;}if(a==='export'){download();return;}if(a==='reset-demo'&&store.mode==='demo'&&confirm('체험 데이터를 초기화할까요?')){await mutate(()=>store.reset(),'체험 데이터를 초기화했습니다.');}}catch(e){notify(e.message,true);}});
document.addEventListener('submit',async e=>{const f=e.target;if(!['login-form','signup-form','delete-account-form','diary-form','edit-form'].includes(f.id))return;e.preventDefault();if(busy)return;const v=Object.fromEntries(new FormData(f));if(f.id==='delete-account-form'){await submitDeleteAccount(f,v);return;}if(f.id==='login-form'||f.id==='signup-form'){await submitAuth(f,v);return;}if(f.id==='diary-form'){await mutate(()=>store.save('diary_entries',{...(f.dataset.id?{id:f.dataset.id}:{}),entry_date:date,title:v.title.trim(),body:v.body,gratitude:v.gratitude,tomorrow:v.tomorrow,mood}),'일기를 저장했습니다.');return;}const kind=f.dataset.kind,table={task:'tasks',event:'events',goal:'goals',habit:'habits'}[kind],r={...v,title:v.title.trim()};if(!r.title){notify('제목을 입력해 주세요.',true);return;}if(f.dataset.id)r.id=f.dataset.id;if(kind==='task'){try{r.reminder_minute=taskReminderMinute(r.reminder_time??'');}catch(error){notify(error.message,true);return;}delete r.reminder_time;if(r.reminder_minute!==null&&!r.due_date){notify('알림 시각을 지정할 때는 마감일도 선택해 주세요.',true);return;}r.push_preview=r.push_preview==='true';r.priority_order=Number(r.priority_order);r.goal_id=r.goal_id||null;r.due_date=r.due_date||null;}if(kind==='event')r.event_time=r.event_time||null;if(kind==='goal'){r.progress=Number(r.progress);r.start_date=r.start_date||null;r.target_date=r.target_date||null;if(r.start_date&&r.target_date&&r.start_date>r.target_date){notify('목표일은 시작일 이후여야 합니다.',true);return;}}if(kind==='habit')r.active=r.active==='true';await mutate(()=>store.save(table,r));});
(async()=>{
  if(authCallback){
    const {params}=authCallback;
    if(!validateConfig(config)){loginScreen();return;}
    const cloud=new CloudStore(config);
    if(authCallback.oauth||(cloud.hasGoogleRequest()&&!params.has('access_token'))){
      try{
        const result=await cloud.finishOAuth(params,location.href);
        if(!result.linked&&(notificationRoute||result.returnHash))history.replaceState(null,'',location.pathname+location.search+(notificationRoute?'#'+notificationRoute:result.returnHash));if(result.linked)history.replaceState(null,'',location.pathname+location.search+'#settings');
        await start(cloud);
        if(store)notify(result.linked?`${providerDetails(result.provider).label} 계정을 연결했습니다. 기존 기록을 계속 사용할 수 있습니다.`:`${providerDetails(result.provider).label}로 로그인했습니다.`);
      }catch(error){
        const message=oauthMessage(error);
        try{if(await cloud.restore()){history.replaceState(null,'',location.pathname+location.search+'#settings');await start(cloud);notify(message,true);return;}}catch{}
        loginScreen(message);
      }
      return;
    }
    if(params.has('error')||!params.get('access_token')){loginScreen('인증 링크가 만료되었거나 올바르지 않습니다. 다시 확인해 주세요.');return;}
    if(params.get('type')!=='signup'){loginScreen('로그인 화면에서 이메일과 비밀번호로 로그인해 주세요.');return;}
    try{await new CloudStore(config).confirmEmail(params.get('access_token'));loginScreen('이메일 인증을 완료했습니다. 로그인해 나만의 다이어리를 시작하세요.');}
    catch(error){loginScreen(authErrorMessage(error));}
    return;
  }
  if(validateConfig(config)){const s=new CloudStore(config);try{if(await s.restore()){await start(s);return;}}catch(e){loginScreen('세션을 복원하지 못했습니다. 다시 로그인해 주세요.');return;}}
  loginScreen();
})();
