-- Apply after schema.sql, including on existing projects. Safe to run again.
-- Enable email signup AND email confirmation in Supabase Auth settings.
-- Existing diary data and ownership policies are preserved.
begin;

create or replace function mlp_private.sync_verified_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Trust Auth's verified fields, never user-editable metadata.
  if new.email is not null
     and new.email_confirmed_at is not null
     and not coalesce(new.is_anonymous, false) then
    insert into mlp_private.allowed_users(user_id)
    values (new.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function mlp_private.sync_verified_signup() from public, anon, authenticated;

create or replace trigger mlp_sync_verified_signup
after insert or update of email, email_confirmed_at, is_anonymous on auth.users
for each row execute function mlp_private.sync_verified_signup();

-- Include existing verified email accounts without changing their records.
insert into mlp_private.allowed_users(user_id)
select id from auth.users
where email is not null
  and email_confirmed_at is not null
  and not coalesce(is_anonymous, false)
on conflict (user_id) do nothing;

-- Keep the allowlist gate and require verified, non-anonymous email accounts.
-- All existing RLS policies still also require user_id = auth.uid().
create or replace function mlp_private.is_allowed()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from mlp_private.allowed_users as allowed
    join auth.users as account on account.id = allowed.user_id
    where allowed.user_id = (select auth.uid())
      and account.email is not null
      and account.email_confirmed_at is not null
      and not coalesce(account.is_anonymous, false)
  )
$$;
revoke all on function mlp_private.is_allowed() from public, anon;
grant execute on function mlp_private.is_allowed() to authenticated;

commit;
