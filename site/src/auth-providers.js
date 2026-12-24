// Public capability switches only. Enabling a button never grants DB access.
export const AUTH_PROVIDERS=Object.freeze({
  google:Object.freeze({id:'google',label:'Google'}),
  kakao:Object.freeze({id:'kakao',label:'카카오'}),
  naver:Object.freeze({id:'custom:naver',label:'네이버'})
});

export function authOptions(config={}){
  const providers=config.authProviders??['google'];
  if(!Array.isArray(providers)||!providers.length||new Set(providers).size!==providers.length||
    providers.some(p=>typeof p!=='string'||!Object.hasOwn(AUTH_PROVIDERS,p))||!providers.includes('google'))
    throw Error('인증 제공자 설정을 확인해 주세요. Google은 유지해야 합니다.');
  if(config.accountLinkingEnabled!==undefined&&typeof config.accountLinkingEnabled!=='boolean')
    throw Error('계정 연결 설정을 확인해 주세요.');
  if(config.privateGoogleOnly===true&&(providers.length!==1||config.accountLinkingEnabled===true))
    throw Error('개인 Google 전용 모드에서는 다른 계정을 연결할 수 없습니다.');
  return Object.freeze({providers:Object.freeze([...providers]),
    linking:config.privateGoogleOnly!==true&&(config.accountLinkingEnabled??(config.googleOnly===false))});
}

export function providerDetails(name){
  if(!Object.hasOwn(AUTH_PROVIDERS,name))throw Error('지원하지 않는 인증 제공자입니다.');
  return AUTH_PROVIDERS[name];
}

// Link initiation can return the provider's consent URL instead of Supabase.
// Keep a fixed origin/path allowlist; never accept URLs from public config.
export function validOAuthTarget(target,supabaseUrl,provider){
  if(target.username||target.password)return false;
  const details=providerDetails(provider);
  if(target.origin===supabaseUrl&&target.pathname==='/auth/v1/authorize')
    return target.searchParams.get('provider')===details.id;
  if(provider==='google')return target.origin==='https://accounts.google.com'&&/^\/o\/oauth2\/(v2\/)?auth$/.test(target.pathname);
  if(provider==='kakao')return target.origin==='https://kauth.kakao.com'&&target.pathname==='/oauth/authorize';
  return target.origin==='https://nid.naver.com'&&['/oauth2/authorize','/oauth2.0/authorize'].includes(target.pathname);
}
