// Blocking, local-only head script: applies preferences before styles paint.
// Also importable by Node tests without a DOM. Never reads Auth or business data.
(function(global){
 const THEMES=['productivity','cozy','cat'],MODES=['light','dark','system'],PREFIX='mlp.appearance.v1.';
 const validScope=s=>s==='guest'||s==='demo'||/^user:[a-zA-Z0-9_-]{1,120}$/.test(s||'');
 function createAppearance({storage,session,root,media}={}){
  let scope='guest',state,persistent=true;const listeners=new Set(),memory=new Map();
  function get(k){if(memory.has(k))return memory.get(k);try{return storage?.getItem(k)??null;}catch{return null;}}
  function put(k,v){try{if(!storage)throw Error();storage.setItem(k,v);memory.delete(k);}catch{memory.set(k,v);persistent=false;}}
  const legacy=['light','dark'].includes(get('mlp.theme'))?get('mlp.theme'):null;
  function read(s){
   try{const p=JSON.parse(get(PREFIX+s));if(p?.version===1&&THEMES.includes(p.theme)&&MODES.includes(p.colorMode))return {theme:p.theme,colorMode:p.colorMode};}catch{}
   if(legacy&&(s==='guest'||s==='demo'))return {theme:'productivity',colorMode:legacy};
   if(legacy&&s.startsWith('user:')&&!get(PREFIX+'legacy-owner')){put(PREFIX+'legacy-owner',s);const p={theme:'productivity',colorMode:legacy};put(PREFIX+s,JSON.stringify({version:1,...p}));return p;}
   return {theme:'productivity',colorMode:'system'};
  }
  function apply(){
   const resolvedMode=state.colorMode==='system'?(media?.matches?'dark':'light'):state.colorMode;
   if(root){root.dataset.designTheme=state.theme;root.dataset.colorMode=state.colorMode;root.dataset.theme=resolvedMode;}
   const value={...state,scope,resolvedMode,persistent};for(const fn of listeners)fn(value);return value;
  }
  const api={
   get:()=>({...state,scope,resolvedMode:state.colorMode==='system'?(media?.matches?'dark':'light'):state.colorMode,persistent}),
   set(values){if((values.theme!==undefined&&!THEMES.includes(values.theme))||(values.colorMode!==undefined&&!MODES.includes(values.colorMode)))return false;
    state={theme:values.theme??state.theme,colorMode:values.colorMode??state.colorMode};put(PREFIX+scope,JSON.stringify({version:1,...state}));apply();return true;},
   setScope(value){if(!validScope(value))return false;if(scope===value&&state)return true;scope=value;state=read(scope);try{session?.setItem(PREFIX+'scope',scope);}catch{}apply();return true;},
   toggle(){return api.set({colorMode:api.get().resolvedMode==='dark'?'light':'dark'});},
   reload(){state=read(scope);apply();},
   subscribe(fn){listeners.add(fn);fn(api.get());return ()=>listeners.delete(fn);},
   storageKey:()=>PREFIX+scope
  };
  let last;try{last=session?.getItem(PREFIX+'scope');}catch{}api.setScope(validScope(last)?last:'guest');
  media?.addEventListener?.('change',()=>{if(state.colorMode==='system')apply();});return api;
 }
 global.DayweaveAppearanceFactory=createAppearance;
 if(typeof document!=='undefined'){
  let storage,session;try{storage=global.localStorage;}catch{}try{session=global.sessionStorage;}catch{}
  global.DayweaveAppearance=createAppearance({storage,session,root:document.documentElement,media:global.matchMedia('(prefers-color-scheme: dark)')});
  global.addEventListener('storage',event=>{if(event.key===global.DayweaveAppearance.storageKey())global.DayweaveAppearance.reload();});
 }
})(globalThis);
