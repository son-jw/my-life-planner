import {createGroupBackupHandler} from './handler.js';
const secrets=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}'),pubs=JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}');
Deno.serve(createGroupBackupHandler({url:Deno.env.get('SUPABASE_URL'),publicKey:pubs.default||Deno.env.get('SUPABASE_ANON_KEY'),serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||secrets.default}));
