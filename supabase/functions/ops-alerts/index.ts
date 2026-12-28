import webpush from 'npm:web-push@3.6.7';
import {createOperationsHandler} from './handler.js';
const secretKeys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
const publicKeys=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}');
Deno.serve(createOperationsHandler({url:Deno.env.get('SUPABASE_URL'),
 publicKey:publicKeys.default||Deno.env.get('SUPABASE_ANON_KEY'),
 serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||secretKeys.default,push:webpush}));
