-- Replace the private-instance admission policy with verified Google signup.
-- Existing Auth users, owner binding, sessions and all business rows are kept.
-- Apply after private_google_owner; never replay the older policy afterwards.
begin;

create or replace function mlp_private.guard_google_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.email is null or btrim(new.email)=''
     or coalesce(new.is_anonymous,false)
     or coalesce(new.raw_app_meta_data->>'provider','')<>'google' then
    raise exception using errcode='42501',message='Google account required';
  end if;
  return new;
end;
$$;
revoke all on function mlp_private.guard_google_signup() from public,anon,authenticated,supabase_auth_admin;
drop trigger if exists mlp_guard_private_signup on auth.users;
create or replace trigger mlp_guard_google_signup
before insert on auth.users for each row execute function mlp_private.guard_google_signup();

-- Auth can insert the user before the identity and confirm the email last.
-- Both trusted tables notify this helper. Client-editable metadata is ignored.
create or replace function mlp_private.enroll_google_user(candidate uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from auth.users u join auth.identities i on i.user_id=u.id
    where u.id=candidate and u.email is not null
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and i.provider='google' and i.identity_data->>'email_verified'='true'
      and lower(coalesce(i.identity_data->>'email',''))=lower(u.email)
  ) then
    insert into mlp_private.allowed_users(user_id) values(candidate) on conflict(user_id) do nothing;
  end if;
end;
$$;
revoke all on function mlp_private.enroll_google_user(uuid) from public,anon,authenticated,supabase_auth_admin;

create or replace function mlp_private.sync_verified_signup()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform mlp_private.enroll_google_user(new.id);
  return new;
end;
$$;
revoke all on function mlp_private.sync_verified_signup() from public,anon,authenticated,supabase_auth_admin;
create or replace trigger mlp_sync_verified_signup
after insert or update of email,email_confirmed_at,is_anonymous on auth.users
for each row execute function mlp_private.sync_verified_signup();

create or replace function mlp_private.sync_google_signup_identity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform mlp_private.enroll_google_user(new.user_id);
  return new;
end;
$$;
revoke all on function mlp_private.sync_google_signup_identity() from public,anon,authenticated,supabase_auth_admin;
drop trigger if exists mlp_sync_google_owner_identity on auth.identities;
create or replace trigger mlp_sync_google_signup_identity
after insert or update of user_id,provider,identity_data on auth.identities
for each row execute function mlp_private.sync_google_signup_identity();

-- Backfill verified Google accounts only; do not change UUIDs or owner data.
insert into mlp_private.allowed_users(user_id)
select distinct u.id from auth.users u join auth.identities i on i.user_id=u.id
where u.email is not null and u.email_confirmed_at is not null
  and not coalesce(u.is_anonymous,false) and i.provider='google'
  and i.identity_data->>'email_verified'='true'
  and lower(coalesce(i.identity_data->>'email',''))=lower(u.email)
on conflict(user_id) do nothing;

-- Every business policy still additionally requires user_id=auth.uid().
-- Check live identity state even for an already-issued session/allowlist row.
create or replace function mlp_private.is_allowed()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from mlp_private.allowed_users a
    join auth.users u on u.id=a.user_id
    join auth.identities i on i.user_id=u.id
    where u.id=(select auth.uid()) and u.email is not null
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and i.provider='google' and i.identity_data->>'email_verified'='true'
      and lower(coalesce(i.identity_data->>'email',''))=lower(u.email)
  );
$$;
revoke all on function mlp_private.is_allowed() from public,anon;
grant execute on function mlp_private.is_allowed() to authenticated;

commit;
