import {createDeleteAccountHandler} from './handler.js';

Deno.serve(createDeleteAccountHandler({
  url:Deno.env.get('SUPABASE_URL'),
  anonKey:Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  enabled:Deno.env.get('MLP_ACCOUNT_DELETION_ENABLED')==='true',
  origins:(Deno.env.get('MLP_ALLOWED_ORIGINS')||'https://son-jw.github.io').split(',').map(value=>value.trim()).filter(Boolean)
}));
