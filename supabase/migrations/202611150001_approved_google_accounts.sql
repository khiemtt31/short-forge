-- Allow the private workspace to be used by an explicit, comma-separated
-- allowlist of verified Google accounts without changing table identities.
begin;

create or replace function public.is_workspace_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and auth.jwt()->>'client_id' is null and exists (
    select 1
    from public.shortforge_auth_config config
    join auth.users owner_user on owner_user.id = auth.uid()
    cross join lateral regexp_split_to_table(config.owner_email, '[,;[:space:]]+') AS approved(approved_email)
    where config.id = true and owner_user.email_confirmed_at is not null
      and lower(owner_user.email) = lower(trim(approved.approved_email))
      and lower(auth.jwt()->>'email') = lower(trim(approved.approved_email))
  );
$$;

commit;
