-- Copy to allow-owner.sql before editing. The local copy is ignored by Git.
-- 1. Dashboard Authentication > Users > Add user: create and confirm the email first.
-- 2. Replace the email below with your exact account email, then execute as SQL Editor admin.
-- No password/secret key goes into GitHub.
do $$ declare owner_id uuid; begin
 select id into strict owner_id from auth.users where lower(email)=lower('REPLACE_WITH_YOUR_EMAIL@example.com');
 insert into mlp_private.allowed_users(user_id) values(owner_id) on conflict do nothing;
end $$;
-- Verify only expected account(s) are allowed:
select u.id, u.email from mlp_private.allowed_users a join auth.users u on u.id=a.user_id;
