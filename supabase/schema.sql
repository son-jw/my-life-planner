-- My Life Planner v0.1.0 / PostgreSQL 15+ / Supabase SQL Editor
-- Fresh project only. This migration is deliberately non-destructive and one-time.
begin;
create schema if not exists mlp_private;
revoke all on schema mlp_private from public, anon, authenticated;
create table mlp_private.allowed_users (user_id uuid primary key references auth.users(id) on delete cascade);
revoke all on mlp_private.allowed_users from public, anon, authenticated;
create function mlp_private.is_allowed() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from mlp_private.allowed_users where user_id = (select auth.uid()))
$$;
revoke all on function mlp_private.is_allowed() from public, anon;
grant usage on schema mlp_private to authenticated;
grant execute on function mlp_private.is_allowed() to authenticated;
create function mlp_private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;
create table public.goals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 200), category text not null default '자기계발', description text not null default '' check(char_length(description)<=20000),
 start_date date, target_date date, progress_mode text not null default 'manual' check(progress_mode in ('manual','tasks')), progress integer not null default 0 check(progress between 0 and 100),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id), check(start_date is null or target_date is null or start_date<=target_date)
);
create table public.tasks (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 200), due_date date, priority text not null default 'B' check(priority in ('A','B','C')), priority_order integer not null default 1 check(priority_order between 1 and 999), status text not null default 'open' check(status in ('open','done')),
 goal_id uuid, notes text not null default '' check(char_length(notes)<=20000), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(user_id,goal_id) references public.goals(user_id,id) on delete set null (goal_id)
);
create table public.events (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 200), event_date date not null, event_time time, category text not null default '개인', notes text not null default '' check(char_length(notes)<=20000), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.diary_entries (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 entry_date date not null, title text not null default '' check(char_length(title)<=200), body text not null default '' check(char_length(body)<=20000), gratitude text not null default '' check(char_length(gratitude)<=20000), tomorrow text not null default '' check(char_length(tomorrow)<=20000),
 mood text not null default 'calm' check(mood in ('happy','calm','tired','sad','angry','study','win','travel','love','rest','focus','hope')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,entry_date)
);
create table public.habits (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 200), start_date date not null default current_date, active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id)
);
create table public.habit_logs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 habit_id uuid not null, log_date date not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(user_id,habit_id) references public.habits(user_id,id) on delete cascade, unique(user_id,habit_id,log_date)
);
create index tasks_owner_date on public.tasks(user_id,due_date);
create index tasks_owner_goal on public.tasks(user_id,goal_id);
create index events_owner_date on public.events(user_id,event_date);
create index goals_owner_date on public.goals(user_id,target_date);
create index habits_owner on public.habits(user_id);
create index habit_logs_owner_date on public.habit_logs(user_id,log_date);
do $$ declare t text; begin
 foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select, insert, update, delete on public.%I to authenticated',t);
  execute format('create policy owner_only on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select mlp_private.is_allowed())) with check (user_id = (select auth.uid()) and (select mlp_private.is_allowed()))',t);
  execute format('create trigger touch_updated_at before update on public.%I for each row execute function mlp_private.touch_updated_at()',t);
 end loop;
end $$;
-- Protect against changing primary keys/owner/created_at via the API, use column-level update grants.
do $$ declare t text; cols text; begin
 foreach t in array array['goals','tasks','events','diary_entries','habits','habit_logs'] loop
  execute format('revoke update on public.%I from authenticated',t);
  select string_agg(quote_ident(column_name),',') into cols from information_schema.columns where table_schema='public' and table_name=t and column_name not in ('id','user_id','created_at','updated_at');
  execute format('grant update (%s) on public.%I to authenticated',cols,t);
 end loop;
end $$;
-- Fail clearly on wrong login/allowlist even when all RLS selects return []: checked via RPC.
create function public.mlp_check_access() returns boolean language sql stable security invoker set search_path = '' as $$ select mlp_private.is_allowed() $$;
revoke all on function public.mlp_check_access() from public, anon;
grant execute on function public.mlp_check_access() to authenticated;
commit;
