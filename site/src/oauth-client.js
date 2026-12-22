// Bundled locally by scripts/build-auth.js. No CDN or Google client secret.
import {AuthClient} from '@supabase/auth-js';

// Only PKCE material survives navigation. SDK sessions are temporary memory;
// CloudStore remains the sole persisted session and refresh owner.
export function createOAuthClient({url,key,storage,pkceKey,sdkKey,session,fetcher}){
  const memory=new Map(session?[[sdkKey,JSON.stringify(session)]]:[]);
  const verifierStorage={
    getItem(name){return name.endsWith('-code-verifier')?JSON.parse(storage.getItem(pkceKey)||'{}')[name]??null:memory.get(name)??null;},
    setItem(name,value){
      if(name.endsWith('-code-verifier')){const values=JSON.parse(storage.getItem(pkceKey)||'{}');values[name]=value;storage.setItem(pkceKey,JSON.stringify(values));}
      else memory.set(name,value);
    },
    removeItem(name){
      if(name.endsWith('-code-verifier')){const values=JSON.parse(storage.getItem(pkceKey)||'{}');delete values[name];storage.setItem(pkceKey,JSON.stringify(values));}
      else memory.delete(name);
    }
  };
  return new AuthClient({url:url+'/auth/v1',headers:{apikey:key,Authorization:'Bearer '+key},
    storage:verifierStorage,storageKey:sdkKey,persistSession:true,autoRefreshToken:false,
    detectSessionInUrl:false,flowType:'pkce',debug:false,
    // CloudStore alone rotates refresh tokens. A slow/expired linking request
    // must restart rather than rotate a token into this temporary SDK session.
    fetch:(href,options)=>new URL(href).searchParams.get('grant_type')==='refresh_token'
      ?Promise.resolve(Response.json({error_code:'session_expired',message:'Restart authentication'},{status:401}))
      :fetcher(href,options)});
}
