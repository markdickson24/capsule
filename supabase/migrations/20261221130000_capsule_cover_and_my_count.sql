-- Capsule screen redesign: an owner-picked cover photo, and "You added N".
-- Purely additive: installed builds select explicit columns and never see it.

-- 1. The cover. A storage path in capsule-media, always `<capsule id>/cover/…`.
-- The CHECK matters: the storage policy below lets members read whatever this
-- column names while the capsule is still locked, so without it an owner could
-- point it at a sealed photo and defeat surprise mode.
alter table public.capsules add column if not exists cover_key text;
alter table public.capsules drop constraint if exists capsules_cover_key_path;
alter table public.capsules add constraint capsules_cover_key_path
  check (cover_key is null or cover_key ~ ('^' || id::text || '/cover/[A-Za-z0-9-]+\.jpg$'));
grant select (cover_key) on public.capsules to authenticated;
grant update (cover_key) on public.capsules to authenticated;

-- 2. Storage. Only the CURRENT cover is readable, by joined members, in any
-- status. The media policies are untouched. The owner's existing delete policy
-- already covers this folder.
drop policy if exists "Members can read their capsule cover" on storage.objects;
create policy "Members can read their capsule cover"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'capsule-media'
    and (storage.foldername(name))[2] = 'cover'
    and exists (
      select 1
        from public.capsules c
        join public.capsule_members cm on cm.capsule_id = c.id
       where c.cover_key = objects.name
         and cm.user_id = (select auth.uid())
         and cm.joined_at is not null
    )
  );

-- Separate from the contributor upload policy, which is closed before the
-- start date and after the contribution lock. A cover can change at any time.
drop policy if exists "Owners can upload their capsule cover" on storage.objects;
create policy "Owners can upload their capsule cover"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'capsule-media'
    and (storage.foldername(name))[2] = 'cover'
    and exists (
      select 1 from public.capsules c
       where c.id::text = (storage.foldername(objects.name))[1]
         and c.owner_id = (select auth.uid())
    )
  );

-- 3. How many the caller added, readable while the capsule is sealed. Never
-- reveals anyone else's count.
create or replace function public.my_capsule_media_count(p_capsule_id uuid)
returns integer
language sql
stable
security definer
set search_path to ''
as $function$
  select count(*)::int
    from public.media m
   where m.capsule_id = p_capsule_id
     and m.uploader_id = (select auth.uid())
     and exists (
       select 1 from public.capsule_members cm
        where cm.capsule_id = p_capsule_id
          and cm.user_id = (select auth.uid())
          and cm.joined_at is not null
     );
$function$;
revoke all on function public.my_capsule_media_count(uuid) from public, anon;
grant execute on function public.my_capsule_media_count(uuid) to authenticated;

-- 4. Deleting a capsule or an account must also remove the cover blob. Same
-- signatures (so the grants survive); bodies are the live ones plus cover_key.
create or replace function public.capsule_storage_keys(p_capsule_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_owner uuid;
  v_keys  text[];
begin
  select owner_id into v_owner from public.capsules where id = p_capsule_id;
  if v_owner is null then
    raise exception 'Capsule not found';
  end if;
  if v_owner is distinct from (select auth.uid()) then
    raise exception 'Only the capsule owner can list this capsule''s storage keys';
  end if;

  select array_agg(k) filter (where k is not null) into v_keys
    from (
      select storage_key   as k from public.media where capsule_id = p_capsule_id
      union all
      select thumbnail_key      from public.media where capsule_id = p_capsule_id
      union all
      select alt_storage_key    from public.media where capsule_id = p_capsule_id
      union all
      select cover_key          from public.capsules where id = p_capsule_id
    ) keys;

  return coalesce(v_keys, '{}');
end;
$function$;

create or replace function public.my_account_storage_keys(p_delete_contributions boolean default true)
returns text[]
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid  uuid := (select auth.uid());
  v_keys text[];
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  with owned_delete_capsules as (
    select c.id, c.cover_key
      from public.capsules c
     where c.owner_id = v_uid
       and not exists (
         select 1 from public.capsule_members cm
          where cm.capsule_id = c.id
            and cm.user_id <> v_uid
            and cm.joined_at is not null
       )
  ),
  owned_delete_media as (
    select m.storage_key, m.thumbnail_key, m.alt_storage_key
      from public.media m
      join owned_delete_capsules c on c.id = m.capsule_id
  ),
  contrib_media as (
    select m.storage_key, m.thumbnail_key, m.alt_storage_key
      from public.media m
     where p_delete_contributions and m.uploader_id = v_uid
  )
  select array_agg(k) filter (where k is not null) into v_keys
    from (
      select storage_key as k from owned_delete_media
      union all select thumbnail_key from owned_delete_media
      union all select alt_storage_key from owned_delete_media
      union all select cover_key from owned_delete_capsules
      union all select storage_key from contrib_media
      union all select thumbnail_key from contrib_media
      union all select alt_storage_key from contrib_media
    ) keys;

  return coalesce(v_keys, '{}');
end;
$function$;
