// Server-only handler. Never import this module into site/.
const confirmationText='회원 탈퇴';
export function createDeleteAccountHandler({url,anonKey,serviceKey,enabled=false,origins=[],fetcher=globalThis.fetch.bind(globalThis)}){
  const base=(url||'').replace(/\/$/,'');
  return async function handle(request){
    const origin=request.headers.get('origin');
    const permitted=origins.includes(origin);
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(permitted?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};
    const reply=(status,code,message)=>new Response(JSON.stringify({code,message}),{status,headers});
    if(!permitted)return reply(403,'origin_denied','허용되지 않은 요청입니다.');
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return reply(405,'method_not_allowed','허용되지 않은 요청입니다.');
    if(!enabled||!base||!anonKey||!serviceKey)return reply(503,'account_deletion_disabled','현재 회원 탈퇴를 사용할 수 없습니다. 관리자에게 문의해 주세요.');
    const authorization=request.headers.get('authorization')||'';
    if(!/^Bearer \S+$/i.test(authorization))return reply(401,'authentication_required','다시 로그인한 뒤 시도해 주세요.');
    if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply(400,'invalid_request','탈퇴 요청을 확인해 주세요.');
    let body;
    try{
      if(Number(request.headers.get('content-length')||0)>8192)throw Error();
      const text=await request.text();
      if(text.length>8192)throw Error();
      body=JSON.parse(text);
      if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['password','confirmation'].includes(k)))throw Error();
      if(body.confirmation!==confirmationText||typeof body.password!=='string'||!body.password||body.password.length>1024)throw Error();
    }catch{return reply(400,'invalid_request','비밀번호와 확인 문구를 확인해 주세요.');}
    let reauthenticatedToken;
    const authRequest=(path,options={})=>fetcher(base+path,{...options,signal:AbortSignal.timeout(15000),headers:{apikey:anonKey,...options.headers}});
    try{
      // Validate with Auth itself; never trust a caller-supplied UUID or decoded JWT alone.
      const verified=await authRequest('/auth/v1/user',{headers:{Authorization:authorization}});
      if(!verified.ok)return reply(401,'authentication_required','다시 로그인한 뒤 시도해 주세요.');
      const account=await verified.json();
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(account?.id||'')||!account.email||!account.email_confirmed_at||account.is_anonymous)return reply(403,'account_not_eligible','이메일 인증을 완료한 계정으로 다시 로그인해 주세요.');
      if(account.factors?.some(factor=>factor.status==='verified'))return reply(403,'mfa_required','2단계 인증이 설정된 계정의 탈퇴는 관리자에게 문의해 주세요.');
      // Recheck the current account's password immediately before the irreversible operation.
      const credentials=await authRequest('/auth/v1/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:account.email,password:body.password})});
      body.password='';
      if(!credentials.ok)return reply(credentials.status===429?429:401,'reauthentication_failed','비밀번호를 확인하고 잠시 후 다시 시도해 주세요.');
      const reauthenticated=await credentials.json();
      reauthenticatedToken=reauthenticated.access_token;
      if(!reauthenticatedToken||reauthenticated.user?.id!==account.id)return reply(403,'account_mismatch','계정을 확인하지 못했습니다. 다시 로그인해 주세요.');
      const deleted=await fetcher(base+'/auth/v1/admin/users/'+encodeURIComponent(account.id),{
        method:'DELETE',signal:AbortSignal.timeout(15000),
        headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
        body:JSON.stringify({should_soft_delete:false})
      });
      if(!deleted.ok)return reply(502,'account_deletion_failed','탈퇴를 완료하지 못했습니다. 계정 상태를 확인한 뒤 다시 시도해 주세요.');
      return new Response(JSON.stringify({deleted:true}),{status:200,headers});
    }catch{
      return reply(502,'account_deletion_failed','처리 결과를 확인하지 못했습니다. 계정 상태를 확인한 뒤 다시 시도해 주세요.');
    }finally{
      if(body)body.password='';
      if(reauthenticatedToken){
        // Remove the temporary password-check session, including after a failed deletion.
        try{await authRequest('/auth/v1/logout?scope=local',{method:'POST',headers:{Authorization:'Bearer '+reauthenticatedToken}});}catch{}
      }
    }
  };
}
