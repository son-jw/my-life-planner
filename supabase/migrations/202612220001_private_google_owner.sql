-- Explicit private-instance policy. Apply after verified_signup.sql.
-- No user/data deletion and no personal email embedded in this migration.
-- Provision the designated email privately after applying. Until then all
-- signup/data access is denied. Review the real Auth schema before rollout.
begin;

create table if not exists mlp_private.site_owner (
  singleton boolean primary key default true check(singleton),
  google_email text not null check(google_email=lower(btrim(google_email)) and google_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  user_id uuid unique references auth.users(id) on delete set null
);
alter table mlp_private.site_owner enable row level security;
revoke all on mlp_private.site_owner from public,anon,authenticated,supabase_auth_admin;

-- Lock the singleton during Auth creation. Concurrent first signups serialize
-- until the verified identity/confirmation binds the owner in the same tx.
create or replace function mlp_private.guard_private_signup()
returns trigger language plpgsql security definer set search_path='' as $$
declare configured mlp_private.site_owner%rowtype;
begin
  select * into configured from mlp_private.site_owner where singleton for update;
  if not found or configured.user_id is not null
     or lower(coalesce(new.email,''))<>configured.google_email
     or coalesce(new.is_anonymous,false)
     or coalesce(new.raw_app_meta_data->>'provider','')<>'google' then
    raise exception using errcode='42501',message='Private Google account required';
  end if;
  return new;
end;
$$;
revoke all on function mlp_private.guard_private_signup() from public,anon,authenticated,supabase_auth_admin;
create or replace trigger mlp_guard_private_signup
before insert on auth.users for each row execute function mlp_private.guard_private_signup();

-- Called only by trusted Auth triggers, never by a browser/RPC. Auth inserts a
-- user, then its provider identity, then confirms the user; handle either
-- identity-first or already-confirmed order without trusting user_metadata.
create or replace function mlp_private.bind_google_owner(candidate uuid)
returns void language plpgsql security definer set search_path='' as $$
declare configured mlp_private.site_owner%rowtype;
begin
  select * into configured from mlp_private.site_owner where singleton for update;
  if not found or (configured.user_id is not null and configured.user_id<>candidate) then return; end if;
  if exists (
    select 1 from auth.users u join auth.identities i on i.user_id=u.id
    where u.id=candidate and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous,false)
      and lower(coalesce(u.email,''))=configured.google_email
      and i.provider='google'
      and lower(coalesce(i.identity_data->>'email',''))=configured.google_email
      and i.identity_data->>'email_verified'='true'
  ) then
    update mlp_private.site_owner set user_id=candidate where singleton and user_id is null;
    insert into mlp_private.allowed_users(user_id) values(candidate) on conflict(user_id) do nothing;
  end if;
end;
$$;
revoke all on function mlp_private.bind_google_owner(uuid) from public,anon,authenticated,supabase_auth_admin;

create or replace function mlp_private.sync_verified_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform mlp_private.bind_google_owner(new.id);
  return new;
end;
$$;
revoke all on function mlp_private.sync_verified_signup() from public,anon,authenticated,supabase_auth_admin;
create or replace trigger mlp_sync_verified_signup
after insert or update of email,email_confirmed_at,is_anonymous on auth.users
for each row execute function mlp_private.sync_verified_signup();

create or replace function mlp_private.sync_google_owner_identity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform mlp_private.bind_google_owner(new.user_id);
  return new;
end;
$$;
revoke all on function mlp_private.sync_google_owner_identity() from public,anon,authenticated,supabase_auth_admin;
create or replace trigger mlp_sync_google_owner_identity
after insert or update of user_id,provider,identity_data on auth.identities
for each row execute function mlp_private.sync_google_owner_identity();

-- Existing table RLS still enforces user_id=auth.uid(). This gate additionally
-- requires the pinned owner, allowlist, and the real verified Google identity.
-- Removing/reassigning that identity immediately removes data access, even
-- when a previously-issued JWT has not expired.
create or replace function mlp_private.is_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from mlp_private.site_owner s
    join auth.users u on u.id=s.user_id
    join mlp_private.allowed_users a on a.user_id=u.id
    join auth.identities i on i.user_id=u.id
    where s.singleton and u.id=(select auth.uid())
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and i.provider='google'
      and lower(coalesce(i.identity_data->>'email',''))=s.google_email
      and i.identity_data->>'email_verified'='true'
  );
$$;
revoke all on function mlp_private.is_allowed() from public,anon;
grant execute on function mlp_private.is_allowed() to authenticated;

commit;
