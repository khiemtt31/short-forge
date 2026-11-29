-- Phase 2 schema v2 validation parity, atomic asset deletion claims, and
-- SQL enforcement of completed-run resource references. Additive only; preserves
-- shortforge_auth_config, shortforge-assets, and all existing owner rows.
begin;

create or replace function public.is_safe_relative_path(p_path text) returns boolean
language sql immutable set search_path = '' as $$
  select p_path is not null
    and length(trim(p_path)) > 0
    and p_path = trim(p_path)
    and length(p_path) <= 1024
    and p_path !~ '^/'
    and p_path !~ '\\'
    and p_path not like '%..%'
    and p_path !~ '^[A-Za-z]:'
    and p_path !~ '[[:cntrl:]]';
$$;
revoke all on function public.is_safe_relative_path(text) from public, anon, authenticated;

create or replace function public.validate_workspace_data(p_user_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_data) is distinct from 'object'
     or jsonb_typeof(p_data->'schemaVersion') is distinct from 'number'
     or coalesce(p_data->>'schemaVersion', '') not in ('1', '2')
     or jsonb_typeof(p_data->'channel') is distinct from 'object'
     or p_data#>>'{channel,language}' is distinct from 'English'
     or jsonb_typeof(p_data->'episodes') is distinct from 'array'
     or jsonb_typeof(p_data->'resources') is distinct from 'array'
     or jsonb_typeof(p_data->'characters') is distinct from 'array'
     or jsonb_typeof(p_data->'templates') is distinct from 'array'
     or octet_length(p_data::text) > 2097152 then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_data->'resources') as res
    where jsonb_typeof(res) = 'object'
      and res ? 'storagePath'
      and (
        jsonb_typeof(res->'storagePath') is distinct from 'string'
        or res->>'storagePath' !~ ('^' || p_user_id::text || '/[0-9a-fA-F-]{36}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$')
        or res->>'storagePath' like '%..%'
      )
  ) then
    raise exception 'INVALID_STORAGE_PATH' using errcode = '22023';
  end if;

  if exists (
    select 1
    from (values ('characters'), ('resources'), ('episodes'), ('templates')) as col(name)
    cross join lateral jsonb_array_elements(p_data->col.name) as item
    where jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'id') is distinct from 'string'
       or length(trim(item->>'id')) = 0
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from (values ('characters'), ('resources'), ('episodes'), ('templates')) as col(name)
    cross join lateral jsonb_array_elements(p_data->col.name) as item
    group by col.name, item->>'id'
    having count(*) > 1
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_data->'resources') as res
    cross join lateral (values ('localRelativePath'), ('proxyRelativePath')) as fld(key)
    where res ? fld.key
      and (
        jsonb_typeof(res->fld.key) is distinct from 'string'
        or not public.is_safe_relative_path(res->>fld.key)
      )
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_data->'characters') as ch
    where ch ? 'resourceIds'
      and (
        jsonb_typeof(ch->'resourceIds') is distinct from 'array'
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(ch->'resourceIds') = 'array' then ch->'resourceIds' else '[]'::jsonb end
          ) as ref_el
          where jsonb_typeof(ref_el) is distinct from 'string'
             or not exists (
               select 1
               from jsonb_array_elements(p_data->'resources') as res
               where res->>'id' = (ref_el #>> '{}')
             )
        )
      )
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_data->'templates') as tpl
    where jsonb_typeof(tpl->'episode') is distinct from 'object'
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;

  if exists (
    select 1
    from (
      select ep
      from jsonb_array_elements(p_data->'episodes') as ep
      union all
      select tpl->'episode' as ep
      from jsonb_array_elements(p_data->'templates') as tpl
    ) as all_ep
    where
      (
        ep ? 'format'
        and (
          jsonb_typeof(ep->'format') is distinct from 'string'
          or ep->>'format' not in ('short', 'long_form')
        )
      )
      or jsonb_typeof(ep->'aspectRatio') is distinct from 'string'
      or (
        case
          when (case when ep ? 'format' then coalesce(ep->>'format', '') else 'short' end) = 'short'
            then ep->>'aspectRatio' is distinct from '9:16'
          when (case when ep ? 'format' then coalesce(ep->>'format', '') else 'short' end) = 'long_form'
            then ep->>'aspectRatio' is distinct from '16:9'
          else true
        end
      )
      or (
        case
          when jsonb_typeof(ep->'durationSeconds') is distinct from 'number' then true
          when coalesce(ep->>'durationSeconds', '') !~ '^[0-9]{1,6}$' then true
          when (case when ep ? 'format' then coalesce(ep->>'format', '') else 'short' end) = 'short'
            then (ep->>'durationSeconds')::integer not between 5 and 180
          when (case when ep ? 'format' then coalesce(ep->>'format', '') else 'short' end) = 'long_form'
            then (ep->>'durationSeconds')::integer not between 5 and 43200
          else true
        end
      )
      or (ep ? 'characterIds' and jsonb_typeof(ep->'characterIds') is distinct from 'array')
      or (ep ? 'resourceIds' and jsonb_typeof(ep->'resourceIds') is distinct from 'array')
      or exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(ep->'characterIds') = 'array' then ep->'characterIds' else '[]'::jsonb end
        ) as ref_el
        where jsonb_typeof(ref_el) is distinct from 'string'
           or not exists (
             select 1
             from jsonb_array_elements(p_data->'characters') as ch
             where ch->>'id' = (ref_el #>> '{}')
           )
      )
      or exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(ep->'resourceIds') = 'array' then ep->'resourceIds' else '[]'::jsonb end
        ) as ref_el
        where jsonb_typeof(ref_el) is distinct from 'string'
           or not exists (
             select 1
             from jsonb_array_elements(p_data->'resources') as res
             where res->>'id' = (ref_el #>> '{}')
           )
      )
      or (
        ep ? 'roughCut'
        and (
          jsonb_typeof(ep->'roughCut') is distinct from 'object'
          or (
            (ep->'roughCut') ? 'clips'
            and (
              jsonb_typeof(ep->'roughCut'->'clips') is distinct from 'array'
              or exists (
                select 1
                from jsonb_array_elements(
                  case when jsonb_typeof(ep->'roughCut'->'clips') = 'array' then ep->'roughCut'->'clips' else '[]'::jsonb end
                ) as clip
                where jsonb_typeof(clip) is distinct from 'object'
                   or (
                     clip ? 'resourceId'
                     and (
                       jsonb_typeof(clip->'resourceId') is distinct from 'string'
                       or not exists (
                         select 1
                         from jsonb_array_elements(p_data->'resources') as res
                         where res->>'id' = clip->>'resourceId'
                       )
                     )
                   )
                   or (
                     clip ? 'beatId'
                     and (
                       jsonb_typeof(clip->'beatId') is distinct from 'string'
                       or not exists (
                         select 1
                         from jsonb_array_elements(
                           case when jsonb_typeof(ep->'beats') = 'array' then ep->'beats' else '[]'::jsonb end
                         ) as beat
                         where beat->>'id' = clip->>'beatId'
                       )
                     )
                   )
                   or (
                     clip ? 'localRelativePath'
                     and (
                       jsonb_typeof(clip->'localRelativePath') is distinct from 'string'
                       or not public.is_safe_relative_path(clip->>'localRelativePath')
                     )
                   )
              )
            )
          )
        )
      )
      or (
        ep ? 'aiScenes'
        and (
          jsonb_typeof(ep->'aiScenes') is distinct from 'array'
          or exists (
            select 1
            from jsonb_array_elements(
              case when jsonb_typeof(ep->'aiScenes') = 'array' then ep->'aiScenes' else '[]'::jsonb end
            ) as scene
            where jsonb_typeof(scene) is distinct from 'object'
               or (scene ? 'referenceResourceIds' and jsonb_typeof(scene->'referenceResourceIds') is distinct from 'array')
               or exists (
                 select 1
                 from jsonb_array_elements(
                   case when jsonb_typeof(scene->'referenceResourceIds') = 'array' then scene->'referenceResourceIds' else '[]'::jsonb end
                 ) as ref_el
                 where jsonb_typeof(ref_el) is distinct from 'string'
                    or not exists (
                      select 1
                      from jsonb_array_elements(p_data->'resources') as res
                      where res->>'id' = (ref_el #>> '{}')
                    )
               )
               or (scene ? 'takes' and jsonb_typeof(scene->'takes') is distinct from 'array')
               or exists (
                 select 1
                 from jsonb_array_elements(
                   case when jsonb_typeof(scene->'takes') = 'array' then scene->'takes' else '[]'::jsonb end
                 ) as take
                 where jsonb_typeof(take) is distinct from 'object'
                    or (
                      take ? 'resourceId'
                      and (
                        jsonb_typeof(take->'resourceId') is distinct from 'string'
                        or not exists (
                          select 1
                          from jsonb_array_elements(p_data->'resources') as res
                          where res->>'id' = take->>'resourceId'
                        )
                      )
                    )
                    or (
                      take ? 'localRelativePath'
                      and (
                        jsonb_typeof(take->'localRelativePath') is distinct from 'string'
                        or not public.is_safe_relative_path(take->>'localRelativePath')
                      )
                    )
               )
          )
        )
      )
  ) then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.validate_workspace_data(uuid, jsonb) from public, anon, authenticated;

