-- Videlity supports Shorts and long-form videos without renaming durable storage
-- or rewriting existing workspace documents, production snapshots, or notifications.
begin;

alter table public.production_runs drop constraint production_runs_brief_check;
alter table public.production_runs add constraint production_runs_brief_check
  check (length(brief) between 1 and 120000);

-- Keep the locked, idempotent transition primitive and its existing signature.
-- Only newly emitted completion notifications use the format-neutral title.
create or replace function public.apply_run_transition(p_user_id uuid,p_run_id uuid,p_status text,p_progress integer,p_message text,p_result jsonb) returns setof public.production_runs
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
    notification_title = case p_status when 'completed' then 'Your video is ready for review' when 'failed' then 'Production needs attention' else 'Production cancelled' end;
    insert into public.notifications(user_id,run_id,episode_id,event,title,message)
      values (p_user_id,p_run_id,current_run.episode_id,'terminal',notification_title,left(p_message,2000))
      on conflict (run_id,event) do nothing;
  end if;
  return next current_run;
end;
$$;
revoke all on function public.apply_run_transition(uuid,uuid,text,integer,text,jsonb) from public, anon, authenticated, service_role;

commit;
