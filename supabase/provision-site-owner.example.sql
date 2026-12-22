-- Private email configuration, NOT a user creation or data reset script.
-- Copy to provision-site-owner.local.sql (ignored by Git), edit only there.
-- Apply the private_google_owner migration first. Run as project administrator.
begin;
do $$ begin
  if 'REPLACE_OWNER_GOOGLE_EMAIL'='REPLACE_'||'OWNER_GOOGLE_EMAIL' then
    raise exception 'Set the designated Google email in the ignored local copy';
  end if;
  if exists(select 1 from mlp_private.site_owner where user_id is not null) then
    raise exception 'An owner is already bound; review before changing configuration';
  end if;
end $$;
insert into mlp_private.site_owner(singleton,google_email)
values(true,lower(btrim('REPLACE_OWNER_GOOGLE_EMAIL')))
on conflict(singleton) do update set google_email=excluded.google_email
where mlp_private.site_owner.user_id is null;
commit;