create table public.asset_deletion_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null,
  claimed_at timestamptz not null default now(),
  released_at timestamptz,
  primary key (user_id, storage_path)
);
alter table public.asset_deletion_claims enable row level security;
revoke all on public.asset_deletion_claims from public, anon, authenticated;
grant all on public.asset_deletion_claims to service_role;

create function public.claim_asset_deletion(p_user_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace_data jsonb;
begin
  perform public.assert_workspace_actor(p_user_id);
  if p_path is null
     or p_path !~ ('^' || p_user_id::text || '/[0-9a-fA-F-]{36}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$')
     or p_path like '%..%' then
    raise exception 'INVALID_STORAGE_PATH' using errcode = '22023';
  end if;

  select w.data into v_workspace_data
  from public.workspaces as w
  where w.user_id = p_user_id
  for update;

  if found and exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof(v_workspace_data->'resources') = 'array' then v_workspace_data->'resources' else '[]'::jsonb end
    ) as res
    where res->>'storagePath' = p_path
  ) then
    raise exception 'ASSET_REFERENCED';
  end if;

  insert into public.asset_deletion_claims (user_id, storage_path, claimed_at, released_at)
  values (p_user_id, p_path, now(), null)
  on conflict (user_id, storage_path) do update
    set claimed_at = now(),
        released_at = null;
