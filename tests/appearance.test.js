import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import '../site/src/appearance.js';
import {createHash} from 'node:crypto';
const memory=(seed={})=>{const m=new Map(Object.entries(seed));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),snapshot:()=>Object.fromEntries(m)};};
function fixture(seed={}){const storage=memory(seed),session=memory(),root={dataset:{}},media={matches:false,addEventListener:(_,fn)=>media.change=fn};return {storage,session,root,media,a:globalThis.DayweaveAppearanceFactory({storage,session,root,media})};}
test('appearance defaults are productivity/system; OS changes resolve without overwriting mode',()=>{
 const {a,media,root,storage}=fixture();assert.equal(a.get().theme,'productivity');assert.equal(a.get().colorMode,'system');
 media.matches=true;media.change();assert.equal(root.dataset.theme,'dark');assert.equal(root.dataset.designTheme,'productivity');
 a.set({theme:'cozy'});assert.equal(a.get().colorMode,'system');a.set({colorMode:'light'});media.change();assert.equal(root.dataset.theme,'light');
 assert.equal(JSON.parse(storage.getItem(a.storageKey())).colorMode,'light');assert.equal(a.set({theme:'<script>'}),false);
});
test('legacy mode migrates once; two users, demo and login have independent preferences',()=>{
 const f=fixture({'mlp.theme':'dark','mlp.auth.v1.fixture':'unchanged-token','mlp.demo.v1':'unchanged-records','mlp.push.device.A':'unchanged-device'}),{a}=f;
 assert.equal(a.get().colorMode,'dark');a.setScope('user:A');assert.equal(a.get().colorMode,'dark');a.set({theme:'cozy',colorMode:'light'});
 a.setScope('user:B');assert.equal(a.get().theme,'productivity');assert.equal(a.get().colorMode,'system');a.set({theme:'cat',colorMode:'dark'});
 a.setScope('guest');assert.equal(a.get().theme,'productivity');assert.equal(a.get().colorMode,'dark');a.setScope('user:A');assert.equal(a.get().theme,'cozy');
 const again=globalThis.DayweaveAppearanceFactory({...f});assert.equal(again.get().theme,'cozy');assert.equal(again.get().colorMode,'light');
 a.setScope('demo');assert.equal(a.get().theme,'productivity');assert.equal(a.setScope('user:<bad>'),false);
 for(const [k,v] of [['mlp.auth.v1.fixture','unchanged-token'],['mlp.demo.v1','unchanged-records'],['mlp.push.device.A','unchanged-device']])assert.equal(f.storage.getItem(k),v);
});
test('malformed preferences and unavailable storage are safe; local memory keeps changes',()=>{
 const f=fixture({'mlp.appearance.v1.guest':'{"version":1,"theme":"evil","colorMode":"dark"}'});assert.equal(f.a.get().theme,'productivity');
 const broken={getItem(){throw Error();},setItem(){throw Error();}};const a=globalThis.DayweaveAppearanceFactory({storage:broken});a.set({theme:'cat',colorMode:'dark'});a.setScope('demo');a.setScope('guest');assert.equal(a.get().theme,'cat');assert.equal(a.get().persistent,false);
});
const luminance=hex=>{const c=hex.replace('#','').match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
const ratio=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
test('six theme palettes meet AA text and focus/border contrast on supported surfaces',async()=>{
 const css=await readFile('site/assets/themes.css','utf8'),vars=s=>Object.fromEntries([...s.matchAll(/--([\w-]+):([^;]+);/g)].map(m=>[m[1],m[2].trim()])),base=vars(css.match(/:root\{([\s\S]*?)\}/)[1]);
 for(const theme of ['productivity','cozy','cat'])for(const mode of ['light','dark']){
  const v={...base,...vars(css.match(new RegExp(':root\\[data-design-theme='+theme+'\\]\\[data-theme='+mode+'\\]\\{([\\s\\S]*?)\\}'))[1])};
  const check=(fg,bg,min)=>assert.ok(ratio(v[fg],v[bg])>=min,`${theme}/${mode} ${fg}/${bg}: ${ratio(v[fg],v[bg]).toFixed(2)} < ${min}`);
  for(const bg of ['bg','side','panel','panel2','paper'])for(const fg of ['text','muted','accent','accent2','danger','success','warning'])check(fg,bg,4.5);
  for(const pair of [['primaryText','primary'],['event-text','event-bg'],['task-text','task-bg']])check(...pair,4.5);
  for(const bg of ['hero-start','hero-end'])for(const fg of ['hero-text','hero-muted','hero-accent'])check(fg,bg,4.5);
  for(const bg of ['bg','panel','panel2'])for(const fg of ['focus-ring','line'])check(fg,bg,3);
 }
});
test('Dayweave PNG assets have exact dimensions; installed PWA identity and internal contracts remain stable',async()=>{
 assert.equal(createHash('sha256').update(await readFile('site/assets/brand/dayweave-source.png')).digest('hex'),'fb3db411d0d3a0befac17ff1587556bedde6e3bcc6fb51978b47c62b76466659');
 const manifest=JSON.parse(await readFile('site/manifest.webmanifest','utf8'));assert.equal(manifest.name,'Dayweave');assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');
 for(const i of manifest.icons){assert.ok(['any','maskable'].includes(i.purpose));const png=await readFile('site/'+i.src.replace('./',''));const n=Number(i.sizes.split('x')[0]);assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n);}
 for(const [name,size] of [['apple-touch-icon.png',180],['favicon.png',32]]){const png=await readFile('site/assets/icons/'+name);assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);}
 for(const name of ['icon-192.png','icon-512.png','icon-maskable-192.png','icon-maskable-512.png','apple-touch-icon.png','favicon.png'])assert.deepEqual(await readFile('site/assets/icons/dayweave-'+name),await readFile('site/assets/icons/'+name),'platform icon must use the exact supplied Dayweave derivative');
 const app=await readFile('site/src/app.js','utf8');assert.ok(!app.includes('My Life Planner'));assert.match(await readFile('site/src/backup.js','utf8'),/my-life-planner\/v1/);
});
