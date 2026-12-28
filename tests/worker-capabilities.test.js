import {test} from 'node:test';import assert from 'node:assert/strict';
import {notificationCapabilities} from '../site/src/pwa.js';
test('readiness checks the running worker response; stale/missing workers cannot claim updated receipt support',async()=>{
 const current={postMessage(message,ports){assert.equal(message.type,'GET_NOTIFICATION_CAPABILITIES');ports[0].postMessage({operationsSettings:true,receiptRetry:true,routeHandoff:true,version:'fixture'});}};
 assert.equal((await notificationCapabilities(current)).version,'fixture');
 assert.equal(await notificationCapabilities({postMessage(){}},{timeout:10}),null);
 assert.equal(await notificationCapabilities({postMessage(m,p){p[0].postMessage({operationsSettings:true,receiptRetry:false});}}),null);
 assert.equal(await notificationCapabilities({postMessage(m,p){p[0].postMessage({operationsSettings:true,receiptRetry:true});}}),null);
 assert.equal(await notificationCapabilities({postMessage(){throw Error('no worker');}}),null);
 assert.equal(await notificationCapabilities(null),null);
});
