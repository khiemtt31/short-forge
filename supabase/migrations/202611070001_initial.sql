-- ShortForge: owner-scoped state and an explicitly authorized ChatGPT companion.
-- Apply once using `supabase db push` or the Supabase SQL editor.
begin;

create table public.workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
create table public.production_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  episode_id uuid not null,
  status text not null default 'queued' check (status in ('queued','in_progress','completed','failed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  message text not null default '' check (length(message) <= 2000),
  brief text not null check (length(brief) between 1 and 30000),
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'completed' and result is not null and progress = 100) or (status <> 'completed' and result is null))
);
create unique index production_runs_one_active_episode on public.production_runs(user_id,episode_id) where status in ('queued','in_progress');
create index production_runs_owner_created on public.production_runs(user_id,created_at desc);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.production_runs(id) on delete cascade,
  episode_id uuid not null,
  event text not null default 'terminal',
  title text not null check (length(title) <= 500),
  message text not null default '' check (length(message) <= 2000),
  read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (run_id,event)
);
create index notifications_owner_created on public.notifications(user_id,created_at desc);

-- This row is configured in the SQL editor after the actual deployment URL is known.
create table public.shortforge_auth_config (
  id boolean primary key default true check (id = true),
  owner_email text not null check (length(owner_email) between 3 and 320 and owner_email like '%@%'),
  companion_resource text check (companion_resource ~ '^https://[^/?#]+/api/mcp$')
);

alter table public.workspaces enable row level security;
alter table public.production_runs enable row level security;
alter table public.notifications enable row level security;
alter table public.shortforge_auth_config enable row level security;

create function public.is_workspace_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and auth.jwt()->>'client_id' is null and exists (
    select 1 from public.shortforge_auth_config config
    join auth.users owner_user on owner_user.id = auth.uid()
    where config.id = true and owner_user.email_confirmed_at is not null
      and lower(owner_user.email) = lower(config.owner_email)
      and lower(auth.jwt()->>'email') = lower(config.owner_email)
  );
$$;
revoke all on function public.is_workspace_owner() from public, anon;
grant execute on function public.is_workspace_owner() to authenticated, service_role;

create policy "Browser owner reads workspace" on public.workspaces for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_workspace_owner()));
create policy "Browser owner reads production runs" on public.production_runs for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_workspace_owner()));
create policy "Browser owner reads notifications" on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_workspace_owner()));
-- No raw browser INSERT/UPDATE/DELETE privileges. Mutations go through checked RPCs.
revoke all on public.workspaces, public.production_runs, public.notifications, public.shortforge_auth_config from anon, authenticated;
grant select on public.workspaces, public.production_runs, public.notifications to authenticated;
grant all on public.workspaces, public.production_runs, public.notifications, public.shortforge_auth_config to service_role;

create function public.assert_workspace_actor(p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() = 'service_role' then return; end if;
  if auth.uid() is null or auth.uid() <> p_user_id or not public.is_workspace_owner() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.assert_workspace_actor(uuid) from public, anon, authenticated;

create function public.validate_workspace_data(p_user_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_data) is distinct from 'object' or p_data->>'schemaVersion' is distinct from '1'
     or p_data#>>'{channel,language}' is distinct from 'English'
     or jsonb_typeof(p_data->'episodes') is distinct from 'array'
     or jsonb_typeof(p_data->'resources') is distinct from 'array'
     or jsonb_typeof(p_data->'characters') is distinct from 'array'
     or jsonb_typeof(p_data->'templates') is distinct from 'array'
     or octet_length(p_data::text) > 2097152 then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_data->'resources') resource
    where resource ? 'storagePath' and (resource->>'storagePath' !~ ('^' || p_user_id::text || '/[0-9a-fA-F-]{36}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$') or resource->>'storagePath' like '%..%')) then
    raise exception 'INVALID_STORAGE_PATH' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.validate_workspace_data(uuid,jsonb) from public, anon, authenticated;

create function public.initialize_workspace(p_user_id uuid, p_data jsonb) returns setof public.workspaces
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  perform public.validate_workspace_data(p_user_id,p_data);
  insert into public.workspaces(user_id,data) values (p_user_id,p_data) on conflict (user_id) do nothing;
  return query select * from public.workspaces where user_id = p_user_id;
end;
$$;
revoke all on function public.initialize_workspace(uuid,jsonb) from public, anon;
grant execute on function public.initialize_workspace(uuid,jsonb) to authenticated, service_role;

