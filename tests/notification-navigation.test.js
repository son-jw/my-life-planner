import {test} from 'node:test';import assert from 'node:assert/strict';
import {notificationLaunch,listenNotificationRoutes} from '../site/src/notification-navigation.js';
const base='https://example.test/my-life-planner/';
test('notification fallback accepts only fixed in-scope routes and removes only its own parameter',()=>{
 const launch=notificationLaunch(base+'?code=fixture&mlp-notification=settings#tasks',base);assert.equal(launch.route,'settings');const clean=new URL(launch.cleanUrl);assert.equal(clean.hash,'#settings');assert.equal(clean.searchParams.get('code'),'fixture');assert.equal(clean.searchParams.has('mlp-notification'),false);
 for(const input of [base+'?mlp-notification=https://evil.test',base+'?mlp-notification=settings&mlp-notification=tasks','https://evil.test/?mlp-notification=settings','https://example.test/another-app/?mlp-notification=settings'])assert.equal(notificationLaunch(input,base),null);
});
test('only the controlling worker can hand off a fixed route; drafts can block navigation without forced reload',()=>{
 const controller={},routes=[],replies=[];let listener,removed=false;
 const serviceWorker={controller,addEventListener:(type,fn)=>{assert.equal(type,'message');listener=fn;},removeEventListener:()=>removed=true};
 let allow=true;const dispose=listenNotificationRoutes(route=>{routes.push(route);return allow;},serviceWorker);
 const dispatch=(source,route)=>listener({source,data:{type:'OPEN_NOTIFICATION_ROUTE',route},ports:[{postMessage:r=>replies.push(r)}]});
 dispatch({},'settings');dispatch(controller,'https://evil.test');assert.deepEqual(routes,[]);
 dispatch(controller,'settings');assert.deepEqual(replies.at(-1),{handled:true,blocked:false,route:'settings'});
 allow=false;dispatch(controller,'tasks');assert.equal(replies.at(-1).blocked,true);dispose();assert.equal(removed,true);
});
