export function authStorage(){
  try{if(globalThis.localStorage?.getItem('mlp.remember-device')==='true')return globalThis.localStorage;}catch{}
  return globalThis.sessionStorage;
}
export function rememberDevice(enabled){
  if(enabled)localStorage.setItem('mlp.remember-device','true');else localStorage.removeItem('mlp.remember-device');
}
export function refreshLock(key,storage,action){
  if(storage===globalThis.localStorage&&globalThis.navigator?.locks)return navigator.locks.request('mlp-refresh:'+key,action);
  return action();
}