create function public.save_workspace(p_user_id uuid, p_data jsonb, p_expected_revision integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare current_revision integer;
begin
  perform public.assert_workspace_actor(p_user_id);
  perform public.validate_workspace_data(p_user_id,p_data);
  select revision into current_revision from public.workspaces where user_id = p_user_id for update;
  if not found or current_revision <> p_expected_revision then raise exception 'WORKSPACE_CONFLICT'; end if;
  if exists (select 1 from public.production_runs run where run.user_id = p_user_id and run.status in ('queued','in_progress')
    and not exists (select 1 from jsonb_array_elements(p_data->'episodes') episode where episode->>'id' = run.episode_id::text)) then
    raise exception 'ACTIVE_EPISODE_REMOVED';
  end if;
  update public.workspaces set data = p_data, revision = revision + 1, updated_at = now() where user_id = p_user_id returning revision into current_revision;
  return current_revision;
end;
$$;
revoke all on function public.save_workspace(uuid,jsonb,integer) from public, anon;
grant execute on function public.save_workspace(uuid,jsonb,integer) to authenticated, service_role;

create function public.create_production_run(p_user_id uuid, p_episode_id uuid, p_brief text, p_expected_revision integer) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
declare workspace public.workspaces;
begin
  perform public.assert_workspace_actor(p_user_id);
  select * into workspace from public.workspaces where user_id = p_user_id for update;
  if not found or workspace.revision <> p_expected_revision then raise exception 'WORKSPACE_CONFLICT'; end if;
  if not exists (select 1 from jsonb_array_elements(workspace.data->'episodes') episode where episode->>'id' = p_episode_id::text) then raise exception 'EPISODE_NOT_FOUND'; end if;
  return query insert into public.production_runs(user_id,episode_id,brief,message)
    values (p_user_id,p_episode_id,p_brief,'Waiting for your ChatGPT companion session.') returning *;
end;
$$;
revoke all on function public.create_production_run(uuid,uuid,text,integer) from public, anon;
grant execute on function public.create_production_run(uuid,uuid,text,integer) to authenticated, service_role;

-- Internal transition primitive. Only the checked wrappers can invoke it.
create function public.apply_run_transition(p_user_id uuid,p_run_id uuid,p_status text,p_progress integer,p_message text,p_result jsonb) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
declare current_run public.production_runs; notification_title text;
begin
  select * into current_run from public.production_runs where id = p_run_id and user_id = p_user_id for update;
  if not found then raise exception 'RUN_NOT_FOUND'; end if;
  if current_run.status in ('completed','failed','cancelled') then
    if current_run.status = p_status and ((p_status = 'completed' and current_run.result = p_result) or (p_status <> 'completed' and current_run.message = p_message)) then
      return next current_run; return;
    end if;
    raise exception 'RUN_TERMINAL';
  end if;
  if p_status not in ('in_progress','completed','failed','cancelled') or p_progress not between 0 and 100 or length(p_message) > 2000 then raise exception 'INVALID_TRANSITION' using errcode = '22023'; end if;
  if p_status = 'in_progress' and (p_progress < current_run.progress or p_progress = 100) then raise exception 'INVALID_PROGRESS'; end if;
  if p_status = 'completed' and (p_result is null or jsonb_typeof(p_result->'outputs') is distinct from 'array' or jsonb_array_length(p_result->'outputs') < 1 or coalesce(length(p_result->>'summary'),0) = 0) then raise exception 'INVALID_RESULT' using errcode = '22023'; end if;
  if p_status = 'completed' then
    if jsonb_typeof(p_result->'summary') is distinct from 'string' or length(p_result->>'summary') > 10000
      or jsonb_typeof(p_result->'notes') is distinct from 'string' or length(p_result->>'notes') > 30000
      or jsonb_array_length(p_result->'outputs') > 30
      or exists (select 1 from jsonb_array_elements(p_result->'outputs') output where
        jsonb_typeof(output->'label') is distinct from 'string' or length(output->>'label') not between 1 and 200
        or output->>'kind' not in ('image','video','audio','document','link') or output->>'kind' is null
        or jsonb_typeof(output->'url') is distinct from 'string' or length(output->>'url') > 4096
        or output->>'url' !~ '^https://[^/?#@[:space:]]+([/?#]|$)') then
      raise exception 'INVALID_RESULT' using errcode = '22023';
    end if;
  end if;
  update public.production_runs set status = p_status,
    progress = case when p_status = 'completed' then 100 when p_status in ('failed','cancelled') then current_run.progress else p_progress end,
    message = p_message, result = case when p_status = 'completed' then p_result else null end, updated_at = now()
    where id = p_run_id returning * into current_run;
  if p_status in ('completed','failed','cancelled') then
    notification_title = case p_status when 'completed' then 'Your Short is ready for review' when 'failed' then 'Production needs attention' else 'Production cancelled' end;
    insert into public.notifications(user_id,run_id,episode_id,event,title,message)
      values (p_user_id,p_run_id,current_run.episode_id,'terminal',notification_title,left(p_message,2000))
      on conflict (run_id,event) do nothing;
  end if;
  return next current_run;
end;
$$;
revoke all on function public.apply_run_transition(uuid,uuid,text,integer,text,jsonb) from public, anon, authenticated, service_role;

create function public.transition_production_run(p_user_id uuid,p_run_id uuid,p_status text,p_progress integer,p_message text,p_result jsonb default null) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return query select * from public.apply_run_transition(p_user_id,p_run_id,p_status,p_progress,p_message,p_result);
end;
$$;
revoke all on function public.transition_production_run(uuid,uuid,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.transition_production_run(uuid,uuid,text,integer,text,jsonb) to service_role;

create function public.cancel_production_run(p_user_id uuid,p_run_id uuid) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  return query select * from public.apply_run_transition(p_user_id,p_run_id,'cancelled',0,'Cancelled by the creator.',null);
end;
$$;
revoke all on function public.cancel_production_run(uuid,uuid) from public, anon;
grant execute on function public.cancel_production_run(uuid,uuid) to authenticated, service_role;

create function public.complete_production_run(p_user_id uuid,p_run_id uuid,p_result jsonb) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  return query select * from public.apply_run_transition(p_user_id,p_run_id,'completed',100,'Results attached by the creator.',p_result);
end;
$$;
revoke all on function public.complete_production_run(uuid,uuid,jsonb) from public, anon;
grant execute on function public.complete_production_run(uuid,uuid,jsonb) to authenticated, service_role;

create function public.mark_notifications_read(p_user_id uuid,p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  if cardinality(p_ids) > 200 then raise exception 'TOO_MANY_NOTIFICATIONS' using errcode = '22023'; end if;
  update public.notifications set read = true where user_id = p_user_id and id = any(p_ids);
end;
$$;
revoke all on function public.mark_notifications_read(uuid,uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid,uuid[]) to authenticated, service_role;

-- Supabase OAuth server calls this hook before signing tokens. Only OAuth
-- delegated tokens receive the MCP audience; app login tokens stay unchanged.
create function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare claims jsonb; resource text; oauth_client text;
begin
  claims = event->'claims';
  oauth_client = coalesce(nullif(event->>'client_id',''),nullif(claims->>'client_id',''));
  if oauth_client is not null then
    select companion_resource into resource from public.shortforge_auth_config where id = true;
    if resource is null then raise exception 'ShortForge companion audience is not configured'; end if;
    claims = jsonb_set(claims,'{client_id}',to_jsonb(oauth_client));
    claims = jsonb_set(claims,'{aud}',jsonb_build_array('authenticated',resource));
  end if;
  return jsonb_build_object('claims',claims);
end;
$$;
revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated, service_role;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('shortforge-assets','shortforge-assets',false,104857600,array['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime','audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/ogg','audio/webm','application/pdf','text/plain','text/markdown','text/csv','application/json','application/x-subrip','text/vtt'])
on conflict (id) do update set public = false,file_size_limit = excluded.file_size_limit,allowed_mime_types = excluded.allowed_mime_types;
create policy "Owner inserts private assets" on storage.objects for insert to authenticated
  with check (bucket_id = 'shortforge-assets' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_workspace_owner()));
create policy "Owner reads private assets" on storage.objects for select to authenticated
  using (bucket_id = 'shortforge-assets' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_workspace_owner()));
create policy "Owner deletes private assets" on storage.objects for delete to authenticated
  using (bucket_id = 'shortforge-assets' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_workspace_owner()));

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'production_runs') then alter publication supabase_realtime add table public.production_runs; end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then alter publication supabase_realtime add table public.notifications; end if;
  end if;
end $$;

commit;
