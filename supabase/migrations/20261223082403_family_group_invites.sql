begin;
create table mlp_private.family_groups(id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id),
 name text not null check(char_length(btrim(name)) between 1 and 60),creation_key uuid not null,created_at timestamptz not null default now(),unique(owner_id,creation_key));
create table mlp_private.family_members(group_id uuid not null references mlp_private.family_groups(id),user_id uuid not null references auth.users(id),
 nickname text not null check(char_length(btrim(nickname)) between 1 and 30),active boolean not null default true,joined_at timestamptz not null default now(),primary key(group_id,user_id));
create index family_members_user on mlp_private.family_members(user_id) where active;
create table mlp_private.family_invites(id uuid primary key default gen_random_uuid(),group_id uuid not null references mlp_private.family_groups(id),
 token_hash bytea not null unique,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '24 hours',revoked boolean not null default false,accepted_by uuid references auth.users(id));
create index family_invites_group on mlp_private.family_invites(group_id,created_at desc);
alter table mlp_private.family_groups enable row level security;
alter table mlp_private.family_members enable row level security;
alter table mlp_private.family_invites enable row level security;
revoke all on mlp_private.family_groups,mlp_private.family_members,mlp_private.family_invites from public,anon,authenticated;
grant all on mlp_private.family_groups,mlp_private.family_members,mlp_private.family_invites to service_role;

create function public.mlp_family_action(actor uuid,action text,gid uuid default null,target uuid default null,
 title text default null,nick text default null,token text default null,request_key uuid default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare g mlp_private.family_groups; inv mlp_private.family_invites; raw_token text; mine boolean; result jsonb;
begin
 if not exists(select 1 from mlp_private.allowed_users a join auth.users u on u.id=a.user_id join auth.identities i on i.user_id=u.id
 where u.id=actor and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and i.provider='google'
 and i.identity_data->>'email_verified'='true' and lower(i.identity_data->>'email')=lower(u.email)) then
 raise exception using errcode='42501',message='Verified account required';end if;
 if action='list' then
 return jsonb_build_object('groups',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'is_owner',f.owner_id=actor) order by f.created_at,f.id)
 from mlp_private.family_groups f join mlp_private.family_members m on m.group_id=f.id where m.user_id=actor and m.active),'[]'::jsonb));end if;
 perform pg_advisory_xact_lock(hashtextextended('family:'||actor::text,0));
 if action='create' then
  if request_key is null or title is null or char_length(btrim(title)) not between 1 and 60 then raise exception 'Invalid group';end if;
  select * into g from mlp_private.family_groups where owner_id=actor and creation_key=request_key;
  if g.id is null then
   if (select count(*) from mlp_private.family_members where user_id=actor and active)>=20 or (select count(*) from mlp_private.family_groups where owner_id=actor)>=10 then raise exception 'Group limit';end if;
   if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
   insert into mlp_private.family_groups(owner_id,name,creation_key) values(actor,btrim(title),request_key) returning * into g;
   insert into mlp_private.family_members(group_id,user_id,nickname) values(g.id,actor,btrim(nick));
  end if;
  return jsonb_build_object('group_id',g.id);
 end if;
 if action in ('preview','accept') then
  if token is null or token !~ '^[0-9a-f]{64}$' then raise exception 'Invite unavailable';end if;
  select * into inv from mlp_private.family_invites where token_hash=sha256(convert_to(token,'UTF8'));
  if inv.id is null then raise exception 'Invite unavailable';end if;
  gid:=inv.group_id;
 end if;
 select * into g from mlp_private.family_groups where id=gid for update;
 if g.id is null then raise exception 'Group unavailable';end if;
 mine:=exists(select 1 from mlp_private.family_members where group_id=gid and user_id=actor and active);
 if action in ('preview','accept') then
  select * into inv from mlp_private.family_invites where id=inv.id for update;
  if inv.revoked or inv.expires_at<=now() or (inv.accepted_by is not null and (inv.accepted_by<>actor or not mine)) then raise exception 'Invite unavailable';end if;
  if action='preview' then return jsonb_build_object('group_id',gid,'name',g.name,'expires_at',inv.expires_at,'already_member',mine);end if;
  if not mine then
   if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
   if (select count(*) from mlp_private.family_members where group_id=gid and active)>=20 or (select count(*) from mlp_private.family_members where user_id=actor and active)>=20 then raise exception 'Member limit';end if;
   insert into mlp_private.family_members(group_id,user_id,nickname) values(gid,actor,btrim(nick)) on conflict(group_id,user_id)
    do update set active=true,nickname=excluded.nickname,joined_at=now();
   update mlp_private.family_invites set accepted_by=actor where id=inv.id;
  end if;
  return jsonb_build_object('group_id',gid,'joined',true);
 end if;
 if not mine then raise exception using errcode='42501',message='Group unavailable';end if;
 if action='detail' then
  select jsonb_build_object('id',g.id,'name',g.name,'is_owner',g.owner_id=actor,'members',
   coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'nickname',m.nickname,'is_owner',user_id=g.owner_id,'is_me',user_id=actor) order by m.joined_at,user_id) from mlp_private.family_members m where group_id=gid and active),'[]'::jsonb),
   'invites',case when g.owner_id=actor then coalesce((select jsonb_agg(jsonb_build_object('id',id,'expires_at',expires_at,'revoked',revoked,'used',accepted_by is not null) order by created_at desc) from
     (select * from mlp_private.family_invites where group_id=gid order by created_at desc limit 20) i),'[]'::jsonb) else '[]'::jsonb end) into result;
  return result;
 elsif action='nickname' then
  if nick is null or char_length(btrim(nick)) not between 1 and 30 then raise exception 'Invalid nickname';end if;
  update mlp_private.family_members set nickname=btrim(nick) where group_id=gid and user_id=actor;
 elsif action='leave' then
  if g.owner_id=actor then raise exception 'Owner cannot leave';end if;
  update mlp_private.family_members set active=false where group_id=gid and user_id=actor;
 elsif action in ('invite','revoke','remove') then
  if g.owner_id<>actor then raise exception using errcode='42501',message='Owner required';end if;
  if action='invite' then
   if (select count(*) from mlp_private.family_invites where group_id=gid and created_at>now()-interval '24 hours')>=20 then raise exception 'Invite limit';end if;
   raw_token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
   insert into mlp_private.family_invites(group_id,token_hash) values(gid,sha256(convert_to(raw_token,'UTF8'))) returning * into inv;
   return jsonb_build_object('token',raw_token,'id',inv.id,'expires_at',inv.expires_at);
  elsif action='revoke' then
   update mlp_private.family_invites set revoked=true where id=target and group_id=gid;
  else
   if target=g.owner_id then raise exception 'Owner cannot be removed';end if;
   update mlp_private.family_members set active=false where group_id=gid and user_id=target;
  end if;
 else raise exception 'Unknown action';end if;
 return '{"ok":true}'::jsonb;
end$$;
revoke all on function public.mlp_family_action(uuid,text,uuid,uuid,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.mlp_family_action(uuid,text,uuid,uuid,text,text,text,uuid) to service_role;
commit;