end;
$$;
revoke all on function public.claim_asset_deletion(uuid, text) from public, anon;
grant execute on function public.claim_asset_deletion(uuid, text) to authenticated, service_role;

create function public.release_asset_deletion(p_user_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  if p_path is null
     or p_path !~ ('^' || p_user_id::text || '/[0-9a-fA-F-]{36}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$')
     or p_path like '%..%' then
    raise exception 'INVALID_STORAGE_PATH' using errcode = '22023';
  end if;

  perform 1
  from public.workspaces as w
  where w.user_id = p_user_id
  for update;

  update public.asset_deletion_claims as claim
  set released_at = now()
  where claim.user_id = p_user_id
    and claim.storage_path = p_path
    and claim.released_at is null;
end;
$$;
revoke all on function public.release_asset_deletion(uuid, text) from public, anon;
grant execute on function public.release_asset_deletion(uuid, text) to authenticated, service_role;

create or replace function public.initialize_workspace(p_user_id uuid, p_data jsonb) returns setof public.workspaces
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_workspace_actor(p_user_id);
  perform public.validate_workspace_data(p_user_id, p_data);
  if exists (
    select 1
    from jsonb_array_elements(p_data->'resources') as res
    join public.asset_deletion_claims as claim
      on claim.user_id = p_user_id
     and claim.storage_path = res->>'storagePath'
     and claim.released_at is null
    where res ? 'storagePath'
  ) then
    raise exception 'ASSET_REFERENCED';
  end if;
  insert into public.workspaces(user_id, data) values (p_user_id, p_data) on conflict (user_id) do nothing;
  return query select * from public.workspaces as w where w.user_id = p_user_id;
end;
$$;
revoke all on function public.initialize_workspace(uuid, jsonb) from public, anon;
grant execute on function public.initialize_workspace(uuid, jsonb) to authenticated, service_role;

create or replace function public.save_workspace(p_user_id uuid, p_data jsonb, p_expected_revision integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_current_revision integer;
begin
  perform public.assert_workspace_actor(p_user_id);
  perform public.validate_workspace_data(p_user_id, p_data);

  select w.revision into v_current_revision
  from public.workspaces as w
  where w.user_id = p_user_id
  for update;

  if not found or v_current_revision <> p_expected_revision then
    raise exception 'WORKSPACE_CONFLICT';
  end if;

  if exists (
    select 1
    from public.production_runs as run
    where run.user_id = p_user_id
      and run.status in ('queued', 'in_progress')
      and not exists (
        select 1
        from jsonb_array_elements(p_data->'episodes') as episode
        where episode->>'id' = run.episode_id::text
      )
  ) then
    raise exception 'ACTIVE_EPISODE_REMOVED';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_data->'resources') as res
    join public.asset_deletion_claims as claim
      on claim.user_id = p_user_id
     and claim.storage_path = res->>'storagePath'
     and claim.released_at is null
    where res ? 'storagePath'
  ) then
    raise exception 'ASSET_REFERENCED';
  end if;

  update public.workspaces as w
  set data = p_data,
      revision = w.revision + 1,
      updated_at = now()
  where w.user_id = p_user_id
  returning w.revision into v_current_revision;

  return v_current_revision;
