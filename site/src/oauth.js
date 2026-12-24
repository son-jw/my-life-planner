const authKeys=['code','sb_flow_id','error','error_code','error_description','error_uri','access_token','refresh_token','provider_token','provider_refresh_token','expires_in','expires_at','token_type','type'];

export function appRedirect(href){
  const url=new URL('./',href),local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username||url.password||(url.protocol!=='https:'&&!(url.protocol==='http:'&&local)))throw Error('인증 복귀 주소를 확인해 주세요.');
  return url.href;
}

// Capture before any network request, then scrub both query and fragment.
export function readAuthCallback(href){
  const url=new URL(href),hash=new URLSearchParams(url.hash.slice(1));
  const isQuery=authKeys.some(k=>url.searchParams.has(k)),isHash=authKeys.some(k=>hash.has(k));
  if(!isQuery&&!isHash)return null;
  const params=new URLSearchParams();
  for(const key of authKeys){
    if(url.searchParams.has(key))params.set(key,url.searchParams.get(key));
    else if(hash.has(key))params.set(key,hash.get(key));
    url.searchParams.delete(key);
  }
  if(isHash)url.hash='';
  const oauth=params.has('code')||params.has('sb_flow_id');
  return {params,oauth,cleanUrl:url.pathname+url.search+url.hash};
}

export function oauthMessage(error){
  const messages={
    private_google_only:'지정된 Google 계정으로 로그인해 주세요.',
    google_only:'Google로 계속하기를 눌러 가입하거나 로그인해 주세요.',
    access_denied:'계정 인증을 취소했습니다. 기존 로그인과 기록은 유지됩니다.',
    identity_already_exists:'이 계정은 다른 사용자에게 연결되어 있습니다. 기존 계정과 기록은 유지됩니다.',
    identity_already_linked:'이 계정은 이미 연결되어 있습니다.',
    manual_linking_disabled:'계정 연결을 사용할 수 없습니다. 관리자에게 문의해 주세요.',
    oauth_provider_disabled:'아직 사용할 수 없는 로그인 방식입니다. 활성화된 로그인 방식을 이용해 주세요.',
    oauth_state_missing:'인증 요청이 없거나 만료되었습니다. 인증을 시작한 탭에서 다시 시도해 주세요.',
    oauth_user_mismatch:'계정이 일치하지 않아 연결을 완료하지 않았습니다. 기존 계정으로 다시 확인해 주세요.',
    oauth_identity_missing:'요청한 계정 연결을 확인하지 못했습니다. 다시 시도해 주세요.',
    oauth_failed:'계정 인증을 완료하지 못했습니다. 다시 시도해 주세요.'
  };
  return messages[error?.code]||messages.oauth_failed;
}

export function oauthError(code){const error=Error(oauthMessage({code}));error.code=code;return error;}
