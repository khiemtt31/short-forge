-- Scoped durable delivery from an authorized external ChatGPT session.
-- Signed upload capabilities remain usable for Supabase's documented two hours.
begin;

create table public.production_uploads (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.production_runs(id) on delete cascade,
  resource_id uuid not null unique,
  storage_path text not null unique,
  filename text not null check (length(filename) between 1 and 255),
  mime_type text not null,
  byte_size bigint not null check (byte_size between 1 and 104857600),
  title text not null check (length(title) between 1 and 200),
  kind text not null check (kind in ('video','image','audio','document')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours',
  finalized_at timestamptz,
  discarded_at timestamptz,
  check (not (finalized_at is not null and discarded_at is not null))
);
create index production_uploads_owner on public.production_uploads(user_id,created_at desc);
alter table public.production_uploads enable row level security;
revoke all on public.production_uploads from public, anon, authenticated;
grant all on public.production_uploads to service_role;

create function public.prepare_production_upload(p_user_id uuid,p_run_id uuid,p_id uuid,p_resource_id uuid,p_storage_path text,p_filename text,p_mime_type text,p_byte_size bigint,p_title text,p_kind text)
returns setof public.production_uploads
language plpgsql security definer set search_path = '' as $$
declare existing public.production_uploads;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  -- Serialize preparation per owner to bound pending capabilities, even on retries.
  perform 1 from public.workspaces where user_id = p_user_id for update;
  if not found then raise exception 'WORKSPACE_NOT_FOUND'; end if;
  if not exists (select 1 from public.production_runs where id=p_run_id and user_id=p_user_id) then raise exception 'RUN_NOT_FOUND'; end if;
  select * into existing from public.production_uploads where id=p_id;
  if found then
    if existing.user_id <> p_user_id or existing.run_id <> p_run_id or existing.filename <> p_filename or existing.mime_type <> p_mime_type or existing.byte_size <> p_byte_size or existing.title <> p_title or existing.kind <> p_kind then raise exception 'UPLOAD_REQUEST_CONFLICT'; end if;
    if existing.discarded_at is not null or existing.finalized_at is not null or existing.expires_at <= now() then raise exception 'UPLOAD_NOT_PENDING'; end if;
    return next existing; return;
  end if;
  if p_storage_path !~ ('^' || p_user_id::text || '/[0-9a-fA-F-]{36}/[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$') or p_storage_path like '%..%' then raise exception 'INVALID_STORAGE_PATH'; end if;
  if not exists(select 1 from storage.buckets where id='shortforge-assets' and p_mime_type=any(allowed_mime_types)) then raise exception 'INVALID_UPLOAD_MIME'; end if;
  if (select count(*) from public.production_uploads where user_id=p_user_id and finalized_at is null and discarded_at is null and expires_at>now()) >= 20 then raise exception 'TOO_MANY_PENDING_UPLOADS'; end if;
  return query insert into public.production_uploads(id,user_id,run_id,resource_id,storage_path,filename,mime_type,byte_size,title,kind)
    values(p_id,p_user_id,p_run_id,p_resource_id,p_storage_path,p_filename,p_mime_type,p_byte_size,p_title,p_kind) returning *;
end;
$$;
revoke all on function public.prepare_production_upload(uuid,uuid,uuid,uuid,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.prepare_production_upload(uuid,uuid,uuid,uuid,text,text,text,bigint,text,text) to service_role;

create function public.finalize_production_upload(p_user_id uuid,p_upload_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare upload public.production_uploads; workspace public.workspaces; object_metadata jsonb; stored_resource jsonb; next_data jsonb; stamp text; episode_id uuid;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  -- Same workspace-first lock order as preparation and ordinary saves.
  select * into workspace from public.workspaces where user_id=p_user_id for update;
  if not found then raise exception 'WORKSPACE_NOT_FOUND'; end if;
  select * into upload from public.production_uploads where id=p_upload_id and user_id=p_user_id for update;
  if not found then raise exception 'UPLOAD_NOT_FOUND'; end if;
  if upload.finalized_at is not null then
    select resource into stored_resource from jsonb_array_elements(workspace.data->'resources') resource where resource->>'id'=upload.resource_id::text;
    if stored_resource is null then raise exception 'ARCHIVED_RESOURCE_REMOVED'; end if;
    return jsonb_build_object('resource',stored_resource,'revision',workspace.revision,'alreadyArchived',true);
  end if;
  if upload.discarded_at is not null or upload.expires_at <= now() then raise exception 'UPLOAD_NOT_PENDING'; end if;
  select metadata into object_metadata from storage.objects where bucket_id='shortforge-assets' and name=upload.storage_path;
  if not found then raise exception 'UPLOAD_INCOMPLETE'; end if;
  if (object_metadata->>'size') is null or (object_metadata->>'size') !~ '^[0-9]+$' or (object_metadata->>'size')::bigint <> upload.byte_size or object_metadata->>'mimetype' is distinct from upload.mime_type then raise exception 'UPLOAD_METADATA_MISMATCH'; end if;
  if jsonb_array_length(workspace.data->'resources') >= 2000 then raise exception 'RESOURCE_LIMIT'; end if;
  stamp = to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  stored_resource = jsonb_build_object('id',upload.resource_id,'title',upload.title,'kind',upload.kind,'category','other','url','','storagePath',upload.storage_path,'filename',upload.filename,'mimeType',upload.mime_type,'size',upload.byte_size,'notes','Production output archived from run ' || upload.run_id::text || '.','tags',jsonb_build_array('production-output'),'createdAt',stamp,'updatedAt',stamp);
  next_data = jsonb_set(workspace.data,'{resources}',workspace.data->'resources' || jsonb_build_array(stored_resource));
  select run.episode_id into episode_id from public.production_runs run where run.id=upload.run_id and run.user_id=p_user_id;
  next_data = jsonb_set(next_data,'{episodes}',coalesce((select jsonb_agg(case when episode->>'id'=episode_id::text then jsonb_set(jsonb_set(episode,'{resourceIds}',coalesce(episode->'resourceIds','[]'::jsonb) || jsonb_build_array(upload.resource_id)),'{updatedAt}',to_jsonb(stamp)) else episode end) from jsonb_array_elements(next_data->'episodes') episode),'[]'::jsonb));
  perform public.validate_workspace_data(p_user_id,next_data);
  update public.workspaces set data=next_data,revision=revision+1,updated_at=now() where user_id=p_user_id;
  update public.production_uploads set finalized_at=now() where id=p_upload_id;
  return jsonb_build_object('resource',stored_resource,'revision',workspace.revision+1,'alreadyArchived',false);
end;
$$;
revoke all on function public.finalize_production_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.finalize_production_upload(uuid,uuid) to service_role;

create function public.discard_production_upload(p_user_id uuid,p_upload_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare upload public.production_uploads;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select * into upload from public.production_uploads where id=p_upload_id and user_id=p_user_id for update;
  if not found then raise exception 'UPLOAD_NOT_FOUND'; end if;
  if upload.finalized_at is not null then raise exception 'UPLOAD_ALREADY_ARCHIVED'; end if;
  update public.production_uploads set discarded_at=coalesce(discarded_at,now()) where id=p_upload_id;
  return upload.storage_path;
end;
$$;
revoke all on function public.discard_production_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.discard_production_upload(uuid,uuid) to service_role;
commit;