end;
$$;
revoke all on function public.save_workspace(uuid, jsonb, integer) from public, anon;
grant execute on function public.save_workspace(uuid, jsonb, integer) to authenticated, service_role;

create or replace function public.apply_run_transition(
  p_user_id uuid,
  p_run_id uuid,
  p_status text,
  p_progress integer,
  p_message text,
  p_result jsonb
) returns setof public.production_runs
language plpgsql security definer set search_path = '' as $$
declare
  v_current_run public.production_runs;
  v_notification_title text;
begin
  select * into v_current_run
  from public.production_runs as pr
  where pr.id = p_run_id and pr.user_id = p_user_id
  for update;

  if not found then
    raise exception 'RUN_NOT_FOUND';
  end if;

  if v_current_run.status in ('completed', 'failed', 'cancelled') then
    if v_current_run.status = p_status
       and ((p_status = 'completed' and v_current_run.result = p_result)
         or (p_status <> 'completed' and v_current_run.message = p_message)) then
      return next v_current_run;
      return;
    end if;
    raise exception 'RUN_TERMINAL';
  end if;

  if p_status not in ('in_progress', 'completed', 'failed', 'cancelled')
     or p_progress not between 0 and 100
     or length(p_message) > 2000 then
    raise exception 'INVALID_TRANSITION' using errcode = '22023';
  end if;

  if p_status = 'in_progress' and (p_progress < v_current_run.progress or p_progress = 100) then
    raise exception 'INVALID_PROGRESS';
  end if;

  if p_status = 'completed'
     and (
       p_result is null
       or jsonb_typeof(p_result->'outputs') is distinct from 'array'
       or jsonb_array_length(p_result->'outputs') < 1
       or coalesce(length(p_result->>'summary'), 0) = 0
     ) then
    raise exception 'INVALID_RESULT' using errcode = '22023';
  end if;

  if p_status = 'completed' then
    if jsonb_typeof(p_result->'summary') is distinct from 'string'
       or length(p_result->>'summary') > 10000
       or jsonb_typeof(p_result->'notes') is distinct from 'string'
       or length(p_result->>'notes') > 30000
       or jsonb_array_length(p_result->'outputs') > 30
       or exists (
         select 1
         from jsonb_array_elements(p_result->'outputs') as output
         where jsonb_typeof(output->'label') is distinct from 'string'
            or length(output->>'label') not between 1 and 200
            or output->>'kind' not in ('image', 'video', 'audio', 'document', 'link')
            or output->>'kind' is null
            or jsonb_typeof(output->'url') is distinct from 'string'
            or length(output->>'url') > 4096
            or output->>'url' !~ '^https://[^/?#@[:space:]]+([/?#]|$)'
       ) then
      raise exception 'INVALID_RESULT' using errcode = '22023';
    end if;

    if exists (
      select 1
      from jsonb_array_elements(p_result->'outputs') as output
      where output ? 'resourceId'
        and (
          jsonb_typeof(output->'resourceId') is distinct from 'string'
          or length(trim(output->>'resourceId')) = 0
          or not exists (
            select 1
            from public.workspaces as w
            cross join lateral jsonb_array_elements(
              case when jsonb_typeof(w.data->'resources') = 'array' then w.data->'resources' else '[]'::jsonb end
            ) as res
            where w.user_id = p_user_id
              and res->>'id' = output->>'resourceId'
              and jsonb_typeof(res->'storagePath') = 'string'
              and length(trim(res->>'storagePath')) > 0
          )
        )
    ) then
      raise exception 'INVALID_RESULT_RESOURCE' using errcode = '22023';
    end if;
  end if;

  update public.production_runs as pr
  set status = p_status,
      progress = case
        when p_status = 'completed' then 100
        when p_status in ('failed', 'cancelled') then v_current_run.progress
        else p_progress
      end,
      message = p_message,
      result = case when p_status = 'completed' then p_result else null end,
      updated_at = now()
  where pr.id = p_run_id
  returning * into v_current_run;

  if p_status in ('completed', 'failed', 'cancelled') then
    v_notification_title = case p_status
      when 'completed' then 'Your video is ready for review'
      when 'failed' then 'Production needs attention'
      else 'Production cancelled'
    end;
    insert into public.notifications (user_id, run_id, episode_id, event, title, message)
    values (p_user_id, p_run_id, v_current_run.episode_id, 'terminal', v_notification_title, left(p_message, 2000))
    on conflict (run_id, event) do nothing;
  end if;

  return next v_current_run;
end;
$$;
revoke all on function public.apply_run_transition(uuid, uuid, text, integer, text, jsonb) from public, anon, authenticated, service_role;

commit;
